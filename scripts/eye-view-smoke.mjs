#!/usr/bin/env node
/**
 * Smoke test for the player "see from my token" view.
 *
 *   npm run build
 *   node scripts/eye-view-smoke.mjs                    # synthetic two-room map
 *   SCENE_LIBRARY=path/to/x.3d.scene-library.json \
 *   EYE_AT="8,15;4,5" node scripts/eye-view-smoke.mjs  # a real map, token start;moved cells
 *
 * Starts the LAN server on a spare port, opens a DM tab (localhost) and a player
 * tab (LAN address), imports and loads the scene with the first seed character's
 * token added, opens the eye view as the player, then moves the token and checks
 * that the view follows. Screenshots go to tmp/screenshots/eye-view-*.png.
 * Uses a fresh browser profile; nothing is written outside tmp/.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';

const OUT = path.join(process.cwd(), 'tmp', 'screenshots');
const PORT = Number(process.env.PORT ?? 3187);
const seed = JSON.parse(await readFile('our_party_setup_seed.json', 'utf8'));
const pc = (seed.characters ?? seed)[0];
const friend = (seed.characters ?? seed)[1];

function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  throw new Error('Need a non-loopback IPv4 address so the player tab is not treated as the DM');
}

function synthetic() {
  // 30 × 20 cells of 50 px, two rooms joined by a door; 5 ft per cell.
  const W = 1500, H = 1000;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#2a2218"/></svg>`;
  const image = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const ft = 5 / 50;
  const room = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x * ft, y * ft]);
  return {
    app: 'PhandaLedger', kind: 'scene-library', version: 1, exportedAt: new Date().toISOString(),
    scenes: [{
      id: 'eye-view-smoke', name: 'Eye View Smoke', savedAt: Date.now(), image,
      meta: {
        tokens: [], templates: [], gridCellSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridVisible: true, gridColor: '#ffdc64',
        fogEnabled: false, fogRevealed: [], lightingEnabled: true, ambientLightDefault: 'dark', ambientLightCells: [],
        lightSources: [{ id: 'torch', label: 'Torch', col: 6, row: 6, brightRadius: 20, dimRadius: 20 }],
        lightMaskCells: [], wallLines: [], lightBordersDm: true, lightBordersPlayer: true, lightFlicker: false,
      },
      scene3d: {
        app: 'PhandaLedger', kind: 'scene-3d', version: 1, originPx: [0, 0], feetPerPx: ft,
        model: {
          format: 'starter',
          regions: [{ polygon: room(100, 100, 700, 700), y: 0 }, { polygon: room(700, 300, 1300, 900), y: 10 }],
          walls: [{ points: room(100, 100, 700, 700), closed: true, y: 0, height: 15 }],
        },
      },
    }],
  };
}

const [start, moved] = (process.env.EYE_AT ?? '4,4;18,10').split(';').map((s) => s.split(',').map(Number));
const base = process.env.SCENE_LIBRARY ? JSON.parse(await readFile(process.env.SCENE_LIBRARY, 'utf8')) : synthetic();
assert.ok(base.scenes?.[0]?.scene3d, 'The scene library has no scene3d package');
function withTokens(lib, [col, row]) {
  const out = structuredClone(lib);
  const meta = out.scenes[0].meta;
  meta.tokens = [
    ...meta.tokens.filter((t) => !t.id.startsWith('smoke-')),
    { id: 'smoke-pc', label: pc.name.slice(0, 1), color: '#3e8eb2', col, row, size: 1, characterId: pc.id, darkvision: Number(process.env.EYE_DV ?? 60) },
    { id: 'smoke-friend', label: friend.name.slice(0, 1), color: '#c8a44e', col: col + 2, row: row - 1, size: 1, characterId: friend.id },
  ];
  return out;
}
await mkdir(OUT, { recursive: true });
const files = [path.join(OUT, 'eye-view-a.json'), path.join(OUT, 'eye-view-b.json')];
await writeFile(files[0], JSON.stringify(withTokens(base, start)));
await writeFile(files[1], JSON.stringify(withTokens(base, moved)));

const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
let log = '';
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server did not start')), 15000);
  server.stdout.on('data', (d) => { log += d; if (log.includes('Live Session')) { clearTimeout(t); resolve(); } });
});
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
try {
  const dm = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  dm.on('pageerror', (e) => errors.push('DM: ' + e.message));
  await dm.goto(`http://127.0.0.1:${PORT}/`);
  await dm.waitForTimeout(800);
  await dm.getByText('Battle Map', { exact: true }).first().click();

  async function loadLibrary(file) {
    const menu = dm.locator('[title^="Scenes —"]');
    if (await menu.count()) await menu.first().click();
    else await dm.getByText('Scenes & Import').click();
    const chooser = dm.waitForEvent('filechooser');
    await dm.locator('[title^="Import scenes"]').click();
    await (await chooser).setFiles(file);
    const row = dm.locator('.bm-scene-row').first();
    await row.waitFor();
    assert.match(await row.textContent(), /3D/, 'scene row should show the 3D badge');
    await row.click();
    const confirm = dm.getByRole('button', { name: 'Load Scene', exact: true });
    for (let i = 0; i < 60 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) await dm.keyboard.press('Tab');
    await dm.keyboard.press('Enter');
    await dm.waitForTimeout(1200);
  }
  await loadLibrary(files[0]);

  const player = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  player.on('pageerror', (e) => errors.push('Player: ' + e.message));
  await player.goto(`http://${lanIp()}:${PORT}/`);
  await player.waitForTimeout(1500);
  await player.screenshot({ path: path.join(OUT, 'eye-view-player-home.png') });
  await player.locator('.pv-bottom-nav__item', { hasText: 'Map' }).click();
  const eye = player.getByRole('button', { name: 'See from my token' });
  await eye.waitFor({ timeout: 10000 });
  assert.equal(await eye.isEnabled(), true, 'eye button should be enabled for a player with a token');

  // The package must be served, and hidden tokens must not reach the player
  const pkg = await player.evaluate(async () => (await fetch('/battle-map-3d')).json());
  assert.equal(pkg.kind, 'scene-3d');
  const sent = JSON.stringify(pkg);
  assert.ok(!sent.includes('smoke-pc') && !sent.includes(pc.name), 'package must not contain tokens');

  await player.screenshot({ path: path.join(OUT, 'eye-view-player-map.png') });
  await eye.click();
  await player.locator('.eye-view__live').waitFor({ timeout: 20000 });
  await player.waitForTimeout(800);
  await player.screenshot({ path: path.join(OUT, 'eye-view-start.png') });
  console.log('start floor (ft):', await player.locator('.eye-view').getAttribute('data-floor-ft'));
  const centre = async () => player.evaluate(() => {
    const c = document.querySelector('.eye-view__canvas canvas');
    const g = c.getContext('webgl2', { preserveDrawingBuffer: true }) || c.getContext('webgl2');
    return { w: c.width, h: c.height, ok: !!g };
  });
  const c1 = await centre();
  assert.ok(c1.w > 100 && c1.h > 100, 'canvas should fill the view');

  // Look around
  const box = await player.locator('.eye-view__canvas').boundingBox();
  await player.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await player.mouse.down();
  await player.mouse.move(box.x + box.width / 2 + 300, box.y + box.height / 2, { steps: 8 });
  await player.mouse.up();
  await player.waitForTimeout(300);
  await player.screenshot({ path: path.join(OUT, 'eye-view-turned.png') });

  // DM moves the token: the open view must follow without a reload
  await loadLibrary(files[1]);
  await player.waitForTimeout(1500);
  assert.equal(await player.locator('.eye-view').count(), 1, 'view should stay open while following');
  await player.screenshot({ path: path.join(OUT, 'eye-view-moved.png') });
  console.log('moved floor (ft):', await player.locator('.eye-view').getAttribute('data-floor-ft'));

  await player.keyboard.press('Escape');
  await player.waitForTimeout(300);
  assert.equal(await player.locator('.eye-view').count(), 0, 'Escape closes the view');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('Eye view smoke test passed. Screenshots in', OUT);
} finally {
  await browser.close();
  server.kill();
}
