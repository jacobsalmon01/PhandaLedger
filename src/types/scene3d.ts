/**
 * scene3d.ts
 *
 * Optional 3D model that travels with a battle map scene, so a player can see
 * what their token would see at eye level. Produced offline (e.g. by Dungeon
 * Foundry) and imported inside a scene-library file as `scenes[].scene3d`.
 *
 * The terrain is player-safe by construction: floors, walls and terrain, no
 * names or DM notes. A package may also carry creature models (`creatures`).
 * Those never go to players with the terrain: the server strips them and hands
 * out a creature's model only while a token of that kind is visible to players
 * (not hidden, not under fog). Positions, lights and who is where always come
 * from the live battle map broadcast, which has hidden tokens stripped.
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

/**
 * One kind of creature and its pose variants. Every value is a key into
 * `Scene3DCreatures.models`. Only `idle` is required; a missing variant falls
 * back to idle (downed and asleep then lay the idle figure on its back).
 */
export interface Scene3DCreatureKind {
  idle: string;
  asleep?: string;
  downed?: string;
  combat?: string;
}

/**
 * Creature models: real size in feet, standing at the origin, facing north (−Z).
 * A token's `kind` names an entry in `kinds`.
 */
export interface Scene3DCreatures {
  models: Record<string, { data: string }>;
  kinds: Record<string, Scene3DCreatureKind>;
}

export const CREATURE_POSES = ['idle', 'asleep', 'downed', 'combat'] as const;
export type CreaturePose = (typeof CREATURE_POSES)[number];

export interface Scene3DPackage {
  app: 'PhandaLedger';
  kind: 'scene-3d';
  version: 1;
  originPx: Vec2;
  feetPerPx: number;
  model: Scene3DModel;
  /** Optional producer note, e.g. "Dungeon Foundry · cragmaw-hideout". Never shown to players. */
  source?: string;
  /** Creature models. Stripped by the server before the package reaches players. */
  creatures?: Scene3DCreatures;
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
  /** True when the package has creature models players can ask for. */
  creatures?: boolean;
}

const MAX_PACKAGE_BYTES = 40 * 1024 * 1024;

function isVec2(v: unknown): v is Vec2 {
  return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function isRing(v: unknown): v is Vec2[] {
  return Array.isArray(v) && v.length >= 2 && v.every(isVec2);
}

/** Keys for creature kinds and models: lower-case words joined by hyphens. */
export function isCreatureKey(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(v);
}

function validateCreatures(raw: unknown): Scene3DCreatures | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!o.models || typeof o.models !== 'object' || !o.kinds || typeof o.kinds !== 'object') return null;
  const models: Record<string, { data: string }> = {};
  for (const [k, v] of Object.entries(o.models as Record<string, unknown>)) {
    const data = (v as { data?: unknown } | null)?.data;
    if (!isCreatureKey(k) || typeof data !== 'string' || !data.startsWith('data:')) return null;
    models[k] = { data };
  }
  const kinds: Record<string, Scene3DCreatureKind> = {};
  for (const [k, v] of Object.entries(o.kinds as Record<string, unknown>)) {
    if (!isCreatureKey(k) || !v || typeof v !== 'object') return null;
    const kind: Partial<Scene3DCreatureKind> = {};
    for (const pose of CREATURE_POSES) {
      const key = (v as Record<string, unknown>)[pose];
      if (key === undefined) continue;
      if (!isCreatureKey(key) || !models[key]) return null;
      kind[pose] = key;
    }
    if (!kind.idle) return null;
    kinds[k] = kind as Scene3DCreatureKind;
  }
  return Object.keys(kinds).length ? { models, kinds } : null;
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
  if (o.creatures !== undefined) {
    let total = 0;
    for (const v of Object.values(((o.creatures as { models?: Record<string, { data?: unknown }> })?.models) ?? {})) {
      total += typeof v?.data === 'string' ? v.data.length : 0;
    }
    if (total > MAX_PACKAGE_BYTES) return null;
  }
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
    ...(() => {
      if (o.creatures === undefined) return {};
      const creatures = validateCreatures(o.creatures);
      return creatures ? { creatures } : {};
    })(),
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
 * Average height in feet for a race: the base height plus the average roll on
 * the 2014 Player's Handbook Random Height and Weight table (p. 121). Players
 * choose their own heights; this is only the default. Unknown races get the
 * human average.
 */
const RACE_HEIGHTS: Array<[RegExp, number]> = [
  [/half[- ]?elf/, 4 + 9 / 12 + 9 / 12],       // 4'9" + 2d8  → 5'6"
  [/half[- ]?orc/, 4 + 10 / 12 + 11 / 12],     // 4'10" + 2d10 → 5'9"
  [/drow|dark elf/, 4 + 5 / 12 + 7 / 12],      // 4'5" + 2d6  → 5'0"
  [/elf/, 4 + 6 / 12 + 11 / 12],               // 4'6" + 2d10 → 5'5" (high and wood)
  [/mountain dwarf/, 4 + 5 / 12],              // 4'0" + 2d4  → 4'5"
  [/dwarf/, 3 + 8 / 12 + 5 / 12],              // 3'8" + 2d4  → 4'1" (hill)
  [/halfling/, 2 + 7 / 12 + 5 / 12],           // 2'7" + 2d4  → 3'0"
  [/gnome/, 2 + 11 / 12 + 5 / 12],             // 2'11" + 2d4 → 3'4"
  [/dragonborn/, 5 + 6 / 12 + 9 / 12],         // 5'6" + 2d8  → 6'3"
  [/tiefling/, 4 + 9 / 12 + 9 / 12],           // 4'9" + 2d8  → 5'6"
  [/human/, 4 + 8 / 12 + 11 / 12],             // 4'8" + 2d10 → 5'7"
];
export const DEFAULT_HEIGHT_FT = 4 + 8 / 12 + 11 / 12;

export function raceHeightFt(race: string | undefined): number {
  const r = (race ?? '').toLowerCase();
  for (const [re, ft] of RACE_HEIGHTS) if (re.test(r)) return ft;
  return DEFAULT_HEIGHT_FT;
}

/**
 * How far above the floor a figure is drawn: its token's height setting, except
 * that a creature that is down (0 HP, unconscious, prone) has fallen to the floor.
 */
export function figureLiftFt(token: Pick<MapToken, 'elevation'>, down = false): number {
  if (down) return 0;
  const e = token.elevation ?? 0;
  return Number.isFinite(e) && e > 0 ? e : 0;
}

/** Eye level for a person of this height (eyes sit about 8% below the crown). */
export function eyeHeightForHeightFt(heightFt: number): number {
  return Math.max(1.2, heightFt * 0.92);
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

// ── Creatures: pose, facing and visibility (pure, unit-tested) ──────────────

/** What a token's figure is doing, from the live map and the party/combat state. */
export interface CreatureState {
  asleep: boolean;
  /** Dead, at 0 HP, unconscious or prone: lying down. */
  down: boolean;
  combat: boolean;
}

/**
 * Which model to show and whether to lay it on its back. Lying (down or asleep)
 * wins over combat: a sleeping giant stays asleep until the DM wakes it.
 */
export function creaturePose(kind: Scene3DCreatureKind, st: CreatureState): { pose: CreaturePose; key: string; lay: boolean } {
  if (st.down) return kind.downed ? { pose: 'downed', key: kind.downed, lay: false } : { pose: 'downed', key: kind.idle, lay: true };
  if (st.asleep) return kind.asleep ? { pose: 'asleep', key: kind.asleep, lay: false } : { pose: 'asleep', key: kind.idle, lay: true };
  if (st.combat && kind.combat) return { pose: 'combat', key: kind.combat, lay: false };
  return { pose: 'idle', key: kind.idle, lay: false };
}

/** Compass bearing in degrees (0 = north, 90 = east) from one model point to another. */
export function bearingDeg(from: { x: number; z: number }, to: { x: number; z: number }): number {
  const d = (Math.atan2(to.x - from.x, -(to.z - from.z)) * 180) / Math.PI;
  return (d + 360) % 360;
}

/** three.js rotation.y for a figure that faces north at rest and should face `deg`. */
export function facingToRotationY(deg: number): number {
  return (-deg * Math.PI) / 180;
}

/** Shortest signed turn from one compass bearing to another, in degrees (−180..180]. */
export function turnDeg(from: number, to: number): number {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

type Pt = { x: number; y: number };

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** True when no wall line (scene-image px) crosses the straight line from a to b. */
export function lineOfSight(walls: { points: Pt[] }[], a: Pt, b: Pt): boolean {
  for (const w of walls) {
    for (let i = 1; i < w.points.length; i++) {
      if (segmentsCross(a, b, w.points[i - 1], w.points[i])) return false;
    }
  }
  return true;
}

/**
 * Which way a creature faces, in compass degrees. Out of combat it keeps the
 * facing it was placed with; when alert or in combat it turns to the nearest
 * party member it can see (no wall between them). Pinned, sleeping and downed
 * creatures never turn.
 */
export function creatureFacing(
  token: Pick<MapToken, 'facing' | 'pinned' | 'alert'>,
  st: CreatureState,
  at: Pt,
  party: Pt[],
  walls: { points: Pt[] }[],
): number {
  const rest = token.facing ?? 0;
  if (token.pinned || st.asleep || st.down || !(st.combat || token.alert)) return rest;
  let best: { d: number; p: Pt } | null = null;
  for (const p of party) {
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d < 1e-6 || (best && d >= best.d)) continue;
    if (lineOfSight(walls, at, p)) best = { d, p };
  }
  return best ? bearingDeg({ x: at.x, z: at.y }, { x: best.p.x, z: best.p.y }) : rest;
}

/** Grid cells a token covers (at least its anchor cell). */
export function tokenCells(token: Pick<MapToken, 'col' | 'row' | 'size'>): string[] {
  const n = Math.max(1, Math.ceil(token.size));
  const out: string[] = [];
  for (let dc = 0; dc < n; dc++) for (let dr = 0; dr < n; dr++) out.push(`${token.col + dc},${token.row + dr}`);
  return out;
}

/**
 * Would a player see this token on the 2D map? Hidden tokens never reach
 * players; with fog on, a token shows only where at least one of its cells
 * has been revealed (the player fog layer is opaque everywhere else).
 */
export function visibleToPlayers(
  token: Pick<MapToken, 'col' | 'row' | 'size' | 'hidden'>,
  fog: { fogEnabled: boolean; fogRevealed: string[] | Set<string> },
): boolean {
  if (token.hidden) return false;
  if (!fog.fogEnabled) return true;
  const revealed = fog.fogRevealed instanceof Set ? fog.fogRevealed : new Set(fog.fogRevealed);
  return tokenCells(token).some((c) => revealed.has(c));
}
