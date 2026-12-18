#!/usr/bin/env node
/**
 * New DM screen: map tools, modes and direct manipulation (docs/dm-parity.md,
 * "Map: tools and modes" and "Map: direct manipulation").
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-map.mjs
 *
 * Upload a map, the mode switcher and its keys, the add-token and spell-area
 * menus, measure, fog, walls, lighting and light sources, scenes, battle-mode
 * movement, zoom (buttons, wheel, pinch), the projector view, grid settings,
 * token/template/light dragging, Delete, and clear map.
 * Screenshots: tmp/screenshots/dm-map-*.
 */
import path from 'path';
import { writeFile, readFile } from 'fs/promises';
import os from 'os';
import { runCheck, loadGruddHaug, shotBoth, appState, mapState, assert, OUT } from './dm-lib.mjs';

function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  throw new Error('Need a non-loopback IPv4 address');
}

await runCheck('dm-map', async ({ page, browser, port }) => {
  const ms = () => mapState(page);
  const vp = async () => page.locator('.bm-viewport').boundingBox();
  const modeName = () => page.locator('[data-dm="mode-name"]').innerText();
  const pressed = (m) => page.locator(`[data-dm-mode="${m}"]`).getAttribute('aria-pressed');
  async function drag(from, to, { shift = false, steps = 8 } = {}) {
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(150);
  }
  const centre = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; };

  // ── Upload a map image (modes are disabled until there is one) ──
  assert.equal(await page.locator('[data-dm-mode="fog"]').isDisabled(), true, 'modes wait for a map');
  await page.locator('[data-dm="map-empty"]').waitFor();
  await shotBoth(page, 'map-empty');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1400; c.height = 1050;
    const g = c.getContext('2d'); g.fillStyle = '#5b6b4a'; g.fillRect(0, 0, 1400, 1050);
    g.fillStyle = '#3a3226'; for (let i = 0; i < 20; i++) g.fillRect(i * 70, 0, 35, 1050);
    return c.toDataURL('image/png').split(',')[1];
  });
  const pngFile = path.join(OUT, 'dm-map-upload.png');
  await writeFile(pngFile, Buffer.from(png, 'base64'));
  await page.locator('[data-dm="map-menu"]').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Upload map image…' }).click();
  await (await chooser).setFiles(pngFile);
  await page.locator('.bm-viewport').waitFor();
  // the image itself lives in IndexedDB, so check the map shows it and the modes wake up
  const mapImg = page.locator('.bm-viewport img').first();
  await mapImg.waitFor();
  assert.match(await mapImg.getAttribute('src'), /^(data:image\/|blob:)/, 'map image shown');
  assert.equal(await page.locator('[data-dm-mode="fog"]').isDisabled(), false, 'modes enabled');

  // ── Mode switcher: labels, keys, the line under the map ──
  for (const [mode, key, label] of [['measure', 'm', 'Measure'], ['fog', 'f', 'Fog'], ['walls', 'w', 'Walls'], ['light', 'l', 'Light'], ['select', 'v', 'Select']]) {
    await page.keyboard.press(key);
    assert.equal(await pressed(mode), 'true', `${key} picks ${mode}`);
    assert.equal(await modeName(), `${label} mode`, `line under the map names ${label}`);
    assert.match(await page.locator(`[data-dm-mode="${mode}"]`).innerText(), new RegExp(`${label}\\s*${key.toUpperCase()}`), 'button shows label and key');
  }
  await page.locator('[data-dm-mode="walls"]').click();
  assert.equal(await modeName(), 'Walls mode', 'buttons pick modes too');
  await page.locator('[data-dm-mode="walls"]').click();
  assert.equal(await modeName(), 'Select mode', 'clicking the current mode returns to Select');
  await shotBoth(page, 'map-uploaded');

  // ── Zoom: buttons, fit, wheel (map arrived after mount), pinch ──
  const zoomVal = async () => parseInt(await page.locator('[data-dm="zoom-value"]').innerText(), 10);
  const z0 = await zoomVal();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  assert.ok(await zoomVal() > z0, 'zoom in');
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  assert.ok(await zoomVal() < z0, 'zoom out');
  await page.getByRole('button', { name: /Fit/ }).click();
  assert.equal(await zoomVal(), z0, 'fit returns to the fitted zoom');
  const box = await vp();
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(200);
  assert.ok(await zoomVal() > z0, 'wheel zooms in');
  await page.getByRole('button', { name: /Fit/ }).click();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await touch('touchStart', [[mid.x - 40, mid.y], [mid.x + 40, mid.y]]);
  for (let d = 50; d <= 200; d += 15) await touch('touchMove', [[mid.x - d, mid.y], [mid.x + d, mid.y]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(200);
  assert.ok(await zoomVal() > z0, 'pinch zooms in');
  await page.getByRole('button', { name: /Fit/ }).click();

  // ── Grid settings, from the Map menu ──
  await page.locator('[data-dm="map-menu"]').click();
  await page.getByRole('menuitem', { name: 'Grid settings…' }).click();
  const grid = page.locator('[data-dm="grid-panel"]');
  await grid.waitFor();
  await grid.getByLabel('Show grid').uncheck();
  assert.equal((await ms()).gridVisible, false, 'grid hidden');
  await grid.getByLabel('Show grid').check();
  const cell0 = (await ms()).gridCellSize;
  await grid.locator('input[type=range]').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal((await ms()).gridCellSize, cell0 + 1, 'cell size');
  await page.keyboard.press('ArrowLeft');
  await grid.getByRole('button', { name: 'Increase offset X' }).click();
  await grid.getByRole('button', { name: 'Increase offset Y' }).click();
  let m = await ms();
  assert.deepEqual([m.gridOffsetX, m.gridOffsetY], [1, 1], 'offsets');
  await grid.getByRole('button', { name: 'Decrease offset X' }).click();
  await grid.getByRole('button', { name: 'Decrease offset Y' }).click();
  await grid.locator('input[type=color]').fill('#ff0000');
  assert.equal((await ms()).gridColor, '#ff0000', 'grid colour');
  await shotBoth(page, 'map-grid');
  await page.keyboard.press('Escape');
  await grid.waitFor({ state: 'detached' });
  await page.mouse.click(box.x + 5, box.y + 5);

  // ── Scenes: import (3D), list, load with confirm ──
  const lib = await loadGruddHaug(page);
  assert.equal(await page.locator('[data-dm="scene"]').innerText().then((t) => /Grudd Haug/.test(t)), true, 'top bar names the scene');
  await page.locator('[data-dm="combat-add"]').click();
  const addPanel = page.locator('[data-dm="combat-add-panel"]');
  await addPanel.getByLabel('Enemy name').fill('Ghoul');
  await addPanel.getByLabel('Initiative').fill('8');
  await addPanel.getByLabel('Count').fill('1');
  await addPanel.getByLabel('Max HP').fill('22');
  await addPanel.getByRole('button', { name: 'Add enemies' }).click();
  await page.keyboard.press('Escape');
  await page.locator('[data-dm="scene"]').click();
  const sceneMenu = page.locator('[data-dm="scene-menu"]');
  await sceneMenu.waitFor();
  const firstRow = sceneMenu.locator('[data-dm="scene-row"]').first();
  assert.match(await firstRow.locator('[data-dm="scene-meta"]').innerText(), /^\d+ tokens · 3D · \w{3} \d+, /, 'row shows tokens, 3D, date');
  // Save as
  await sceneMenu.getByPlaceholder('Scene name…').fill('Check scene');
  await sceneMenu.getByRole('button', { name: 'Save scene' }).click();
  const myRow = sceneMenu.locator('[data-dm="scene-row"]', { hasText: 'Check scene' });
  await myRow.waitFor();
  assert.match(await myRow.locator('[data-dm="scene-meta"]').innerText(), /^\d+ tokens · 1 foe · 3D · /, 'saved row counts its foe');
  assert.match(await page.locator('[data-dm="scene"]').innerText(), /Check scene/, 'saving names the scene');
  // Rename
  await myRow.getByTitle('Rename').click();
  await sceneMenu.locator('[data-dm="scene-row"][data-renaming] input').fill('Renamed scene');
  await sceneMenu.getByTitle('Save name').click();
  const renamed = sceneMenu.locator('[data-dm="scene-row"]', { hasText: 'Renamed scene' });
  await renamed.waitFor();
  for (const w of [1500, 1440, 1280]) {
    await page.setViewportSize({ width: w, height: 950 });
    await page.waitForTimeout(100);
    assert.ok((await page.locator('[data-dm="topbar"]').boundingBox()).height < 60, `top bar stays one row at ${w}px with a long scene name`);
    assert.ok(await page.locator('[data-dm="topbar"]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `nothing in the top bar is cut off at ${w}px`);
    if (w >= 1440) assert.ok((await page.locator('[data-dm="map-toolbar"]').boundingBox()).height < 56, `map toolbar stays one row at ${w}px`);
  }
  await page.setViewportSize({ width: 1500, height: 950 });
  // Overwrite (asks first)
  await renamed.getByTitle('Overwrite with current map state').click();
  await renamed.getByRole('button', { name: 'Overwrite?' }).click();
  await renamed.locator('[data-dm="scene-flash"]').waitFor();
  // Export the library
  const dl = page.waitForEvent('download');
  await sceneMenu.getByRole('button', { name: 'Export' }).click();
  const file = await (await dl).path();
  const exported = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(exported.scenes.length >= 2, 'library export has every scene');
  assert.ok(exported.scenes.some((s) => s.name === 'Renamed scene'), 'with the saved one');
  // Delete (asks first)
  await page.waitForTimeout(1600);
  await renamed.getByTitle('Delete scene').click();
  await renamed.getByRole('button', { name: 'Delete?' }).click();
  await renamed.waitFor({ state: 'detached' });
  // Load asks first; Cancel keeps the map
  await firstRow.click();
  const modal = page.locator('[data-dm="load-scene-confirm"]');
  await modal.waitFor();
  assert.match(await modal.innerText(), /Load “[^”]+”\?/, 'names the scene it will load');
  await shotBoth(page, 'map-load-confirm');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await modal.count(), 0, 'cancel closes the confirm');
  await shotBoth(page, 'map-scene-menu');
  await page.locator('[data-dm="scene"]').click();
  await sceneMenu.waitFor({ state: 'detached' });
  void lib;

  // ── Add token menu: party (linked), enemy from the roster (size, hidden), custom ──
  await page.keyboard.press('t');
  const addMenu = page.locator('[data-dm="add-token-menu"]');
  await addMenu.waitFor();
  const st0 = await appState(page);
  const pc = st0.characters[1];
  const partyItem = addMenu.locator('[data-dm="add-party"] button', { hasText: pc.name });
  await partyItem.click();
  let toks = (await ms()).tokens;
  const pcTok = toks.find((t) => t.characterId === pc.id);
  assert.ok(pcTok, 'party token linked to the character');
  // Direct manipulation: dragging a token moves it and snaps to cells
  await page.getByRole('button', { name: /Fit/ }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const tokEl = (id) => page.locator(`.bm-token[data-token-id="${id}"]`);
  let c = await centre(tokEl(pcTok.id));
  const cellPx = c.w;
  await drag(c, { x: c.x - cellPx * 3.2, y: c.y + cellPx * 0.9 });
  let moved = (await ms()).tokens.find((t) => t.id === pcTok.id);
  assert.deepEqual([moved.col - pcTok.col, moved.row - pcTok.row], [-3, 1], 'drag moves and snaps to cells');
  pcTok.col = moved.col; pcTok.row = moved.row;
  await page.keyboard.press('t'); // placing a party member closes the menu
  await addMenu.waitFor();
  assert.equal(await partyItem.isDisabled(), true, 'placed party members are marked');
  const ghoul = st0.initiative.find((e) => e.name === 'Ghoul');
  const ghoulRow = addMenu.locator('[data-dm="add-enemy"][data-name="Ghoul"]');
  await ghoulRow.getByTitle('Spawn options — size and visibility').click();
  await ghoulRow.getByRole('button', { name: 'Large' }).click();
  await ghoulRow.getByLabel('Hidden from players').check();
  await shotBoth(page, 'map-add-token');
  await ghoulRow.getByRole('button', { name: 'Place', exact: true }).click();
  toks = (await ms()).tokens;
  const gTok = toks.find((t) => t.initiativeEntryId === ghoul.id);
  assert.ok(gTok && gTok.size === 2 && gTok.hidden, 'enemy placed large and hidden, linked to its entry');
  const custom = addMenu.locator('[data-dm="add-custom"]');
  await custom.getByRole('button', { name: 'Increase count' }).click();
  await custom.getByRole('button', { name: 'Increase count' }).click();
  await custom.getByPlaceholder('Prefix (e.g. O)').fill('K');
  await custom.locator('button[data-color]').nth(2).click();
  const swatch = await custom.locator('button[data-color]').nth(2).evaluate((el) => getComputedStyle(el).backgroundColor);
  await custom.getByRole('button', { name: 'Tiny' }).click();
  await addMenu.getByLabel('Hidden from players').check();
  await addMenu.getByRole('button', { name: 'Place 3 tokens' }).click();
  toks = (await ms()).tokens;
  const ks = toks.filter((t) => /^K[123]$/.test(t.label));
  assert.equal(ks.length, 3, 'three numbered custom tokens');
  assert.ok(ks.every((t) => t.size === 0.5 && t.hidden), 'tiny and hidden');
  const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
  assert.equal(rgb(ks[0].color), swatch, 'chosen colour');
  if (await addMenu.count()) await page.locator('[data-dm="add-token"]').click();
  assert.equal(await addMenu.count(), 0, 'menu closed');

  // ── Spell area menu: shape, size, colour, place ──
  // Switching menus from the keyboard: A while Add token is open swaps to Spell area and it stays open
  await page.keyboard.press('t');
  await addMenu.waitFor();
  await page.keyboard.press('a');
  const aoe = page.locator('[data-dm="aoe-menu"]');
  await aoe.waitFor();
  await page.waitForTimeout(300);
  assert.equal(await aoe.count(), 1, 'A from the Add token menu opens Spell area, which stays open');
  assert.equal(await addMenu.count(), 0, 'Add token menu closed by the switch');
  await page.keyboard.press('a');
  await aoe.waitFor();
  await aoe.getByTitle('Cone').click();
  await aoe.getByLabel('Size (ft)').fill('30');
  await aoe.getByLabel('Size (ft)').press('Enter');
  await aoe.locator('button[data-color]').nth(1).click();
  await shotBoth(page, 'map-spell-area');
  await aoe.getByRole('button', { name: 'Place spell area' }).click();
  assert.equal(await aoe.count(), 0, 'placing closes the menu');
  let tpl = (await ms()).templates.at(-1);
  assert.deepEqual([tpl.type, tpl.size], ['cone', 30], 'template placed with shape and size');

  // ── Direct manipulation: token drag snaps; tiny tokens snap to half cells ──
  const k1 = ks.find((t) => t.label === 'K3'); // K1 and K2 sit under the large ghoul
  c = await centre(tokEl(k1.id));
  await drag(c, { x: c.x + cellPx * 1.6, y: c.y + cellPx * 0.4 });
  moved = (await ms()).tokens.find((t) => t.id === k1.id);
  assert.ok(Number.isInteger(moved.col * 2) && Number.isInteger(moved.row * 2), 'tiny token snaps to half cells');
  assert.ok(Math.abs(moved.col - k1.col - 1.5) < 0.01 && Math.abs(moved.row - k1.row - 0.5) < 0.01, `tiny moved 1.5, 0.5 (got ${moved.col - k1.col}, ${moved.row - k1.row})`);

  // ── Drag and rotate a template; drag a light source ──
  const tplEl = page.locator('.bm-template').last();
  const tb = await tplEl.boundingBox();
  // a point where the template itself is on top (tokens sit over its origin)
  const grab = await page.evaluate((b) => {
    for (let fy = 0.2; fy <= 0.8; fy += 0.1) for (let fx = 0.2; fx <= 0.8; fx += 0.1) {
      const x = b.x + b.width * fx, y = b.y + b.height * fy;
      if (document.elementFromPoint(x, y)?.closest('.bm-template')) return { x, y };
    }
    return null;
  }, tb);
  assert.ok(grab, 'template reachable');
  await page.mouse.click(grab.x, grab.y);
  tpl = (await ms()).templates.at(-1);
  await drag(grab, { x: grab.x + cellPx * 3, y: grab.y });
  let tpl2 = (await ms()).templates.at(-1);
  assert.ok(tpl2.col !== tpl.col, 'template dragged');
  const handle = page.locator('.bm-template--selected .bm-template__handle');
  let h = await centre(handle);
  // scene light icons may sit on the handle: nudge the template until it is clear
  const onTop = (p) => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.bm-template__handle'), [p.x, p.y]);
  for (let i = 0; i < 6 && !(await onTop(h)); i++) {
    const g = await page.evaluate((b) => { for (let fy = 0.2; fy <= 0.8; fy += 0.1) for (let fx = 0.2; fx <= 0.8; fx += 0.1) { const x = b.x + b.width * fx, y = b.y + b.height * fy; if (document.elementFromPoint(x, y)?.closest('.bm-template')) return { x, y }; } return null; }, await tplEl.boundingBox());
    await drag(g, { x: g.x - cellPx * 2, y: g.y - cellPx * 2 });
    h = await centre(handle);
  }
  tpl2 = (await ms()).templates.at(-1);
  await drag(h, { x: h.x - cellPx * 2, y: h.y + cellPx * 3 });
  assert.notEqual((await ms()).templates.at(-1).rotation, tpl2.rotation, 'template rotated by its handle');
  // Delete removes the selected template
  await page.keyboard.press('Delete');
  assert.equal((await ms()).templates.length, 0, 'Delete removes the template');

  // ── Measure: drag to measure ──
  await page.keyboard.press('m');
  const box2 = await vp();
  const a = { x: box2.x + box2.width * 0.3, y: box2.y + box2.height * 0.4 };
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(a.x + cellPx * 6, a.y, { steps: 6 });
  const inked = await page.evaluate(() => {
    const cv = document.querySelector('.bm-measure-canvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return n;
  });
  await page.screenshot({ path: path.join(OUT, 'dm-map-measure.png') });
  await page.mouse.up();
  assert.ok(inked > 50, 'measure line drawn while dragging');
  assert.equal((await ms()).tokens.find((t) => t.id === pcTok.id).col, pcTok.col, 'measuring moves nothing');

  // ── Fog: enable, brush, drag reveal, Shift covers, reveal/cover all ──
  await page.keyboard.press('f');
  const fogOpts = page.locator('[data-dm="fog-options"]');
  await fogOpts.getByLabel('Fog on').check();
  assert.equal((await ms()).fogEnabled, true, 'fog on');
  await fogOpts.getByRole('button', { name: 'Cover all' }).click();
  assert.equal((await ms()).fogRevealed.length, 0, 'cover all');
  await fogOpts.getByLabel('Fog brush size (cells)').fill('2');
  await drag(a, { x: a.x + cellPx * 4, y: a.y });
  const revealed = (await ms()).fogRevealed.length;
  assert.ok(revealed > 4, 'drag reveals');
  await drag(a, { x: a.x + cellPx * 2, y: a.y }, { shift: true });
  assert.ok((await ms()).fogRevealed.length < revealed, 'Shift+drag covers');
  await shotBoth(page, 'map-fog');
  await fogOpts.getByRole('button', { name: 'Reveal all' }).click();
  assert.ok((await ms()).fogRevealed.length > revealed * 5, 'reveal all');
  await fogOpts.getByLabel('Fog on').uncheck();

  // ── Walls: freehand, straight lines (Enter / double-click), Shift+click erases ──
  await page.keyboard.press('w');
  const walls = async () => (await ms()).wallLines.length;
  const w0 = await walls();
  await page.getByRole('group', { name: 'Wall drawing' }).getByRole('button', { name: 'Freehand' }).click();
  const b = { x: box2.x + box2.width * 0.25, y: box2.y + box2.height * 0.7 };
  await drag(b, { x: b.x + cellPx * 3, y: b.y + cellPx }, { steps: 12 });
  assert.equal(await walls(), w0 + 1, 'freehand wall');
  await page.getByRole('group', { name: 'Wall drawing' }).getByRole('button', { name: 'Straight lines' }).click();
  const p0 = { x: b.x, y: b.y - cellPx * 3 };
  await page.mouse.click(p0.x, p0.y);
  await page.mouse.click(p0.x + cellPx * 3, p0.y);
  await page.mouse.click(p0.x + cellPx * 3, p0.y - cellPx * 2);
  await page.keyboard.press('Enter');
  assert.equal(await walls(), w0 + 2, 'Enter finishes a straight wall');
  const wl = (await ms()).wallLines.at(-1);
  assert.equal(wl.points.length, 3, 'three corners');
  const p1 = { x: b.x + cellPx * 5, y: b.y - cellPx * 3 };
  await page.mouse.click(p1.x, p1.y);
  await page.mouse.dblclick(p1.x + cellPx * 2, p1.y);
  assert.equal(await walls(), w0 + 3, 'double-click finishes');
  await shotBoth(page, 'map-walls');
  await page.keyboard.down('Shift');
  await page.mouse.click(p0.x + cellPx * 1.5, p0.y);
  await page.keyboard.up('Shift');
  assert.equal(await walls(), w0 + 2, 'Shift+click erases a wall');

  // ── Lighting: enable, default, brush, mask, size, outlines, flames, place ──
  await page.keyboard.press('l');
  const lo = page.locator('[data-dm="light-options"]');
  await lo.waitFor(); // Light mode shows its options row
  await lo.getByLabel('Lighting on').check();
  assert.equal((await ms()).lightingEnabled, true, 'lighting on');
  const lightsBtn = page.locator('[data-dm="light-panel-btn"]');
  const lp = page.locator('[data-dm="light-panel"]');
  await lightsBtn.click();
  await lp.waitFor();
  await lp.getByRole('group', { name: 'Map default light' }).getByRole('button', { name: 'Dim' }).click();
  assert.equal((await ms()).ambientLightDefault, 'dim', 'map default dim');
  await page.keyboard.press('Escape');
  await lp.waitFor({ state: 'detached' });
  assert.equal(await modeName(), 'Light mode', 'Esc closes the panel, not the mode');
  const brush = lo.getByRole('group', { name: 'Light brush' });
  await brush.getByRole('button', { name: 'Bright' }).click();
  await lo.getByLabel('Light brush size (cells)').fill('2');
  const cells0 = (await ms()).ambientLightCells.length;
  const lpt = { x: box2.x + box2.width * 0.6, y: box2.y + box2.height * 0.3 };
  await drag(lpt, { x: lpt.x + cellPx * 3, y: lpt.y });
  const cells1 = (await ms()).ambientLightCells;
  assert.ok(cells1.length > cells0 && cells1.some((x) => x.endsWith(':bright')), 'paint bright');
  await brush.getByRole('button', { name: 'Erase' }).click();
  await drag(lpt, { x: lpt.x + cellPx * 3, y: lpt.y });
  assert.ok((await ms()).ambientLightCells.length < cells1.length, 'erase resets cells');
  await brush.getByRole('button', { name: 'Wall mask' }).click();
  await drag(lpt, { x: lpt.x, y: lpt.y + cellPx * 3 });
  assert.ok((await ms()).lightMaskCells.length > 0, 'wall mask painted');
  await brush.getByRole('button', { name: 'Bright' }).click();
  assert.equal(await brush.getByRole('button', { name: 'Wall mask' }).getAttribute('aria-pressed'), 'false', 'back to painting light');
  await lightsBtn.click();
  await lp.waitFor();
  await lp.getByLabel('DM view').setChecked(true);
  await lp.getByLabel('Players & projector').setChecked(true);
  await lp.getByLabel('Animated flames').setChecked(true);
  m = await ms();
  assert.deepEqual([m.lightBordersDm, m.lightBordersPlayer, m.lightFlicker], [true, true, true], 'outlines and flames');
  const lights0 = m.lightSources.length;
  await lp.locator('[data-dm="light-preset"]', { hasText: 'Lantern' }).click();
  await lp.getByLabel('Attach to token').selectOption(pcTok.id);
  await lp.getByRole('button', { name: 'Place light' }).click();
  m = await ms();
  assert.equal(m.lightSources.length, lights0 + 1, 'light placed');
  assert.equal(m.lightSources.at(-1).attachedTokenId, pcTok.id, 'attached to the token');
  await lp.locator('[data-dm="light-preset"]', { hasText: 'Torch' }).click();
  await lp.getByLabel('Attach to token').selectOption('');
  await lp.getByRole('button', { name: 'Place light' }).click();
  await shotBoth(page, 'map-lighting');
  await lightsBtn.click();
  await lp.waitFor({ state: 'detached' });
  // Drag the loose torch, then Delete it
  const torch = (await ms()).lightSources.at(-1);
  const tEl = page.locator('.bm-light-source').last();
  const tc = await centre(tEl);
  await drag(tc, { x: tc.x + cellPx * 2, y: tc.y + cellPx });
  const torch2 = (await ms()).lightSources.find((l) => l.id === torch.id);
  assert.ok(torch2.col !== torch.col || torch2.row !== torch.row, 'light source dragged');
  await page.locator('[data-dm="inspector-light"]').waitFor();
  await page.keyboard.press('Delete');
  assert.ok(!(await ms()).lightSources.some((l) => l.id === torch.id), 'Delete removes the light');

  // ── Movement: free, then limited to speed with ghost, confirm / Esc ──
  await page.keyboard.press('v');
  await page.locator('[data-dm="combat-add"]').click();
  await page.locator('[data-dm="add-all-pcs"]').click();
  await page.keyboard.press('Escape');
  await page.locator('[data-dm="next-turn"]').click();
  await page.locator('[data-dm="battle-mode"]').check();
  const start = (await ms()).tokens.find((t) => t.id === pcTok.id);
  // grab the token off-centre: its lantern sits on the middle
  const grabPc = async () => { const q = await centre(tokEl(pcTok.id)); return { x: q.x - q.w * 0.3, y: q.y - q.w * 0.3 }; };
  c = await grabPc();
  await drag(c, { x: c.x + cellPx * 2, y: c.y });
  // the pending move is transient (never saved), so read the ghost and its readout
  const ghost = page.locator('.bm-token--ghost');
  await page.locator('[data-dm="move-hud"]').waitFor();
  assert.equal(await ghost.count(), 1, 'ghost move pending');
  assert.equal(await ghost.innerText(), pcTok.label, 'ghost of the dragged token');
  assert.match(await page.locator('[data-dm="move-used"]').innerText(), /^10$/, 'two squares = 10 ft');
  await page.screenshot({ path: path.join(OUT, 'dm-map-ghost.png') });
  await shotBoth(page, 'map-move');
  assert.equal(await ghost.count(), 1, 'switching the look keeps the move pending');
  await page.keyboard.press('Escape');
  assert.equal(await ghost.count(), 0, 'Esc cancels');
  let now = (await ms()).tokens.find((t) => t.id === pcTok.id);
  assert.deepEqual([now.col, now.row], [start.col, start.row], 'token stays');
  c = await grabPc();
  await drag(c, { x: c.x + cellPx * 20, y: c.y });
  const used = Number(await page.locator('[data-dm="move-used"]').innerText());
  const total = parseInt(await page.locator('[data-dm="move-total"]').innerText(), 10);
  assert.equal(total, pc.speed || 30, 'speed from the sheet');
  assert.ok(used <= total && used > 0, `limited to speed (${used}/${total})`);
  await page.locator('[data-dm="move-confirm"]').dispatchEvent('pointerdown');
  await page.waitForTimeout(150);
  now = (await ms()).tokens.find((t) => t.id === pcTok.id);
  assert.ok(now.col - start.col > 0 && now.col - start.col <= total / 5, 'confirm moves, within speed');
  assert.equal(await ghost.count(), 0, 'ghost gone');
  await page.locator('[data-dm="battle-mode"]').uncheck();

  // ── Tokens show HP bar, condition pips, height badge, dead, light level; hidden dashed ──
  const pcId = pc.id;
  await page.evaluate((id) => {
    const s = JSON.parse(localStorage.getItem('phandaLedger_state'));
    void s; void id;
  }, pcId);
  await tokEl(pcTok.id).click({ force: true });
  await page.locator('[data-dm="inspector-elevation"]').fill('10');
  await page.locator('[data-dm="inspector-cond-add"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Poisoned"] [data-dm="cond-toggle"]').click();
  await page.locator('[data-dm="cond-done"]').click();
  await tokEl(gTok.id).click({ force: true });
  await page.locator('[data-dm="inspector-amount"]').fill('99');
  await page.locator('[data-dm="inspector-token"]').getByRole('button', { name: 'Damage' }).click();
  await page.keyboard.press('Escape');
  assert.equal(await tokEl(pcTok.id).locator('.bm-token__hp').count(), 1, 'party HP bar');
  assert.ok(await tokEl(pcTok.id).locator('.bm-token__cond').count() >= 1, 'condition pip');
  assert.equal(await tokEl(pcTok.id).locator('.bm-token__elev').count(), 1, 'height badge');
  assert.match(await tokEl(gTok.id).getAttribute('class'), /bm-token--dead/, 'dead state');
  assert.match(await tokEl(gTok.id).getAttribute('class'), /bm-token--hidden/, 'hidden marked');
  assert.doesNotMatch(await tokEl(pcTok.id).getAttribute('class'), /bm-token--light-/, 'lantern bearer is lit');
  assert.ok(await page.locator('.bm-token[class*="bm-token--light-"]').count() > 0, 'tokens in the dim map show their light level');
  await shotBoth(page, 'map-tokens');

  // ── Delete / Backspace removes the selected token ──
  const orc = (await ms()).tokens.find((t) => t.label === 'Orc 1');
  await tokEl(k1.id).click({ force: true });
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: /Fit/ }).click();
  await tokEl(orc.id).click({ force: true });
  await page.keyboard.press('Backspace');
  toks = (await ms()).tokens;
  assert.ok(!toks.some((t) => t.id === k1.id || t.id === orc.id), 'Delete and Backspace remove tokens');

  // ── Projector view adjust: the projector follows the DM's zoom ──
  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await proj.goto(`http://${lanIp()}:${port}/?projector=1`);
  await proj.locator('.bm-viewport').waitFor({ timeout: 15000 });
  await proj.waitForTimeout(1200);
  const projT = () => proj.evaluate(() => [...document.querySelectorAll('.bm-viewport *')].map((e) => e.style.transform).find((t) => t && t.includes('scale')) ?? '');
  const t0 = await projT();
  await page.locator('[data-dm="projector"]').click();
  assert.match(await page.locator('[data-dm="mode-line"]').innerText(), /Adjusting the projector view/, 'mode line says so');
  await page.locator('[data-dm="projector-indicator"]').waitFor();
  await shotBoth(page, 'map-projector');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  let t1 = t0;
  for (let i = 0; i < 20 && t1 === t0; i++) { await proj.waitForTimeout(250); t1 = await projT(); }
  assert.notEqual(t1, t0, 'projector view follows');
  await page.locator('[data-dm="projector"]').click();
  await proj.close();

  // ── Clear map: in the Map menu, away from everyday buttons, with a confirm ──
  assert.equal(await page.locator('[data-dm="map-toolbar"] > button', { hasText: /Clear/ }).count(), 0, 'no clear button on the toolbar');
  await page.locator('[data-dm="map-menu"]').click();
  await page.getByRole('menuitem', { name: 'Clear map…' }).click();
  const clear = page.locator('[data-dm="clear-confirm"]');
  await clear.waitFor();
  await shotBoth(page, 'map-clear');
  await clear.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await page.locator('.bm-viewport img').count() > 0, true, 'cancel keeps the map');
  await page.locator('[data-dm="map-menu"]').click();
  await page.getByRole('menuitem', { name: 'Clear map…' }).click();
  await clear.locator('[data-dm="clear-map"]').click();
  await page.waitForTimeout(300);
  m = await ms();
  assert.equal(await page.locator('.bm-viewport img').count(), 0, 'map cleared');
  assert.ok(!(m?.tokens?.length), 'tokens cleared');
});
