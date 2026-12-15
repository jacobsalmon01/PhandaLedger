/**
 * PhandaLedger — LAN Session Server
 *
 * Serves the production build as static files and opens a WebSocket channel
 * so the DM's admin tab can push live state to all connected player tabs.
 *
 * Admin detection: the DM visits their URL which includes a one-time token
 * printed at startup. Anyone without the token is a read-only player.
 * This means the DM can use any device on the network — they don't need to
 * be on the same machine as the server.
 *
 * Usage:
 *   npm run serve          (requires `npm run build` first)
 *   npm run build:serve    (builds then serves in one step)
 */

import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { fileURLToPath } from 'url';
import path from 'path';
import os from 'os';
import { randomBytes, createHash } from 'crypto';
import qrcode from 'qrcode-terminal';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const START_PORT = Number(process.env.PORT ?? 3000);
const MAX_PORT_ATTEMPTS = 10; // try START_PORT … START_PORT + 9 before giving up
const DIST = path.join(__dirname, '..', 'dist');

// ── DM token ──────────────────────────────────────────────────────────────────
// Generated fresh each server start. Included in the DM's URL so any device
// on the LAN can be the admin — not just the server machine itself.

const DM_TOKEN = randomBytes(3).toString('hex'); // e.g. "a3f9c1"

// ── HTTP server ───────────────────────────────────────────────────────────────

const app = express();
app.use(express.static(DIST));

// The current map's 3D model, for a player's "see from my token" view. Players
// fetch it only when they open that view, so phones don't download megabytes
// they never use. It holds the terrain only — positions and lights come from
// the live battle map stream, which already has hidden tokens removed.
app.get('/battle-map-3d', (_req, res) => {
  if (!latest3d) {
    res.status(404).json({ error: 'No 3D model for the current map' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  res.type('application/json').send(latest3d.json);
});

// Creature models ride in the DM's package but are handed out one kind at a
// time, and only while a token of that kind is visible to players: not hidden
// (those never reach the server's player copy) and not wholly under fog. So a
// player's download never says what else lives in the dungeon.
app.get('/battle-map-3d/kinds', (_req, res) => {
  const out = {};
  if (latest3d?.kinds) {
    for (const kind of visibleKinds()) if (latest3d.kinds[kind]) out[kind] = latest3d.kinds[kind];
  }
  res.set('Cache-Control', 'no-store');
  res.json(out);
});
app.get('/battle-map-3d/model/:key', (req, res) => {
  const key = req.params.key;
  const bytes = latest3d?.models?.get(key);
  const allowed = bytes && [...visibleKinds()].some((kind) => {
    const k = latest3d.kinds[kind];
    return k && Object.values(k).includes(key);
  });
  if (!allowed) {
    res.status(404).json({ error: 'No such model in view' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  res.type('model/gltf-binary').send(bytes);
});
// SPA fallback — all routes serve index.html (Express 5 wildcard syntax)
app.get('/{*path}', (_req, res) => res.sendFile(path.join(DIST, 'index.html')));

const httpServer = createServer(app);

// ── WebSocket server ──────────────────────────────────────────────────────────

const wss = new WebSocketServer({ server: httpServer });

/** Most recent party state pushed by the admin. Sent to players on connect. */
let latestState = null;

/** Battle map state cached for late-joining players. */
let latestBattleMap = null;
let latestBattleMapImage = null;

/** Current map's 3D package: { json, info } or null. Set by the DM, served on demand. */
let latest3d = null;

const KEY_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function set3d(payload) {
  if (payload && payload.kind === 'scene-3d' && payload.model && typeof payload.model.format === 'string') {
    const { creatures, ...terrain } = payload;
    const json = JSON.stringify(terrain);
    const hash = createHash('sha256').update(json);
    const models = new Map();
    const kinds = {};
    if (creatures && typeof creatures === 'object') {
      for (const [key, m] of Object.entries(creatures.models ?? {})) {
        const data = typeof m?.data === 'string' ? m.data : '';
        const comma = data.indexOf(',');
        if (!KEY_RE.test(key) || !data.startsWith('data:') || comma < 0) continue;
        const bytes = Buffer.from(data.slice(comma + 1), 'base64');
        models.set(key, bytes);
        hash.update(key).update(bytes);
      }
      for (const [kind, v] of Object.entries(creatures.kinds ?? {})) {
        if (!KEY_RE.test(kind) || !v || typeof v !== 'object') continue;
        const clean = {};
        for (const pose of ['idle', 'asleep', 'downed', 'combat']) {
          if (typeof v[pose] === 'string' && models.has(v[pose])) clean[pose] = v[pose];
        }
        if (clean.idle) kinds[kind] = clean;
      }
      hash.update(JSON.stringify(kinds));
    }
    latest3d = {
      json,
      models,
      kinds,
      info: {
        format: payload.model.format,
        bytes: Buffer.byteLength(json),
        stamp: hash.digest('hex').slice(0, 16),
        ...(Object.keys(kinds).length ? { creatures: true } : {}),
      },
    };
  } else {
    latest3d = null;
  }
}

/** Creature kinds of the tokens players can see right now (mirrors visibleToPlayers in src/types/scene3d.ts). */
function visibleKinds() {
  const kinds = new Set();
  const map = latestBattleMap;
  if (!map || !Array.isArray(map.tokens)) return kinds;
  const revealed = new Set(Array.isArray(map.fogRevealed) ? map.fogRevealed : []);
  for (const t of map.tokens) {
    if (!t || t.hidden || typeof t.kind !== 'string') continue;
    if (map.fogEnabled) {
      const n = Math.max(1, Math.ceil(t.size || 1));
      let seen = false;
      for (let dc = 0; dc < n && !seen; dc++) for (let dr = 0; dr < n && !seen; dr++) seen = revealed.has(`${t.col + dc},${t.row + dr}`);
      if (!seen) continue;
    }
    kinds.add(t.kind);
  }
  return kinds;
}

/** Projector viewport cached for late-joining projector clients. */
let latestProjectorViewport = null;
let latestTurnBanner = null;

/** The active admin WebSocket (only one at a time — the DM's tab). */
let adminWs = null;

/** All connected player WebSocket connections. */
const players = new Set();

function isAdmin(req) {
  // Token-based: DM visiting from any device with the token URL
  try {
    const url = new URL(req.url, `http://localhost`);
    if (url.searchParams.get('dm') === DM_TOKEN) return true;
  } catch { /* fall through */ }

  // Localhost: DM on the same machine as the server
  const addr = req.socket.remoteAddress;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function send(ws, msg) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastPlayers(msg) {
  for (const ws of players) send(ws, msg);
}

function notifyAdminPlayerCount() {
  if (adminWs) send(adminWs, { type: 'player_count', count: players.size });
}

wss.on('connection', (ws, req) => {
  if (isAdmin(req)) {
    // ── Admin (DM) ────────────────────────────────────────────────────────────
    if (adminWs) {
      adminWs.close(1000, 'Replaced');
    }
    adminWs = ws;
    console.log('  ● DM connected');

    send(ws, { type: 'hello', role: 'admin', playerCount: players.size });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'state') {
          latestState = msg.payload;
          const charCount = latestState?.characters?.length ?? 0;
          console.log(`  ↑ State received from DM (${charCount} characters) — broadcasting to ${players.size} player(s)`);
          broadcastPlayers({ type: 'state', payload: latestState });
        } else if (msg.type === 'battle_map') {
          latestBattleMap = msg.payload;
          console.log(`  ↑ Battle map update from DM — broadcasting to ${players.size} player(s)`);
          broadcastPlayers({ type: 'battle_map', payload: latestBattleMap });
        } else if (msg.type === 'battle_map_image') {
          latestBattleMapImage = msg.payload;
          const sizeKB = Math.round(JSON.stringify(msg.payload).length / 1024);
          console.log(`  ↑ Battle map image from DM (${sizeKB} KB) — broadcasting to ${players.size} player(s)`);
          broadcastPlayers({ type: 'battle_map_image', payload: latestBattleMapImage });
        } else if (msg.type === 'battle_map_3d') {
          set3d(msg.payload);
          const sizeKB = latest3d ? Math.round(latest3d.info.bytes / 1024) : 0;
          console.log(latest3d
            ? `  ↑ 3D model from DM (${latest3d.info.format}, ${sizeKB} KB) — announcing to ${players.size} player(s)`
            : '  ↑ 3D model removed by DM');
          broadcastPlayers({ type: 'battle_map_3d_info', payload: latest3d?.info ?? null });
        } else if (msg.type === 'battle_map_clear') {
          latestBattleMap = null;
          latestBattleMapImage = null;
          latest3d = null;
          latestProjectorViewport = null;
          console.log(`  ↑ Battle map cleared by DM — broadcasting to ${players.size} player(s)`);
          broadcastPlayers({ type: 'battle_map_clear' });
        } else if (msg.type === 'projector_viewport') {
          latestProjectorViewport = msg.payload;
          broadcastPlayers({ type: 'projector_viewport', payload: latestProjectorViewport });
        } else if (msg.type === 'turn_banner') {
          latestTurnBanner = msg.payload ?? null;
          broadcastPlayers({ type: 'turn_banner', payload: latestTurnBanner });
        }
      } catch { /* ignore malformed */ }
    });

    ws.on('close', () => {
      if (adminWs === ws) adminWs = null;
      console.log('  ○ DM disconnected');
      broadcastPlayers({ type: 'admin_disconnected' });
    });

  } else {
    // ── Player ────────────────────────────────────────────────────────────────
    players.add(ws);
    notifyAdminPlayerCount();
    console.log(`  + Player connected (${players.size} total)`);

    if (latestState) {
      send(ws, { type: 'state', payload: latestState });
    } else {
      send(ws, { type: 'waiting' });
      console.log('    (no state yet — waiting for DM to connect)');
    }

    // Send cached battle map state to late-joining players
    if (latestBattleMapImage) {
      send(ws, { type: 'battle_map_image', payload: latestBattleMapImage });
    }
    if (latestBattleMap) {
      send(ws, { type: 'battle_map', payload: latestBattleMap });
    }
    if (latest3d) {
      send(ws, { type: 'battle_map_3d_info', payload: latest3d.info });
    }
    if (latestProjectorViewport) {
      send(ws, { type: 'projector_viewport', payload: latestProjectorViewport });
    }
    if (latestTurnBanner) {
      send(ws, { type: 'turn_banner', payload: latestTurnBanner });
    }

    ws.on('close', () => {
      players.delete(ws);
      notifyAdminPlayerCount();
      console.log(`  - Player disconnected (${players.size} remaining)`);
    });

    ws.on('message', () => {});
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const addrs of Object.values(ifaces)) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }
  return null;
}

let port = START_PORT;

// Note: `ws` re-emits the HTTP server's `listening` and `error` events on the
// WebSocketServer instance, so we attach to `wss` (an unhandled 'error' on it
// would otherwise crash the process before our retry logic runs).
wss.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    const nextPort = port + 1;
    if (nextPort < START_PORT + MAX_PORT_ATTEMPTS) {
      console.warn(`  ⚠ Port ${port} is in use — trying ${nextPort}…`);
      port = nextPort;
      httpServer.listen(port, '0.0.0.0');
      return;
    }
    console.error(`\n  ✖ Ports ${START_PORT}–${START_PORT + MAX_PORT_ATTEMPTS - 1} are all in use.`);
    console.error(`  Free one with: lsof -ti :${START_PORT} | xargs kill\n`);
  } else {
    console.error('\n  ✖ Server error:', err.message, '\n');
  }
  process.exit(1);
});

wss.on('listening', () => {
  const lan = getLanIp();
  const base = lan ? `http://${lan}:${port}` : `http://localhost:${port}`;
  const dmUrl        = `${base}?dm=${DM_TOKEN}`;
  const playerUrl    = base;
  const projectorUrl = `${base}?projector`;

  const bar = '─'.repeat(52);
  console.log(`\n  ╭${bar}╮`);
  console.log(`  │       ✦  PhandaLedger — Live Session  ✦        │`);
  console.log(`  ├${bar}┤`);
  console.log(`  │  DM (you)   →  ${dmUrl.padEnd(35)}  │`);
  console.log(`  │  Players    →  ${playerUrl.padEnd(35)}  │`);
  console.log(`  │  Projector  →  ${projectorUrl.padEnd(35)}  │`);
  console.log(`  ╰${bar}╯\n`);
  console.log('  Open your DM URL — players scan the QR code below:\n');

  qrcode.generate(playerUrl, { small: true }, (qr) => {
    qr.split('\n').forEach(line => console.log('  ' + line));
    console.log(`  ${playerUrl}\n`);
    console.log('  Press Ctrl+C to end the session.\n');
  });
});

httpServer.listen(port, '0.0.0.0');
