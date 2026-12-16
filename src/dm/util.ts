import type { ConditionEntry } from '../types/conditions';
import type { PreparedSpell } from '../types/character';
import type { SpellEntry } from '../data/spells';
import { uuid } from '../utils/uuid';

/** Small helpers shared by the new DM screen's panels. */

/** Tailwind background class for an HP bar: green, amber, red, grey when down. */
export function hpTone(current: number, max: number): string {
  if (max <= 0 || current <= 0) return 'bg-muted-foreground';
  const p = current / max;
  if (p > 0.5) return 'bg-ok';
  if (p > 0.25) return 'bg-warn';
  return 'bg-danger';
}

/** Tick down one round on a timed condition; drop it when it reaches 0. */
export function tickCondition(conditions: ConditionEntry[], name: string): ConditionEntry[] {
  return conditions
    .map((e) => (e.name === name ? { ...e, rounds: Math.max(0, (e.rounds ?? 1) - 1) } : e))
    .filter((e) => e.name !== name || (e.rounds ?? 1) > 0);
}


/** A compendium spell as an entry on a character's list (what the legacy "Browse" add did). */
export function spellFromEntry(entry: SpellEntry, alwaysPrepared: boolean): PreparedSpell {
  return {
    id: uuid(),
    name: entry.name,
    level: entry.level,
    concentration: entry.concentration,
    duration: entry.duration,
    durationRounds: 0,
    castingTime: entry.castingTime,
    range: entry.range,
    ritual: entry.ritual,
    components: { ...entry.components },
    higherLevels: entry.higherLevels,
    notes: '',
    description: entry.description,
    prepared: true,
    alwaysPrepared,
    fromItem: false,
    itemChargesEmpty: false,
    active: false,
    roundsRemaining: 0,
  };
}
