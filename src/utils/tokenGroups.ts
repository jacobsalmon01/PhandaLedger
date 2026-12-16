/**
 * Token group selection on the DM's battle map: pure helpers, so the rules
 * are testable without the map component.
 *
 * A "group" is two or more selected tokens. The DM builds one by
 * Shift+clicking tokens or Shift+dragging a box, then moves them together or
 * adds them to the combat board in one step.
 */
import type { MapToken } from '../types/battlemap';

export interface WorldBox { x0: number; y0: number; x1: number; y1: number }

export interface GridGeom { offsetX: number; offsetY: number; cell: number }

/** Tokens whose centre falls inside the box (drawn in either direction). */
export function tokensInBox(tokens: MapToken[], box: WorldBox, g: GridGeom): MapToken[] {
  const left = Math.min(box.x0, box.x1), right = Math.max(box.x0, box.x1);
  const top = Math.min(box.y0, box.y1), bottom = Math.max(box.y0, box.y1);
  return tokens.filter((t) => {
    const cx = g.offsetX + (t.col + t.size / 2) * g.cell;
    const cy = g.offsetY + (t.row + t.size / 2) * g.cell;
    return cx >= left && cx <= right && cy >= top && cy <= bottom;
  });
}

/** Add an id that isn't in the list, or take out one that is. */
export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Union, keeping first-seen order. */
export function unionIds(a: string[], b: string[]): string[] {
  const seen = new Set(a);
  return [...a, ...b.filter((id) => !seen.has(id) && (seen.add(id), true))];
}

/**
 * Whole-cell shift for a group drag. The leader is the token under the
 * pointer; it snaps to the grid and every other token moves by the same
 * number of cells, so the formation keeps its shape.
 */
export function groupShift(
  leader: Pick<MapToken, 'col' | 'row' | 'size'>,
  dropX: number, dropY: number, g: GridGeom,
): { dCol: number; dRow: number } {
  const step = leader.size === 0.5 ? 0.5 : 1;
  const snap = (v: number) => Math.round(v / step) * step;
  const col = snap((dropX - g.offsetX) / g.cell);
  const row = snap((dropY - g.offsetY) / g.cell);
  return { dCol: col - leader.col, dRow: row - leader.row };
}

/** Tokens in a group that can join the combat board: not party, not already on it. */
export function promotableInGroup(group: MapToken[]): MapToken[] {
  return group.filter((t) => !t.characterId && !t.initiativeEntryId);
}

/**
 * A name to suggest for a group: the label they share once trailing numbers
 * are dropped ("Orc 3", "Orc 7" -> "Orc"), or '' when they differ.
 */
export function sharedLabelBase(group: MapToken[]): string {
  const bases = new Set(group.map((t) => (t.label || '').replace(/\s*\d+$/, '').trim()));
  if (bases.size !== 1) return '';
  return [...bases][0];
}
