#!/usr/bin/env node
/**
 * New DM screen: shell and navigation (docs/dm-parity.md, "Shell and navigation").
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-shell.mjs
 *
 * Layout and theme switches (remembered), top bar scene / round / turn,
 * watcher count, party strip, sheet on demand, add / remove adventurers,
 * map state kept across the sheet, shortcut overlay, share links, and the
 * player view untouched. Screenshots: tmp/screenshots/dm-shell-*.
 */
import os from 'os';
import zlib from 'zlib';
import { runCheck, loadGruddHaug, shotBoth, seedState, token, centreOf, appState, assert, OUT } from './dm-lib.mjs';

function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  throw new Error('Need a non-loopback IPv4 address');
}

const state = await seedState();
state.characters[1].dead = true;
state.characters[2].inspiration = true;
state.characters[0].hp.current = 5; // under a quarter: red bar

await runCheck('dm-shell', async ({ page, browser, port }) => {
  const rows = page.locator('[data-dm="party-row"]');

  // ── The legacy layout is gone: the DM screen is the only layout, even for a
  //    browser that had chosen "legacy" before (this run seeds that leftover value) ──
  assert.equal(await page.evaluate(() => localStorage.getItem('phandaLedger_dmLayout')), 'legacy', 'leftover preference present');
  assert.equal(await page.locator('[data-dm="shell"]').count(), 1, 'DM screen shown regardless');
  assert.equal(await page.locator('.sidebar, .cb-launch, .bm-toolbar').count(), 0, 'no legacy sidebar, combat launcher or map toolbar');
  await page.locator('[data-dm="tools"]').click();
  assert.equal(await page.getByRole('menuitem', { name: /legacy/i }).count(), 0, 'no way back to the legacy layout');
  await page.keyboard.press('Escape');
  await page.reload(); await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-dm="shell"]').count(), 1, 'still the DM screen after reload');

  // ── Theme switch, remembered ──
  await page.getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Classic' }).click();
  assert.equal(await page.evaluate(() => document.body.dataset.dmTheme), 'classic');
  await page.reload(); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.body.dataset.dmTheme), 'classic', 'theme remembered after reload');
  assert.equal(await page.getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Classic' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Clean' }).click();

  // ── Party strip ──
  assert.equal(await rows.count(), state.characters.length, 'one row per character');
  for (const [i, ch] of state.characters.entries()) {
    const row = rows.nth(i);
    const text = await row.innerText();
    assert.ok(text.includes(ch.name), `row shows ${ch.name}`);
    assert.ok(text.includes([ch.class, ch.race].filter(Boolean).join(' · ')), `row shows class · race for ${ch.name}`);
    assert.match(await row.locator('[data-dm="ac"]').innerText(), /^AC \d+$/);
    if (!ch.dead) assert.ok(text.includes(`${ch.hp.current}/${ch.hp.max}`), `HP for ${ch.name}`);
  }
  assert.equal(await rows.nth(1).locator('[data-dm="dead"]').count(), 1, 'dead marker');
  assert.ok((await rows.nth(1).innerText()).includes('Dead'));
  assert.equal(await rows.nth(2).locator('[data-dm="inspired"]').count(), 1, 'inspired marker');
  assert.match(await rows.nth(0).locator('[data-dm="hp-bar"]').getAttribute('class'), /bg-danger/, 'low HP is red');
  assert.match(await rows.nth(3).locator('[data-dm="hp-bar"]').getAttribute('class'), /bg-ok|bg-warn/, 'healthier HP is not red');
  await shotBoth(page, 'shell-party');

  // ── Top bar: scene name, round, whose turn ──
  const lib = await loadGruddHaug(page);
  assert.ok((await page.locator('[data-dm="scene"]').innerText()).includes(lib.scenes[0].name), 'scene name in the top bar');
  await page.locator('[data-dm="combat-add"]').click();
  await page.locator('[data-dm="add-all-pcs"]').click();
  await page.keyboard.press('Escape');
  const st = await appState(page);
  // Give everyone a distinct initiative so the order is known
  for (const [i, e] of st.initiative.entries()) {
    const input = page.getByLabel(`Initiative for ${e.name}`);
    await input.fill(String(20 - i)); await input.press('Enter');
  }
  assert.equal(await page.locator('[data-dm="turn-name"]').innerText(), 'not started');
  await page.locator('[data-dm="next-turn"]').click();
  assert.equal(await page.locator('[data-dm="turn-name"]').innerText(), st.initiative[0].name, 'first in order has the turn');
  assert.equal(await page.locator('[data-dm="round"]').innerText(), 'Round 1');
  for (let i = 0; i < st.initiative.length; i++) await page.locator('[data-dm="next-turn"]').click();
  assert.equal(await page.locator('[data-dm="round"]').innerText(), 'Round 2', 'round advances after everyone');
  await page.locator('[data-dm="topbar"]').screenshot({ path: `${OUT}/dm-shell-topbar.png` });

  // ── Watcher count (a player connects from the LAN address) ──
  assert.match((await page.locator('[data-dm="watchers"]').textContent()).replace(/\s+/g, ' '), /0 players connected/);
  const player = await browser.newPage({ viewport: { width: 400, height: 800 } });
  await player.goto(`http://${lanIp()}:${port}/`);
  await player.waitForTimeout(1500);
  await page.waitForFunction(() => /1 player connected/.test(document.querySelector('[data-dm="watchers"]')?.textContent ?? ''), null, { timeout: 8000 });
  // ── Player view untouched: banner, no DM chrome ──
  await player.locator('.pv-connection--connected').waitFor({ timeout: 8000 });
  assert.equal((await player.locator('.pv-connection__label').textContent()).trim(), 'Live', 'player connection state shows Live');
  assert.equal(await player.locator('[data-dm="shell"]').count(), 0, 'no DM shell for players');
  assert.equal(await player.evaluate(() => document.body.classList.contains('dm-root')), false, 'no DM theme on the player page');
  assert.equal(await player.evaluate(() => document.body.classList.contains('player-mode')), true);
  await player.close();

  // ── Switching to a sheet and back keeps zoom, pan and selection ──
  await page.locator('[aria-label="Zoom in"]').click();
  await page.locator('[aria-label="Zoom in"]').click();
  const zoomBefore = await page.locator('[data-dm="zoom-value"]').innerText();
  await page.locator('[data-dm="combat-row"]').first().locator('button').first().click(); // selects that PC's token if placed
  const orc = token(page, 'Orc 1');
  await orc.scrollIntoViewIfNeeded().catch(() => {});
  const c = await centreOf(orc);
  await page.mouse.click(c.x, c.y);
  await page.locator('[data-dm="inspector-token"]').waitFor();
  const worldBefore = await page.locator('.bm-world').getAttribute('style');
  await rows.nth(0).locator('button').first().click();
  await page.locator('[data-dm="sheet"]').waitFor();
  assert.ok((await page.locator('[data-dm="sheet"]').innerText()).includes(state.characters[0].name), 'party row opens the full sheet');
  await page.keyboard.press('Escape');
  await page.locator('[data-dm="sheet"]').waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-dm="zoom-value"]').innerText(), zoomBefore, 'zoom kept');
  assert.equal(await page.locator('.bm-world').getAttribute('style'), worldBefore, 'pan kept');
  assert.equal(await page.locator('[data-dm="inspector-name"]').innerText(), 'Orc 1', 'selection kept');

  // ── Add a new adventurer ──
  const before = (await appState(page)).characters.length;
  await page.locator('[data-dm="add-adventurer"]').click();
  await page.locator('[data-dm="sheet"]').waitFor();
  assert.equal((await appState(page)).characters.length, before + 1, 'adventurer added');
  assert.equal(await rows.count(), before + 1);
  await page.keyboard.press('Escape');

  // ── Remove a character, with confirmation ──
  const last = rows.nth(before);
  await last.hover();
  await last.getByRole('button', { name: /^Remove/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await rows.count(), before + 1, 'cancel keeps them');
  await last.hover();
  await last.getByRole('button', { name: /^Remove/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await page.waitForTimeout(200);
  assert.equal(await rows.count(), before, 'confirmed remove deletes them');

  // ── Shortcut overlay lists every shortcut ──
  await page.locator('body').click({ position: { x: 5, y: 940 } }).catch(() => {});
  await page.keyboard.press('?');
  const dlg = page.locator('[data-dm="shortcuts"]');
  await dlg.waitFor();
  const keys = await dlg.innerText();
  for (const k of ['N / Space / →', '←', 'V', 'M', 'F', 'W', 'L', 'T', 'A', 'H', 'D', 'Delete', 'Esc', 'Shift', '?', 'Ctrl+K', 'Enter']) {
    assert.ok(keys.includes(k), `shortcut ${k} listed`);
  }
  await shotBoth(page, 'shell-shortcuts');
  await page.keyboard.press('Escape');

  // ── Incoming share link offers Add / Replace / Dismiss ──
  const shared = { version: 3, exportedAt: new Date().toISOString(), selectedId: null, characters: [{ ...state.characters[3], id: 'shared-1', name: 'Shared Hero', portrait: '' }] };
  const hash = zlib.deflateRawSync(Buffer.from(JSON.stringify(shared))).toString('base64url');
  for (const [button, expect] of [['Dismiss', before], ['Add to Party', before + 1], ['Replace Party', 1]]) {
    await page.goto("about:blank");
    await page.goto(`http://127.0.0.1:${port}/#share=${hash}`);
    await page.getByText('Party Shared With You').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add to Party' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Replace Party' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Dismiss' }).count(), 1);
    await page.getByRole('button', { name: button }).click();
    await page.waitForTimeout(300);
    assert.equal((await appState(page)).characters.length, expect, `${button} leaves ${expect} characters`);
  }
}, { state, layoutPref: 'legacy' });
