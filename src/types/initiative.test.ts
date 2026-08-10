import { describe, it, expect } from 'vitest';
import { migrateInitiative, npcNameSeries, type InitiativeEntry } from './initiative';

function pc(id: string, name: string): InitiativeEntry {
  return { id, name, initiative: 15, type: 'pc', characterId: `char-${id}` };
}

function npc(name: string): InitiativeEntry {
  return { id: `id-${name}`, name, initiative: 10, type: 'npc' };
}

describe('npcNameSeries', () => {
  it('keeps a plain name for a single new entry with no matches', () => {
    expect(npcNameSeries([], 'Ogre', 1)).toEqual(['Ogre']);
  });

  it('numbers from 1 when placing multiple at once', () => {
    expect(npcNameSeries([], 'Goblin', 3)).toEqual(['Goblin 1', 'Goblin 2', 'Goblin 3']);
  });

  it('continues numbering after existing indexed entries', () => {
    const existing = [npc('Goblin 1'), npc('Goblin 2')];
    expect(npcNameSeries(existing, 'Goblin', 2)).toEqual(['Goblin 3', 'Goblin 4']);
  });

  it('treats a plain existing entry as #1', () => {
    expect(npcNameSeries([npc('Goblin')], 'Goblin', 1)).toEqual(['Goblin 2']);
  });

  it('ignores entries with other base names and partial matches', () => {
    const existing = [npc('Hobgoblin 4'), npc('Goblin King')];
    expect(npcNameSeries(existing, 'Goblin', 1)).toEqual(['Goblin']);
  });

  it('escapes regex metacharacters in the base name', () => {
    const existing = [npc('Wolf (dire) 2')];
    expect(npcNameSeries(existing, 'Wolf (dire)', 1)).toEqual(['Wolf (dire) 3']);
  });
});

describe('migrateInitiative', () => {
  it('passes through entries without enemy groups unchanged', () => {
    const entries = [pc('a', 'Dain'), { id: 'b', name: 'Orc', initiative: 10, type: 'npc' as const }];
    expect(migrateInitiative(entries)).toEqual(entries);
  });

  it('expands a multi-creature group into indexed individual entries', () => {
    const group: InitiativeEntry = {
      id: 'g', name: 'Goblin', initiative: 12, type: 'npc',
      enemies: [
        { id: 'e1', hp: 7, maxHp: 7 },
        { id: 'e2', hp: 3, maxHp: 7 },
        { id: 'e3', hp: 0, maxHp: 7 },
      ],
    };
    const result = migrateInitiative([group]);
    expect(result).toHaveLength(3);
    expect(result.map((e) => e.name)).toEqual(['Goblin 1', 'Goblin 2', 'Goblin 3']);
    expect(result.map((e) => e.hp)).toEqual([7, 3, 0]);
    expect(result.every((e) => e.maxHp === 7)).toBe(true);
    expect(result.every((e) => e.initiative === 12 && e.type === 'npc')).toBe(true);
    expect(result.every((e) => e.enemies === undefined)).toBe(true);
  });

  it('keeps the group id on the first expanded entry and mints new ids for the rest', () => {
    const group: InitiativeEntry = {
      id: 'g', name: 'Goblin', initiative: 12, type: 'npc',
      enemies: [{ id: 'e1', hp: 7, maxHp: 7 }, { id: 'e2', hp: 7, maxHp: 7 }],
    };
    const result = migrateInitiative([group]);
    expect(result[0].id).toBe('g');
    expect(result[1].id).not.toBe('g');
    expect(result[1].id).not.toBe(result[0].id);
  });

  it('keeps the plain name for a single-creature group', () => {
    const group: InitiativeEntry = {
      id: 'g', name: 'Ogre', initiative: 8, type: 'npc',
      enemies: [{ id: 'e1', hp: 30, maxHp: 59 }],
    };
    const result = migrateInitiative([group]);
    expect(result).toEqual([{ id: 'g', name: 'Ogre', initiative: 8, type: 'npc', hp: 30, maxHp: 59 }]);
  });

  it('drops an empty enemies array without adding hp tracking', () => {
    const group: InitiativeEntry = { id: 'g', name: 'Wisp', initiative: 5, type: 'npc', enemies: [] };
    const result = migrateInitiative([group]);
    expect(result).toEqual([{ id: 'g', name: 'Wisp', initiative: 5, type: 'npc' }]);
  });

  it('preserves surrounding entry order', () => {
    const entries: InitiativeEntry[] = [
      pc('a', 'Dain'),
      {
        id: 'g', name: 'Goblin', initiative: 12, type: 'npc',
        enemies: [{ id: 'e1', hp: 7, maxHp: 7 }, { id: 'e2', hp: 7, maxHp: 7 }],
      },
      pc('b', 'Keswick'),
    ];
    const result = migrateInitiative(entries);
    expect(result.map((e) => e.name)).toEqual(['Dain', 'Goblin 1', 'Goblin 2', 'Keswick']);
  });
});
