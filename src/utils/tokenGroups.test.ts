import { describe, it, expect } from 'vitest';
import type { MapToken } from '../types/battlemap';
import { tokensInBox, toggleId, unionIds, groupShift, promotableInGroup, sharedLabelBase } from './tokenGroups';

const g = { offsetX: 10, offsetY: 20, cell: 50 };
const tok = (id: string, col: number, row: number, extra: Partial<MapToken> = {}): MapToken =>
  ({ id, label: id, color: '#800', col, row, size: 1, ...extra });

describe('tokensInBox', () => {
  const tokens = [tok('a', 0, 0), tok('b', 2, 0), tok('big', 4, 4, { size: 3 })];
  it('takes tokens whose centre is inside, in either drag direction', () => {
    const box = { x0: 10, y0: 20, x1: 10 + 1.2 * 50, y1: 20 + 1.2 * 50 };
    expect(tokensInBox(tokens, box, g).map((t) => t.id)).toEqual(['a']);
    const flipped = { x0: box.x1, y0: box.y1, x1: box.x0, y1: box.y0 };
    expect(tokensInBox(tokens, flipped, g).map((t) => t.id)).toEqual(['a']);
  });
  it('uses the centre of large tokens, not their corner', () => {
    // big spans cells 4..7, centre at 5.5
    const corner = { x0: 10 + 4 * 50, y0: 20 + 4 * 50, x1: 10 + 5 * 50, y1: 20 + 5 * 50 };
    expect(tokensInBox(tokens, corner, g)).toEqual([]);
    const centre = { x0: 10 + 5 * 50, y0: 20 + 5 * 50, x1: 10 + 6 * 50, y1: 20 + 6 * 50 };
    expect(tokensInBox(tokens, centre, g).map((t) => t.id)).toEqual(['big']);
  });
});

describe('id lists', () => {
  it('toggles membership', () => {
    expect(toggleId(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleId(['a', 'b'], 'a')).toEqual(['b']);
  });
  it('unions without duplicates, keeping order', () => {
    expect(unionIds(['a', 'b'], ['b', 'c', 'c'])).toEqual(['a', 'b', 'c']);
  });
});

describe('groupShift', () => {
  it('snaps the leader and returns the whole-cell move', () => {
    const leader = tok('a', 3, 4);
    // dropped a little past 5 cells right, 2 cells up
    const x = 10 + 8.3 * 50, y = 20 + 1.9 * 50;
    expect(groupShift(leader, x, y, g)).toEqual({ dCol: 5, dRow: -2 });
  });
  it('lets a half-size leader move in half cells', () => {
    const leader = tok('rat', 1, 1, { size: 0.5 });
    expect(groupShift(leader, 10 + 2.6 * 50, 20 + 1 * 50, g)).toEqual({ dCol: 1.5, dRow: 0 });
  });
});

describe('promotableInGroup', () => {
  it('skips party members and tokens already on the combat board', () => {
    const group = [tok('o1', 0, 0), tok('pc', 1, 0, { characterId: 'c1' }), tok('o2', 2, 0, { initiativeEntryId: 'e1' }), tok('o3', 3, 0)];
    expect(promotableInGroup(group).map((t) => t.id)).toEqual(['o1', 'o3']);
  });
});

describe('sharedLabelBase', () => {
  it('drops trailing numbers when the group shares a name', () => {
    expect(sharedLabelBase([tok('Orc 3', 0, 0), tok('Orc 12', 0, 0)].map((t) => ({ ...t, label: t.id })))).toBe('Orc');
    expect(sharedLabelBase([tok('x', 0, 0, { label: 'Orc' }), tok('y', 0, 0, { label: 'Orc 2' })])).toBe('Orc');
  });
  it('suggests nothing for a mixed group', () => {
    expect(sharedLabelBase([tok('x', 0, 0, { label: 'Orc 1' }), tok('y', 0, 0, { label: 'Ogre' })])).toBe('');
  });
});
