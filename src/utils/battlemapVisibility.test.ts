import { describe, it, expect } from 'vitest';
import { stripHiddenTokens } from './battlemapVisibility';
import type { MapToken, MapLightSource } from '../types/battlemap';

function token(overrides: Partial<MapToken> & { id: string }): MapToken {
  return { label: '?', color: '#c0392b', col: 0, row: 0, size: 1, ...overrides };
}

function light(overrides: Partial<MapLightSource> & { id: string }): MapLightSource {
  return { label: 'Torch', col: 0, row: 0, brightRadius: 20, dimRadius: 40, ...overrides };
}

function meta(overrides: Partial<{
  tokens: MapToken[];
  lightSources: MapLightSource[];
  pendingMove: { tokenId: string } | null;
}> = {}) {
  return { tokens: [], lightSources: [], pendingMove: null, ...overrides };
}

describe('stripHiddenTokens', () => {
  it('returns the payload unchanged when nothing is hidden', () => {
    const m = meta({ tokens: [token({ id: 'a' }), token({ id: 'b' })] });
    expect(stripHiddenTokens(m)).toBe(m);
  });

  it('removes hidden tokens and keeps visible ones', () => {
    const m = meta({ tokens: [token({ id: 'pc' }), token({ id: 'ambush', hidden: true })] });
    const result = stripHiddenTokens(m);
    expect(result.tokens.map((t) => t.id)).toEqual(['pc']);
  });

  it('preserves unrelated fields', () => {
    const m = { ...meta({ tokens: [token({ id: 'x', hidden: true })] }), fogEnabled: true, gridCellSize: 70 };
    const result = stripHiddenTokens(m);
    expect(result.fogEnabled).toBe(true);
    expect(result.gridCellSize).toBe(70);
  });

  it('nulls a pending move that references a hidden token', () => {
    const m = meta({
      tokens: [token({ id: 'ambush', hidden: true })],
      pendingMove: { tokenId: 'ambush' },
    });
    expect(stripHiddenTokens(m).pendingMove).toBeNull();
  });

  it('keeps a pending move for a visible token', () => {
    const move = { tokenId: 'pc' };
    const m = meta({
      tokens: [token({ id: 'pc' }), token({ id: 'ambush', hidden: true })],
      pendingMove: move,
    });
    expect(stripHiddenTokens(m).pendingMove).toBe(move);
  });

  it('pins a light attached to a hidden token to its cell and detaches it', () => {
    const m = meta({
      tokens: [token({ id: 'ambush', hidden: true, col: 4, row: 9 })],
      lightSources: [light({ id: 'l1', col: 1, row: 1, attachedTokenId: 'ambush' })],
    });
    const ls = stripHiddenTokens(m).lightSources[0];
    expect(ls.col).toBe(4);
    expect(ls.row).toBe(9);
    expect(ls.attachedTokenId).toBeUndefined();
  });

  it('leaves lights attached to visible tokens alone', () => {
    const ls = light({ id: 'l1', attachedTokenId: 'pc' });
    const m = meta({
      tokens: [token({ id: 'pc' }), token({ id: 'ambush', hidden: true })],
      lightSources: [ls],
    });
    expect(stripHiddenTokens(m).lightSources[0]).toBe(ls);
  });

  it('does not mutate the input payload', () => {
    const m = meta({
      tokens: [token({ id: 'pc' }), token({ id: 'ambush', hidden: true })],
      pendingMove: { tokenId: 'ambush' },
    });
    stripHiddenTokens(m);
    expect(m.tokens).toHaveLength(2);
    expect(m.pendingMove).toEqual({ tokenId: 'ambush' });
  });
});
