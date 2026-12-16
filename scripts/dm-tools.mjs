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
 * checks, the command palette, and the incoming share dialog.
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
  // Import: rename one, then load it back (it replaces the party, after a look at what the file holds)
  const edited = { ...exported, characters: exported.characters.map((c, i) => (i === 0 ? { ...c, name: 'Imported Hero' } : c)) };
  const chooser = page.waitForEvent('filechooser');
  await pd.getByTitle('Import party from JSON').click();
  await (await chooser).setFiles({ name: 'party.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)) });
  const imp = page.locator('[data-dm="party-import-confirm"]');
  await imp.waitFor();
  assert.match(await imp.innerText(), /Imported Hero/, 'the file\'s adventurers are listed before loading');
  assert.match(await imp.innerText(), /battle map/, 'says the battle map comes too');
  await shotBoth(page, 'tools-party-import');
  await pd.locator('[data-dm="party-import-load"]').click();
  await pd.waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
  let st = await appState(page);
  assert.equal(st.characters[0].name, 'Imported Hero', 'import replaced the party');
  assert.equal(st.characters.length, st0.characters.length);

  // ── Share via link: whole party / one character, copied ──
  const decode = (url) => JSON.parse(zlib.inflateRawSync(Buffer.from(url.split('#share=')[1], 'base64url')).toString());
  await tools('Share via link…');
  const share = page.locator('[data-dm="share"]');
  await share.waitFor();
  await shotBoth(page, 'tools-share');
  await share.locator('[data-dm="share-copy"]').click();
  await page.locator('[data-dm="share-copied"]').waitFor();
  let link = await page.evaluate(() => navigator.clipboard.readText());
  let data = decode(link);
  assert.equal(data.characters.length, st.characters.length, 'whole party in the link');
  assert.ok(data.characters.every((c) => !c.portrait), 'no portraits');
  assert.equal(await page.locator('[data-dm="share-url"]').inputValue(), link, 'the copied link is shown');
  await shotBoth(page, 'tools-share-copied');
  await page.locator('[data-dm="share-done"]').click();
  await share.waitFor({ state: 'detached' });
  await tools('Share via link…');
  await share.locator('[data-dm="share-mode"]').getByRole('button', { name: 'One adventurer' }).click();
  await share.locator('[data-dm="share-pick"]').selectOption(st.characters[2].id);
  await share.locator('[data-dm="share-copy"]').click();
  await page.locator('[data-dm="share-copied"]').waitFor();
  link = await page.evaluate(() => navigator.clipboard.readText());
  data = decode(link);
  assert.deepEqual(data.characters.map((c) => c.name), [st.characters[2].name], 'one character in the link');
  await page.locator('[data-dm="share-done"]').click();
  await share.waitFor({ state: 'detached' });

  // ── Print sheets: choose, paper, generate, preview, download, open in tab ──
  await tools('Print sheets…');
  const ps = page.locator('[data-dm="print"]');
  await ps.waitFor();
  await ps.locator('[data-dm="print-none"]').click();
  assert.equal(await ps.locator('[data-dm="print-generate"]').isDisabled(), true, 'nothing chosen, nothing to generate');
  const pick = (name) => ps.locator('label', { hasText: name }).locator('input[type=checkbox]');
  await pick(st.characters[1].name).check();
  await pick(st.characters[3].name).check();
  await ps.locator('[data-dm="print-paper"]').getByRole('button', { name: 'A4' }).click();
  assert.match(await ps.locator('[data-dm="print-paper"] [aria-pressed="true"]').innerText(), /A4/);
  await shotBoth(page, 'tools-print-setup');
  await ps.locator('[data-dm="print-generate"]').click();
  await ps.locator('[data-dm="print-preview"]').waitFor({ timeout: 120000 });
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
  const frameSrc = (await ps.locator('[data-dm="print-preview"]').getAttribute('src')).split('#')[0];
  assert.equal(await page.evaluate(() => window.__opened), frameSrc, 'opens the previewed PDF in a tab');
  assert.match(frameSrc, /^blob:/);
  await tab.close();
  await ps.locator('[data-dm="print-close"]').click();
  await ps.waitFor({ state: 'detached' });

  // ── Rests ──
  const restsToggle = page.locator('[data-dm="panel-rests"]');
  if ((await restsToggle.getAttribute('aria-expanded')) !== 'true') await restsToggle.click();
  const shortBtn = page.locator('[data-dm="rest-short"]');
  await shortBtn.waitFor();
  await shotBoth(page, 'tools-rests');
  // The seed party is already hurt (Dain, Keswick, Oaf), so the short rest has work to do
  st = await appState(page);
  await shortBtn.click();
  const scope = page.locator('[data-dm="rest-scope"]');
  await scope.waitFor();
  await shotBoth(page, 'tools-rest-scope');
  await scope.locator('[data-scope="party"]').click();
  const sr = page.locator('[data-dm="short-rest"]');
  await sr.waitFor();
  const rows = sr.locator('[data-dm="sr-row"]');
  assert.equal(await rows.count(), st.characters.filter((c) => !c.dead && c.shortRestsUsed < 2).length, 'the party rests');
  const fullLabels = await sr.locator('[data-dm="sr-full"]').count();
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
  await sr.locator('[data-dm="sr-confirm"]').click();
  await sr.waitFor({ state: 'detached' });
  st = await appState(page);
  const after = st.characters.find((c) => c.id === hurtChar.id);
  const con = Math.floor((hurtChar.abilities.con - 10) / 2);
  assert.equal(after.hp.current, Math.min(hurtChar.hp.max, hurtChar.hp.current + Math.max(0, 4 + con)), 'hit die + CON healed');
  assert.equal(after.shortRestsUsed, hurtChar.shortRestsUsed + 1, 'short rest counted');

  // Long rest: "rest began at", cooldown warning, resets short rests
  const sel = st.characters.find((c) => c.id === st.selectedId) ?? st.characters[0];
  await page.locator('[data-dm="rest-long"]').click();
  const lrScope = page.locator('[data-dm="rest-scope"]');
  await lrScope.locator('[data-scope="character"]').click(); // the selected adventurer
  const lr = page.locator('[data-dm="long-rest"]');
  await lr.waitFor();
  await lr.locator('[data-dm="rest-time"]').fill('22:30');
  await lr.locator('[data-dm="rest-confirm"]').click();
  await lr.waitFor({ state: 'detached' });
  st = await appState(page);
  const rested = st.characters.find((c) => c.id === sel.id);
  assert.equal(rested.shortRestsUsed, 0, 'long rest resets short rests');
  assert.ok(rested.spellSlots.every((s) => !s.used), 'long rest restores spell slots');
  assert.ok(rested.lastLongRestTimestamp > 0, 'rest time saved');
  assert.match(rested.lastLongRestAt ?? '', /10:30|22:30/, 'rest began at the chosen time');
  assert.match(await page.locator('[data-dm="long-rest-status"]').innerText(), /10:30 PM[\s\S]*ready again in \d+ h/i, 'panel shows when the rest began and when the next is due');
  // Again straight away: warned about the 24 h cooldown
  await page.locator('[data-dm="rest-long"]').click();
  await lrScope.locator('[data-scope="character"]').click();
  await lr.waitFor();
  assert.match(await lr.locator('[data-dm="rest-warning"]').innerText(), /until full rest is available/, '24 h cooldown warning');
  assert.equal((await lr.locator('[data-dm="rest-confirm"]').textContent()).trim(), 'Rest anyway');
  await shotBoth(page, 'tools-long-rest');
  await lr.locator('[data-dm="rest-cancel"]').click();
  await lr.waitFor({ state: 'detached' });

  // ── Dice: free roll d4–d100, advantage / disadvantage, naturals ──
  const diceToggle = page.locator('[data-dm="panel-dice"]');
  if ((await diceToggle.getAttribute('aria-expanded')) !== 'true') await diceToggle.click();
  const dice = page.locator('[data-dm="dice"]');
  const roll = dice.locator('[data-dm="dice-roll"]');
  await roll.waitFor();
  const result = dice.locator('[data-dm="dice-result"]');
  const mode = (group, name) => dice.locator(`[data-dm="${group}"]`).getByRole('button', { name, exact: true });
  for (const d of [4, 6, 8, 10, 12, 100]) {
    await dice.locator('[data-dm="die"]', { hasText: new RegExp(`^d${d}$`) }).click();
    await nextRolls([d - 1, 0]);
    await roll.click();
    await settle(2500);
    assert.equal(await result.locator('[data-dm="dice-kept"]').innerText(), String(d), `d${d} rolls up to ${d}`);
  }
  await dice.locator('[data-dm="die"]', { hasText: /^d20$/ }).click();
  await mode('dice-mode', 'Adv').click();
  await nextRolls([4, 11]);
  await roll.click();
  await settle(2500);
  assert.equal(await result.locator('[data-dm="dice-kept"]').innerText(), '12', 'advantage keeps the higher');
  assert.equal(await result.locator('[data-dm="dice-dropped"]').innerText(), '5');
  await mode('dice-mode', 'Dis').click();
  await nextRolls([4, 11]);
  await roll.click();
  await settle(2500);
  assert.equal(await result.locator('[data-dm="dice-kept"]').innerText(), '5', 'disadvantage keeps the lower');
  await mode('dice-mode', 'Normal').click();
  await nextRolls([19, 3]);
  await roll.click();
  await settle(2500);
  assert.match(await result.innerText(), /Natural 20/i, 'nat 20 called out');
  await shotBoth(page, 'tools-dice-nat20');
  await nextRolls([0, 3]);
  await roll.click();
  await settle(2500);
  assert.match(await result.innerText(), /Critical Fail/i, 'nat 1 called out');
  assert.equal(await dice.locator('[data-dm="dice-history"] li').count(), 8, 'recent rolls kept (the last 8)');
  assert.match(await diceToggle.innerText(), /Last\s*1\b/, 'the panel header shows the last roll');

  // ── Dice: skill check for a character, with advantage ──
  await mode('dice-tab', 'Skill check').click();
  const who = st.characters[0];
  await dice.locator('[data-dm="skill-char"]').selectOption(who.id);
  const skillSel = dice.locator('[data-dm="skill-key"]');
  const opts = await skillSel.locator('option').allTextContents();
  await skillSel.selectOption({ label: opts.find((o) => /Athletics/.test(o)) });
  await mode('skill-mode', 'Adv').click();
  await nextRolls([6, 13]);
  await dice.locator('[data-dm="skill-roll"]').click();
  await settle(6000);
  const sres = dice.locator('[data-dm="skill-result"]');
  assert.equal(await sres.locator('[data-dm="skill-raw"]').innerText(), '14', 'advantage keeps the higher d20');
  const modText = (await sres.locator('[data-dm="skill-mod"]').innerText()).replace('−', '-').replace(/\s/g, '');
  const total = Number(await sres.locator('[data-dm="skill-total"]').innerText());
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
  // The palette starts a rest too
  await page.keyboard.press('Control+k');
  await pal.waitFor();
  await page.keyboard.type('long rest');
  await page.keyboard.press('Enter');
  await page.locator('[data-dm="rest-scope"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-dm="rest-scope"]').waitFor({ state: 'detached' });

  // ── Incoming share link: the DM's dialog (dm-shell.mjs drives Add / Replace / Dismiss) ──
  const shared = { version: 3, exportedAt: new Date().toISOString(), selectedId: null, characters: [{ ...st.characters[3], id: 'shared-1', name: 'Shared Hero', portrait: '' }] };
  const hash = zlib.deflateRawSync(Buffer.from(JSON.stringify(shared))).toString('base64url');
  await page.goto('about:blank');
  await page.goto(`http://127.0.0.1:${port}/#share=${hash}`);
  const inc = page.locator('[data-dm="incoming-share"]');
  await inc.waitFor();
  assert.match(await inc.innerText(), /Shared Hero/, 'lists who was shared');
  await shotBoth(page, 'tools-incoming-share');
  await inc.getByRole('button', { name: 'Dismiss' }).click();
  await inc.waitFor({ state: 'detached' });
});
