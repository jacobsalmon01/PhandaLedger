#!/usr/bin/env node
/**
 * Screenshots of the current UI, to prove a change left it untouched.
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json OUT=tmp/visual/before node scripts/visual-baseline.mjs
 *   ... make the change, rebuild ...
 *   SCENE_LIBRARY=... OUT=tmp/visual/after node scripts/visual-baseline.mjs
 *   node scripts/visual-compare.mjs tmp/visual/before tmp/visual/after
 *
 * Captures the DM screen (sheet tabs, rests and dice, battle map, combat
 * board), the player view on a phone and a desktop, and the projector view.
 * Animations are frozen so runs compare pixel for pixel.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

const OUT = process.env.OUT ?? `tmp/visual/${process.argv[2] ?? 'run'}`;
const PORT = Number(process.env.PORT ?? 3195);
const seed = JSON.parse(await readFile('our_party_setup_seed.json', 'utf8'));
const lib = JSON.parse(await readFile(process.env.SCENE_LIBRARY, 'utf8'));
const m = lib.scenes[0].meta;
for (const t of m.tokens) if (/^(Orc [1-5]|Hruk)$/.test(t.label)) t.hidden = false;
seed.characters.forEach((c, i) => m.tokens.push({ id: 'pc' + i, label: c.name.slice(0, 2).toUpperCase(), color: ['#3e6ea8', '#b8902e', '#4a7a3a', '#7a4aa8', '#a84a3e'][i], col: 115 + i * 2, row: 162, size: 1, characterId: c.id }));
await mkdir(OUT, { recursive: true });
const sceneFile = path.join(OUT, 'scene.json');
await writeFile(sceneFile, JSON.stringify(lib));
const state = {
  characters: seed.characters, selectedId: seed.characters[0].id,
  initiative: [
    { id: 'i1', name: seed.characters[0].name, initiative: 15, type: 'pc', characterId: seed.characters[0].id },
    { id: 'i2', name: 'Orc 1', initiative: 11, type: 'npc', hp: 15, maxHp: 15 },
  ],
};
function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  throw new Error('Need a non-loopback IPv4 address');
}
const FREEZE = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';

const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
let log = '';
await new Promise((resolve) => server.stdout.on('data', (d) => { log += d; if (log.includes('Live Session')) resolve(); }));
const dmToken = (log.match(/dm=([0-9a-f]+)/) ?? [])[1];
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-proxy-server'] });
const shot = async (page, name) => {
  await page.addStyleTag({ content: FREEZE });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log('shot', name);
};
try {
  const dm = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // DM shots are of the DM screen (src/dm); its behaviour has its own checks in scripts/dm-*.mjs.
  // They exist to catch accidental changes; what must stay identical is the player and projector set.
  await dm.addInitScript((s) => { if (!localStorage.getItem('vb-seeded')) { localStorage.setItem('phandaLedger_state', s); localStorage.setItem('vb-seeded', '1'); } }, JSON.stringify(state));
  await dm.goto(`http://127.0.0.1:${PORT}/`);
  await dm.waitForTimeout(800);
  await dm.locator('[data-dm="party-row"]').first().click();
  await dm.locator('[data-dm="sheet"]').waitFor();
  await dm.getByRole('tab', { name: 'Stats', exact: true }).click();
  await shot(dm, 'dm-sheet-stats');
  for (const tab of ['Combat', 'Spells', 'Character', 'Inventory']) {
    await dm.getByRole('tab', { name: tab, exact: true }).click();
    await shot(dm, `dm-sheet-${tab.toLowerCase()}`);
  }
  await dm.getByRole('tab', { name: 'Stats', exact: true }).click();
  await dm.locator('[data-dm="back-to-map"]').click();
  for (const s of ['rests', 'dice']) { const b = dm.locator(`[data-dm="panel-${s}"]`); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); }
  await shot(dm, 'dm-sidebar-tools');
  await shot(dm, 'dm-combat-board');

  await dm.locator('[data-dm="scene"]').click();
  const chooser = dm.waitForEvent('filechooser');
  await dm.locator('[title^="Import scenes"]').click();
  await (await chooser).setFiles(sceneFile);
  const row = dm.locator('[data-dm="scene-row"]').first();
  await row.waitFor();
  await row.click();
  const confirm = dm.locator('[data-dm="load-scene"]');
  for (let i = 0; i < 60 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) await dm.keyboard.press('Tab');
  await dm.keyboard.press('Enter');
  await dm.waitForTimeout(2000);
  await shot(dm, 'dm-map');
  await dm.locator('.bm-token', { has: dm.locator('.bm-token__label', { hasText: /^DA$/ }) }).click({ force: true });
  await shot(dm, 'dm-map-token-selected');
  await dm.locator('[data-dm="add-token"]').click();
  await shot(dm, 'dm-map-place-menu');
  await dm.locator('[data-dm="add-token"]').click();

  for (const [name, vp] of [['player-phone', { width: 390, height: 844 }], ['player-desktop', { width: 1280, height: 800 }]]) {
    const p = await browser.newPage({ viewport: vp });
    await p.goto(`http://${lanIp()}:${PORT}/`);
    await p.waitForTimeout(1500);
    await shot(p, `${name}-sheet`);
    const mapTab = p.locator('.pv-bottom-nav__item', { hasText: 'Map' });
    if (await mapTab.count()) { await mapTab.click(); await p.waitForTimeout(1200); await shot(p, `${name}-map`); }
    await p.close();
  }
  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await proj.goto(`http://${lanIp()}:${PORT}/?projector=1${dmToken ? '' : ''}`);
  await proj.waitForTimeout(1500);
  await shot(proj, 'projector');
} finally {
  await browser.close();
  server.kill();
}
