import type { MapToken, MapLightSource } from '../types/battlemap';

/**
 * Strip DM-hidden tokens from a battle map broadcast payload so they never
 * reach player devices. Applied at the broadcast boundary — hiding must not
 * rely on player-side rendering, which would leave the data inspectable.
 */
export function stripHiddenTokens<
  T extends {
    tokens: MapToken[];
    lightSources: MapLightSource[];
    pendingMove: { tokenId: string } | null;
  },
>(meta: T): T {
  const hiddenIds = new Set(meta.tokens.filter((t) => t.hidden).map((t) => t.id));
  if (hiddenIds.size === 0) return meta;
  return {
    ...meta,
    tokens: meta.tokens.filter((t) => !t.hidden),
    // Don't telegraph a hidden token's movement via the move ghost
    pendingMove: meta.pendingMove && hiddenIds.has(meta.pendingMove.tokenId)
      ? null
      : meta.pendingMove,
    // A light carried by a hidden token still shines — pin it to the carrier's
    // current cell so players see the light move but not what carries it.
    lightSources: meta.lightSources.map((ls) => {
      if (!ls.attachedTokenId || !hiddenIds.has(ls.attachedTokenId)) return ls;
      const t = meta.tokens.find((tk) => tk.id === ls.attachedTokenId);
      return { ...ls, col: t?.col ?? ls.col, row: t?.row ?? ls.row, attachedTokenId: undefined };
    }),
  } as T;
}
