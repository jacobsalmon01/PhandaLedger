import type { ConditionEntry } from '../types/conditions';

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

