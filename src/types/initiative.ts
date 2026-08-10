import type { ConditionEntry } from './conditions';
import { uuid } from '../utils/uuid';

/** @deprecated Legacy grouped-NPC model. Expanded into individual entries by migrateInitiative(). */
export interface EnemyInstance {
  id: string;
  hp: number;
  maxHp: number;
}

export interface InitiativeEntry {
  id: string;
  name: string;
  initiative: number;
  type: 'pc' | 'npc';
  characterId?: string; // links to Character.id for PCs
  hp?: number;          // NPCs: current HP (omit both hp fields for untracked)
  maxHp?: number;       // NPCs: max HP
  conditions?: ConditionEntry[]; // NPCs only — PCs track conditions on their Character
  /** @deprecated pre-split NPC groups; see migrateInitiative() */
  enemies?: EnemyInstance[];
}

/**
 * Auto-numbered names for new NPCs: "Goblin" → ["Goblin 1", "Goblin 2", …],
 * continuing from the highest existing index for the same base name (a plain
 * un-numbered entry counts as #1). A single new entry with no same-name
 * entries keeps the plain name.
 */
export function npcNameSeries(entries: InitiativeEntry[], base: string, count: number): string[] {
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: (\\d+))?$`);
  let maxIdx = 0;
  let plainExists = false;
  for (const e of entries) {
    const m = e.name.match(re);
    if (m) {
      if (m[1]) maxIdx = Math.max(maxIdx, parseInt(m[1], 10));
      else plainExists = true;
    }
  }
  const start = plainExists && maxIdx === 0 ? 1 : maxIdx;
  const needIndex = count > 1 || start > 0;
  return Array.from({ length: count }, (_, i) => (needIndex ? `${base} ${start + i + 1}` : base));
}

/**
 * Expand legacy grouped-NPC entries ({ enemies: [...] }) into one entry per
 * creature so each can carry its own HP and conditions. Multi-creature groups
 * are auto-numbered "Name 1..n" (the first keeps the group's id); entries
 * without a group pass through unchanged.
 */
export function migrateInitiative(entries: InitiativeEntry[]): InitiativeEntry[] {
  return entries.flatMap((entry) => {
    if (!entry.enemies) return [entry];
    const { enemies, ...base } = entry;
    if (enemies.length === 0) return [base];
    if (enemies.length === 1) {
      return [{ ...base, hp: enemies[0].hp, maxHp: enemies[0].maxHp }];
    }
    return enemies.map((en, i) => ({
      ...base,
      id: i === 0 ? base.id : uuid(),
      name: `${base.name} ${i + 1}`,
      hp: en.hp,
      maxHp: en.maxHp,
    }));
  });
}
