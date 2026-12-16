#!/usr/bin/env node
/**
 * New DM screen: the character sheet (docs/dm-parity.md, "Character sheet
 * (all of it, restyled, same behaviour)").
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-sheet.mjs
 *
 * Opens each seed adventurer's sheet from the party strip and drives every
 * part of it: header (portrait + crop, name, tagline, conditions, inspiration,
 * badges), hit points, death saves, concentration checks, the dead overlay,
 * the five tabs and the spell compendium. Numbers are checked against the
 * helpers in src/types/character.ts (loaded straight from the source) and
 * dice are fed through crypto.getRandomValues (src/utils/rng.ts).
 * Screenshots: tmp/screenshots/dm-sheet-*.
 */
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { runCheck, shotBoth, appState, assert, OUT } from './dm-lib.mjs';

// Load the app's own TypeScript helpers: extensionless relative imports get
// ".ts", and Vite's "?raw" imports become a default-exported string.
registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (spec.startsWith('.')) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
  load(url, ctx, next) {
    if (url.endsWith('?raw')) {
      const text = readFileSync(fileURLToPath(url.slice(0, -4)), 'utf8');
      return { format: 'module', source: `export default ${JSON.stringify(text)};`, shortCircuit: true };
    }
    return next(url, ctx);
  },
});
const src = (p) => pathToFileURL(path.join(process.cwd(), p)).href;
const H = await import(src('src/types/character.ts'));
const { SPELLS } = await import(src('src/data/spells.ts'));

const SKILLS = {
  athletics: ['Athletics', 'str'],
  acrobatics: ['Acrobatics', 'dex'], sleightOfHand: ['Sleight of Hand', 'dex'], stealth: ['Stealth', 'dex'],
  arcana: ['Arcana', 'int'], history: ['History', 'int'], investigation: ['Investigation', 'int'], nature: ['Nature', 'int'], religion: ['Religion', 'int'],
  animalHandling: ['Animal Handling', 'wis'], insight: ['Insight', 'wis'], medicine: ['Medicine', 'wis'], perception: ['Perception', 'wis'], survival: ['Survival', 'wis'],
  deception: ['Deception', 'cha'], intimidation: ['Intimidation', 'cha'], performance: ['Performance', 'cha'], persuasion: ['Persuasion', 'cha'],
};
const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const exact = (s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

await runCheck('dm-sheet', async ({ page }) => {
  const S = page.locator('[data-dm="sheet"]');
  const seed = await appState(page);
  const id = Object.fromEntries(seed.characters.map((c) => [c.name.split(' ')[0], c.id]));
  const char = async (cid) => (await appState(page)).characters.find((c) => c.id === cid);

  /** Retry a throwing check until it passes (state lands on the next event). */
  async function eventually(check, ms = 4000) {
    const end = Date.now() + ms;
    for (;;) {
      try { return await check(); } catch (e) {
        if (Date.now() > end) throw e;
        await page.waitForTimeout(80);
      }
    }
  }
  // Feed the next crypto rolls (value % faces + 1), as scripts/dm-tools.mjs does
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
  const num = async (loc, v) => { await loc.fill(String(v)); await loc.press('Enter'); };
  const row = (name) => page.locator(`[data-dm="party-row"][data-name="${name}"]`);
  async function openSheet(name) {
    await row(name).locator('> button').first().click();
    await S.waitFor();
    await eventually(async () => assert.equal(await S.locator('[data-dm="sheet-name"]').inputValue(), name));
  }
  async function closeSheet() {
    await S.locator('[data-dm="back-to-map"]').click();
    await S.waitFor({ state: 'detached' });
  }
  const activeTab = () => S.locator('[role="tab"][aria-selected="true"]').textContent();
  async function tab(label) {
    await S.getByRole('tab', { name: label, exact: true }).click();
    await eventually(async () => assert.equal(await activeTab(), label));
  }
  const field = (label) => S.locator(`[data-field="${label}"]`);
  // Every sheet shot goes through shotBoth and its consistency guard; the sheet's dialogs are
  // DmDialogs, which shotBoth knows. The spell compendium (.sc-overlay) is not one yet and covers
  // the theme switch, so over it the theme is set on <body> directly.
  async function shot(name) {
    if (!(await page.locator('.sc-overlay').count())) return shotBoth(page, `sheet-${name}`);
    const original = await page.evaluate(() => document.body.dataset.dmTheme);
    for (const theme of ['clean', 'classic']) {
      await page.evaluate((t) => { document.body.dataset.dmTheme = t; }, theme);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, `dm-sheet-${name}-${theme}.png`) });
    }
    await page.evaluate((t) => { document.body.dataset.dmTheme = t; }, original);
  }

  // ════ 19. Sheet tabs keep their last tab per session ════
  await openSheet('Dain Frostbeard');
  assert.equal(await activeTab(), 'Stats', 'a new session starts on Stats');
  assert.deepEqual(await S.getByRole('tab').allTextContents(), ['Stats', 'Combat', 'Spells', 'Character', 'Inventory']);
  await tab('Combat');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('phandaLedger_dmSheetTab')), 'combat');
  await closeSheet();
  await openSheet('Dain Frostbeard');
  assert.equal(await activeTab(), 'Combat', 'reopening keeps the tab');
  await page.keyboard.press('Escape');
  await S.waitFor({ state: 'detached' });
  await openSheet('Keswick Featherfinger');
  assert.equal(await activeTab(), 'Combat', 'another adventurer opens on the same tab');
  assert.equal(await S.locator('.defense-formula').count(), 1, 'and shows that tab');
  await tab('Inventory');
  await page.reload();
  await page.waitForTimeout(700);
  await openSheet('Dain Frostbeard');
  assert.equal(await activeTab(), 'Inventory', 'a reload in the same session keeps the tab');
  await tab('Stats');

  // ════ 1. Portrait: upload, crop / zoom modal, remove ════
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300;
    const g = c.getContext('2d'); g.fillStyle = '#7a4b2a'; g.fillRect(0, 0, 400, 300);
    g.fillStyle = '#e8c070'; g.beginPath(); g.arc(200, 130, 80, 0, Math.PI * 2); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  const pngFile = path.join(OUT, 'dm-sheet-portrait.png');
  await writeFile(pngFile, Buffer.from(png, 'base64'));
  const chooser = page.waitForEvent('filechooser');
  await S.locator('[data-dm="portrait"]').click();
  await (await chooser).setFiles(pngFile);
  const crop = page.locator('[data-dm="crop"]');
  await crop.waitFor();
  let dain = await char(id.Dain);
  assert.match(dain.portrait, /^data:image\/jpeg;base64,/, 'upload stores a downscaled JPEG');
  assert.deepEqual(dain.portraitCrop, { scale: 1, offsetX: 0, offsetY: 0 });
  assert.equal(await crop.locator('[data-dm="crop-zoom"]').textContent(), '100%');
  // Escape belongs to the crop modal, not the sheet behind it
  await page.keyboard.press('Escape');
  await crop.waitFor({ state: 'detached' });
  assert.equal(await S.count(), 1, 'Escape in the crop modal keeps the sheet open');
  await S.locator('[data-dm="portrait"]').hover();
  await S.getByTitle('Adjust crop & zoom').click();
  await crop.waitFor();
  const prev = crop.locator('[data-dm="crop-preview"]');
  const pb0 = await prev.boundingBox();
  await page.mouse.move(pb0.x + pb0.width / 2, pb0.y + pb0.height / 2);
  await page.mouse.wheel(0, -250); // scale 1 + 250 * 0.002
  await eventually(async () => assert.equal(await crop.locator('[data-dm="crop-zoom"]').textContent(), '150%', 'wheel zooms'));
  await page.mouse.down();
  await page.mouse.move(pb0.x + pb0.width / 2 + 62, pb0.y + pb0.height / 2, { steps: 4 });
  await page.mouse.up();
  await shot('crop');
  await crop.getByRole('button', { name: 'Apply' }).click();
  await crop.waitFor({ state: 'detached' });
  dain = await char(id.Dain);
  assert.ok(Math.abs(dain.portraitCrop.scale - 1.5) < 0.01, `zoom saved (${dain.portraitCrop.scale})`);
  assert.ok(Math.abs(dain.portraitCrop.offsetX - 62 / 248) < 0.02, `drag saved (${dain.portraitCrop.offsetX})`);
  assert.equal(dain.portraitCrop.offsetY, 0);
  assert.match(await S.locator('[data-dm="portrait-img"]').getAttribute('style'), /scale\(1\.5/, 'the header portrait uses the crop');
  assert.equal(await row('Dain Frostbeard').locator('img').count(), 1, 'party strip shows the portrait');
  // Reopen: starts from the saved crop; Reset then Cancel changes nothing
  await S.locator('[data-dm="portrait"]').hover();
  await S.getByTitle('Adjust crop & zoom').click();
  await crop.waitFor();
  assert.equal(await crop.locator('[data-dm="crop-zoom"]').textContent(), '150%');
  await crop.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await crop.locator('[data-dm="crop-zoom"]').textContent(), '100%');
  await crop.getByRole('button', { name: 'Cancel' }).click();
  await crop.waitFor({ state: 'detached' });
  assert.equal((await char(id.Dain)).portraitCrop.scale, dain.portraitCrop.scale, 'cancel keeps the saved crop');
  await S.locator('[data-dm="portrait"]').hover();
  await S.getByTitle('Remove portrait').click();
  dain = await char(id.Dain);
  assert.equal(dain.portrait, '', 'portrait removed');
  assert.deepEqual(dain.portraitCrop, { scale: 1, offsetX: 0, offsetY: 0 });
  assert.equal(await S.locator('[data-dm="portrait-empty"]').count(), 1);
  assert.equal(await row('Dain Frostbeard').locator('img').count(), 0);

  // ════ 2. Name edit; level · race · class — subclass ════
  assert.equal(await S.locator('[data-dm="sheet-tagline"]').textContent(), 'Level 4 · Hill Dwarf · Cleric — Life Domain');
  await S.locator('[data-dm="sheet-name"]').fill('Dain Stormbeard');
  assert.equal((await char(id.Dain)).name, 'Dain Stormbeard', 'name saved');
  await row('Dain Stormbeard').waitFor();
  assert.match(await S.textContent(), /Dain Stormbeard's sheet/, 'sheet bar follows the name');
  await S.locator('[data-dm="sheet-name"]').fill('Dain Frostbeard');
  await row('Dain Frostbeard').waitFor();

  // ════ 3. Conditions: add / remove, round timers, exhaustion 1–6 ════
  await S.locator('[data-dm="sheet-cond-add"]').click();
  const picker = page.locator('[data-dm="cond-picker"]');
  await picker.waitFor();
  const pickRow = (n) => picker.locator(`[data-dm="cond-row"][data-name="${n}"]`);
  await pickRow('Poisoned').locator('[data-dm="cond-toggle"]').click();
  await pickRow('Poisoned').locator('[data-dm="cond-rounds"]').fill('3');
  await pickRow('Prone').locator('[data-dm="cond-toggle"]').click();
  await pickRow('Exhaustion').locator('[data-dm="cond-toggle"]').click();
  const exhCtl = picker.locator('[data-dm="exh-down"], [data-dm="exh-up"]');
  assert.equal(await exhCtl.first().isDisabled(), true, 'exhaustion cannot go below 1');
  for (let i = 0; i < 5; i++) await exhCtl.last().click();
  assert.equal(await picker.locator('[data-dm="exh-level"]').textContent(), 'Level 6');
  assert.equal(await exhCtl.last().isDisabled(), true, 'exhaustion stops at 6');
  await exhCtl.first().click();
  dain = await char(id.Dain);
  assert.deepEqual(dain.conditions.map((c) => [c.name, c.rounds]), [['Poisoned', 3], ['Prone', undefined], ['Exhaustion 5', undefined]]);
  await shot('conditions');
  await picker.getByRole('button', { name: 'Done' }).click();
  await picker.waitFor({ state: 'detached' });
  const badge = (label) => S.locator(`[data-dm="sheet-cond"][data-name="${label}"]`);
  assert.equal(await badge('Exhaustion 5').count(), 1, 'exhaustion level on the badge');
  assert.equal(await badge('Poisoned').locator('[data-dm="cond-left"]').textContent(), '3');
  await badge('Poisoned').locator('[data-dm="cond-tick"]').click();
  assert.equal(await badge('Poisoned').locator('[data-dm="cond-left"]').textContent(), '2', 'timer ticks down');
  assert.equal((await char(id.Dain)).conditions[0].rounds, 2);
  await badge('Poisoned').locator('[data-dm="cond-tick"]').click();
  await badge('Poisoned').locator('[data-dm="cond-tick"]').click();
  assert.equal(await badge('Poisoned').count(), 0, 'condition ends when its timer runs out');
  await badge('Prone').locator('[data-dm="cond-label"]').click();
  await badge('Exhaustion 5').locator('[data-dm="cond-label"]').click();
  assert.deepEqual((await char(id.Dain)).conditions, [], 'clicking a badge removes it');
  assert.equal(await S.locator('[data-dm="sheet-cond-add"]').textContent(), '+ Condition');

  // ════ 4. Inspiration grant / spend ════
  const insp = S.locator('[data-dm="sheet-inspiration"]');
  assert.equal(await insp.getAttribute('title'), 'Grant Inspiration');
  await insp.click();
  assert.equal((await char(id.Dain)).inspiration, true, 'inspiration granted');
  assert.equal(await insp.getAttribute('aria-pressed'), 'true');
  await row('Dain Frostbeard').locator('[data-dm="inspired"]').waitFor();
  await insp.click();
  assert.equal((await char(id.Dain)).inspiration, false, 'inspiration spent');
  await row('Dain Frostbeard').locator('[data-dm="inspired"]').waitFor({ state: 'detached' });

  // ════ 5. Header badges: gold, AC, passive perception, speed, darkvision, hit dice ════
  dain = await char(id.Dain);
  assert.equal(await S.locator('[data-dm="sheet-ac"]').textContent(), String(H.calcEffectiveAC(dain)));
  assert.equal(H.calcEffectiveAC(dain), 18, 'heavy 16 + shield 2');
  const pp = 10 + H.abilityMod(dain.abilities.wis) + H.skillProfMult(dain, 'perception') * H.profBonus(dain.level);
  assert.equal(await S.locator('[data-dm="sheet-pp"]').textContent(), String(pp));
  assert.equal(await S.locator('[data-dm="sheet-hd"]').textContent(), '4d8', 'hit dice: level + die');
  assert.equal(await S.locator('[data-dm="sheet-dv"] input').inputValue(), '60');
  await num(S.locator('[data-dm="sheet-gold"] input'), 125);
  await num(S.locator('[data-dm="sheet-speed"] input'), 25);
  await num(S.locator('[data-dm="sheet-dv"] input'), 90);
  dain = await char(id.Dain);
  assert.deepEqual([dain.gold.gp, dain.speed, dain.darkvision], [125, 25, 90], 'gold, speed and darkvision edited from the header');
  assert.equal(await S.locator('[data-dm="sheet-dv"]').getAttribute('title'), 'Darkvision: 90 ft');
  await num(S.locator('[data-dm="sheet-speed"] input'), 30);

  // ════ 6. Hit points ════
  const cur = S.locator('[data-dm="hp-current"]');
  const max = S.locator('[data-dm="hp-max"]');
  const temp = S.locator('[data-dm="hp-temp"]');
  const hp = async () => (await char(id.Dain)).hp;
  await num(cur, 30);
  await num(max, 40);
  await num(temp, 5);
  assert.deepEqual(await hp(), { current: 30, max: 40, temp: 5 });
  await S.locator('[data-dm="hp-max"]').hover();
  const conMod = H.abilityMod(dain.abilities.con);
  const tip = S.locator('[data-dm="hp-max-breakdown"]');
  assert.equal(await tip.isVisible(), true, 'base HP breakdown shown');
  assert.equal(await tip.locator('[data-dm="hp-base"]').textContent(), String(40 - 4 * conMod), 'base HP = max − level × CON');
  assert.match(await tip.textContent(), new RegExp(`From CON \\(\\+${conMod}×4\\)\\s*\\+${4 * conMod}`));
  const quick = (label) => S.locator(`[data-dm="hp-quick"][data-amount="${Number(label)}"]`);
  await quick('-1').click();
  assert.deepEqual(await hp(), { current: 30, max: 40, temp: 4 }, 'temp HP soaks damage first');
  await quick('-5').click();
  assert.deepEqual(await hp(), { current: 29, max: 40, temp: 0 });
  await quick('-10').click();
  assert.equal((await hp()).current, 19);
  await quick('+1').click();
  assert.equal((await hp()).current, 20);
  await quick('+5').click();
  assert.equal((await hp()).current, 25);
  await quick('+10').click();
  assert.equal((await hp()).current, 35);
  await quick('+10').click();
  assert.equal((await hp()).current, 40, 'healing stops at max');
  const amt = S.locator('[data-dm="hp-amount"]');
  await amt.fill('7');
  await S.locator('[data-dm="hp-damage"]').click();
  assert.equal((await hp()).current, 33, 'amount + Dmg');
  assert.equal(await amt.inputValue(), '', 'amount clears');
  await amt.fill('3');
  await S.locator('[data-dm="hp-heal"]').click();
  assert.equal((await hp()).current, 36, 'amount + Heal');
  await amt.fill('4');
  await amt.press('Enter');
  assert.equal((await hp()).current, 32, 'Enter applies the amount as damage');
  assert.equal(await S.locator('[data-dm="hp-summary"]').textContent(), '32 / 40 HP');
  assert.equal(await row('Dain Frostbeard').locator('[data-dm="hp"]').textContent(), '32/40', 'party strip follows');
  await num(max, 37);

  // ════ 17. Resources (Character tab) ════
  await tab('Character');
  await shot('character');
  const resRows = S.locator('[data-dm="resource"]');
  const resBefore = await resRows.count();
  await S.locator('[data-dm="res-add"]').click();
  assert.equal(await resRows.count(), resBefore + 1);
  const res = resRows.last();
  await res.locator('[data-dm="res-name"]').fill('Bardic Echo');
  await num(res.locator('[data-dm="res-max"]'), 3);
  const lastRes = async () => (await char(id.Dain)).resources.at(-1);
  assert.deepEqual(await lastRes(), { ...(await lastRes()), name: 'Bardic Echo', max: 3, used: 0, recharge: 'long' });
  assert.equal(await res.locator('[data-dm="res-pip"]').count(), 3, 'one pip per use');
  await res.locator('[data-dm="res-pip"][data-state="available"]').first().click();
  assert.equal((await lastRes()).used, 1, 'spend');
  assert.equal(await res.locator('[data-dm="res-avail"]').textContent(), '2');
  await res.locator('[data-dm="res-pip"][data-state="used"]').first().click();
  assert.equal((await lastRes()).used, 0, 'restore');
  const recharge = res.locator('[data-dm="res-recharge"]');
  for (const want of ['short', 'manual', 'long']) {
    await recharge.getByRole('button', { name: want }).click();
    assert.equal((await lastRes()).recharge, want, `recharge set to ${want}`);
    assert.equal(await res.getAttribute('data-recharge'), want);
  }
  await res.locator('[data-dm="res-desc-toggle"]').click();
  await res.locator('[data-dm="res-desc"]').fill('Echo a bardic note.');
  assert.equal((await lastRes()).description, 'Echo a bardic note.', 'description saved');
  await num(res.locator('[data-dm="res-max"]'), 20);
  assert.equal(await res.locator('[data-dm="res-num"]').count(), 1, 'large pools use a numeric tracker');
  await res.getByTitle('Spend one').click();
  assert.equal((await lastRes()).used, 1);
  await res.getByTitle('Restore one').click();
  assert.equal((await lastRes()).used, 0);
  await num(res.locator('[data-dm="res-num-avail"]'), 5);
  assert.equal((await lastRes()).used, 15, 'typing what is left');
  await res.locator('[data-dm="res-remove"]').click();
  assert.equal((await char(id.Dain)).resources.length, resBefore, 'resource removed');

  // ════ 13. Spells ════
  await openSheet('Oaf Wizard');
  await tab('Spells');
  let oaf = await char(id.Oaf);
  const statVals = () => S.locator('.spell-stat .spell-stat__value');
  assert.equal(await statVals().nth(0).textContent(), signed(H.spellAttackBonus(oaf)));
  assert.equal(await statVals().nth(1).textContent(), String(H.spellSaveDC(oaf)));
  assert.deepEqual([H.spellAttackBonus(oaf), H.spellSaveDC(oaf)], [6, 14], 'INT 18 at level 4');
  await S.locator('.spell-ability-btn', { hasText: 'WIS' }).click();
  oaf = await char(id.Oaf);
  assert.equal(oaf.spellcastingAbility, 'wis');
  assert.equal(await statVals().nth(0).textContent(), signed(H.spellAttackBonus(oaf)));
  assert.equal(await statVals().nth(1).textContent(), String(H.spellSaveDC(oaf)));
  assert.equal(H.spellSaveDC(oaf), 11);
  await S.locator('.spell-ability-btn', { hasText: 'INT' }).click();
  const list = S.locator('.spells-list .spell-row');
  const spellRow = (n) => S.locator('.spells-list .spell-row', { has: page.locator('.spell-row__name', { hasText: exact(n) }) });
  const sp = async (n) => (await char(id.Oaf)).spells.filter((s) => s.name === n);
  assert.equal(await list.count(), oaf.spells.length, 'every prepared spell and cantrip listed');
  assert.deepEqual(await S.locator('.spell-group__label').allTextContents(), ['Cantrips', '1st Level', '2nd Level']);
  assert.equal(await S.locator('.spell-prep__count').textContent(), String(oaf.spells.filter((s) => s.level > 0 && s.prepared).length));
  assert.equal(await S.locator('.spell-prep__max').textContent(), String(H.abilityMod(18) + 4), 'wizard prepares INT + level');
  // Cantrip scaling at level 4
  const fireBolt = (await sp('Fire Bolt'))[0];
  assert.equal(await spellRow('Fire Bolt').locator('.spell-cantrip-scale').textContent(), H.cantripScaledDice(fireBolt.description, 4));
  assert.equal(H.cantripScaledDice(fireBolt.description, 4), '1d10');
  await shot('spells');

  // Spell book: search, available → learned → prepared, ritual
  const book = S.locator('.dm-spellbook');
  await book.locator('.dm-spellbook__search').fill('detect magic');
  const bookRow = (n) => book.locator('.dm-spellbook__row', { has: page.locator('.dm-spellbook__name-btn', { hasText: exact(n) }) });
  assert.equal(await book.locator('.dm-spellbook__row').count(), SPELLS.filter((s) => s.classes.includes('wizard') && s._nameLower.includes('detect magic')).length, 'search filters the class list');
  assert.match(await bookRow('Detect Magic').getAttribute('class'), /--available/);
  await bookRow('Detect Magic').locator('.dm-spellbook__status-btn').click();
  let dm = (await sp('Detect Magic'))[0];
  assert.ok(dm && !dm.prepared && dm.ritual, 'learned (not prepared), ritual from the compendium');
  assert.match(await bookRow('Detect Magic').getAttribute('class'), /--learned/);
  assert.equal(await spellRow('Detect Magic').count(), 0, 'learned spells stay out of the prepared list');
  await bookRow('Detect Magic').locator('.dm-spellbook__status-btn').click();
  assert.equal((await sp('Detect Magic'))[0].prepared, true, 'prepared from the book');
  assert.match(await bookRow('Detect Magic').getAttribute('class'), /--prepared/);
  assert.equal(await spellRow('Detect Magic').locator('.spell-ritual-badge').count(), 1, 'ritual badge');
  await bookRow('Detect Magic').locator('.dm-spellbook__status-btn').click();
  assert.equal((await sp('Detect Magic'))[0].prepared, false, 'unprepared from the book');
  await bookRow('Detect Magic').locator('.dm-spellbook__status-btn').click();
  await book.locator('.dm-spellbook__search').fill('');

  // Always prepared (edit), Unprepare All / Prepare All
  await spellRow('Magic Missile').getByTitle('Edit').click();
  let form = S.locator('.spell-form');
  await form.locator('.spell-form__toggle', { hasText: 'Always Prepared' }).locator('input').check();
  await form.locator('.spell-form__field', { hasText: 'Notes' }).locator('input').fill('3 darts · 1d4+1 each');
  await form.locator('.spell-form__save').click();
  let mm = (await sp('Magic Missile'))[0];
  assert.ok(mm.alwaysPrepared && mm.notes === '3 darts · 1d4+1 each', 'edit saved');
  assert.equal(await spellRow('Magic Missile').locator('.spell-always-dot').count(), 1);
  assert.equal(await spellRow('Magic Missile').locator('.spell-meta__notes').textContent(), '3 darts · 1d4+1 each');
  await S.locator('.spells-prepare-btn', { hasText: exact('Unprepare All') }).click();
  oaf = await char(id.Oaf);
  assert.ok(oaf.spells.every((s) => s.prepared === s.alwaysPrepared || s.alwaysPrepared), 'all unprepared but always-prepared');
  assert.equal(await list.count(), oaf.spells.filter((s) => s.level === 0 || s.alwaysPrepared).length, 'cantrips and always-prepared remain');
  assert.equal(await spellRow('Magic Missile').count(), 1);
  await S.locator('.spells-prepare-btn', { hasText: exact('Prepare All') }).click();
  oaf = await char(id.Oaf);
  assert.ok(oaf.spells.every((s) => s.prepared), 'all prepared');
  assert.equal(await list.count(), oaf.spells.length);

  // Custom spell from an item: concentration, rounds, cast without a slot, charges
  await S.locator('.spells-add-btn', { hasText: '+ Custom' }).click();
  form = S.locator('.spell-form-wrap .spell-form');
  await form.locator('.spell-form__input').first().fill('Wand Web');
  await form.locator('.spell-form__select').selectOption('2');
  await form.locator('.spell-form__field', { hasText: 'Rounds' }).locator('input').fill('10');
  await form.locator('.spell-form__toggle', { hasText: 'Concentration' }).locator('input').check();
  await form.locator('.spell-form__toggle', { hasText: 'From Item' }).locator('input').check();
  await form.locator('.spell-form__save').click();
  let ww = (await sp('Wand Web'))[0];
  assert.ok(ww && ww.level === 2 && ww.concentration && ww.fromItem && ww.durationRounds === 10, 'custom spell added');
  const slots2 = async () => (await char(id.Oaf)).spellSlots[1].used;
  const used0 = await slots2();
  await spellRow('Wand Web').locator('.spell-cast-btn').click();
  ww = (await sp('Wand Web'))[0];
  assert.ok(ww.active && ww.roundsRemaining === 10, 'cast: active with its round counter');
  assert.equal(await slots2(), used0, 'item spells use no slot');
  assert.equal(await spellRow('Wand Web').locator('.spell-conc-badge').textContent(), '◎ Concentrating');
  await spellRow('Wand Web').locator('.spell-rounds__tick').click();
  assert.equal(await spellRow('Wand Web').locator('.spell-rounds__num').textContent(), '9', 'round counter ticks');
  assert.equal((await sp('Wand Web'))[0].roundsRemaining, 9);
  await spellRow('Wand Web').locator('.spell-end-btn').click();
  assert.equal((await sp('Wand Web'))[0].active, false, 'End');
  await spellRow('Wand Web').locator('.spell-item-btn').click();
  assert.equal((await sp('Wand Web'))[0].itemChargesEmpty, true);
  assert.equal(await spellRow('Wand Web').locator('.spell-cast-btn').isDisabled(), true, 'no charges, no cast');
  await spellRow('Wand Web').getByTitle('Remove').click();
  assert.equal((await sp('Wand Web')).length, 0, 'removed');

  // Casting spends slots; concentration is exclusive; no slots locks casting
  await spellRow('Invisibility').locator('.spell-cast-btn').click();
  await spellRow('Spider Climb').locator('.spell-cast-btn').click();
  assert.equal((await sp('Invisibility'))[0].active, false, 'a new concentration spell ends the old one');
  assert.equal((await sp('Spider Climb'))[0].active, true);
  await spellRow('Mirror Image').locator('.spell-cast-btn').click();
  assert.equal((await sp('Spider Climb'))[0].active, true, 'a spell without concentration leaves concentration alone');
  assert.equal(await spellRow('Mirror Image').locator('.spell-rounds__num').textContent(), '10');
  assert.equal(await slots2(), 3, 'each cast spends a 2nd-level slot');
  assert.equal(await spellRow('Misty Step').locator('.spell-cast-btn').isDisabled(), true, 'no slots left');
  assert.equal(await spellRow('Misty Step').locator('.spell-cast-btn').getAttribute('title'), 'No slots remaining');
  await spellRow('Spider Climb').locator('.spell-end-btn').click();
  await spellRow('Mirror Image').locator('.spell-end-btn').click();

  // ════ 14. Spell slots: 9 levels, spend / restore ════
  const slotRows = S.locator('.spell-level-row');
  assert.equal(await slotRows.count(), 3, 'configured levels plus one');
  const slotRow = (lvl) => slotRows.nth(lvl - 1);
  await slotRow(2).locator('.spell-pip--used').first().click();
  assert.equal(await slots2(), 2, 'restore a slot');
  await slotRow(2).locator('.spell-pip--used').first().click();
  await slotRow(2).locator('.spell-pip--used').first().click();
  assert.equal(await slots2(), 0);
  await slotRow(1).locator('.spell-pip--available').first().click();
  assert.equal((await char(id.Oaf)).spellSlots[0].used, 3, 'spend a slot');
  await slotRow(1).locator('.spell-pip--used').first().click();
  for (let lvl = 3; lvl <= 9; lvl++) await slotRow(lvl).locator('.spell-slot-adj', { hasText: '+' }).click();
  assert.equal(await slotRows.count(), 9, 'all nine levels');
  assert.deepEqual(await S.locator('.spell-level-label').allTextContents(), ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']);
  oaf = await char(id.Oaf);
  assert.deepEqual(oaf.spellSlots.map((s) => s.max), [3, 3, 1, 1, 1, 1, 1, 1, 1]);
  for (let i = 0; i < 8; i++) await slotRow(9).locator('.spell-slot-adj', { hasText: '+' }).click();
  assert.equal(await slotRow(9).locator('.spell-slot-adj', { hasText: '+' }).isDisabled(), true, 'nine slots at most');
  await slotRow(9).locator('.spell-pip--available').first().click();
  assert.deepEqual((await char(id.Oaf)).spellSlots[8], { max: 9, used: 1 });
  for (let lvl = 9; lvl >= 3; lvl--) {
    while (!(await slotRow(lvl).locator('.spell-slot-adj', { hasText: '−' }).isDisabled())) await slotRow(lvl).locator('.spell-slot-adj', { hasText: '−' }).click();
  }
  assert.deepEqual((await char(id.Oaf)).spellSlots.slice(2).map((s) => [s.max, s.used]), Array(7).fill([0, 0]), 'lowering max clamps used');
  assert.equal(await slotRows.count(), 3);

  // ════ 15. Spell compendium (Tools menu): search, filters, keys, add / add again ════
  await page.locator('[data-dm="tools"]').click();
  await page.getByRole('menuitem', { name: 'Spell compendium…' }).click();
  const sc = page.locator('.sc-modal');
  await sc.waitFor();
  const scCount = () => sc.locator('.sc-header__count').textContent();
  const want = (q, cls, school) => SPELLS.filter((s) => (!cls || s.classes.includes(cls)) && (!school || s.school === school) && s._nameLower.includes(q));
  assert.equal(await sc.locator('.sc-select').first().inputValue(), 'wizard', 'opens on the adventurer\'s class');
  assert.equal(await sc.locator('.sc-row').count(), want('', 'wizard').length);
  await sc.locator('.sc-select').first().selectOption('');
  assert.equal(await scCount(), `${SPELLS.length} spells`);
  await sc.locator('.sc-search').fill('fire');
  assert.equal(await scCount(), `${want('fire').length} / ${SPELLS.length}`, 'search');
  await sc.locator('.sc-select').first().selectOption('wizard');
  assert.equal(await sc.locator('.sc-row').count(), want('fire', 'wizard').length, 'class filter');
  await sc.locator('.sc-select').nth(1).selectOption('evocation');
  let results = want('fire', 'wizard', 'evocation');
  assert.ok(results.length >= 2);
  assert.deepEqual(await sc.locator('.sc-row__name').allTextContents(), results.map((s) => s.name), 'school filter');
  // Keyboard: arrows move through the results, Enter adds (spells Oaf does not have yet)
  await sc.locator('.sc-search').fill('fireball');
  results = want('fireball', 'wizard', 'evocation');
  assert.ok(results.length >= 2 && results.every((s) => !oaf.spells.some((o) => o.name === s.name)));
  assert.equal(await sc.locator('.sc-added-badge').count(), 0);
  await sc.locator('.sc-search').press('ArrowDown');
  await sc.locator('.sc-search').press('ArrowDown');
  assert.equal(await sc.locator('.sc-detail__name').textContent(), results[1].name);
  await sc.locator('.sc-search').press('ArrowUp');
  assert.equal(await sc.locator('.sc-detail__name').textContent(), results[0].name, 'arrow keys move the focus');
  assert.match(await sc.locator('.sc-row').first().getAttribute('class'), /sc-row--focused/);
  await sc.locator('.sc-search').press('Enter');
  let added = await sp(results[0].name);
  assert.equal(added.length, 1, 'Enter adds the focused spell');
  assert.ok(added[0].prepared && !added[0].alwaysPrepared && added[0].description, 'added prepared, with its text');
  assert.equal(await sc.locator('.sc-row').first().locator('.sc-added-badge').count(), 1, 'marked as added');
  await shot('compendium');
  await sc.locator('.sc-add-btn--again').click();
  await sc.locator('.sc-always-prepared-toggle').click(); // the checkbox itself is visually hidden
  assert.equal(await sc.locator('.sc-always-prepared-checkbox').isChecked(), true);
  await sc.locator('.sc-add-btn--again').click();
  added = await sp(results[0].name);
  assert.equal(added.length, 3, 'Add Again adds another copy');
  assert.deepEqual(added.map((s) => s.alwaysPrepared), [false, false, true], 'always-prepared option');
  await page.keyboard.press('Escape');
  await sc.waitFor({ state: 'detached' });
  assert.equal(await S.count(), 1, 'closing the compendium leaves the sheet open');
  for (const s of added) await spellRow(results[0].name).first().getByTitle('Remove').click();
  assert.equal((await sp(results[0].name)).length, 0);

  // Cantrip scaling follows level (Character tab)
  await tab('Character');
  await num(field('Level').locator('input'), 5);
  await tab('Spells');
  assert.equal(await spellRow('Fire Bolt').locator('.spell-cantrip-scale').textContent(), '2d10', 'cantrip dice scale at level 5');
  await tab('Character');
  await num(field('Level').locator('input'), 4);
  await tab('Spells');

  // ════ 8. Concentration check on damage while concentrating ════
  await spellRow('Invisibility').locator('.spell-cast-btn').click();
  await row('Oaf Wizard').locator('[data-dm="conc"]').waitFor();
  oaf = await char(id.Oaf);
  const conBonus = H.abilityMod(oaf.abilities.con) + (oaf.saveProficiencies.includes('con') ? H.profBonus(oaf.level) : 0) + H.auraOfProtectionBonus(oaf);
  const conc = page.locator('[data-dm="conc-check"]');
  const damage = async (n) => { await S.locator('[data-dm="hp-amount"]').fill(String(n)); await S.locator('[data-dm="hp-damage"]').click(); };
  const invis = async () => (await sp('Invisibility'))[0].active;
  await num(S.locator('[data-dm="hp-temp"]'), 30);
  await tab('Stats'); // the dialog shots show the sheet's own tab behind them
  await damage(24);
  await conc.waitFor();
  assert.equal(await conc.locator('[data-dm="conc-spell"]').textContent(), 'Invisibility');
  assert.equal(await conc.locator('[data-dm="conc-damage"]').textContent(), '24');
  assert.equal(await conc.locator('[data-dm="conc-dc"]').textContent(), '12', 'DC is half the damage');
  assert.match(await conc.locator('[data-dm="conc-summary"]').textContent(), new RegExp(`CON Save \\${signed(conBonus)} vs DC 12`));
  await shot('concentration');
  await conc.locator('[data-dm="conc-keep"]').click();
  await conc.waitFor({ state: 'detached' });
  assert.equal(await invis(), true, 'Keep (DM override) keeps the spell');
  assert.deepEqual((await char(id.Oaf)).hp, { current: oaf.hp.current, max: oaf.hp.max, temp: 6 });
  // Failed roll → End Spell
  await damage(4);
  await conc.waitFor();
  assert.equal(await conc.locator('[data-dm="conc-dc"]').textContent(), '10', 'DC at least 10');
  await nextRolls([4]); // d20 = 5
  await conc.locator('[data-dm="conc-roll"]').click();
  await conc.locator('[data-dm="conc-result"]').waitFor();
  assert.equal(await conc.locator('[data-dm="conc-raw"]').textContent(), '5');
  assert.equal(await conc.locator('[data-dm="conc-total"]').textContent(), String(5 + conBonus));
  assert.equal(await conc.locator('[data-dm="conc-verdict"]').textContent(), 'Concentration Lost');
  await shot('concentration-failed');
  await conc.getByRole('button', { name: 'End Spell' }).click();
  await conc.waitFor({ state: 'detached' });
  assert.equal(await invis(), false, 'End Spell ends it');
  await row('Oaf Wizard').locator('[data-dm="conc"]').waitFor({ state: 'detached' });
  // Passed roll → Continue keeps it
  await tab('Spells');
  await spellRow('Invisibility').locator('.spell-cast-btn').click();
  await damage(2);
  await conc.waitFor();
  await nextRolls([14]); // d20 = 15
  await conc.locator('[data-dm="conc-roll"]').click();
  await conc.locator('[data-dm="conc-result"]').waitFor();
  assert.equal(await conc.locator('[data-dm="conc-total"]').textContent(), String(15 + conBonus));
  assert.equal(await conc.locator('[data-dm="conc-verdict"]').textContent(), 'Concentration Maintained');
  await conc.getByRole('button', { name: 'Continue' }).click();
  assert.equal(await invis(), true, 'a passed save keeps the spell');
  // Break (override) → ends it
  await damage(1);
  await conc.waitFor();
  await conc.locator('[data-dm="conc-break"]').click();
  assert.equal(await invis(), false, 'Break ends concentration');
  assert.equal(await page.locator('[data-dm="conc-check"]').count(), 0);
  // Restore the spent slots
  while (await slotRow(2).locator('.spell-pip--used').count()) await slotRow(2).locator('.spell-pip--used').first().click();

  // ════ 16. Character tab: identity; 10. Stats with Aura of Protection ════
  await openSheet('Jarmold Grease');
  await tab('Character');
  await num(field('Level').locator('input'), 6);
  assert.equal(await field('Proficiency').locator('[data-dm="prof-bonus"]').textContent(), '+3');
  await tab('Stats');
  let jar = await char(id.Jarmold);
  const aura = H.auraOfProtectionBonus(jar);
  assert.equal(aura, 2, 'level 6 paladin, CHA 14');
  assert.match(await S.locator('[data-dm="aura"]').textContent(), /Aura of Protection: \+2 to all saving throws/);
  const col = (k) => S.locator(`[data-dm="ability"][data-ability="${k}"]`);
  async function checkStats(c) {
    const pb = H.profBonus(c.level);
    const auraB = H.auraOfProtectionBonus(c);
    for (const k of ABILITIES) {
      const eff = H.applyModifiers(c.abilities[k], c.inventory, `abilities.${k}`);
      const mod = H.abilityMod(eff);
      assert.equal(await col(k).locator('[data-dm="ability-score"]').inputValue(), String(c.abilities[k]), `${k} score`);
      assert.equal(await col(k).locator('[data-dm="ability-mod"]').textContent(), signed(mod), `${k} modifier`);
      const save = mod + (c.saveProficiencies.includes(k) ? pb : 0) + auraB;
      assert.equal(await col(k).locator('[data-dm="save"] [data-dm="check-bonus"]').textContent(), signed(save), `${k} save`);
    }
    const skillRows = S.locator('[data-dm="skill"]');
    assert.equal(await skillRows.count(), 18, '18 skills');
    const shown = Object.fromEntries(await skillRows.evaluateAll((els) => els.map((e) => [e.querySelector('[data-dm="check-name"]').textContent, e.querySelector('[data-dm="check-bonus"]').textContent])));
    for (const [key, [label, ab]] of Object.entries(SKILLS)) {
      const mod = H.abilityMod(H.applyModifiers(c.abilities[ab], c.inventory, `abilities.${ab}`));
      assert.equal(shown[label], signed(mod + H.skillProfMult(c, key) * pb), `${label} bonus`);
    }
  }
  await checkStats(jar);
  await shot('stats');
  // Save proficiency, ability score edits (CON changes max HP by level × Δmod)
  await col('str').locator('[data-dm="save"]').click();
  jar = await char(id.Jarmold);
  assert.deepEqual(jar.saveProficiencies, ['str']);
  assert.equal(await col('str').locator('[data-dm="save"] [data-dm="check-bonus"]').textContent(), signed(3 + 3 + 2), 'STR save: mod + prof + aura');
  await num(col('dex').locator('[data-dm="ability-score"]'), 14);
  const hpBefore = jar.hp;
  await num(col('con').locator('[data-dm="ability-score"]'), 16);
  jar = await char(id.Jarmold);
  assert.equal(jar.abilities.dex, 14);
  assert.equal(jar.abilities.con, 16);
  assert.deepEqual([jar.hp.max, jar.hp.current], [hpBefore.max + 6, hpBefore.current + 6], 'CON +1 mod adds level × 1 HP');
  const athletics = S.locator('[data-dm="skill"]', { has: page.locator('[data-dm="check-name"]', { hasText: exact('Athletics') }) });
  await athletics.click();
  assert.deepEqual((await char(id.Jarmold)).skillProficiencies, ['athletics']);
  await athletics.click();
  jar = await char(id.Jarmold);
  assert.deepEqual([jar.skillProficiencies, jar.skillExpertise], [[], []], 'no expertise for a paladin: proficient → none');
  await athletics.click();
  await checkStats(await char(id.Jarmold));

  // ════ 7. Death saving throws at 0 HP ════
  const death = page.locator('[data-dm="death-save"]');
  const pips = async () => [await death.locator('[data-dm="death-pip"][data-kind="success"][data-filled="true"]').count(), await death.locator('[data-dm="death-pip"][data-kind="failure"][data-filled="true"]').count()];
  const saves = async () => { const c = await char(id.Jarmold); return [c.deathSaves.successes, c.deathSaves.failures]; };
  const quickJ = (label) => S.locator(`[data-dm="hp-quick"][data-amount="${Number(label)}"]`);
  const deathRoll = async (v, result = true) => {
    await nextRolls([v]);
    await death.locator('[data-dm="death-roll"]').click();
    if (result) await death.locator('[data-dm="death-result"]').waitFor();
  };
  await num(S.locator('[data-dm="hp-current"]'), 1);
  await quickJ('-1').click();
  await death.waitFor();
  assert.equal(await death.getByRole('heading').textContent(), 'Death Saving Throws');
  await shot('death-save');
  await death.locator('[data-dm="death-success"]').click();
  await death.locator('[data-dm="death-failure"]').click();
  assert.deepEqual(await saves(), [1, 1], 'DM override: success and failure');
  assert.deepEqual(await pips(), [1, 1]);
  await deathRoll(14); // 15: success
  assert.equal(await death.locator('[data-dm="death-result-num"]').textContent(), '15');
  assert.match(await death.locator('[data-dm="death-verdict"]').textContent(), /Success/);
  assert.deepEqual(await saves(), [2, 1]);
  await death.locator('[data-dm="death-continue"]').click();
  await deathRoll(2); // 3: failure
  assert.match(await death.locator('[data-dm="death-verdict"]').textContent(), /Failure/);
  assert.deepEqual(await saves(), [2, 2]);
  await death.locator('[data-dm="death-continue"]').click();
  await death.getByRole('button', { name: 'Close', exact: true }).click();
  await death.waitFor({ state: 'detached' });
  assert.deepEqual(await saves(), [2, 2], 'dismiss keeps the tally');
  await closeSheet();
  await openSheet('Jarmold Grease');
  await death.waitFor();
  assert.deepEqual(await pips(), [2, 2], 'the modal comes back with the sheet');
  await death.locator('[data-dm="death-success"]').click();
  await death.waitFor({ state: 'detached' });
  jar = await char(id.Jarmold);
  assert.deepEqual([jar.hp.current, jar.deathSaves], [1, { successes: 0, failures: 0 }], 'third success stabilises at 1 HP and resets the saves');
  // Natural 20 revives
  await quickJ('-1').click();
  await death.waitFor();
  await deathRoll(19, false); // revives at once, so the modal closes
  await death.waitFor({ state: 'detached' });
  jar = await char(id.Jarmold);
  assert.deepEqual([jar.hp.current, jar.deathSaves], [1, { successes: 0, failures: 0 }], 'natural 20: back at 1 HP');
  // Healing resets the saves
  await quickJ('-1').click();
  await death.waitFor();
  await death.locator('[data-dm="death-failure"]').click();
  await death.getByRole('button', { name: 'Close', exact: true }).click();
  await quickJ('+5').click();
  jar = await char(id.Jarmold);
  assert.deepEqual([jar.hp.current, jar.deathSaves], [5, { successes: 0, failures: 0 }], 'healing resets death saves');
  assert.equal(await death.count(), 0);
  // Down again after healing: the modal is back. Natural 1 is two failures; the third kills
  await quickJ('-10').click();
  await death.waitFor();
  await deathRoll(0);
  assert.match(await death.locator('[data-dm="death-verdict"]').textContent(), /Natural 1/);
  assert.deepEqual(await saves(), [0, 2], 'natural 1: two failures');
  await death.locator('[data-dm="death-continue"]').click();
  await death.locator('[data-dm="death-failure"]').click();
  assert.equal((await char(id.Jarmold)).dead, true, 'three failures: dead');

  // ════ 9. Dead overlay with Resurrect ════
  const overlay = S.locator('[data-dm="dead-overlay"]');
  await overlay.waitFor();
  assert.equal(await death.count(), 0);
  assert.equal(await overlay.locator('[data-dm="dead-name"]').textContent(), 'Jarmold Grease');
  await row('Jarmold Grease').locator('[data-dm="dead"]').waitFor();
  assert.equal(await row('Jarmold Grease').locator('[data-dm="hp"]').textContent(), 'Dead');
  await page.waitForTimeout(1200); // tagline and button fade in
  await shot('dead');
  await overlay.getByRole('button', { name: 'Resurrect' }).click();
  await overlay.waitFor({ state: 'detached' });
  jar = await char(id.Jarmold);
  assert.deepEqual([jar.dead, jar.hp.current, jar.deathSaves], [false, 1, { successes: 0, failures: 0 }], 'resurrected at 1 HP');

  // ════ 10 (cont.). Expertise; 12. Sneak attack (Keswick, a rogue) ════
  await openSheet('Keswick Featherfinger');
  await tab('Stats');
  const stealth = S.locator('[data-dm="skill"]', { has: page.locator('[data-dm="check-name"]', { hasText: exact('Stealth') }) });
  let kes = await char(id.Keswick);
  const dexMod = H.abilityMod(kes.abilities.dex);
  assert.equal(await stealth.locator('[data-dm="check-bonus"]').textContent(), signed(dexMod + 2));
  await stealth.click();
  kes = await char(id.Keswick);
  assert.ok(kes.skillExpertise.includes('stealth'), 'proficient → expertise');
  assert.equal(await stealth.locator('[data-dm="check-bonus"]').textContent(), signed(dexMod + 4), 'expertise doubles proficiency');
  assert.equal(await stealth.getAttribute('data-prof'), '2');
  await stealth.click();
  kes = await char(id.Keswick);
  assert.ok(!kes.skillExpertise.includes('stealth') && !kes.skillProficiencies.includes('stealth'), 'expertise → none');
  assert.equal(await stealth.locator('[data-dm="check-bonus"]').textContent(), signed(dexMod));
  await stealth.click();
  await checkStats(await char(id.Keswick));
  await tab('Combat');
  const wcard = (n) => S.locator('.weapon-card', { has: page.locator('.weapon-card__name', { hasText: exact(n) }) });
  assert.equal(await wcard('Psychic Dagger').locator('.weapon-stat--sneak .weapon-stat__number').textContent(), '2d6', 'sneak attack dice for a finesse weapon');
  await S.locator('.sneak-toggle').click();
  assert.equal((await char(id.Keswick)).sneakAttack, false);
  assert.equal(await wcard('Psychic Dagger').locator('.weapon-stat--sneak').count(), 0, 'sneak attack off');
  await S.locator('.sneak-toggle').click();
  assert.equal((await char(id.Keswick)).sneakAttack, true);

  // ════ 11. Combat: armour, base AC, shield, effective AC with fighting style (Brick) ════
  await openSheet('Brick Thicketopper');
  await tab('Combat');
  const acNow = async (expected, msg) => {
    const c = await char(id.Brick);
    assert.equal(H.calcEffectiveAC(c), expected, msg);
    if (await S.locator('.defense-formula').count()) assert.equal(await S.locator('.defense-formula__total').textContent(), String(expected), `${msg} (Combat tab)`);
    assert.equal(await S.locator('[data-dm="sheet-ac"]').textContent(), String(expected), `${msg} (header)`);
    assert.equal(await row('Brick Thicketopper').locator('[data-dm="ac"]').textContent(), `AC ${expected}`, `${msg} (party strip)`);
  };
  const armour = (t) => S.locator('.armor-type-btn', { hasText: t }).click();
  await acNow(14, 'no armour: 10 + DEX 4');
  assert.equal(await S.locator('.defense-base-ac').count(), 0, 'no base AC without armour');
  await armour('Light');
  await num(S.locator('.defense-base-ac__input'), 11);
  await acNow(15, 'light 11 + DEX 4');
  assert.match(await S.locator('.defense-formula__breakdown').textContent(), /11\+4 dex/);
  await armour('Medium');
  await num(S.locator('.defense-base-ac__input'), 14);
  await acNow(16, 'medium 14 + DEX (max 2)');
  await armour('Heavy');
  await num(S.locator('.defense-base-ac__input'), 18);
  await acNow(18, 'heavy 18, no DEX');
  await S.locator('.shield-btn').click();
  await acNow(20, 'shield +2');
  await num(S.locator('.shield-bonus-input'), 3);
  await acNow(21, 'shield +3');
  await tab('Character');
  await S.locator('[data-dm="fighting-style"]', { hasText: 'Defense' }).click();
  assert.deepEqual((await char(id.Brick)).fightingStyles, ['archery', 'defense']);
  await tab('Combat');
  await acNow(22, 'defense style +1 in armour');
  assert.match(await S.locator('.defense-formula__breakdown').textContent(), /\+1 defense style/);
  await shot('combat');
  await armour('None');
  await acNow(17, 'defense style needs armour: 10 + 4 + 3');

  // ════ 12. Weapons (Brick: STR 13, DEX 18, prof +2, archery) ════
  const hit = (n) => wcard(n).locator('.weapon-stat--atk .weapon-stat__number').textContent();
  const dmgOf = (n) => wcard(n).locator('.weapon-stat--dmg .weapon-stat__number').textContent();
  assert.equal(await hit('Longbow'), '+8', 'DEX 4 + prof 2 + archery 2');
  assert.match(await wcard('Longbow').locator('.weapon-card__formula').textContent(), /ARCHERY \+2/);
  assert.equal(await hit('Greatsword'), '+3');
  assert.equal(await dmgOf('Greatsword'), '2d6+1');
  assert.equal(await wcard('Greatsword').locator('.weapon-tag', { hasText: exact('2h') }).count(), 1);
  // Add
  await S.locator('.weapons-add-btn').click();
  let wf = S.locator('.weapon-card--new .weapon-form');
  const wField = (label) => wf.locator('.weapon-form__field', { has: page.locator('.weapon-form__label', { hasText: exact(label) }) });
  const wToggle = (label) => wf.locator('.weapon-form__toggle', { hasText: exact(label) }).locator('input');
  await wField('Name').locator('input').fill('Longsword');
  await wField('Dice').locator('input').fill('1d8');
  await wToggle('Versatile').check();
  await wField('2H Dice').locator('input').fill('1d10');
  await wField('Type').locator('input').fill('Slashing');
  await wField('Ability').locator('select').selectOption('str');
  await wField('Magic Bonus').locator('input').fill('1');
  await wf.locator('.weapon-form__save').click();
  const lsw = async () => (await char(id.Brick)).weapons.find((w) => w.name === 'Longsword');
  assert.deepEqual(
    (({ damageDice, versatile, versatileDice, damageType, stat, attackBonus, proficient, finesse, twoHanded, ranged }) => ({ damageDice, versatile, versatileDice, damageType, stat, attackBonus, proficient, finesse, twoHanded, ranged }))(await lsw()),
    { damageDice: '1d8', versatile: true, versatileDice: '1d10', damageType: 'Slashing', stat: 'str', attackBonus: 1, proficient: true, finesse: false, twoHanded: false, ranged: false },
    'weapon added',
  );
  assert.equal(await hit('Longsword'), '+4', 'STR 1 + prof 2 + magic 1');
  assert.equal(await dmgOf('Longsword'), '1d8+2', 'STR 1 + magic 1');
  await wcard('Longsword').locator('.grip-btn', { hasText: '2H' }).click();
  assert.equal(await dmgOf('Longsword'), '1d10+2', 'versatile two-handed dice');
  assert.match(await wcard('Longsword').locator('.weapon-card__formula').textContent(), /two-handed/);
  // Great Weapon Fighting and Two-Weapon Fighting (Character tab)
  await tab('Character');
  await S.locator('[data-dm="fighting-style"]', { hasText: 'Great Weapon' }).click();
  await S.locator('[data-dm="fighting-style"]', { hasText: 'Two-Weapon' }).click();
  await tab('Combat');
  const gwf = (n) => wcard(n).locator('.weapon-tag--gwf').count();
  assert.equal(await gwf('Greatsword'), 1, 'GWF on a two-handed weapon');
  assert.equal(await gwf('Longsword'), 0, 'not on a versatile weapon in one hand');
  await wcard('Longsword').locator('.grip-btn', { hasText: '2H' }).click();
  assert.equal(await gwf('Longsword'), 1, 'GWF on a versatile weapon in two hands');
  assert.equal(await gwf('Longbow'), 0);
  assert.equal(await wcard('Greatsword').locator('.weapon-stat--twf .weapon-stat__number').textContent(), '+1', 'offhand: ability modifier');
  assert.equal(await wcard('Longbow').locator('.weapon-stat--twf').count(), 0, 'no offhand for ranged');
  // Edit: finesse, not proficient, two-handed instead of versatile, damage type
  await wcard('Longsword').getByTitle('Edit').click();
  wf = wcard('Longsword').locator('.weapon-form');
  await wToggle('Finesse').check();
  await wToggle('Proficient').uncheck();
  await wToggle('Versatile').uncheck();
  await wToggle('Two-Handed').check();
  await wField('Type').locator('input').fill('Radiant');
  await wf.locator('.weapon-form__save').click();
  let w = await lsw();
  assert.deepEqual([w.finesse, w.proficient, w.versatile, w.twoHanded, w.damageType], [true, false, false, true, 'Radiant'], 'edit saved');
  assert.equal(await hit('Longsword'), '+5', 'finesse uses DEX 4, no prof, magic 1');
  assert.equal(await dmgOf('Longsword'), '1d8+5');
  assert.equal(await wcard('Longsword').locator('.weapon-stat--dmg .weapon-stat__label').textContent(), 'Radiant');
  for (const t of ['finesse', '2h', 'no prof', 'GWF']) assert.equal(await wcard('Longsword').locator('.weapon-tag', { hasText: exact(t) }).count(), 1, `tag ${t}`);
  // Edit: plain WIS weapon, ranged (archery, no GWF)
  await wcard('Longsword').getByTitle('Edit').click();
  wf = wcard('Longsword').locator('.weapon-form');
  await wToggle('Finesse').uncheck();
  await wToggle('Ranged').check();
  await wField('Ability').locator('select').selectOption('wis');
  await wf.locator('.weapon-form__save').click();
  w = await lsw();
  assert.deepEqual([w.stat, w.ranged], ['wis', true]);
  assert.equal(await hit('Longsword'), '+5', 'WIS 2 + magic 1 + archery 2');
  assert.equal(await gwf('Longsword'), 0, 'no GWF for ranged');
  // Remove
  await wcard('Longsword').getByTitle('Remove').click();
  assert.equal(await lsw(), undefined, 'weapon removed');
  // Extra Attack by class and level
  assert.equal(await S.locator('.extra-attack-banner').count(), 0, 'level 4 fighter: one attack');
  await tab('Character');
  await num(field('Level').locator('input'), 5);
  await tab('Combat');
  assert.equal(H.attacksPerAction(await char(id.Brick)), 2);
  assert.match(await S.locator('.extra-attack-banner').textContent(), /2 attacks/);
  await tab('Character');
  await num(field('Level').locator('input'), 11);
  await tab('Combat');
  assert.match(await S.locator('.extra-attack-banner').textContent(), /3 attacks/, 'level 11 fighter: three');
  await tab('Character');
  await num(field('Level').locator('input'), 4);

  // ════ 18. Inventory (Brick) ════
  await tab('Inventory');
  await num(S.locator('.gold-tracker__input'), 250);
  assert.equal((await char(id.Brick)).gold.gp, 250, 'gold held');
  await eventually(async () => assert.equal(await S.locator('[data-dm="sheet-gold"] input').inputValue(), '250', 'header gold follows'));
  await S.locator('.inv-add-input').fill('Ring of Warding');
  await S.locator('.inv-add-input').press('Enter');
  const item = async (n = 'Ring of Warding') => (await char(id.Brick)).inventory.find((i) => i.name === n);
  let it = await item();
  assert.deepEqual([it.quantity, it.valuegp, it.equipped, it.modifiers], [1, 0, false, []], 'item added');
  const irow = (n = 'Ring of Warding') => S.locator('.inv-row', { has: page.locator('.inv-row__name-btn', { hasText: n }) });
  const panel = irow().locator('.inv-edit-panel');
  await panel.waitFor(); // a new item opens for editing
  const pair = (label) => panel.locator('.inv-edit-pair', { hasText: label }).locator('input');
  await num(pair('Quantity'), 2);
  await num(pair('Value'), 50);
  await panel.locator('.inv-edit-textarea').fill('A plain silver band.');
  await panel.locator('.inv-edit-textarea').blur();
  it = await item();
  assert.deepEqual([it.quantity, it.valuegp, it.description], [2, 50, 'A plain silver band.']);
  assert.equal(await irow().locator('.inv-qty-val').textContent(), '×2');
  assert.equal(await irow().locator('.inv-row__value').textContent(), '50 gp');
  await irow().getByTitle('Increase quantity').click();
  assert.equal((await item()).quantity, 3);
  await irow().getByTitle('Decrease quantity').click();
  assert.equal((await item()).quantity, 2);
  assert.equal(await S.locator('.gold-tracker__items-value').textContent(), 'Items: 100 gp', 'total value = quantity × value');
  // Effects: add / mul / set, only while equipped
  await panel.locator('.inv-add-effect-btn').click();
  await panel.locator('.inv-add-effect-btn').click();
  await panel.locator('.inv-add-effect-btn').click();
  const eff = (i) => panel.locator('.inv-effect-row').nth(i);
  await eff(1).locator('.inv-effect-select--op').selectOption('mul');
  await num(eff(1).locator('.inv-effect-input'), 2);
  await eff(2).locator('.inv-effect-select').first().selectOption('abilities.str');
  await eff(2).locator('.inv-effect-select--op').selectOption('set');
  await num(eff(2).locator('.inv-effect-input'), 19);
  assert.deepEqual((await item()).modifiers, [
    { stat: 'ac', op: 'add', value: 1 }, { stat: 'ac', op: 'mul', value: 2 }, { stat: 'abilities.str', op: 'set', value: 19 },
  ]);
  await acNow(17, 'effects do nothing until equipped');
  await irow().locator('.inv-equip-btn').click();
  assert.equal((await item()).equipped, true);
  await acNow(36, '(17 + 1) × 2');
  await eff(1).locator('.inv-effect-select--op').selectOption('set');
  await num(eff(1).locator('.inv-effect-input'), 15);
  await acNow(15, 'set AC 15');
  assert.deepEqual(await irow().locator('.inv-mod-badge').allTextContents(), ['+1 AC', '=15 AC', '=19 STR']);
  await shot('inventory');
  await tab('Stats');
  assert.equal(await col('str').locator('[data-dm="ability-effective"]').textContent(), '19', 'STR set by the item');
  assert.equal(await col('str').locator('[data-dm="ability-mod"]').textContent(), '+4');
  await checkStats(await char(id.Brick));
  await tab('Inventory');
  await irow().locator('.inv-row__name-btn').click(); // reopen the edit panel
  await eff(2).locator('.inv-effect-remove').click();
  assert.equal((await item()).modifiers.length, 2, 'effect removed');
  await irow().locator('.inv-equip-btn').click();
  await acNow(17, 'unequipped');
  // Send to another character
  await panel.locator('.inv-send-btn', { hasText: 'Keswick Featherfinger' }).click();
  assert.equal(await item(), undefined, 'sent away');
  const sent = (await char(id.Keswick)).inventory.find((i) => i.name === 'Ring of Warding');
  assert.ok(sent && !sent.equipped && sent.quantity === 2 && sent.valuegp === 50, 'arrives unequipped with its details');
  // Remove
  await S.locator('.inv-add-input').fill('Rope');
  await S.locator('.inv-add-btn').click();
  await irow('Rope').locator('.inv-remove-btn').click();
  assert.equal(await item('Rope'), undefined, 'item removed');
  assert.equal(await S.locator('.gold-tracker__items-value').count(), 0, 'no items value left');

  // ════ 16. Character tab: identity on a new adventurer ════
  await page.locator('[data-dm="add-adventurer"]').click();
  await S.waitFor();
  const st = await appState(page);
  const nid = st.selectedId;
  assert.equal(st.characters.length, seed.characters.length + 1);
  await tab('Character');
  const fresh = async () => char(nid);
  await field('Class').locator('select').selectOption('Fighter');
  let n = await fresh();
  assert.deepEqual([n.class, n.hitDice.type, n.sneakAttack], ['Fighter', 'd10', false], 'class sets the hit die');
  await field('Subclass').locator('input').fill('Champion');
  await field('Race').locator('input').fill('Human');
  await num(field('Level').locator('input'), 5);
  await field('Background').locator('input').fill('Soldier');
  assert.equal(await field('Proficiency').locator('[data-dm="prof-bonus"]').textContent(), '+3');
  await S.locator('[data-dm="sheet-name"]').fill('Testy');
  await S.locator('[data-dm="fighting-style"]', { hasText: 'Dueling' }).click();
  n = await fresh();
  assert.deepEqual([n.name, n.subclass, n.race, n.level, n.background, n.fightingStyles], ['Testy', 'Champion', 'Human', 5, 'Soldier', ['dueling']]);
  assert.match(await S.locator('[data-dm="fighting-style"][aria-pressed="true"]').textContent(), /Dueling/);
  assert.equal(await S.locator('[data-dm="sheet-tagline"]').textContent(), 'Level 5 · Human · Fighter — Champion');
  await field('Class').locator('select').selectOption('Rogue');
  n = await fresh();
  assert.deepEqual([n.hitDice.type, n.sneakAttack], ['d8', true], 'rogue: d8 and sneak attack');
  assert.equal(await S.locator('[data-dm="fighting-styles"]').count(), 0, 'fighting styles are for fighters');
  await field('Class').locator('select').selectOption('Cleric');
  assert.equal((await fresh()).spellcastingAbility, 'wis', 'class sets the casting ability');
  assert.equal(await S.locator('[data-dm="sheet-hd"]').textContent(), '5d8');
  await row('Testy').waitFor();
});
