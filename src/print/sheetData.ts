/**
 * sheetData.ts
 *
 * Turns a `Character` into the flat, print-ready JSON that `sheet.typ` reads.
 * All D&D math happens here, in TypeScript, so the Typst template only lays
 * things out. Nothing here touches React, the DOM, or the store.
 *
 * Design rule for the printed sheet: it is a per-level snapshot, not a
 * per-session one. Permanent values (scores, max HP, slot counts, known spells)
 * are printed; consumable state (current HP, spent slots, used resources,
 * conditions, death saves, inspiration, prepared-today) is deliberately left
 * out so every box prints empty for pencil.
 */

import {
  type Character,
  type AbilityScores,
  type FightingStyle,
  type Weapon,
  abilityMod,
  profBonus,
  calcEffectiveAC,
  applyModifiers,
  skillProfMult,
  spellAttackBonus,
  spellSaveDC,
  attacksPerAction,
  auraOfProtectionBonus,
  cantripScaledDice,
  formatSpellComponents,
  RESOURCE_PIP_LIMIT,
} from '../types/character';

// ── Output types ─────────────────────────────────────────────────────────────

export interface SheetAbility {
  key: string;     // "STR"
  label: string;   // "Strength"
  score: number;
  mod: string;     // "+3"
}

export interface SheetSave {
  key: string;
  label: string;
  prof: boolean;
  bonus: string;
}

export interface SheetSkill {
  label: string;
  ability: string;   // "DEX"
  prof: 0 | 1 | 2;   // none / proficient / expertise
  bonus: string;
}

export interface SheetAttack {
  name: string;
  toHit: string;     // "+7"
  damage: string;    // "1d8+4"
  type: string;      // "slashing"
  alt: string;       // "1d10+4 two-handed" or ""
  tags: string[];    // "finesse", "ranged", "sneak 2d6", "GWF", "no prof"
}

export interface SheetResource {
  name: string;
  max: number;
  recharge: string;  // "Short rest" | "Long rest" | "Manual"
  pips: boolean;     // true → print tally boxes; false → numeric blank
}

export interface SheetSlot {
  level: number;
  max: number;
}

export interface SheetSpell {
  level: number;
  name: string;
  always: boolean;   // always prepared (class/subclass feature)
  item: boolean;     // granted by a magic item
  time: string;
  range: string;
  duration: string;
  conc: boolean;
  ritual: boolean;
  comps: string;
  notes: string;
}

export interface SheetItem {
  qty: number;
  name: string;
  equipped: boolean;
  value: string;   // "15 gp" or ""
  mods: string;    // "AC +1 · STR set 19" or ""
  note: string;
}

export interface SheetData {
  printedAt: string;
  name: string;
  subtitle: string;      // "Level 4 · Hill Dwarf · Cleric (Life Domain) · Acolyte"
  level: number;
  dead: boolean;

  stats: {
    ac: number;
    initiative: string;
    speed: number;
    prof: string;
    passivePerception: number;
    darkvision: number;
    hitDice: string;         // "4d8"
  };

  abilities: SheetAbility[];
  saves: SheetSave[];
  saveNote: string;          // "Aura of Protection: +3 to all saves" or ""
  skills: SheetSkill[];

  hp: { max: number };

  attacks: SheetAttack[];
  attacksPerAction: number;
  features: string[];

  resources: SheetResource[];

  spellcasting: {
    ability: string;
    dc: number;
    attack: string;
    slots: SheetSlot[];
  } | null;
  spells: SheetSpell[];

  inventory: SheetItem[];
  gold: { pp: number; gp: number; ep: number; sp: number; cp: number };
  notes: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

const ABILITIES: { key: keyof AbilityScores; abbr: string; label: string }[] = [
  { key: 'str', abbr: 'STR', label: 'Strength' },
  { key: 'dex', abbr: 'DEX', label: 'Dexterity' },
  { key: 'con', abbr: 'CON', label: 'Constitution' },
  { key: 'int', abbr: 'INT', label: 'Intelligence' },
  { key: 'wis', abbr: 'WIS', label: 'Wisdom' },
  { key: 'cha', abbr: 'CHA', label: 'Charisma' },
];

const SKILLS: { key: string; label: string; ability: keyof AbilityScores }[] = [
  { key: 'acrobatics',     label: 'Acrobatics',      ability: 'dex' },
  { key: 'animalHandling', label: 'Animal Handling', ability: 'wis' },
  { key: 'arcana',         label: 'Arcana',          ability: 'int' },
  { key: 'athletics',      label: 'Athletics',       ability: 'str' },
  { key: 'deception',      label: 'Deception',       ability: 'cha' },
  { key: 'history',        label: 'History',         ability: 'int' },
  { key: 'insight',        label: 'Insight',         ability: 'wis' },
  { key: 'intimidation',   label: 'Intimidation',    ability: 'cha' },
  { key: 'investigation',  label: 'Investigation',   ability: 'int' },
  { key: 'medicine',       label: 'Medicine',        ability: 'wis' },
  { key: 'nature',         label: 'Nature',          ability: 'int' },
  { key: 'perception',     label: 'Perception',      ability: 'wis' },
  { key: 'performance',    label: 'Performance',     ability: 'cha' },
  { key: 'persuasion',     label: 'Persuasion',      ability: 'cha' },
  { key: 'religion',       label: 'Religion',        ability: 'int' },
  { key: 'sleightOfHand',  label: 'Sleight of Hand', ability: 'dex' },
  { key: 'stealth',        label: 'Stealth',         ability: 'dex' },
  { key: 'survival',       label: 'Survival',        ability: 'wis' },
];

const STAT_LABELS: Record<string, string> = {
  'ac': 'AC',
  'speed': 'Speed',
  'initiative': 'Init',
  'hp.max': 'Max HP',
  'abilities.str': 'STR',
  'abilities.dex': 'DEX',
  'abilities.con': 'CON',
  'abilities.int': 'INT',
  'abilities.wis': 'WIS',
  'abilities.cha': 'CHA',
};

const RECHARGE_LABELS = { short: 'Short rest', long: 'Long rest', manual: 'Manual' } as const;

// ── Helpers ──────────────────────────────────────────────────────────────────

export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/** Strip HTML tags and collapse whitespace. */
export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h\d)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** First sentence of a description, capped to `max` characters. */
export function firstSentence(text: string, max = 110): string {
  const clean = stripHtml(text);
  if (!clean) return '';
  const m = clean.match(/^.*?[.!?](?=\s|$)/);
  let s = m ? m[0] : clean;
  if (s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return s;
}

function sneakDice(level: number): string {
  return `${Math.ceil(level / 2)}d6`;
}

function effectiveAbility(ch: Character, key: keyof AbilityScores): number {
  return applyModifiers(ch.abilities[key], ch.inventory, `abilities.${key}`);
}

function buildAttack(ch: Character, w: Weapon, styles: FightingStyle[]): SheetAttack {
  const str = abilityMod(effectiveAbility(ch, 'str'));
  const dex = abilityMod(effectiveAbility(ch, 'dex'));
  const statKey: keyof AbilityScores = w.finesse ? (str >= dex ? 'str' : 'dex') : w.stat;
  const statMod = abilityMod(effectiveAbility(ch, statKey));
  const prof = w.proficient ? profBonus(ch.level) : 0;
  const archery = styles.includes('archery') && w.ranged ? 2 : 0;
  const toHit = statMod + prof + w.attackBonus + archery;

  const meleeCount = ch.weapons.filter((x) => !x.ranged).length;
  const dueling = styles.includes('dueling') && !w.ranged && meleeCount === 1 ? 2 : 0;
  const dmgBonus = statMod + w.attackBonus + dueling;
  const dmg = (dice: string) => `${dice}${dmgBonus !== 0 ? signed(dmgBonus) : ''}`;

  const gwf = styles.includes('great-weapon') && !w.ranged && (w.twoHanded || w.versatile);

  const tags: string[] = [];
  if (w.finesse) tags.push('finesse');
  if (w.ranged) tags.push('ranged');
  if (w.twoHanded) tags.push('two-handed');
  if (!w.proficient) tags.push('no prof');
  if (gwf) tags.push('GWF');
  if (ch.sneakAttack && (w.finesse || w.ranged)) tags.push(`sneak ${sneakDice(ch.level)}`);
  if (styles.includes('two-weapon') && !w.ranged) tags.push(`off-hand ${signed(statMod)}`);

  return {
    name: w.name || 'Unnamed',
    toHit: signed(toHit),
    damage: dmg(w.damageDice || '—'),
    type: (w.damageType || '').toLowerCase(),
    alt: w.versatile && w.versatileDice ? `${dmg(w.versatileDice)} two-handed` : '',
    tags,
  };
}

function formatGp(v: number): string {
  if (!v) return '';
  if (v >= 1) return `${Number.isInteger(v) ? v : v.toFixed(1)} gp`;
  if (v >= 0.1) return `${Math.round(v * 10)} sp`;
  return `${Math.round(v * 100)} cp`;
}

function describeMods(item: Character['inventory'][number]): string {
  return item.modifiers
    .map((m) => {
      const label = STAT_LABELS[m.stat] ?? m.stat;
      if (m.op === 'add') return `${label} ${signed(m.value)}`;
      if (m.op === 'mul') return `${label} ×${m.value}`;
      return `${label} = ${m.value}`;
    })
    .join(' · ');
}

const FEATURE_TEXT: Record<FightingStyle, string> = {
  'archery': 'Fighting Style — Archery: +2 to ranged weapon attacks',
  'defense': 'Fighting Style — Defense: +1 AC while wearing armor',
  'dueling': 'Fighting Style — Dueling: +2 damage with one one-handed melee weapon',
  'great-weapon': 'Fighting Style — Great Weapon: reroll 1s and 2s on two-handed damage dice',
  'protection': 'Fighting Style — Protection: reaction, impose disadvantage on an attack vs. an ally within 5 ft',
  'two-weapon': 'Fighting Style — Two-Weapon: add ability modifier to off-hand damage',
};

export function formatPrintDate(d: Date): string {
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
}

// ── Main builder ─────────────────────────────────────────────────────────────

export interface BuildOptions {
  printedAt?: Date;
}

export function buildSheetData(ch: Character, opts: BuildOptions = {}): SheetData {
  const pb = profBonus(ch.level);
  const isFighter = ch.class.toLowerCase().includes('fighter');
  const styles: FightingStyle[] = isFighter ? (ch.fightingStyles ?? []) : [];
  const aura = auraOfProtectionBonus(ch);

  const abilities: SheetAbility[] = ABILITIES.map((a) => {
    const score = effectiveAbility(ch, a.key);
    return { key: a.abbr, label: a.label, score, mod: signed(abilityMod(score)) };
  });

  const saves: SheetSave[] = ABILITIES.map((a) => {
    const prof = ch.saveProficiencies.includes(a.key);
    const bonus = abilityMod(effectiveAbility(ch, a.key)) + (prof ? pb : 0) + aura;
    return { key: a.abbr, label: a.label, prof, bonus: signed(bonus) };
  });

  const skills: SheetSkill[] = SKILLS.map((s) => {
    const mult = skillProfMult(ch, s.key) as 0 | 1 | 2;
    const bonus = abilityMod(effectiveAbility(ch, s.ability)) + mult * pb;
    return { label: s.label, ability: s.ability.toUpperCase(), prof: mult, bonus: signed(bonus) };
  });

  const perception = skills.find((s) => s.label === 'Perception')!;
  const initiative = applyModifiers(abilityMod(effectiveAbility(ch, 'dex')) + ch.initiative, ch.inventory, 'initiative');

  const features: string[] = [];
  for (const s of styles) features.push(FEATURE_TEXT[s]);
  if (ch.sneakAttack) features.push(`Sneak Attack ${sneakDice(ch.level)} — once per turn, with advantage or an ally adjacent to the target (finesse or ranged weapon)`);
  if (aura > 0) features.push(`Aura of Protection — ${signed(aura)} to saving throws for you and allies within 10 ft`);

  const slots = ch.spellSlots ?? [];
  const hasSlots = slots.some((s) => s.max > 0);
  const isCaster = hasSlots || (ch.spells ?? []).length > 0;

  const spellcasting = isCaster
    ? {
        ability: ch.spellcastingAbility.toUpperCase(),
        dc: spellSaveDC(ch),
        attack: signed(spellAttackBonus(ch)),
        slots: slots
          .map((s, i) => ({ level: i + 1, max: s.max }))
          .filter((s) => s.max > 0),
      }
    : null;

  const spells: SheetSpell[] = [...(ch.spells ?? [])]
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
    .map((s) => {
      const notes = s.notes?.trim() || firstSentence(s.description || '');
      const dice = s.level === 0 ? cantripScaledDice(s.description || '', ch.level) : '';
      // The app's duration strings already say "Concentration, up to …"; the
      // sheet marks concentration with (C) instead, so drop the prefix.
      const duration = (s.duration || '').replace(/^concentration,?\s*/i, '').replace(/^up to/i, 'Up to');
      return {
        level: s.level,
        name: s.name,
        always: !!s.alwaysPrepared,
        item: !!s.fromItem,
        time: s.castingTime || '',
        range: s.range || '',
        duration,
        conc: !!s.concentration,
        ritual: !!s.ritual,
        comps: formatSpellComponents(s.components),
        notes: dice ? `${dice} · ${notes}` : notes,
      };
    });

  const inventory: SheetItem[] = (ch.inventory ?? []).map((i) => ({
    qty: i.quantity ?? 1,
    name: i.name || 'Unnamed',
    equipped: !!i.equipped,
    value: formatGp(i.valuegp),
    mods: describeMods(i),
    note: firstSentence(i.description || '', 80),
  }));

  const classLine = [ch.class, ch.subclass ? `(${ch.subclass})` : ''].filter(Boolean).join(' ');
  const subtitle = [`Level ${ch.level}`, ch.race, classLine, ch.background].filter(Boolean).join(' · ');

  return {
    printedAt: formatPrintDate(opts.printedAt ?? new Date()),
    name: ch.name || 'Unnamed Adventurer',
    subtitle,
    level: ch.level,
    dead: !!ch.dead,

    stats: {
      ac: calcEffectiveAC(ch),
      initiative: signed(initiative),
      speed: applyModifiers(ch.speed, ch.inventory, 'speed'),
      prof: signed(pb),
      passivePerception: 10 + parseInt(perception.bonus, 10),
      darkvision: ch.darkvision ?? 0,
      // The app shows hit dice as level + die type; `hitDice.count` is unused.
      hitDice: `${ch.level}${ch.hitDice?.type ?? 'd8'}`,
    },

    abilities,
    saves,
    saveNote: aura > 0 ? `Includes Aura of Protection ${signed(aura)}` : '',
    skills,

    hp: { max: applyModifiers(ch.hp.max, ch.inventory, 'hp.max') },

    attacks: (ch.weapons ?? []).map((w) => buildAttack(ch, w, styles)),
    attacksPerAction: attacksPerAction(ch),
    features,

    resources: (ch.resources ?? []).map((r) => ({
      name: r.name,
      max: r.max ?? 0,
      recharge: RECHARGE_LABELS[r.recharge] ?? 'Manual',
      pips: r.max > 0 && r.max <= RESOURCE_PIP_LIMIT,
    })),

    spellcasting,
    spells,

    inventory,
    gold: { pp: ch.gold?.pp ?? 0, gp: ch.gold?.gp ?? 0, ep: ch.gold?.ep ?? 0, sp: ch.gold?.sp ?? 0, cp: ch.gold?.cp ?? 0 },
    notes: (ch.notes || '').trim(),
  };
}
