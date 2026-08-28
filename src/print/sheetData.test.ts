import { describe, it, expect } from 'vitest';
import { createCharacter, type Character } from '../types/character';
import { buildSheetData, firstSentence, stripHtml, signed } from './sheetData';

function fighter(): Character {
  const ch = createCharacter('Brick');
  ch.class = 'Fighter';
  ch.level = 5;
  ch.abilities = { str: 12, dex: 18, con: 14, int: 10, wis: 14, cha: 8 };
  ch.fightingStyles = ['archery'];
  ch.saveProficiencies = ['str', 'con'];
  ch.skillProficiencies = ['perception', 'stealth'];
  ch.weapons = [
    { id: 'w1', name: 'Longbow', attackBonus: 0, damageDice: '1d8', versatile: false, versatileDice: '', twoHanded: true, damageType: 'Piercing', stat: 'dex', finesse: false, ranged: true, proficient: true },
    { id: 'w2', name: 'Rapier', attackBonus: 1, damageDice: '1d8', versatile: false, versatileDice: '', twoHanded: false, damageType: 'Piercing', stat: 'str', finesse: true, ranged: false, proficient: true },
    { id: 'w3', name: 'Quarterstaff', attackBonus: 0, damageDice: '1d6', versatile: true, versatileDice: '1d8', twoHanded: false, damageType: 'Bludgeoning', stat: 'str', finesse: false, ranged: false, proficient: false },
  ];
  return ch;
}

const AT = new Date('2026-08-26T12:00:00');

describe('buildSheetData', () => {
  it('computes attacks with archery, finesse, versatile, and non-proficient weapons', () => {
    const d = buildSheetData(fighter(), { printedAt: AT });
    const [bow, rapier, staff] = d.attacks;
    // DEX +4, prof +3, archery +2
    expect(bow.toHit).toBe('+9');
    expect(bow.damage).toBe('1d8+4');
    expect(bow.tags).toContain('ranged');
    // finesse picks DEX (+4) over STR (+1); +1 magic → +4+3+1
    expect(rapier.toHit).toBe('+8');
    expect(rapier.damage).toBe('1d8+5');
    expect(rapier.tags).toContain('finesse');
    // STR +1, no proficiency
    expect(staff.toHit).toBe('+1');
    expect(staff.alt).toBe('1d8+1 two-handed');
    expect(staff.tags).toContain('no prof');
    expect(d.attacksPerAction).toBe(2);
    expect(d.features[0]).toMatch(/Archery/);
  });

  it('derives saves, skills, passive perception, and coins', () => {
    const d = buildSheetData(fighter(), { printedAt: AT });
    expect(d.saves.find((s) => s.key === 'STR')).toMatchObject({ prof: true, bonus: '+4' });
    expect(d.saves.find((s) => s.key === 'DEX')).toMatchObject({ prof: false, bonus: '+4' });
    const perception = d.skills.find((s) => s.label === 'Perception')!;
    expect(perception).toMatchObject({ prof: 1, bonus: '+5', ability: 'WIS' });
    expect(d.stats.passivePerception).toBe(15);
    expect(d.stats.prof).toBe('+3');
    expect(d.stats.ac).toBe(14);
    expect(d.stats.initiative).toBe('+4');
    expect(d.stats.hitDice).toBe('5d8');
    expect(d.subtitle).toBe('Level 5 · Fighter');
    expect(d.printedAt).toBe('August 26, 2026');
    expect(d.spellcasting).toBeNull();
  });

  it('adds Aura of Protection to every save for a level 6+ paladin', () => {
    const ch = createCharacter('Jarmold');
    ch.class = 'Paladin';
    ch.level = 6;
    ch.abilities.cha = 16;
    const d = buildSheetData(ch, { printedAt: AT });
    expect(d.saves.every((s) => s.bonus === '+3' || s.bonus === '+6')).toBe(true);
    expect(d.saveNote).toMatch(/\+3/);
  });

  it('builds spellcasting with only configured slot levels and cleaned durations', () => {
    const ch = createCharacter('Oaf');
    ch.class = 'Wizard';
    ch.level = 5;
    ch.spellcastingAbility = 'int';
    ch.abilities.int = 18;
    ch.spellSlots = [{ max: 4, used: 1 }, { max: 3, used: 0 }, { max: 2, used: 2 }, { max: 0, used: 0 }];
    ch.spells = [
      { id: 's1', name: 'Fire Bolt', level: 0, concentration: false, duration: 'Instantaneous', durationRounds: 0, castingTime: '1 action', notes: '', description: '<p>Hurl fire. This spell\'s damage increases by 1d10 when you reach 5th level.</p>', prepared: true, alwaysPrepared: false, fromItem: false, itemChargesEmpty: false, active: false, roundsRemaining: 0 },
      { id: 's2', name: 'Web', level: 2, concentration: true, duration: 'Concentration, up to 1 hour', durationRounds: 0, castingTime: '1 action', notes: '', description: '<p>Sticky webs fill a 20-foot cube. Creatures must save.</p>', prepared: false, alwaysPrepared: false, fromItem: false, itemChargesEmpty: false, active: false, roundsRemaining: 0 },
    ];
    const d = buildSheetData(ch, { printedAt: AT });
    expect(d.spellcasting).toEqual({
      ability: 'INT',
      dc: 15,
      attack: '+7',
      slots: [{ level: 1, max: 4 }, { level: 2, max: 3 }, { level: 3, max: 2 }],
    });
    expect(d.spells[0].notes).toBe('2d10 · Hurl fire.');
    expect(d.spells[1]).toMatchObject({ conc: true, duration: 'Up to 1 hour', always: false, notes: 'Sticky webs fill a 20-foot cube.' });
    // Per-level snapshot: nothing consumable leaks into the data.
    expect(JSON.stringify(d)).not.toMatch(/"used"|"prepared"|"current"/);
  });

  it('applies equipped item modifiers and formats inventory and gold', () => {
    const ch = createCharacter('Dain');
    ch.abilities.str = 10;
    ch.inventory = [
      { id: 'i1', name: 'Gauntlets of Ogre Power', quantity: 1, description: '', valuegp: 0, equipped: true, modifiers: [{ stat: 'abilities.str', op: 'set', value: 19 }] },
      { id: 'i2', name: 'Ring of Protection', quantity: 1, description: '<b>+1</b> to AC and saves.', valuegp: 3500, equipped: false, modifiers: [{ stat: 'ac', op: 'add', value: 1 }] },
      { id: 'i3', name: 'Rations', quantity: 10, description: '', valuegp: 0.5, equipped: false, modifiers: [] },
    ];
    ch.gold = { cp: 1, sp: 2, ep: 3, gp: 4, pp: 5 };
    const d = buildSheetData(ch, { printedAt: AT });
    expect(d.abilities[0]).toMatchObject({ key: 'STR', score: 19, mod: '+4' });
    expect(d.stats.ac).toBe(10); // ring not equipped
    expect(d.inventory[0].mods).toBe('STR = 19');
    expect(d.inventory[1]).toMatchObject({ value: '3500 gp', mods: 'AC +1', note: '+1 to AC and saves.', equipped: false });
    expect(d.inventory[2].value).toBe('5 sp');
    expect(d.gold).toEqual({ pp: 5, gp: 4, ep: 3, sp: 2, cp: 1 });
  });

  it('marks dead characters and omits per-session state', () => {
    const ch = createCharacter('Ghost');
    ch.conditions = [{ name: 'Poisoned', rounds: 2 }, { name: 'Exhaustion 3' }];
    ch.dead = true;
    ch.hp = { current: 3, max: 30, temp: 5 };
    ch.deathSaves = { successes: 0, failures: 3 };
    ch.inspiration = true;
    const d = buildSheetData(ch, { printedAt: AT });
    expect(d.dead).toBe(true);
    expect(d.hp).toEqual({ max: 30 });
    expect(d).not.toHaveProperty('conditions');
    expect(d).not.toHaveProperty('deathSaves');
    expect(d).not.toHaveProperty('inspiration');
  });

  it('survives characters from older saves with missing fields', () => {
    const ch = createCharacter('Old');
    // Simulate a pre-migration record.
    const partial = { ...ch } as Partial<Character>;
    delete partial.resources;
    delete partial.gold;
    delete partial.deathSaves;
    delete partial.hitDice;
    delete partial.conditions;
    delete partial.weapons;
    delete partial.spells;
    const d = buildSheetData(partial as Character, { printedAt: AT });
    expect(d.resources).toEqual([]);
    expect(d.gold.gp).toBe(0);
    expect(d.stats.hitDice).toBe('1d8');
    // No undefined leaks: every value must survive JSON round-trip unchanged.
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });

  it('flags large resource pools as numeric rather than pips', () => {
    const ch = createCharacter('Monk');
    ch.resources = [
      { id: 'r1', name: 'Ki', description: '', max: 12, used: 3, recharge: 'short' },
      { id: 'r2', name: 'Rage', description: '', max: 3, used: 0, recharge: 'long' },
    ];
    const d = buildSheetData(ch, { printedAt: AT });
    expect(d.resources[0]).toMatchObject({ pips: false, recharge: 'Short rest' });
    expect(d.resources[1]).toMatchObject({ pips: true, recharge: 'Long rest' });
  });
});

describe('helpers', () => {
  it('signed', () => {
    expect(signed(0)).toBe('+0');
    expect(signed(-2)).toBe('-2');
  });
  it('stripHtml collapses tags and entities', () => {
    expect(stripHtml('<p>A &amp; B</p><br><p>C</p>')).toBe('A & B C');
  });
  it('firstSentence truncates long sentences at a word boundary', () => {
    const long = 'This is a very long first sentence that keeps going and going without ever reaching a full stop for quite a while indeed.';
    const s = firstSentence(long, 40);
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.endsWith('…')).toBe(true);
    expect(firstSentence('Short. Then more.')).toBe('Short.');
  });
});
