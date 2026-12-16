/**
 * Combat groups for the new DM screen's combat board.
 *
 * Enemies added together (a token group promoted to the board, or a batch of
 * reinforcements) get the same initiative and auto-numbered names ("Orc 1",
 * "Orc 2", …). The board shows them as one group that takes one shared turn.
 * Nothing is stored: a group is derived from the roster, so saved data keeps
 * its shape.
 */
import type { InitiativeEntry } from '../types/initiative';

export interface TurnUnit {
  /** The id the turn order uses for this unit (its first member). */
  leaderId: string;
  entries: InitiativeEntry[];
  /** Set when two or more enemies share this turn. */
  group: { name: string; count: number; initiative: number } | null;
}

/** "Orc 3" → "Orc"; names without a trailing number are their own base. */
export function baseName(name: string): string {
  return name.replace(/\s+\d+$/, '').trim();
}

/** Highest initiative first; ties keep the order they were added. */
export function sortByInitiative(entries: InitiativeEntry[]): InitiativeEntry[] {
  return [...entries].sort((a, b) => b.initiative - a.initiative);
}

/**
 * Split the sorted roster into turn units: consecutive enemies with the same
 * initiative and the same base name form one group; everyone else is a unit
 * of their own.
 */
export function turnUnits(entries: InitiativeEntry[]): TurnUnit[] {
  const sorted = sortByInitiative(entries);
  const units: TurnUnit[] = [];
  for (const e of sorted) {
    const last = units[units.length - 1];
    const lastEntry = last?.entries[last.entries.length - 1];
    if (
      last && lastEntry &&
      e.type === 'npc' && lastEntry.type === 'npc' &&
      e.initiative === lastEntry.initiative &&
      /\s\d+$/.test(e.name) && /\s\d+$/.test(lastEntry.name) &&
      baseName(e.name) === baseName(lastEntry.name)
    ) {
      last.entries.push(e);
      last.group = { name: baseName(e.name), count: last.entries.length, initiative: e.initiative };
      continue;
    }
    units.push({ leaderId: e.id, entries: [e], group: null });
  }
  return units;
}

/** The unit an entry belongs to (by any member's id). */
export function unitOf(units: TurnUnit[], id: string | null): TurnUnit | null {
  if (!id) return null;
  return units.find((u) => u.entries.some((e) => e.id === id)) ?? null;
}
