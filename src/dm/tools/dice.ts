/**
 * Dice maths for the DM screen's dice panel (moved from the old DiceRoller):
 * crypto rolls via rollDie, advantage / disadvantage, naturals on a d20, and
 * skill-check modifiers from the character's abilities and proficiencies.
 */
import { abilityMod, profBonus, skillProfMult, type AbilityScores, type Character } from '../../types/character';
import { rollDie } from '../../utils/rng';

export type DieType = 4 | 6 | 8 | 10 | 12 | 20 | 100;
export type AdvMode = 'normal' | 'advantage' | 'disadvantage';
export type Natural = 'nat20' | 'nat1' | null;

export const DICE: DieType[] = [4, 6, 8, 10, 12, 20, 100];

export interface SkillDef { key: string; label: string; ability: keyof AbilityScores }

export const SKILLS: SkillDef[] = [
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

export const skillDef = (key: string): SkillDef => SKILLS.find((s) => s.key === key) ?? SKILLS[0];

/** Two dice, and the one that counts under the mode. */
export function rollWithMode(faces: number, mode: AdvMode): { chosen: number; other: number } {
  const r1 = rollDie(faces), r2 = rollDie(faces);
  if (mode === 'advantage') return { chosen: Math.max(r1, r2), other: Math.min(r1, r2) };
  if (mode === 'disadvantage') return { chosen: Math.min(r1, r2), other: Math.max(r1, r2) };
  return { chosen: r1, other: r2 };
}

export function natural(faces: number, chosen: number): Natural {
  if (faces !== 20) return null;
  return chosen === 20 ? 'nat20' : chosen === 1 ? 'nat1' : null;
}

/** Skill modifier: ability modifier + proficiency (doubled for expertise). */
export function skillMod(ch: Character, key: string): { mod: number; mult: number } {
  const mult = skillProfMult(ch, key);
  return { mod: abilityMod(ch.abilities[skillDef(key).ability]) + mult * profBonus(ch.level), mult };
}

export const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
export const modeShort = (m: AdvMode) => (m === 'advantage' ? 'Advantage' : m === 'disadvantage' ? 'Disadvantage' : '');
