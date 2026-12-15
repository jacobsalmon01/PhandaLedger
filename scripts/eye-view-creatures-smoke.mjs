#!/usr/bin/env node
/**
 * Smoke test for creature figures in the player eye view.
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/eye-view-creatures-smoke.mjs
 *
 * Uses Grudd Haug's feasting hall: reveals the hall's tokens and one sleeping
 * orc, leaves the otyugh hidden and Slub under fog, puts two party tokens in
 * the hall, links Ogre 2 to a combat entry at 0 HP. Then checks, as a player:
 *   - the terrain download carries no creatures; the model endpoints answer
 *     only for creatures in view (not the hidden otyugh or fogged Slub)
 *   - figures show with the right model and pose (asleep, laid down, pinned)
 *   - out of combat each faces its placed direction; when the DM starts
 *     combat on the combat board, awake ones turn to the nearest party member
 *     while Guh (pinned) and the downed ogre do not
 *   - the DM's 3D figure menu works and a facing change reaches the player
 *   - a token height set by the DM lifts the figure in the player's view
 * Screenshots go to tmp/screenshots/creatures-*.png.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';

const OUT = path.join(process.cwd(), 'tmp', 'screenshots');
const PORT = Number(process.env.PORT ?? 3189);
const seed = JSON.parse(await readFile('our_party_setup_seed.json', 'utf8'));
const pc = seed.characters[0];
const friend = seed.characters[1];
const lib = JSON.parse(await readFile(process.env.SCENE_LIBRARY, 'utf8'));

function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  throw new Error('Need a non-loopback IPv4 address');
}

const HALL = ['Guh', 'Ogre 1', 'Ogre 2', 'Ogre 3', 'Ogre 4', 'Giant 1', 'Giant 2', 'Giant 3', 'Giant 4', 'Giant 5', 'Gob 1', 'Gob 2', 'Gob 3', 'Gob 4', 'Gob 5', 'Gob 6'];
const meta = lib.scenes[0].meta;
const byLabel = (l) => meta.tokens.find((t) => t.label === l);
for (const t of meta.tokens) t.hidden = !(HALL.includes(t.label) || t.label === 'Orc 1' || t.label === 'Slub');
byLabel('Ogre 2').initiativeEntryId = 'smoke-ogre-2';
const PC_AT = (process.env.PC_AT ?? '100,141').split(',').map(Number);
meta.tokens.push(
  { id: 'smoke-pc', label: 'P', color: '#3e8eb2', col: PC_AT[0], row: PC_AT[1], size: 1, characterId: pc.id, darkvision: 60 },
  { id: 'smoke-friend', label: 'F', color: '#c8a44e', col: PC_AT[0] + 2, row: PC_AT[1] - 1, size: 1, characterId: friend.id },
);
// Fog on: the hall and Orc 1's cell are revealed, Slub's is not
meta.fogEnabled = true;
meta.fogRevealed = [];
for (let c = 70; c <= 120; c++) for (let r = 120; r <= 165; r++) meta.fogRevealed.push(`${c},${r}`);
const orc = byLabel('Orc 1');
meta.fogRevealed.push(`${orc.col},${orc.row}`);
assert.ok(orc.asleep, 'Orc 1 should come asleep from the export');
await mkdir(OUT, { recursive: true });
const file = path.join(OUT, 'creatures-scene.json');
await writeFile(file, JSON.stringify(lib));

const state = {
  characters: seed.characters,
  selectedId: pc.id,
  initiative: [
    { id: 'smoke-ogre-2', name: 'Ogre 2', initiative: 12, type: 'npc', hp: 0, maxHp: 59 },
    { id: 'smoke-pc-init', name: pc.name, initiative: 15, type: 'pc', characterId: pc.id },
  ],
};

const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
let log = '';
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server did not start')), 15000);
  server.stdout.on('data', (d) => { log += d; if (log.includes('Live Session')) { clearTimeout(t); resolve(); } });
});
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const center = (t) => ({ x: t.col + t.size / 2, y: t.row + t.size / 2 });
const bearing = (a, b) => ((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI + 360) % 360;
const near = (a, b) => Math.abs(((a - b + 540) % 360) - 180) <= 1.5;
try {
  const dm = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  dm.on('pageerror', (e) => errors.push('DM: ' + e.message));
  await dm.addInitScript((s) => { if (!localStorage.getItem('smoke-seeded')) { localStorage.setItem('phandaLedger_state', s); localStorage.setItem('smoke-seeded', '1'); } }, JSON.stringify(state));
  await dm.goto(`http://127.0.0.1:${PORT}/`);
  await dm.waitForTimeout(800);
  await dm.getByText('Battle Map', { exact: true }).first().click();
  await dm.getByText('Scenes & Import').click();
  const chooser = dm.waitForEvent('filechooser');
  await dm.locator('[title^="Import scenes"]').click();
  await (await chooser).setFiles(file);
  const row = dm.locator('.bm-scene-row').first();
  await row.waitFor();
  await row.click();
  const confirm = dm.getByRole('button', { name: 'Load Scene', exact: true });
  for (let i = 0; i < 60 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) await dm.keyboard.press('Tab');
  await dm.keyboard.press('Enter');
  await dm.waitForTimeout(2500);

  const player = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  player.on('pageerror', (e) => errors.push('Player: ' + e.message));
  const modelsAsked = new Set();
  player.on('request', (r) => { const m = r.url().match(/\/battle-map-3d\/model\/([a-z0-9-]+)/); if (m) modelsAsked.add(m[1]); });
  await player.goto(`http://${lanIp()}:${PORT}/`);
  await player.waitForTimeout(1500);
  await player.locator('.pv-bottom-nav__item', { hasText: 'Map' }).click();

  // What a player can download
  const pkg = await player.evaluate(async () => (await fetch('/battle-map-3d')).json());
  assert.equal(pkg.creatures, undefined, 'terrain download must not carry creatures');
  const kinds = await player.evaluate(async () => (await fetch('/battle-map-3d/kinds')).json());
  assert.deepEqual(Object.keys(kinds).sort(), ['giant', 'goblin-guard', 'guh', 'ogre', 'orc'], 'kinds in view only');
  const status = async (key) => player.evaluate(async (k) => (await fetch(`/battle-map-3d/model/${k}`)).status, key);
  assert.equal(await status('otyugh'), 404, 'hidden otyugh model must not be served');
  assert.equal(await status('slub'), 404, 'fogged Slub model must not be served');
  assert.equal(await status('guh'), 200);
  assert.equal(await status('orc-sleep'), 200);
  modelsAsked.clear(); // only count what the eye view asks for from here on

  await player.getByRole('button', { name: 'See from my token' }).click();
  const view = player.locator('.eye-view');
  await player.locator('.eye-view__live').waitFor({ timeout: 30000 });
  const facings = async () => Object.fromEntries(((await view.getAttribute('data-facings')) ?? '').split(' ').filter(Boolean).map((s) => {
    const [id, deg, look] = s.split(':');
    return [id, { deg: Number(deg), look }];
  }));
  const expectFigures = HALL.length + 1; // the hall plus Orc 1; Slub is fogged
  for (let i = 0; i < 80 && Number(await view.getAttribute('data-figures')) < expectFigures; i++) await player.waitForTimeout(250);
  assert.equal(Number(await view.getAttribute('data-figures')), expectFigures, 'every visible creature shows as a figure');
  let f = await facings();
  const id = (l) => byLabel(l).id;
  assert.equal(f[id('Orc 1')].look, 'orc-sleep', 'sleeping orc uses its sleeping model');
  assert.equal(f[id('Ogre 2')].look, 'ogre/lying', 'ogre at 0 HP is laid down');
  assert.equal(f[id('Guh')].look, 'guh');
  for (const l of HALL) assert.ok(near(f[id(l)].deg, byLabel(l).facing), `${l} faces its placed direction out of combat`);
  assert.ok(![...modelsAsked].some((k) => k === 'otyugh' || k === 'slub'), 'no request for hidden or fogged models');
  await player.waitForTimeout(600);
  await player.screenshot({ path: path.join(OUT, 'creatures-calm.png') });

  // Turn toward Guh's side of the hall for a second look
  const box = await player.locator('.eye-view__canvas').boundingBox();
  await player.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await player.mouse.down();
  await player.mouse.move(box.x + box.width / 2 - 260, box.y + box.height / 2, { steps: 6 });
  await player.mouse.up();
  await player.waitForTimeout(300);
  await player.screenshot({ path: path.join(OUT, 'creatures-calm-west.png') });
  if (process.env.EXTRA_DRAG) {
    // Optional: turn further (px of drag, negative = right) for an extra look
    await player.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await player.mouse.down();
    await player.mouse.move(box.x + box.width / 2 + Number(process.env.EXTRA_DRAG), box.y + box.height / 2 + 40, { steps: 6 });
    await player.mouse.up();
    await player.waitForTimeout(300);
    await player.screenshot({ path: path.join(OUT, 'creatures-extra.png') });
  }

  // DM starts combat on the combat board
  await dm.locator('.cb-launch').click();
  await dm.waitForTimeout(400);
  await dm.keyboard.press('Space');
  // Wait until combat reaches the (background) player tab: Ogre 1 stops facing its placed way
  for (let i = 0; i < 20 && near((await facings())[id('Ogre 1')].deg, byLabel('Ogre 1').facing); i++) await player.waitForTimeout(400);
  f = await facings();
  const party = [center({ col: PC_AT[0], row: PC_AT[1], size: 1 }), center({ col: PC_AT[0] + 2, row: PC_AT[1] - 1, size: 1 })];
  const turned = [];
  for (const l of HALL) {
    const t = byLabel(l);
    if (l === 'Guh' || l === 'Ogre 2') continue;
    const c = center(t);
    const nearest = party.reduce((a, b) => (Math.hypot(b.x - c.x, b.y - c.y) < Math.hypot(a.x - c.x, a.y - c.y) ? b : a));
    if (near(f[id(l)].deg, bearing(c, nearest))) turned.push(l);
  }
  console.log('turned to the party in combat:', turned.length, 'of', HALL.length - 2, turned.join(', '));
  assert.ok(turned.length >= HALL.length - 6, 'most awake hall creatures turn to the party (a few may lack line of sight)');
  assert.ok(near(f[id('Guh')].deg, 90), 'Guh is pinned');
  assert.ok(near(f[id('Ogre 2')].deg, byLabel('Ogre 2').facing), 'downed ogre does not turn');
  await player.waitForTimeout(1500);
  await player.screenshot({ path: path.join(OUT, 'creatures-combat-west.png') });

  // End combat; DM points Ogre 3 south from the 3D figure menu
  await dm.getByTitle('End combat (keeps the roster)').click();
  for (let i = 0; i < 20 && !near((await facings())[id('Ogre 1')].deg, byLabel('Ogre 1').facing); i++) await player.waitForTimeout(400);
  await dm.locator('.bm-token', { hasText: 'Ogre 3' }).first().click({ force: true });
  await dm.getByRole('button', { name: '3D figure' }).click();
  await dm.locator('.bm-figure-menu').waitFor();
  await dm.screenshot({ path: path.join(OUT, 'creatures-dm-menu.png') });
  assert.equal(await dm.locator('.bm-figure-menu select').inputValue(), 'ogre');
  await dm.locator('.bm-figure-menu__dir', { hasText: /^S$/ }).click();
  // The player tab is in the background, so give the update a few seconds to land
  for (let i = 0; i < 20 && !near((await facings())[id('Ogre 3')].deg, 180); i++) await player.waitForTimeout(400);
  f = await facings();
  await dm.screenshot({ path: path.join(OUT, 'creatures-dm-after.png') });
  assert.ok(near(f[id('Ogre 3')].deg, 180), 'DM facing change reaches the player');
  assert.ok(near(f[id('Ogre 1')].deg, byLabel('Ogre 1').facing), 'after combat creatures return to their placed facing');

  // DM lifts Ogre 3 20 ft off the floor from the token toolbar; the player's view follows
  await dm.keyboard.press('Escape');
  await dm.locator('.bm-token', { hasText: 'Ogre 3' }).first().click({ force: true });
  await dm.getByLabel('Height above the floor (ft)').fill('20');
  const lifts = async () => (await view.getAttribute('data-lifts')) ?? '';
  for (let i = 0; i < 20 && !(await lifts()).includes(`${id('Ogre 3')}:20`); i++) await player.waitForTimeout(400);
  assert.ok((await lifts()).includes(`${id('Ogre 3')}:20`), 'height set by the DM reaches the player view');
  assert.equal(await dm.locator('.bm-token__elev').count(), 1, 'the map shows a height badge');

  await player.keyboard.press('Escape');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('models requested by the player:', [...modelsAsked].sort().join(', '));
  console.log('Creature eye view smoke test passed. Screenshots in', OUT);
} finally {
  await browser.close();
  server.kill();
}
