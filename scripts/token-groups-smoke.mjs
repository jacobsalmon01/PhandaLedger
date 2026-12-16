#!/usr/bin/env node
/**
 * Smoke test for group selection on the DM's battle map.
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/token-groups-smoke.mjs
 *
 * Grudd Haug has 15 orcs: Orcs 1-5 in one room, 6-15 in another. As the DM:
 *   - Shift+drag a box around the first room selects exactly Orcs 1-5
 *   - Shift+click takes one out and puts it back
 *   - "Add to combat board" adds those 5 and none of the other 10
 *   - dragging one moves all 5 together, the same number of cells
 *   - reveal/hide all, Esc clears
 * Screenshots go to tmp/screenshots/groups-*.png.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import assert from 'assert/strict';

const OUT = path.join(process.cwd(), 'tmp', 'screenshots');
const PORT = Number(process.env.PORT ?? 3191);
const seed = JSON.parse(await readFile('our_party_setup_seed.json', 'utf8'));
const lib = JSON.parse(await readFile(process.env.SCENE_LIBRARY, 'utf8'));
await mkdir(OUT, { recursive: true });
const file = path.join(OUT, 'groups-scene.json');
await writeFile(file, JSON.stringify(lib));
const ROOM = ['Orc 1', 'Orc 2', 'Orc 3', 'Orc 4', 'Orc 5'];

const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
let log = '';
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server did not start')), 15000);
  server.stdout.on('data', (d) => { log += d; if (log.includes('Live Session')) { clearTimeout(t); resolve(); } });
});
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-proxy-server'] });
const errors = [];
try {
  const dm = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  dm.on('pageerror', (e) => errors.push(e.message));
  const state = { characters: seed.characters, selectedId: seed.characters[0].id, initiative: [] };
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
  await dm.waitForTimeout(1500);

  const tokenEl = (label) => dm.locator('.bm-token', { has: dm.locator('.bm-token__label', { hasText: new RegExp(`^${label}$`) }) });
  const centre = async (label) => { const b = await tokenEl(label).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; };
  const stored = () => dm.evaluate(() => JSON.parse(localStorage.getItem('phandaLedger_battleMap')).tokens);
  const vp = await dm.locator('.bm-viewport').boundingBox();
  const isEmptyMap = (x, y) => dm.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return !!el && !!el.closest('.bm-viewport') && !el.closest('.bm-token, button, .bm-toolbar'); }, [x, y]);

  // Pan so the first room sits in the middle of the view
  for (let tries = 0; tries < 4; tries++) {
    const c = await centre('Orc 3');
    const dx = vp.x + vp.width / 2 - c.x, dy = vp.y + vp.height / 2 - c.y;
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) break;
    let sx = 0, sy = 0, found = false;
    const baseX = vp.x + vp.width / 2 - Math.sign(dx) * Math.min(Math.abs(dx), vp.width / 2 - 60) / 2;
    const baseY = vp.y + vp.height / 2 - Math.sign(dy) * Math.min(Math.abs(dy), vp.height / 2 - 60) / 2;
    for (const [ox, oy] of [[0, 0], [30, 0], [0, 30], [-30, 0], [0, -30], [45, 45], [-45, -45], [60, -20], [-20, 60]]) {
      if (await isEmptyMap(baseX + ox, baseY + oy)) { sx = baseX + ox; sy = baseY + oy; found = true; break; }
    }
    assert.ok(found, 'found an empty spot to pan from');
    const stepX = Math.sign(dx) * Math.min(Math.abs(dx), vp.width - 120);
    const stepY = Math.sign(dy) * Math.min(Math.abs(dy), vp.height - 120);
    await dm.mouse.move(sx, sy); await dm.mouse.down();
    await dm.mouse.move(sx + stepX, sy + stepY, { steps: 10 }); await dm.mouse.up();
    await dm.waitForTimeout(200);
  }
  // Zoom in a step so tokens are easy to hit
  const zoomIn = dm.locator('[title^="Zoom in"]').first();
  if (await zoomIn.count()) { await zoomIn.click(); await zoomIn.click(); await dm.waitForTimeout(300); }

  // Shift+drag a box around the room
  const pts = await Promise.all(ROOM.map(centre));
  const pad = pts[0].w * 1.2;
  const x0 = Math.min(...pts.map((p) => p.x)) - pad, x1 = Math.max(...pts.map((p) => p.x)) + pad;
  const y0 = Math.min(...pts.map((p) => p.y)) - pad, y1 = Math.max(...pts.map((p) => p.y)) + pad;
  assert.ok(await isEmptyMap(x0, y0), 'box corner should be empty map');
  await dm.keyboard.down('Shift');
  await dm.mouse.move(x0, y0); await dm.mouse.down();
  await dm.mouse.move(x1, y1, { steps: 12 });
  await dm.screenshot({ path: path.join(OUT, 'groups-1-box.png') });
  await dm.mouse.up();
  await dm.keyboard.up('Shift');
  await dm.waitForTimeout(200);
  const grouped = async () => dm.$$eval('.bm-token--grouped .bm-token__label', (els) => els.map((e) => e.textContent).sort());
  assert.deepEqual(await grouped(), [...ROOM].sort(), 'box selects exactly Orcs 1-5');
  assert.equal((await dm.locator('[data-dm="inspector-group"] h2').textContent()).trim(), '5 tokens selected');
  await dm.screenshot({ path: path.join(OUT, 'groups-2-selected.png') });

  // Shift+click takes one out, and puts it back
  const o5 = await centre('Orc 5');
  await dm.keyboard.down('Shift');
  await dm.mouse.click(o5.x, o5.y);
  assert.deepEqual(await grouped(), ROOM.slice(0, 4).sort(), 'shift+click removes Orc 5');
  await dm.mouse.click(o5.x, o5.y);
  await dm.keyboard.up('Shift');
  assert.deepEqual(await grouped(), [...ROOM].sort(), 'shift+click adds it back');

  // Reveal all, then hide all again
  const before = await stored();
  assert.ok(ROOM.every((l) => before.find((t) => t.label === l).hidden), 'orcs start hidden');
  await dm.getByRole('button', { name: 'Reveal group' }).click();
  let now = await stored();
  assert.ok(ROOM.every((l) => !now.find((t) => t.label === l).hidden), 'revealed together');
  assert.ok(now.filter((t) => /^Orc \d+$/.test(t.label) && !ROOM.includes(t.label)).every((t) => t.hidden), 'other orcs stay hidden');
  await dm.getByRole('button', { name: 'Hide group' }).click();
  now = await stored();
  assert.ok(ROOM.every((l) => now.find((t) => t.label === l).hidden), 'hidden together');

  // Group drag: press Orc 1, move 3 cells right and 2 down
  const o1 = await centre('Orc 1');
  const cell = o1.w; // size-1 token = one cell on screen
  await dm.mouse.move(o1.x, o1.y); await dm.mouse.down();
  await dm.mouse.move(o1.x + 3 * cell + cell * 0.2, o1.y + 2 * cell - cell * 0.1, { steps: 10 });
  await dm.screenshot({ path: path.join(OUT, 'groups-3-dragging.png') });
  await dm.mouse.up();
  await dm.waitForTimeout(200);
  now = await stored();
  for (const l of ROOM) {
    const a = before.find((t) => t.label === l), b = now.find((t) => t.label === l);
    assert.deepEqual([b.col - a.col, b.row - a.row], [3, 2], `${l} moved with the group`);
  }
  for (const t of now.filter((t) => /^Orc \d+$/.test(t.label) && !ROOM.includes(t.label))) {
    const a = before.find((x) => x.id === t.id);
    assert.deepEqual([t.col, t.row], [a.col, a.row], `${t.label} did not move`);
  }
  assert.deepEqual(await grouped(), [...ROOM].sort(), 'still selected after the move');

  // Add the group to the combat board
  await dm.getByRole('button', { name: 'Add group to combat board' }).click();
  const name = dm.getByRole('textbox', { name: 'Name on the combat board' });
  assert.equal(await name.inputValue(), 'Orc', 'suggests the shared name');
  const menu = dm.locator('[data-dm="promote-form"]');
  await menu.locator('input[type=number]').nth(0).fill('11');
  await menu.locator('input[type=number]').nth(1).fill('15');
  await dm.screenshot({ path: path.join(OUT, 'groups-4-combat-menu.png') });
  await menu.getByRole('button', { name: 'Add 5 to combat' }).click();
  await dm.waitForTimeout(300);
  const init = await dm.evaluate(() => JSON.parse(localStorage.getItem('phandaLedger_state')).initiative);
  assert.equal(init.length, 5, 'exactly 5 combatants added');
  assert.ok(init.every((e) => e.type === 'npc' && e.initiative === 11 && e.hp === 15 && e.maxHp === 15), 'shared init and HP');
  assert.deepEqual(init.map((e) => e.name).sort(), ['Orc 1', 'Orc 2', 'Orc 3', 'Orc 4', 'Orc 5']);
  now = await stored();
  const linked = now.filter((t) => t.initiativeEntryId);
  assert.equal(linked.length, 5, 'only the 5 tokens are linked');
  const roomIds = ROOM.map((l) => before.find((t) => t.label === l).id).sort();
  assert.deepEqual(linked.map((t) => t.id).sort(), roomIds, 'the linked tokens are the room orcs');
  await dm.screenshot({ path: path.join(OUT, 'groups-5-added.png') });

  // Esc clears the group
  await dm.mouse.move(vp.x + 5, vp.y + vp.height - 5);
  await dm.keyboard.press('Escape');
  assert.equal(await dm.locator('.bm-token--grouped').count(), 0, 'Esc clears the group');
  assert.equal(await dm.locator('[data-dm="inspector-group"]').count(), 0);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('token groups smoke: OK');
} finally {
  await browser.close();
  server.kill();
}
