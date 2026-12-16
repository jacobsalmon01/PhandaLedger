#!/usr/bin/env node
/**
 * New DM screen: DM tools, rests and dice (docs/dm-parity.md: party
 * import/export, share via link, print sheets, "Rests and dice").
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-tools.mjs
 *
 * Party export (with the battle map) and import, share links for the party
 * and one character, the print modal (Letter/A4, generate, preview,
 * download, open in tab), short rest with hit dice, long rest timing and
 * cooldown, free rolls with advantage/disadvantage and naturals, skill
 * checks, and the command palette.
 * Screenshots: tmp/screenshots/dm-tools-*.
 */
import { readFile } from 'fs/promises';
import zlib from 'zlib';
import { runCheck, loadGruddHaug, shotBoth, appState, assert } from './dm-lib.mjs';

await runCheck('dm-tools', async ({ page, port }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${port}` });
  await loadGruddHaug(page);
  const st0 = await appState(page);
  const tools = async (item) => {
    await page.locator('[data-dm="tools"]').click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  // Dice and rests use timed animations; read results once they settle
  const settle = (ms = 4000) => page.waitForTimeout(ms);
  // Feed the next crypto rolls (value % faces + 1)
  const nextRolls = (vals) => page.evaluate((v) => {
    if (!window.__origGRV) {
      window.__origGRV = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = (buf) => {
        if (window.__rolls?.length && buf instanceof Uint32Array && buf.length === 1) { buf[0] = window.__rolls.shift(); return buf; }
        return window.__origGRV(buf);
      };
    }
    window.__rolls = v;
  }, vals);

  // ── Party export (with the battle map) and import ──
  await tools('Import / export party…');
  const pd = page.locator('[data-dm="party-data"]');
  await pd.waitFor();
  const dl = page.waitForEvent('download');
  await pd.getByTitle('Export party to JSON').click();
  const exportedPath = await (await dl).path();
  const exported = JSON.parse(await readFile(exportedPath, 'utf8'));
  assert.equal(exported.characters.length, st0.characters.length, 'every character exported');
  assert.ok(exported.battleMap && exported.battleMap.tokens?.length > 0, 'battle map included');
  await shotBoth(page, 'tools-party-data');
  // Import: rename one, then load it back with Replace
  const edited = { ...exported, characters: exported.characters.map((c, i) => (i === 0 ? { ...c, name: 'Imported Hero' } : c)) };
  const chooser = page.waitForEvent('filechooser');
  await pd.getByTitle('Import party from JSON').click();
  await (await chooser).setFiles({ name: 'party.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)) });
  const imp = page.locator('.lr-modal', { hasText: 'Import Party' });
  await imp.waitFor();
  await imp.locator('.lr-modal__btn--confirm').click();
  await page.waitForTimeout(400);
  let st = await appState(page);
  assert.equal(st.characters[0].name, 'Imported Hero', 'import replaced the party');
  assert.equal(st.characters.length, st0.characters.length);
  await page.keyboard.press('Escape');

  // ── Share via link: whole party / one character, copied ──
  const decode = (url) => JSON.parse(zlib.inflateRawSync(Buffer.from(url.split('#share=')[1], 'base64url')).toString());
  await tools('Share via link…');
  const share = page.locator('[data-dm="share"]');
  await share.waitFor();
  await share.getByTitle('Copy a share link to clipboard').click();
  const sm = page.locator('.share-modal');
  await sm.waitFor();
  await sm.getByRole('button', { name: 'Copy Link' }).click();
  await sm.locator('.share-success__title').waitFor();
  let link = await page.evaluate(() => navigator.clipboard.readText());
  let data = decode(link);
  assert.equal(data.characters.length, st.characters.length, 'whole party in the link');
  assert.ok(data.characters.every((c) => !c.portrait), 'no portraits');
  await sm.getByRole('button', { name: 'Done' }).click();
  await share.getByTitle('Copy a share link to clipboard').click();
  await sm.locator('.share-char-select').selectOption(st.characters[2].id);
  await sm.getByRole('button', { name: 'Copy Link' }).click();
  await sm.locator('.share-success__title').waitFor();
  link = await page.evaluate(() => navigator.clipboard.readText());
  data = decode(link);
  assert.deepEqual(data.characters.map((c) => c.name), [st.characters[2].name], 'one character in the link');
  await sm.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.press('Escape');

  // ── Print sheets: choose, paper, generate, preview, download, open in tab ──
  await tools('Print sheets…');
  const ps = page.locator('.ps-modal');
  await ps.waitFor();
  await ps.locator('.ps-link', { hasText: 'none' }).click();
  assert.equal(await ps.locator('.ps-generate').isDisabled(), true, 'nothing chosen, nothing to generate');
  await ps.locator('.ps-check', { hasText: st.characters[1].name }).locator('input').check();
  await ps.locator('.ps-check', { hasText: st.characters[3].name }).locator('input').check();
  await ps.locator('.ps-segment__btn', { hasText: 'A4' }).click();
  assert.match(await ps.locator('.ps-segment__btn--on').innerText(), /A4/);
  await ps.locator('.ps-generate').click();
  await ps.locator('.ps-preview__frame').waitFor({ timeout: 120000 });
  await shotBoth(page, 'tools-print');
  const pdl = page.waitForEvent('download');
  await ps.getByRole('button', { name: 'Download PDF' }).click();
  const pdf = await readFile(await (await pdl).path());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'a PDF');
  // headless Chromium shows a noopener blob tab as ":", so record what was opened
  await page.evaluate(() => { const o = window.open; window.open = (...args) => { window.__opened = args[0]; return o.apply(window, args); }; });
  const popup = page.waitForEvent('popup');
  await ps.getByRole('button', { name: 'Open in tab' }).click();
  const tab = await popup;
  const frameSrc = (await ps.locator('.ps-preview__frame').getAttribute('src')).split('#')[0];
  assert.equal(await page.evaluate(() => window.__opened), frameSrc, 'opens the previewed PDF in a tab');
  assert.match(frameSrc, /^blob:/);
  await tab.close();
  await ps.getByRole('button', { name: 'Close' }).click();

  // ── Rests ──
  await page.getByRole('button', { name: 'Rests' }).click();
  const shortBtn = page.locator('.rest-btn--short');
  if (!(await shortBtn.isVisible())) await page.locator('.rests-section__title').click();
  // The seed party is already hurt (Dain, Keswick, Oaf), so the short rest has work to do
  st = await appState(page);
  await shortBtn.click();
  const scope = page.locator('.lr-modal', { hasText: 'Short Rest' }).filter({ has: page.locator('.rest-scope-btn') });
  await scope.waitFor();
  await scope.locator('.rest-scope-btn', { hasText: 'Entire Party' }).click();
  const sr = page.locator('.sr-hp-modal');
  await sr.waitFor();
  const rows = sr.locator('.sr-hp-row__name');
  assert.equal(await rows.count(), st.characters.filter((c) => !c.dead && c.shortRestsUsed < 2).length, 'the party rests');
  const fullLabels = await sr.locator('.sr-hp-row__full-label').count();
  const fullChars = st.characters.filter((c) => !c.dead && c.shortRestsUsed < 2 && c.hp.current >= c.hp.max).length;
  assert.equal(fullLabels, fullChars, 'full-HP adventurers are marked Full HP');
  const hurtChar = st.characters.find((c) => !c.dead && c.hp.current < c.hp.max);
  assert.ok(hurtChar, 'seed has a hurt adventurer');
  const dieBtn = sr.locator(`[title^="Roll ${hurtChar.hitDice.type} + CON"]`).first();
  assert.equal(await dieBtn.count(), 1, 'hit die roll names the die and CON');
  await nextRolls([3]); // a 4 on the hit die
  await dieBtn.click();
  await settle(2500);
  await shotBoth(page, 'tools-short-rest');
  await sr.locator('.lr-modal__btn--confirm').click();
  st = await appState(page);
  const after = st.characters.find((c) => c.id === hurtChar.id);
  const con = Math.floor((hurtChar.abilities.con - 10) / 2);
  assert.equal(after.hp.current, Math.min(hurtChar.hp.max, hurtChar.hp.current + Math.max(0, 4 + con)), 'hit die + CON healed');
  assert.equal(after.shortRestsUsed, hurtChar.shortRestsUsed + 1, 'short rest counted');

  // Long rest: "rest began at", cooldown warning, resets short rests
  const sel = st.characters.find((c) => c.id === st.selectedId) ?? st.characters[0];
  await page.locator('.rest-btn--long').click();
  const lrScope = page.locator('.lr-modal').filter({ has: page.locator('.rest-scope-btn') });
  await lrScope.locator('.rest-scope-btn').first().click(); // the selected adventurer
  const lr = page.locator('.lr-modal', { hasText: 'Rest began at' });
  await lr.waitFor();
  await lr.locator('input[type=time]').fill('22:30');
  await lr.locator('.lr-modal__btn--confirm').click();
  st = await appState(page);
  const rested = st.characters.find((c) => c.id === sel.id);
  assert.equal(rested.shortRestsUsed, 0, 'long rest resets short rests');
  assert.ok(rested.spellSlots.every((s) => !s.used), 'long rest restores spell slots');
  assert.ok(rested.lastLongRestTimestamp > 0, 'rest time saved');
  assert.match(rested.lastLongRestAt ?? '', /10:30|22:30/, 'rest began at the chosen time');
  // Again straight away: warned about the 24 h cooldown
  await page.locator('.rest-btn--long').click();
  await lrScope.locator('.rest-scope-btn').first().click();
  await lr.waitFor();
  assert.match(await lr.locator('.lr-modal__warning').innerText(), /until full rest is available/, '24 h cooldown warning');
  assert.equal(await lr.locator('.lr-modal__btn--confirm').textContent(), 'Rest Anyway');
  await shotBoth(page, 'tools-long-rest');
  await lr.locator('.lr-modal__btn--cancel').click();

  // ── Dice: free roll d4–d100, advantage / disadvantage, naturals ──
  await page.getByRole('button', { name: 'Dice' }).click();
  const roll = page.locator('.dice-roll-btn').first();
  if (!(await roll.isVisible())) await page.locator('.dice-roller__header').click();
  const result = page.locator('.dice-result').first();
  for (const d of [4, 6, 8, 10, 12, 100]) {
    await page.locator('.dice-btn', { hasText: new RegExp(`^d${d}$`) }).click();
    await nextRolls([d - 1, 0]);
    await roll.click();
    await settle(2500);
    assert.equal(await result.locator('.dice-result__num--winner').innerText(), String(d), `d${d} rolls up to ${d}`);
  }
  await page.locator('.dice-btn', { hasText: /^d20$/ }).click();
  await page.locator('.dice-adv-btn--advantage').first().click();
  await nextRolls([4, 11]);
  await roll.click();
  await settle(2500);
  assert.equal(await result.locator('.dice-result__num--winner').innerText(), '12', 'advantage keeps the higher');
  assert.equal(await result.locator('.dice-result__num--loser').innerText(), '5');
  await page.locator('.dice-adv-btn--disadvantage').first().click();
  await nextRolls([4, 11]);
  await roll.click();
  await settle(2500);
  assert.equal(await result.locator('.dice-result__num--winner').innerText(), '5', 'disadvantage keeps the lower');
  await page.locator('.dice-adv-btn--normal').first().click();
  await nextRolls([19, 3]);
  await roll.click();
  await settle(2500);
  assert.match(await result.innerText(), /Natural 20/i, 'nat 20 called out');
  await shotBoth(page, 'tools-dice-nat20');
  await nextRolls([0, 3]);
  await roll.click();
  await settle(2500);
  assert.match(await result.innerText(), /Critical Fail/i, 'nat 1 called out');

  // ── Dice: skill check for a character, with advantage ──
  await page.locator('.dice-tab-btn', { hasText: 'Skill Check' }).click();
  const who = st.characters[0];
  await page.locator('.skill-check-select').first().selectOption(who.id);
  await page.locator('.skill-check-select').nth(1).selectOption({ label: 'Athletics' }).catch(async () => {
    const opts = await page.locator('.skill-check-select').nth(1).locator('option').allTextContents();
    await page.locator('.skill-check-select').nth(1).selectOption({ label: opts.find((o) => /Athletics/.test(o)) });
  });
  await page.locator('.dice-adv-btn--advantage').last().click();
  await nextRolls([6, 13]);
  await page.locator('.dice-roll-btn').last().click();
  await settle(6000);
  const sres = page.locator('.skill-check-result');
  assert.equal(await sres.locator('.skill-eq__raw').innerText(), '14', 'advantage keeps the higher d20');
  const modText = (await sres.locator('.skill-eq__mod').innerText()).replace('−', '-').replace(/\s/g, '');
  const total = Number(await sres.locator('.skill-eq__total').innerText());
  assert.equal(total, 14 + Number(modText), 'total = roll + skill modifier');
  assert.match(await sres.innerText(), /Athletics[\s\S]*ADV/i, 'names the skill and advantage');
  await shotBoth(page, 'tools-skill-check');

  // ── Command palette: find and run an action ──
  await page.keyboard.press('Control+k');
  const pal = page.locator('[data-slot="dialog-content"]', { has: page.locator('[cmdk-input]') });
  await pal.waitFor();
  await page.keyboard.type('fog');
  await page.keyboard.press('Enter');
  await pal.waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-dm="mode-name"]').innerText(), 'Fog mode', 'palette runs the action');
  await page.keyboard.press('v');
});
