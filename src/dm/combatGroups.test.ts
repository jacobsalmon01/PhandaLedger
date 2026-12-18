import { describe, it, expect } from 'vitest';
import { turnUnits, unitOf, baseName } from './combatGroups';
import type { InitiativeEntry } from '../types/initiative';

const npc = (id: string, name: string, initiative: number): InitiativeEntry => ({ id, name, initiative, type: 'npc', hp: 15, maxHp: 15 });
const pc = (id: string, name: string, initiative: number): InitiativeEntry => ({ id, name, initiative, type: 'pc', characterId: 'c' + id });

describe('combat groups', () => {
  it('strips the trailing number for the base name', () => {
    expect(baseName('Orc 12')).toBe('Orc');
    expect(baseName('Hruk')).toBe('Hruk');
  });

  it('groups numbered enemies with the same initiative into one shared turn', () => {
    const units = turnUnits([pc('a', 'Keswick', 19), npc('o1', 'Orc 1', 11), npc('o2', 'Orc 2', 11), npc('o3', 'Orc 3', 11), pc('b', 'Dain', 9)]);
    expect(units.map((u) => u.leaderId)).toEqual(['a', 'o1', 'b']);
    expect(units[1].group).toEqual({ name: 'Orc', count: 3, initiative: 11 });
    expect(units[0].group).toBeNull();
  });

  it('keeps enemies apart when initiative or base name differs', () => {
    const units = turnUnits([npc('o1', 'Orc 1', 11), npc('o2', 'Orc 2', 12), npc('g1', 'Goblin 1', 11)]);
    expect(units.map((u) => u.entries.length)).toEqual([1, 1, 1]);
  });

  it('does not group un-numbered names or PCs', () => {
    const units = turnUnits([npc('h', 'Hruk', 10), npc('h2', 'Hruk', 10), pc('a', 'A 1', 10), pc('b', 'A 2', 10)]);
    expect(units).toHaveLength(4);
  });

  it('finds the unit of any member', () => {
    const units = turnUnits([npc('o1', 'Orc 1', 11), npc('o2', 'Orc 2', 11)]);
    expect(unitOf(units, 'o2')?.leaderId).toBe('o1');
    expect(unitOf(units, null)).toBeNull();
  });
});
