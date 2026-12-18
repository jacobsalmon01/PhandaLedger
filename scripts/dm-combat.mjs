#!/usr/bin/env node
/**
 * New DM screen: the combat board in the right panel (docs/dm-parity.md, "Combat board").
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-combat.mjs
 *
 * Turn order, keys, active row, inline initiative, live PC HP and NPC HP,
 * ±1/±5, conditions and timers, concentration, remove, add party,
 * reinforcements, clear dead, end combat, the projector's turn banner,
 * groups sharing a turn, and row <-> token selection.
 * Screenshots: tmp/screenshots/dm-combat-*.
 */
import os from 'os';
import { runCheck, loadGruddHaug, shotBoth, seedState, token, centreOf, appState, assert } from './dm-lib.mjs';

function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  throw new Error('Need a non-loopback IPv4 address');
}

const state = await seedState();
// Dain concentrating on Bless, so the board shows it
const dain = state.characters[0];
dain.spells = [...(dain.spells ?? []), { id: 'bless-x', name: 'Bless', level: 1, concentration: true, active: true, roundsRemaining: 10, prepared: true }];

await runCheck('dm-combat', async ({ page, browser, port }) => {
  const rows = page.locator('[data-dm="combat-row"]');
  const names = async () => rows.evaluateAll((els) => els.map((e) => e.dataset.name));
  const activeNames = async () => page.locator('[data-dm="combat-row"][data-active]').evaluateAll((els) => els.map((e) => e.dataset.name));
  const row = (name) => page.locator(`[data-dm="combat-row"][data-name="${name}"]`);
  const lib = await loadGruddHaug(page);

  // ── Add party: one PC, then all ──
  await page.locator('[data-dm="combat-add"]').click();
  const panel = page.locator('[data-dm="combat-add-panel"]');
  await panel.getByRole('button', { name: `Add ${state.characters[4].name} to combat` }).click();
  assert.deepEqual(await names(), [state.characters[4].name], 'one PC added');
  await panel.locator('[data-dm="add-all-pcs"]').click();
  assert.equal(await rows.count(), state.characters.length, 'all PCs added, none twice');

  // ── Reinforcements: auto-numbered, init, count, max HP ──
  await panel.getByLabel('Enemy name').fill('Goblin');
  await panel.getByLabel('Initiative').fill('12');
  await panel.getByLabel('Count').fill('3');
  await panel.getByLabel('Max HP').fill('7');
  await panel.getByRole('button', { name: 'Add enemies' }).click();
  await page.keyboard.press('Escape');
  let st = await appState(page);
  const gobs = st.initiative.filter((e) => e.type === 'npc');
  assert.deepEqual(gobs.map((e) => [e.name, e.initiative, e.hp, e.maxHp]), [['Goblin 1', 12, 7, 7], ['Goblin 2', 12, 7, 7], ['Goblin 3', 12, 7, 7]]);

  // ── Edit initiative inline ──
  const pcs = state.characters.map((c) => c.name);
  for (const [i, n] of pcs.entries()) {
    const input = page.getByLabel(`Initiative for ${n}`);
    await input.fill(String(i < 2 ? 20 - i : 10 - i)); await input.press('Enter');
  }
  st = await appState(page);
  assert.equal(st.initiative.find((e) => e.name === pcs[0]).initiative, 20, 'initiative saved');

  // ── Sorted by initiative; groups share a turn ──
  const order = [pcs[0], pcs[1], 'Goblin 1', 'Goblin 2', 'Goblin 3', pcs[2], pcs[3], pcs[4]];
  assert.deepEqual(await names(), order, 'sorted by initiative');
  assert.equal(await page.locator('[data-dm="combat-group"]').count(), 1, 'one group');
  assert.match(await page.locator('[data-dm="group-header"]').innerText(), /Goblin[\s\S]*group of 3, shared turn/);

  // ── Next / previous: buttons and keys, not while typing ──
  await page.locator('[data-dm="combat"]').getByRole('button', { name: 'Next turn' }).click();
  assert.deepEqual(await activeNames(), [pcs[0]], 'first turn highlighted');
  await page.keyboard.press('n');
  assert.deepEqual(await activeNames(), [pcs[1]], 'N');
  await page.keyboard.press('Space');
  assert.deepEqual(await activeNames(), ['Goblin 1', 'Goblin 2', 'Goblin 3'], 'Space: the whole group is up');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await activeNames(), [pcs[2]], '→: the group took one turn');
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await activeNames(), ['Goblin 1', 'Goblin 2', 'Goblin 3'], '←');
  await page.locator('[data-dm="combat"]').getByRole('button', { name: 'Previous turn' }).click();
  assert.deepEqual(await activeNames(), [pcs[1]], 'previous button');
  await page.getByLabel(`Initiative for ${pcs[3]}`).focus();
  await page.keyboard.press('n');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await activeNames(), [pcs[1]], 'keys ignored while typing');
  await page.getByLabel(`Initiative for ${pcs[3]}`).blur();

  // ── Round counter ──
  for (let i = 0; i < 5; i++) await page.keyboard.press('n'); // 6 turn units: wraps to the top
  assert.deepEqual(await activeNames(), [pcs[0]]);
  assert.equal(await page.locator('[data-dm="combat-round"]').innerText(), '2', 'round 2 after the wrap');

  // ── Click a row's turn button (or double-click it) to make it the active turn ──
  await row(pcs[3]).hover();
  await row(pcs[3]).locator('[data-dm="row-activate"]').click();
  assert.deepEqual(await activeNames(), [pcs[3]], '▶ makes it their turn');
  await row(pcs[2]).locator('button').first().dblclick();
  assert.deepEqual(await activeNames(), [pcs[2]], 'double-click makes it their turn');

  // ── Turn banner on the projector: PC names shown, enemies hidden ──
  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await proj.goto(`http://${lanIp()}:${port}/?projector=1`);
  await page.waitForTimeout(400);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight'); // re-broadcast once the projector is listening
  await proj.locator('.bm-turn-banner').waitFor({ timeout: 8000 });
  assert.equal(await proj.locator('.bm-turn-banner__now').innerText(), pcs[2], 'projector shows the PC whose turn it is');
  await page.keyboard.press('ArrowLeft');
  await proj.waitForFunction(() => document.querySelector('.bm-turn-banner__now')?.textContent === 'Enemy Turn', null, { timeout: 5000 });
  const bannerText = await proj.locator('.bm-turn-banner').innerText();
  assert.ok(!bannerText.includes('Goblin'), 'enemy names never reach the projector');
  await proj.close();

  // ── PC rows read live character HP; ±1 and Shift ±5 ──
  const pcHp = async () => (await appState(page)).characters.find((c) => c.name === pcs[0]).hp.current;
  const h0 = await pcHp();
  await row(pcs[0]).getByRole('button', { name: /HP down/ }).click();
  assert.equal(await pcHp(), h0 - 1, 'PC −1 changes the character');
  await row(pcs[0]).getByRole('button', { name: /HP down/ }).click({ modifiers: ['Shift'] });
  assert.equal(await pcHp(), h0 - 6, 'PC Shift −5');
  await row(pcs[0]).getByRole('button', { name: /HP up/ }).click({ modifiers: ['Shift'] });
  await row(pcs[0]).getByRole('button', { name: /HP up/ }).click();
  assert.equal(await pcHp(), h0, 'PC +5 and +1');
  assert.ok((await page.locator(`[data-dm="party-row"][data-name="${pcs[0]}"]`).innerText()).includes(`${h0}/`), 'party strip agrees');
  assert.equal(await row(pcs[0]).locator('[data-dm="row-hp"]').innerText(), `${h0}/${state.characters[0].hp.max}`);
  // NPC rows have their own HP
  const gobHp = async (n) => (await appState(page)).initiative.find((e) => e.name === n).hp;
  await row('Goblin 2').getByRole('button', { name: /HP down/ }).click({ modifiers: ['Shift'] });
  assert.equal(await gobHp('Goblin 2'), 2, 'NPC Shift −5');
  await row('Goblin 2').getByRole('button', { name: /HP up/ }).click();
  assert.equal(await gobHp('Goblin 2'), 3, 'NPC +1');
  assert.equal(await gobHp('Goblin 1'), 7, 'other NPCs untouched');

  // ── Concentration indicator ──
  assert.match(await row(pcs[0]).locator('[data-dm="row-conc"]').innerText(), /Bless/);

  // ── Conditions per row: add via picker, round timer ticks, remove ──
  await row('Goblin 1').hover();
  await row('Goblin 1').locator('[data-dm="row-cond-add"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Prone"]').locator('[data-dm="cond-toggle"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Prone"]').locator('[data-dm="cond-rounds"]').fill('2');
  await page.locator('[data-dm="cond-done"]').click();
  const conds = async () => (await appState(page)).initiative.find((e) => e.name === 'Goblin 1').conditions ?? [];
  assert.deepEqual((await conds()).map((c) => [c.name, c.rounds]), [['Prone', 2]]);
  await row('Goblin 1').locator('[data-dm="cond-chip"]').click();
  assert.equal((await conds())[0].rounds, 1, 'timer ticks down');
  await row('Goblin 1').locator('[data-dm="cond-chip"]').click();
  assert.equal((await conds()).length, 0, 'condition ends at 0');
  await row(pcs[1]).hover();
  await row(pcs[1]).locator('[data-dm="row-cond-add"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Blinded"]').locator('[data-dm="cond-toggle"]').click();
  await page.locator('[data-dm="cond-done"]').click();
  assert.deepEqual((await appState(page)).characters.find((c) => c.name === pcs[1]).conditions.map((c) => c.name), ['Blinded'], 'PC conditions live on the character');
  await row(pcs[1]).hover();
  await row(pcs[1]).locator('[data-dm="row-cond-add"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Blinded"]').locator('[data-dm="cond-toggle"]').click();
  await page.locator('[data-dm="cond-done"]').click();
  assert.equal((await appState(page)).characters.find((c) => c.name === pcs[1]).conditions.length, 0, 'removed via the picker');

  // ── Selecting a row selects its token, and the reverse ──
  // Promote one orc from the map so it has a combat row
  const orc = token(page, 'Orc 1');
  await page.mouse.click(...Object.values(await centreOf(orc)).slice(0, 2));
  await page.locator('[data-dm="inspector-promote"]').click();
  await page.locator('[data-dm="promote-form"]').getByRole('checkbox').uncheck().catch(() => {});
  await page.getByLabel('Name on the combat board').fill('Orc');
  await page.locator('[data-dm="promote-form"]').getByLabel('Initiative').fill('5');
  await page.locator('[data-dm="promote-form"]').getByLabel('Hit points').fill('15');
  await page.locator('[data-dm="promote-form"]').getByRole('button', { name: /Add to combat/ }).click();
  await page.keyboard.press('Escape'); // clear the map selection
  await page.mouse.click(5, 940);
  await row('Orc').locator('button').first().click();
  assert.equal(await page.locator('[data-dm="inspector-name"]').innerText(), 'Orc', 'row selects its token (inspector shows it)');
  assert.ok(await page.locator('.bm-token--selected').count() >= 1, 'token selected on the map');
  const oc = await centreOf(page.locator('.bm-token--selected').first());
  await page.keyboard.press('Escape');
  await row(pcs[0]).locator('button').first().click(); // select something else first
  assert.equal(await page.locator('[data-dm="combat-row"][data-name="Orc"][data-selected]').count(), 0);
  await page.mouse.click(oc.x, oc.y);
  await page.waitForFunction(() => !!document.querySelector('[data-dm="combat-row"][data-name="Orc"][data-selected]'), null, { timeout: 3000 });

  await shotBoth(page, 'combat');

  // ── Remove a combatant ──
  await row(pcs[4]).hover();
  await row(pcs[4]).locator('[data-dm="row-remove"]').click();
  assert.ok(!(await names()).includes(pcs[4]), 'removed');

  // ── Clear dead NPCs ──
  await row('Goblin 3').getByRole('button', { name: /HP down/ }).click({ modifiers: ['Shift'] });
  await row('Goblin 3').getByRole('button', { name: /HP down/ }).click({ modifiers: ['Shift'] });
  await page.locator('[data-dm="clear-dead"]').click();
  assert.ok(!(await names()).includes('Goblin 3'), 'dead NPC cleared');
  assert.ok((await names()).includes('Goblin 1'), 'living NPCs stay');

  // ── End combat keeps the roster ──
  const before = await rows.count();
  await page.getByRole('button', { name: 'End combat' }).click();
  assert.deepEqual(await activeNames(), [], 'no active turn');
  assert.equal(await page.locator('[data-dm="combat-round"]').innerText(), '1');
  assert.equal(await rows.count(), before, 'roster kept');
  assert.equal(lib.scenes.length > 0, true);
}, { state });
