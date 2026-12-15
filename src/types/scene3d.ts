/**
 * scene3d.ts
 *
 * Optional 3D model that travels with a battle map scene, so a player can see
 * what their token would see at eye level. Produced offline (e.g. by Dungeon
 * Foundry) and imported inside a scene-library file as `scenes[].scene3d`.
 *
 * A package is player-safe by construction: geometry only — floors, walls and
 * terrain. No creatures, no names, no DM notes. Creatures and lights always
 * come from the live battle map broadcast, which has hidden tokens stripped.
 *
 * Coordinates: one model unit = one foot, +X east, +Z south, +Y up. A point
 * in scene-image pixels (the DM's original image, the same space as the grid
 * offsets and wall lines) maps to the model as
 *   x_ft = (px - originPx[0]) * feetPerPx
 *   z_ft = (py - originPx[1]) * feetPerPx
 */

import type { MapToken, AmbientLightLevel } from './battlemap';

export type Vec2 = [number, number];

export interface Scene3DRegion {
  polygon: Vec2[];        // model feet (x, z)
  holes?: Vec2[][];
  y: number;              // floor height, feet
  depth?: number;         // slab thickness below the floor, feet
  outdoor?: boolean;      // daylight surface (affects colour only)
}

export interface Scene3DWall {
  points: Vec2[];         // model feet (x, z)
  closed?: boolean;
  y: number;              // base height, feet
  height: number;         // feet
}

export type Scene3DModel =
  | {
      format: 'glb';
      /** data:model/gltf-binary;base64,… */
      data: string;
      /** Mesh or node names that are never stood on (ceilings, wall faces, water surfaces). */
      notFloor?: string[];
    }
  | {
      format: 'starter';
      regions: Scene3DRegion[];
      walls: Scene3DWall[];
    };

export interface Scene3DPackage {
  app: 'PhandaLedger';
  kind: 'scene-3d';
  version: 1;
  originPx: Vec2;
  feetPerPx: number;
  model: Scene3DModel;
  /** Optional producer note, e.g. "Dungeon Foundry · cragmaw-hideout". Never shown to players. */
  source?: string;
}

/**
 * What the server tells players about the current package (server/index.js).
 * The package itself is fetched on demand from GET /battle-map-3d.
 */
export interface Scene3DInfo {
  format: 'glb' | 'starter';
  bytes: number;
  /** Content hash prefix; changes whenever the DM loads a different package. */
  stamp: string;
}

const MAX_PACKAGE_BYTES = 40 * 1024 * 1024;

function isVec2(v: unknown): v is Vec2 {
  return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function isRing(v: unknown): v is Vec2[] {
  return Array.isArray(v) && v.length >= 2 && v.every(isVec2);
}

/**
 * Validate an untrusted package (from a file or the network). Returns a clean
 * copy with only known fields, or null. Unknown fields are dropped, so nothing
 * extra can ride along to player devices.
 */
export function validateScene3D(raw: unknown): Scene3DPackage | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.app !== 'PhandaLedger' || o.kind !== 'scene-3d' || o.version !== 1) return null;
  if (!isVec2(o.originPx) || typeof o.feetPerPx !== 'number' || !(o.feetPerPx > 0) || !Number.isFinite(o.feetPerPx)) return null;
  const m = o.model as Record<string, unknown> | undefined;
  if (!m || typeof m !== 'object') return null;
  let model: Scene3DModel;
  if (m.format === 'glb') {
    if (typeof m.data !== 'string' || !m.data.startsWith('data:') || m.data.length > MAX_PACKAGE_BYTES) return null;
    const notFloor = Array.isArray(m.notFloor) ? m.notFloor.filter((s): s is string => typeof s === 'string') : undefined;
    model = { format: 'glb', data: m.data, ...(notFloor ? { notFloor } : {}) };
  } else if (m.format === 'starter') {
    if (!Array.isArray(m.regions) || !Array.isArray(m.walls)) return null;
    const regions: Scene3DRegion[] = [];
    for (const r of m.regions as Record<string, unknown>[]) {
      if (!r || !isRing(r.polygon) || (r.polygon as Vec2[]).length < 3 || typeof r.y !== 'number') return null;
      const holes = Array.isArray(r.holes) ? (r.holes as unknown[]).filter(isRing) : [];
      regions.push({
        polygon: r.polygon as Vec2[],
        holes,
        y: r.y,
        ...(typeof r.depth === 'number' ? { depth: r.depth } : {}),
        ...(r.outdoor === true ? { outdoor: true } : {}),
      });
    }
    const walls: Scene3DWall[] = [];
    for (const w of m.walls as Record<string, unknown>[]) {
      if (!w || !isRing(w.points) || typeof w.y !== 'number' || typeof w.height !== 'number') return null;
      walls.push({ points: w.points as Vec2[], closed: w.closed === true, y: w.y, height: w.height });
    }
    model = { format: 'starter', regions, walls };
  } else {
    return null;
  }
  return {
    app: 'PhandaLedger',
    kind: 'scene-3d',
    version: 1,
    originPx: o.originPx as Vec2,
    feetPerPx: o.feetPerPx,
    model,
    ...(typeof o.source === 'string' ? { source: o.source } : {}),
  };
}

// ── Geometry helpers (pure, unit-tested) ─────────────────────────────────────

export interface GridFrame {
  gridCellSize: number;   // scene-image px per 5 ft
  gridOffsetX: number;
  gridOffsetY: number;
}

/** Centre of a token's footprint in scene-image px. Tokens anchor at their top-left cell. */
export function tokenCenterPx(grid: GridFrame, token: Pick<MapToken, 'col' | 'row' | 'size'>): { x: number; y: number } {
  const s = token.size > 0 ? token.size : 1;
  return {
    x: grid.gridOffsetX + (token.col + s / 2) * grid.gridCellSize,
    y: grid.gridOffsetY + (token.row + s / 2) * grid.gridCellSize,
  };
}

/** Centre of a single grid cell in scene-image px (used for light sources). */
export function cellCenterPx(grid: GridFrame, col: number, row: number): { x: number; y: number } {
  return { x: grid.gridOffsetX + (col + 0.5) * grid.gridCellSize, y: grid.gridOffsetY + (row + 0.5) * grid.gridCellSize };
}

export function pxToModel(pkg: Pick<Scene3DPackage, 'originPx' | 'feetPerPx'>, p: { x: number; y: number }): { x: number; z: number } {
  return { x: (p.x - pkg.originPx[0]) * pkg.feetPerPx, z: (p.y - pkg.originPx[1]) * pkg.feetPerPx };
}

/**
 * Is the token's cell in daylight? Mirrors the 2D rules: lighting off means
 * everything is lit; otherwise a painted ambient cell wins over the default.
 */
export function ambientAt(
  meta: { lightingEnabled: boolean; ambientLightDefault: AmbientLightLevel; ambientLightCells: string[] },
  col: number,
  row: number,
): AmbientLightLevel {
  if (!meta.lightingEnabled) return 'bright';
  const prefix = `${col},${row}:`;
  const hit = meta.ambientLightCells.find((c) => c.startsWith(prefix));
  return (hit ? (hit.slice(prefix.length) as AmbientLightLevel) : meta.ambientLightDefault) ?? 'bright';
}

/**
 * Choose which floor a creature stands on when several surfaces overlap in
 * plan (a bridge over a stream, a ledge over a hall). With no history, the
 * highest surface; while following, the one nearest the previous floor, so a
 * creature walking under a bridge stays underneath it.
 */
export function pickFloor(heights: number[], previous?: number | null, maxStep = 12): number | null {
  if (heights.length === 0) return null;
  if (previous == null) return Math.max(...heights);
  let best = heights[0];
  for (const h of heights) if (Math.abs(h - previous) < Math.abs(best - previous)) best = h;
  // A big jump with a closer surface available is fine; if nothing is near, prefer the top.
  return Math.abs(best - previous) <= maxStep ? best : Math.max(...heights);
}

/** Approximate standing height of a token marker, feet, by grid size. */
export function markerHeightFt(size: number): number {
  if (size <= 0.5) return 2;
  if (size <= 1) return 5.5;
  if (size <= 2) return 9;
  if (size <= 3) return 15;
  return 22;
}

/** Eye height above the floor for the viewing token. */
export function eyeHeightFt(size: number): number {
  return Math.max(1.5, markerHeightFt(size) - 0.6);
}

/**
 * Should a model part be ignored when choosing what a token stands on?
 * A term matches a whole word of the part's name, case-insensitively, so
 * "roof" excludes "roof", "U_roof" and "L_roof_dam" but not "roofless_floor".
 */
export function isNotFloor(name: string, terms: readonly string[]): boolean {
  const n = name.toLowerCase();
  return terms.some((t) => {
    const term = t.toLowerCase();
    if (!term) return false;
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`).test(n);
  });
}

/** Yaw (radians, three.js convention: 0 looks toward −Z/north) from one point toward another. */
export function yawToward(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}
