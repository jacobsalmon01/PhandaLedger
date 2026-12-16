#!/usr/bin/env node
/**
 * New DM screen: the inspector in the right panel (docs/dm-parity.md, "Inspector").
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-inspector.mjs
 *
 * Token (HP damage/heal for an enemy and a party member, conditions, hidden,
 * darkvision, height badge, 3D figure and facing, add to combat with the
 * batch option, remove), group (count, add skipping party and added ones,
 * reveal/hide, remove with confirm, clear), spell template and light source.
 * Screenshots: tmp/screenshots/dm-inspector-*.
 */
import { runCheck, loadGruddHaug, shotBoth, appState, mapState, assert } from './dm-lib.mjs';

await runCheck('dm-inspector', async ({ page }) => {
  await loadGruddHaug(page);
  const insp = page.locator('[data-dm="inspector-token"]');
  // Tokens are relabelled when they join the combat board, so follow them by id
  const ids = Object.fromEntries((await mapState(page)).tokens.map((t) => [t.label, t.id]));
  const tok = async (label) => (await mapState(page)).tokens.find((t) => t.id === ids[label]);
  const el = (label) => page.locator(`.bm-token[data-token-id="${ids[label]}"]`);
  const select = async (label) => { await el(label).click({ force: true }); await insp.waitFor(); };

  assert.equal(await page.locator('[data-dm="inspector-empty"]').count(), 1, 'empty state with nothing selected');

  // ── Enemy token: name, hidden, height, darkvision ──
  await select('Orc 1');
  assert.equal(await page.locator('[data-dm="inspector-name"]').innerText(), 'Orc 1');
  assert.match(await insp.innerText(), /Not on the combat board/);
  await page.locator('[data-dm="inspector-hidden"]').selectOption('hidden');
  assert.equal((await tok('Orc 1')).hidden, true, 'hidden from players');
  assert.equal(await el('Orc 1').evaluate((el) => el.className.includes('hidden')), true, 'map marks it hidden');
  await page.locator('[data-dm="inspector-hidden"]').selectOption('visible');
  assert.ok(!(await tok('Orc 1')).hidden, 'visible again');

  const elev = page.locator('[data-dm="inspector-elevation"]');
  const badgesBefore = await page.locator('.bm-token__elev').count();
  await elev.fill('15');
  assert.equal((await tok('Orc 1')).elevation, 15, 'height saved');
  assert.equal(await page.locator('.bm-token__elev').count(), badgesBefore + 1, 'height badge on the map');
  await elev.fill('');
  assert.equal((await tok('Orc 1')).elevation, undefined, 'height cleared');

  const dv = page.locator('[data-dm="inspector-darkvision"]');
  assert.match(await dv.getAttribute('placeholder'), /none/, 'enemy has no sheet darkvision to inherit');
  await dv.fill('60');
  assert.equal((await tok('Orc 1')).darkvision, 60, 'darkvision override');
  await dv.fill('');
  assert.equal((await tok('Orc 1')).darkvision, undefined, 'blank inherits');

  // ── 3D figure, facing, asleep/alert/never turns ──
  const fig = page.locator('[data-dm="inspector-figure"]');
  await fig.waitFor();
  const kinds = await fig.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  assert.ok(kinds.length > 0, 'figure kinds from the 3D model');
  const current = await fig.inputValue();
  const kind = kinds.find((k) => k !== current) ?? kinds[0];
  await fig.selectOption(kind);
  assert.equal((await tok('Orc 1')).kind, kind, 'figure saved');
  await page.locator('[data-dm="inspector-facing"] button', { hasText: /^E$/ }).click();
  assert.equal((await tok('Orc 1')).facing, 90, 'facing east');
  for (const [text, field] of [['Asleep', 'asleep'], ['Alert', 'alert'], ['Never turns', 'pinned']]) {
    const box = page.locator('[data-dm="inspector-facing"] label', { hasText: text }).locator('input');
    await box.check();
    assert.equal((await tok('Orc 1'))[field], true, `${text} on`);
    await box.uncheck();
    assert.ok(!(await tok('Orc 1'))[field], `${text} off`);
  }
  await shotBoth(page, 'inspector-token');

  // ── Add to combat board: just this one ──
  await page.locator('[data-dm="inspector-promote"]').click();
  const form = page.locator('[data-dm="promote-form"]');
  const batchBox = form.locator('label', { hasText: /^All \d+/ });
  assert.equal(await batchBox.count(), 1, 'offers all matching tokens');
  await batchBox.locator('input').uncheck();
  await form.getByLabel('Name on the combat board').fill('Orc');
  await form.getByLabel('Initiative').fill('14');
  await form.getByLabel('Hit points').fill('15');
  await form.getByRole('button', { name: 'Add to combat' }).click();
  let st = await appState(page);
  assert.equal(st.initiative.length, 1, 'one added');
  const orc1Entry = st.initiative[0];
  assert.deepEqual([orc1Entry.initiative, orc1Entry.hp, orc1Entry.maxHp], [14, 15, 15]);
  assert.equal((await tok('Orc 1')).initiativeEntryId, orc1Entry.id, 'token linked');
  assert.match(await insp.innerText(), /On the combat board/);

  // ── HP: Damage, Heal, Enter ──
  const amount = page.locator('[data-dm="inspector-amount"]');
  const hp = page.locator('[data-dm="inspector-hp"]');
  await amount.fill('4'); await insp.getByRole('button', { name: 'Damage' }).click();
  assert.equal(await hp.innerText(), '11');
  await amount.fill('2'); await insp.getByRole('button', { name: 'Heal' }).click();
  assert.equal(await hp.innerText(), '13');
  await amount.fill('3'); await amount.press('Enter');
  assert.equal(await hp.innerText(), '10', 'Enter applies damage');
  assert.equal((await appState(page)).initiative[0].hp, 10, 'saved on the entry');

  // ── Conditions on the combat entry ──
  await page.locator('[data-dm="inspector-cond-add"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Prone"] [data-dm="cond-toggle"]').click();
  await page.locator('[data-dm="cond-done"]').click();
  assert.deepEqual((await appState(page)).initiative[0].conditions.map((c) => c.name), ['Prone']);
  await insp.getByTitle('Remove Prone').click();
  assert.deepEqual((await appState(page)).initiative[0].conditions ?? [], [], 'condition removed');

  // ── Batch: all remaining matching tokens ──
  await select('Orc 2');
  await page.locator('[data-dm="inspector-promote"]').click();
  const n = Number((await batchBox.innerText()).match(/All (\d+)/)[1]);
  assert.ok(n >= 4, 'remaining orcs offered together');
  assert.equal(await form.getByLabel('Name on the combat board').inputValue(), 'Orc', 'suggests the shared name');
  await form.getByLabel('Initiative').fill('9');
  await form.getByRole('button', { name: `Add ${n} to combat` }).click();
  st = await appState(page);
  assert.equal(st.initiative.length, 1 + n, 'batch added');
  assert.equal((await mapState(page)).tokens.filter((t) => /^Orc \d+$/.test(t.label) && t.initiativeEntryId).length, 0, 'relabelled');
  assert.equal((await mapState(page)).tokens.filter((t) => t.initiativeEntryId).length, 1 + n, 'all linked');

  // ── Party token: HP and conditions reach the character ──
  await page.locator('[data-dm="add-token"]').click();
  await page.locator('[data-dm="add-token-menu"] [data-dm="add-party"] button').first().click();
  await page.keyboard.press('Escape');
  const pcTok = (await mapState(page)).tokens.find((t) => t.characterId);
  ids[pcTok.label] = pcTok.id;
  const ch0 = st.characters.find((c) => c.id === pcTok.characterId);
  await select(pcTok.label);
  assert.equal(await page.locator('[data-dm="inspector-name"]').innerText(), ch0.name);
  assert.match(await insp.innerText(), /party/);
  assert.match(await page.locator('[data-dm="inspector-darkvision"]').getAttribute('placeholder'), /from sheet/, 'inherits from the character');
  await amount.fill('3'); await insp.getByRole('button', { name: 'Damage' }).click();
  let pc = (await appState(page)).characters.find((c) => c.id === ch0.id);
  assert.equal(pc.hp.current, Math.max(0, ch0.hp.current - Math.max(0, 3 - ch0.hp.temp)), 'damage reaches the sheet');
  await amount.fill('3'); await insp.getByRole('button', { name: 'Heal' }).click();
  pc = (await appState(page)).characters.find((c) => c.id === ch0.id);
  assert.equal(pc.hp.current, Math.min(ch0.hp.max, Math.max(0, ch0.hp.current - Math.max(0, 3 - ch0.hp.temp)) + 3), 'heal reaches the sheet');
  await page.locator('[data-dm="inspector-cond-add"]').click();
  await page.locator('[data-dm="cond-row"][data-name="Poisoned"] [data-dm="cond-toggle"]').click();
  await page.locator('[data-dm="cond-done"]').click();
  pc = (await appState(page)).characters.find((c) => c.id === ch0.id);
  assert.ok(pc.conditions.some((c) => c.name === 'Poisoned'), 'condition on the character');
  assert.equal(await insp.getByRole('button', { name: 'Open character sheet' }).count(), 1);
  assert.equal(await page.locator('[data-dm="inspector-promote"]').count(), 0, 'party tokens are not promoted');

  // ── Group: count, add skips party and added, reveal/hide, remove with confirm, clear ──
  await select('Hruk');
  await page.keyboard.down('Shift');
  await el('Orc 1').click({ force: true });
  await el(pcTok.label).click({ force: true });
  await page.keyboard.up('Shift');
  const group = page.locator('[data-dm="inspector-group"]');
  await group.waitFor();
  assert.equal(await page.locator('[data-dm="group-count"]').innerText(), '3');
  await shotBoth(page, 'inspector-group');
  await group.getByRole('button', { name: 'Add group to combat board' }).click();
  const before = (await appState(page)).initiative.length;
  await form.getByRole('button', { name: 'Add to combat' }).click(); // only Hruk: the party member and Orc 1 are skipped
  st = await appState(page);
  assert.equal(st.initiative.length, before + 1, 'skips party and already-added tokens');
  assert.ok((await tok('Hruk')).initiativeEntryId, 'Hruk linked');
  const hideBtn = group.getByRole('button', { name: 'Hide group' });
  await hideBtn.click();
  const trio = async () => Promise.all(['Hruk', 'Orc 1', pcTok.label].map(tok));
  assert.ok((await trio()).every((t) => t.hidden), 'hidden together');
  await group.getByRole('button', { name: 'Reveal group' }).click();
  assert.ok((await trio()).every((t) => !t.hidden), 'revealed together');
  await group.getByRole('button', { name: 'Clear selection' }).click();
  assert.equal(await group.count(), 0, 'clear');
  await select('Orc 3');
  await page.keyboard.down('Shift');
  await el('Orc 4').click({ force: true });
  await page.keyboard.up('Shift');
  await group.getByRole('button', { name: 'Remove group' }).click();
  const confirmRemove = group.getByRole('button', { name: 'Remove 2?' });
  assert.equal(await confirmRemove.count(), 1, 'asks first');
  const tokCount = (await mapState(page)).tokens.length;
  await confirmRemove.click();
  const ts = (await mapState(page)).tokens;
  assert.equal(ts.length, tokCount - 2, 'both removed');
  assert.ok(!ts.some((t) => t.id === ids['Orc 3'] || t.id === ids['Orc 4']));

  // ── Remove one token, set apart at the bottom ──
  await select('Orc 5');
  const removeBtn = page.locator('[data-dm="inspector-remove"]');
  const [rb, promoteRow] = [await removeBtn.boundingBox(), await insp.getByRole('button', { name: /Hide|Reveal/ }).boundingBox()];
  assert.ok(rb.y > promoteRow.y + promoteRow.height + 8, 'remove sits apart below the everyday buttons');
  await removeBtn.click();
  assert.ok(!(await mapState(page)).tokens.some((t) => t.id === ids['Orc 5']), 'removed from the map');
  assert.equal(await page.locator('[data-dm="inspector-empty"]').count(), 1, 'inspector empties');

  // ── Spell template ──
  await page.locator('[data-dm="add-aoe"]').click();
  await page.locator('[data-dm="place-aoe"]').click();
  const tpl = page.locator('.bm-template').first();
  // the party token sits at the template's centre (both placed mid-view), so press near its edge
  const tb = await tpl.boundingBox();
  await page.mouse.click(tb.x + tb.width * 0.2, tb.y + tb.height / 2);
  const ti = page.locator('[data-dm="inspector-template"]');
  await ti.waitFor();
  await ti.getByLabel('Shape').selectOption('cone');
  await ti.getByLabel('Size (ft)').fill('30');
  const colours = ti.locator('button[aria-label^="Colour"]');
  await colours.nth(1).click();
  const colour = await colours.nth(1).getAttribute('data-color');
  await ti.getByLabel('Rotation (degrees)').focus();
  await page.keyboard.press('End');
  let t = (await mapState(page)).templates[0];
  assert.deepEqual([t.type, t.size, t.color, t.rotation], ['cone', 30, colour, 359], 'template edited');
  await shotBoth(page, 'inspector-template');
  await ti.getByRole('button', { name: 'Remove' }).click();
  assert.equal((await mapState(page)).templates.length, 0, 'template removed');

  // ── Light source ──
  await page.keyboard.press('l');
  const lights = (await mapState(page)).lightSources.length;
  await page.locator('.bm-light-source').first().click({ force: true });
  const li = page.locator('[data-dm="inspector-light"]');
  await li.waitFor();
  await li.getByLabel('Light label').fill('Brazier');
  await li.getByLabel('Bright radius (ft)').fill('10');
  await li.getByLabel('Dim radius (ft)').fill('25');
  const hruk = await tok('Hruk');
  await li.getByLabel('Attach to token').selectOption(hruk.id);
  const ls = (await mapState(page)).lightSources.find((l) => l.label === 'Brazier');
  assert.deepEqual([ls.brightRadius, ls.dimRadius, ls.attachedTokenId], [10, 25, hruk.id], 'light edited and carried');
  await shotBoth(page, 'inspector-light');
  await li.getByRole('button', { name: 'Remove' }).click();
  assert.equal((await mapState(page)).lightSources.length, lights - 1, 'light removed');
});
