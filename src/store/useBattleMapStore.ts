import { useSyncExternalStore, useCallback } from 'react';
import type { MapToken, MapTemplate, AmbientLightLevel, MapLightSource, WallLine } from '../types/battlemap';
import type { InitiativeEntry } from '../types/initiative';
import { uuid } from '../utils/uuid';
import { stripHiddenTokens } from '../utils/battlemapVisibility';
import { validateScene3D, type Scene3DPackage } from '../types/scene3d';
import {
  isPlayerMode,
  isProjectorMode,
  broadcastBattleMap,
  broadcastBattleMapImage,
  broadcastBattleMapClear,
  broadcastBattleMap3d,
  onBattleMapReceived,
  onBattleMapImageReceived,
  onBattleMapCleared,
} from './wsClient';

const STORAGE_KEY = 'phandaLedger_battleMap';

export interface PendingMove {
  tokenId: string;
  originCol: number;
  originRow: number;
  destCol: number;
  destRow: number;
  speedFt: number;
}

interface BattleMapState {
  mapImage: string | null;
  tokens: MapToken[];
  templates: MapTemplate[];
  gridCellSize: number;
  gridOffsetX: number;
  gridOffsetY: number;
  gridVisible: boolean;
  gridColor: string;
  fogEnabled: boolean;
  fogRevealed: string[];  // Set of "col,row" keys for revealed cells
  pendingMove: PendingMove | null;
  lightingEnabled: boolean;
  ambientLightDefault: AmbientLightLevel;
  ambientLightCells: string[];   // "col,row:level" format
  lightSources: MapLightSource[];
  lightMaskCells: string[];      // "col,row" keys where light sources are blocked
  wallLines: WallLine[];         // vector walls (image px) that cast shadows
  lightBordersDm: boolean;       // dashed radius outlines on the DM view
  lightBordersPlayer: boolean;   // dashed radius outlines on player/projector views
  lightFlicker: boolean;         // animate the torch markers' flames (light radii stay static)
  _imgScale: number;             // player-side image downscale ratio (1 = no scaling)
}

const DEFAULTS: BattleMapState = {
  mapImage: null,
  tokens: [],
  templates: [],
  gridCellSize: 70,
  gridOffsetX: 0,
  gridOffsetY: 0,
  gridVisible: true,
  gridColor: '#ffdc64',
  fogEnabled: false,
  fogRevealed: [],
  pendingMove: null,
  lightingEnabled: false,
  ambientLightDefault: 'bright' as AmbientLightLevel,
  ambientLightCells: [],
  lightSources: [],
  lightMaskCells: [],
  wallLines: [],
  lightBordersDm: true,
  lightBordersPlayer: true,
  lightFlicker: true,
  _imgScale: 1,
};

// ── Player-side image downscaling ───────────────────────────────────────────
// Mobile Safari crashes when decoding very large map images. Downscale on
// the player's device to a safe max dimension; the DM's original is untouched.

const PLAYER_MAX_IMG_DIM = 2048;

function downscaleImage(dataUrl: string): Promise<{ url: string; scale: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      if (w <= PLAYER_MAX_IMG_DIM && h <= PLAYER_MAX_IMG_DIM) {
        resolve({ url: dataUrl, scale: 1 });
        return;
      }
      const scale = PLAYER_MAX_IMG_DIM / Math.max(w, h);
      const nw = Math.round(w * scale);
      const nh = Math.round(h * scale);
      const canvas = document.createElement('canvas');
      canvas.width = nw;
      canvas.height = nh;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, nw, nh);
      resolve({ url: canvas.toDataURL('image/jpeg', 0.85), scale });
    };
    img.onerror = () => resolve({ url: dataUrl, scale: 1 });
    img.src = dataUrl;
  });
}

let state: BattleMapState = { ...DEFAULTS };
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

function metaOnly() {
  const { tokens, templates, gridCellSize, gridOffsetX, gridOffsetY, gridVisible, gridColor, fogEnabled, fogRevealed, pendingMove, lightingEnabled, ambientLightDefault, ambientLightCells, lightSources, lightMaskCells, wallLines, lightBordersDm, lightBordersPlayer, lightFlicker } = state;
  return { tokens, templates, gridCellSize, gridOffsetX, gridOffsetY, gridVisible, gridColor, fogEnabled, fogRevealed, pendingMove, lightingEnabled, ambientLightDefault, ambientLightCells, lightSources, lightMaskCells, wallLines, lightBordersDm, lightBordersPlayer, lightFlicker };
}

/**
 * What players are allowed to see. Hidden tokens are stripped here, at the
 * broadcast boundary — they must never reach player devices, not merely be
 * skipped at render time. Persistence and export use metaOnly() and keep them.
 */
function playerVisibleMeta() {
  return stripHiddenTokens(metaOnly());
}

/** Same as metaOnly but without transient fields — used for localStorage persistence. */
function persistable() {
  const { pendingMove: _, ...rest } = metaOnly();
  return rest;
}

function persist() {
  if (isPlayerMode) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable()));
  } catch { /* quota */ }
}

// ── IndexedDB for map image ──────────────────────────────────────────────────

const DB_NAME = 'phandaLedger';
const IMG_STORE = 'battleMapImages';
const SCENE_STORE = 'battleMapScenes';
/** Optional 3D packages: 'current' for the live map, `scene:<id>` per saved scene. */
const MODEL_STORE = 'battleMapModels';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 3);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IMG_STORE)) {
        req.result.createObjectStore(IMG_STORE);
      }
      if (!req.result.objectStoreNames.contains(SCENE_STORE)) {
        req.result.createObjectStore(SCENE_STORE);
      }
      if (!req.result.objectStoreNames.contains(MODEL_STORE)) {
        req.result.createObjectStore(MODEL_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function saveImage(dataUrl: string) {
  try {
    const db = await openDB();
    db.transaction(IMG_STORE, 'readwrite').objectStore(IMG_STORE).put(dataUrl, 'current');
  } catch { /* */ }
}

async function loadImage(): Promise<string | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const req = db.transaction(IMG_STORE, 'readonly').objectStore(IMG_STORE).get('current');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

async function deleteImage() {
  try {
    const db = await openDB();
    db.transaction(IMG_STORE, 'readwrite').objectStore(IMG_STORE).delete('current');
  } catch { /* */ }
}

// ── 3D model for the live map (DM side) ─────────────────────────────────────
// Kept outside BattleMapState: it can be megabytes and must not ride along on
// every metadata broadcast. Players never receive it over the socket; the
// server hands it out on request (see server/index.js, GET /battle-map-3d).

let currentModel: Scene3DPackage | null = null;
const modelListeners = new Set<() => void>();

function setCurrentModel(pkg: Scene3DPackage | null, persistIt = true) {
  currentModel = pkg;
  if (isPlayerMode) return;
  broadcastBattleMap3d(pkg);
  if (persistIt) {
    openDB().then((db) => {
      const store = db.transaction(MODEL_STORE, 'readwrite').objectStore(MODEL_STORE);
      if (pkg) store.put(pkg, 'current'); else store.delete('current');
    }).catch(() => { /* */ });
  }
  modelListeners.forEach((l) => l());
}

/** DM: whether the live map has a 3D model attached. */
export function hasCurrentModel(): boolean { return currentModel !== null; }
/** DM: the creature kinds the live map's 3D model offers for tokens (sorted; empty when none). */
export function currentCreatureKinds(): string[] {
  return currentModel?.creatures ? Object.keys(currentModel.creatures.kinds).sort() : [];
}
export function onCurrentModelChange(l: () => void): () => void {
  modelListeners.add(l);
  return () => modelListeners.delete(l);
}

// ── Hydration ────────────────────────────────────────────────────────────────

if (!isPlayerMode) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const meta = JSON.parse(raw);
      state = { ...DEFAULTS, ...meta, mapImage: null };
    }
  } catch { /* */ }

  // Load image from IndexedDB (async) and queue for WS broadcast
  loadImage().then((img) => {
    if (img) {
      state = { ...state, mapImage: img };
      emit();
      broadcastBattleMapImage(img);
    }
  });

  // Queue initial metadata broadcast
  broadcastBattleMap(playerVisibleMeta());

  // Restore and announce the live map's 3D model, if any
  openDB().then((db) => idbReq<unknown>(db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).get('current')))
    .then((raw) => {
      const pkg = validateScene3D(raw);
      if (pkg) setCurrentModel(pkg, false);
    })
    .catch(() => { /* */ });
}

// ── Player WS listeners ──────────────────────────────────────────────────────

if (isPlayerMode) {
  onBattleMapReceived((incoming: unknown) => {
    const data = incoming as Omit<BattleMapState, 'mapImage'>;
    state = { ...state, ...data };
    emit();
  });
  onBattleMapImageReceived((dataUrl: string) => {
    // Projector is driven by a real computer (HDMI/laptop), not mobile Safari,
    // so render the DM's original full-resolution image. The 2048px + JPEG
    // downscale stays for actual player devices (phones/tablets).
    if (isProjectorMode) {
      state = { ...state, mapImage: dataUrl, _imgScale: 1 };
      emit();
      return;
    }
    downscaleImage(dataUrl).then(({ url, scale }) => {
      state = { ...state, mapImage: url, _imgScale: scale };
      emit();
    });
  });
  onBattleMapCleared(() => {
    state = { ...DEFAULTS };
    emit();
  });
}

// ── Snapshot ──────────────────────────────────────────────────────────────────

function getSnapshot(): BattleMapState { return state; }

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// ── Mutations ────────────────────────────────────────────────────────────────

function _broadcastMeta() {
  if (isPlayerMode) return;
  broadcastBattleMap(playerVisibleMeta());
}

function _setMapImage(dataUrl: string) {
  state = { ...state, mapImage: dataUrl, fogEnabled: false, fogRevealed: [], lightingEnabled: false, ambientLightDefault: 'bright' as AmbientLightLevel, ambientLightCells: [], lightSources: [], lightMaskCells: [] };
  persist();
  if (!isPlayerMode) {
    // A new picture means the old 3D model no longer matches it.
    if (currentModel) setCurrentModel(null);
    saveImage(dataUrl);
    broadcastBattleMapImage(dataUrl);
    _broadcastMeta();
  }
  emit();
}

function _addToken(token: Omit<MapToken, 'id'>) {
  state = { ...state, tokens: [...state.tokens, { ...token, id: uuid() }] };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _moveToken(id: string, col: number, row: number) {
  state = { ...state, tokens: state.tokens.map((t) => t.id === id ? { ...t, col, row } : t) };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _updateToken(id: string, updates: Partial<Omit<MapToken, 'id'>>) {
  state = { ...state, tokens: state.tokens.map((t) => t.id === id ? { ...t, ...updates } : t) };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

/** Several token changes in one update, so players get one broadcast. */
function _updateTokens(patches: Record<string, Partial<Omit<MapToken, 'id'>>>) {
  if (Object.keys(patches).length === 0) return;
  state = { ...state, tokens: state.tokens.map((t) => patches[t.id] ? { ...t, ...patches[t.id] } : t) };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

/** Remove several tokens at once; lights they carried stay where they were. */
function _removeTokens(ids: string[]) {
  const gone = new Set(ids);
  const byId = new Map(state.tokens.filter((t) => gone.has(t.id)).map((t) => [t.id, t]));
  if (byId.size === 0) return;
  const lightSources = state.lightSources.map((ls) => {
    const carrier = ls.attachedTokenId ? byId.get(ls.attachedTokenId) : undefined;
    return carrier ? { ...ls, col: carrier.col, row: carrier.row, attachedTokenId: undefined } : ls;
  });
  state = { ...state, tokens: state.tokens.filter((t) => !gone.has(t.id)), lightSources };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _removeToken(id: string) {
  const removed = state.tokens.find((t) => t.id === id);
  const lightSources = state.lightSources.map((ls) => {
    if (ls.attachedTokenId === id && removed) {
      return { ...ls, col: removed.col, row: removed.row, attachedTokenId: undefined };
    }
    return ls;
  });
  state = { ...state, tokens: state.tokens.filter((t) => t.id !== id), lightSources };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _addTemplate(template: Omit<MapTemplate, 'id'>) {
  state = { ...state, templates: [...state.templates, { ...template, id: uuid() }] };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _updateTemplate(id: string, updates: Partial<Omit<MapTemplate, 'id'>>) {
  state = { ...state, templates: state.templates.map((t) => t.id === id ? { ...t, ...updates } : t) };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _removeTemplate(id: string) {
  state = { ...state, templates: state.templates.filter((t) => t.id !== id) };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _updateGrid(updates: Partial<Pick<BattleMapState, 'gridCellSize' | 'gridOffsetX' | 'gridOffsetY' | 'gridVisible' | 'gridColor'>>) {
  state = { ...state, ...updates };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

function _setFogEnabled(enabled: boolean) {
  if (isPlayerMode) return;
  state = { ...state, fogEnabled: enabled };
  persist();
  _broadcastMeta();
  emit();
}

function _revealFog(cells: string[]) {
  if (isPlayerMode) return;
  const set = new Set(state.fogRevealed);
  for (const c of cells) set.add(c);
  state = { ...state, fogRevealed: [...set] };
  persist();
  _broadcastMeta();
  emit();
}

function _coverFog(cells: string[]) {
  if (isPlayerMode) return;
  const set = new Set(state.fogRevealed);
  for (const c of cells) set.delete(c);
  state = { ...state, fogRevealed: [...set] };
  persist();
  _broadcastMeta();
  emit();
}

// ── Lighting mutations ──────────────────────────────────────────────────────

function _setLightingEnabled(enabled: boolean) {
  if (isPlayerMode) return;
  state = { ...state, lightingEnabled: enabled };
  persist();
  _broadcastMeta();
  emit();
}

function _setAmbientLightDefault(level: AmbientLightLevel) {
  if (isPlayerMode) return;
  state = { ...state, ambientLightDefault: level };
  persist();
  _broadcastMeta();
  emit();
}

function _paintAmbientLight(cells: string[], level: AmbientLightLevel) {
  if (isPlayerMode) return;
  const map = new Map<string, string>();
  for (const entry of state.ambientLightCells) {
    const [key, val] = entry.split(':');
    map.set(key, val);
  }
  for (const c of cells) map.set(c, level);
  state = { ...state, ambientLightCells: [...map].map(([k, v]) => `${k}:${v}`) };
  persist();
  _broadcastMeta();
  emit();
}

function _clearAmbientLight(cells: string[]) {
  if (isPlayerMode) return;
  const toRemove = new Set(cells);
  state = { ...state, ambientLightCells: state.ambientLightCells.filter((entry) => !toRemove.has(entry.split(':')[0])) };
  persist();
  _broadcastMeta();
  emit();
}

function _addLightSource(source: Omit<MapLightSource, 'id'>) {
  if (isPlayerMode) return;
  state = { ...state, lightSources: [...state.lightSources, { ...source, id: uuid() }] };
  persist();
  _broadcastMeta();
  emit();
}

function _moveLightSource(id: string, col: number, row: number) {
  if (isPlayerMode) return;
  state = { ...state, lightSources: state.lightSources.map((ls) => ls.id === id ? { ...ls, col, row } : ls) };
  persist();
  _broadcastMeta();
  emit();
}

function _updateLightSource(id: string, updates: Partial<Omit<MapLightSource, 'id'>>) {
  if (isPlayerMode) return;
  state = { ...state, lightSources: state.lightSources.map((ls) => ls.id === id ? { ...ls, ...updates } : ls) };
  persist();
  _broadcastMeta();
  emit();
}

function _removeLightSource(id: string) {
  if (isPlayerMode) return;
  state = { ...state, lightSources: state.lightSources.filter((ls) => ls.id !== id) };
  persist();
  _broadcastMeta();
  emit();
}

function _maskLight(cells: string[]) {
  if (isPlayerMode) return;
  const set = new Set(state.lightMaskCells);
  for (const c of cells) set.add(c);
  state = { ...state, lightMaskCells: [...set] };
  persist();
  _broadcastMeta();
  emit();
}

function _unmaskLight(cells: string[]) {
  if (isPlayerMode) return;
  const set = new Set(state.lightMaskCells);
  for (const c of cells) set.delete(c);
  state = { ...state, lightMaskCells: [...set] };
  persist();
  _broadcastMeta();
  emit();
}

function _addWallLine(points: Array<{ x: number; y: number }>) {
  if (isPlayerMode || points.length < 2) return;
  state = { ...state, wallLines: [...state.wallLines, { id: uuid(), points }] };
  persist();
  _broadcastMeta();
  emit();
}

function _removeWallLine(id: string) {
  if (isPlayerMode) return;
  state = { ...state, wallLines: state.wallLines.filter((w) => w.id !== id) };
  persist();
  _broadcastMeta();
  emit();
}

function _setLightBorders(updates: Partial<Pick<BattleMapState, 'lightBordersDm' | 'lightBordersPlayer' | 'lightFlicker'>>) {
  if (isPlayerMode) return;
  state = { ...state, ...updates };
  persist();
  _broadcastMeta();
  emit();
}

function _setPendingMove(move: PendingMove | null) {
  if (isPlayerMode) return;
  state = { ...state, pendingMove: move };
  // Don't persist — pendingMove is transient. Just broadcast + emit.
  _broadcastMeta();
  emit();
}

function _clearMap() {
  state = { ...DEFAULTS };
  persist();
  if (!isPlayerMode) {
    if (currentModel) setCurrentModel(null);
    deleteImage();
    broadcastBattleMapClear();
  }
  emit();
}

// ── Import / Export ──────────────────────────────────────────────────────────

export type BattleMapExport = ReturnType<typeof metaOnly>;

export function getBattleMapExport(): BattleMapExport {
  return metaOnly();
}

export function loadBattleMapExport(data: BattleMapExport) {
  state = { ...DEFAULTS, ...data, mapImage: state.mapImage };
  persist();
  if (!isPlayerMode) _broadcastMeta();
  emit();
}

// ── Scene library ────────────────────────────────────────────────────────────
// DM-local named snapshots of the full battlemap (meta + image) plus the NPC
// side of the combat roster, stored in IndexedDB so a multi-floor dungeon can
// be prepped ahead and swapped live. NPC entries ride along because map tokens
// link to them by id — a scene's tokens must come back with their combatants.
// PC entries are global and never scene-bound. Scenes are never broadcast or
// included in party import/export; loading one replaces the live battlemap
// wholesale and syncs to players via the normal broadcast paths (hidden tokens
// stripped as usual).

export interface SceneSummary {
  id: string;
  name: string;
  savedAt: number;
  tokenCount: number;
  npcCount: number;
  has3d: boolean;
}

interface SceneRecord {
  id: string;
  name: string;
  savedAt: number;
  meta: ReturnType<typeof persistable>;
  npcInitiative?: InitiativeEntry[]; // absent on scenes saved before roster coupling
}

const sceneImgKey = (id: string) => `scene:${id}`;

function toSummary(rec: SceneRecord, has3d = false): SceneSummary {
  return {
    id: rec.id,
    name: rec.name,
    savedAt: rec.savedAt,
    tokenCount: rec.meta.tokens.length,
    npcCount: rec.npcInitiative?.length ?? 0,
    has3d,
  };
}

export async function listScenes(): Promise<SceneSummary[]> {
  try {
    const db = await openDB();
    const recs = await idbReq<SceneRecord[]>(
      db.transaction(SCENE_STORE, 'readonly').objectStore(SCENE_STORE).getAll(),
    );
    const modelKeys = new Set(
      (await idbReq<IDBValidKey[]>(db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).getAllKeys())).map(String),
    );
    return recs
      .map((r) => toSummary(r, modelKeys.has(sceneImgKey(r.id))))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

/** Snapshot the current battlemap + NPC roster as a new scene. Requires a map image. */
export async function saveSceneAs(name: string, npcInitiative: InitiativeEntry[]): Promise<SceneSummary | null> {
  if (isPlayerMode || !state.mapImage) return null;
  const rec: SceneRecord = { id: uuid(), name, savedAt: Date.now(), meta: persistable(), npcInitiative };
  try {
    const db = await openDB();
    const tx = db.transaction([SCENE_STORE, IMG_STORE, MODEL_STORE], 'readwrite');
    tx.objectStore(SCENE_STORE).put(rec, rec.id);
    tx.objectStore(IMG_STORE).put(state.mapImage, sceneImgKey(rec.id));
    if (currentModel) tx.objectStore(MODEL_STORE).put(currentModel, sceneImgKey(rec.id));
    await idbTxDone(tx);
    return toSummary(rec, !!currentModel);
  } catch {
    return null;
  }
}

/** Replace a saved scene's contents with the current battlemap state + NPC roster. */
export async function overwriteScene(id: string, npcInitiative: InitiativeEntry[]): Promise<boolean> {
  if (isPlayerMode || !state.mapImage) return false;
  try {
    const db = await openDB();
    const existing = await idbReq<SceneRecord | undefined>(
      db.transaction(SCENE_STORE, 'readonly').objectStore(SCENE_STORE).get(id),
    );
    if (!existing) return false;
    const rec: SceneRecord = { ...existing, savedAt: Date.now(), meta: persistable(), npcInitiative };
    const tx = db.transaction([SCENE_STORE, IMG_STORE, MODEL_STORE], 'readwrite');
    tx.objectStore(SCENE_STORE).put(rec, id);
    tx.objectStore(IMG_STORE).put(state.mapImage, sceneImgKey(id));
    if (currentModel) tx.objectStore(MODEL_STORE).put(currentModel, sceneImgKey(id));
    else tx.objectStore(MODEL_STORE).delete(sceneImgKey(id));
    await idbTxDone(tx);
    return true;
  } catch {
    return false;
  }
}

export async function renameScene(id: string, name: string): Promise<boolean> {
  try {
    const db = await openDB();
    const existing = await idbReq<SceneRecord | undefined>(
      db.transaction(SCENE_STORE, 'readonly').objectStore(SCENE_STORE).get(id),
    );
    if (!existing) return false;
    const tx = db.transaction(SCENE_STORE, 'readwrite');
    tx.objectStore(SCENE_STORE).put({ ...existing, name }, id);
    await idbTxDone(tx);
    return true;
  } catch {
    return false;
  }
}

export async function deleteScene(id: string): Promise<boolean> {
  try {
    const db = await openDB();
    const tx = db.transaction([SCENE_STORE, IMG_STORE, MODEL_STORE], 'readwrite');
    tx.objectStore(SCENE_STORE).delete(id);
    tx.objectStore(IMG_STORE).delete(sceneImgKey(id));
    tx.objectStore(MODEL_STORE).delete(sceneImgKey(id));
    await idbTxDone(tx);
    return true;
  } catch {
    return false;
  }
}

/**
 * Swap the live battlemap for a saved scene (meta + image together, bypassing
 * the fog/lighting reset that a plain image upload performs) and broadcast.
 * Returns the scene's NPC roster for the caller to apply to the initiative
 * store (null for pre-coupling scenes, which leave the roster alone).
 */
export async function loadScene(id: string): Promise<{ npcInitiative: InitiativeEntry[] | null } | null> {
  if (isPlayerMode) return null;
  try {
    const db = await openDB();
    const rec = await idbReq<SceneRecord | undefined>(
      db.transaction(SCENE_STORE, 'readonly').objectStore(SCENE_STORE).get(id),
    );
    if (!rec) return null;
    const img = await idbReq<string | undefined>(
      db.transaction(IMG_STORE, 'readonly').objectStore(IMG_STORE).get(sceneImgKey(id)),
    );
    const model = validateScene3D(await idbReq<unknown>(
      db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).get(sceneImgKey(id)),
    ));
    state = { ...DEFAULTS, ...rec.meta, mapImage: img ?? null };
    setCurrentModel(model);
    persist();
    if (img) {
      saveImage(img);
      broadcastBattleMapImage(img);
    }
    _broadcastMeta();
    emit();
    return { npcInitiative: rec.npcInitiative ?? null };
  } catch {
    return null;
  }
}

// ── Scene library file export / import ───────────────────────────────────────
// Scenes are device-local (IndexedDB); this is how they travel between
// machines. The file embeds each scene's map image as a data URL, so importing
// on a fresh computer restores maps, layouts, and enemy rosters in one step.

export interface SceneLibraryExport {
  app: 'PhandaLedger';
  kind: 'scene-library';
  version: 1;
  exportedAt: string;
  scenes: Array<{
    id: string;
    name: string;
    savedAt: number;
    meta: ReturnType<typeof persistable>;
    npcInitiative?: InitiativeEntry[];
    image: string | null;
    /** Optional 3D model (see types/scene3d.ts). Absent on 2D-only scenes. */
    scene3d?: Scene3DPackage;
  }>;
}

export async function exportSceneLibrary(): Promise<SceneLibraryExport | null> {
  try {
    const db = await openDB();
    const recs = await idbReq<SceneRecord[]>(
      db.transaction(SCENE_STORE, 'readonly').objectStore(SCENE_STORE).getAll(),
    );
    const scenes: SceneLibraryExport['scenes'] = [];
    for (const rec of recs) {
      const img = await idbReq<string | undefined>(
        db.transaction(IMG_STORE, 'readonly').objectStore(IMG_STORE).get(sceneImgKey(rec.id)),
      );
      const model = validateScene3D(await idbReq<unknown>(
        db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).get(sceneImgKey(rec.id)),
      ));
      scenes.push({
        id: rec.id,
        name: rec.name,
        savedAt: rec.savedAt,
        meta: rec.meta,
        npcInitiative: rec.npcInitiative,
        image: img ?? null,
        ...(model ? { scene3d: model } : {}),
      });
    }
    scenes.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { app: 'PhandaLedger', kind: 'scene-library', version: 1, exportedAt: new Date().toISOString(), scenes };
  } catch {
    return null;
  }
}

/**
 * Merge a scene-library file into the local library. Scenes with the same id
 * update in place (re-importing a newer file syncs, not duplicates); new ids
 * are added. Returns the number imported, or -1 for an unrecognized file.
 */
export async function importSceneLibrary(data: unknown): Promise<number> {
  if (isPlayerMode) return -1;
  const obj = data as Partial<SceneLibraryExport> | null;
  if (!obj || obj.kind !== 'scene-library' || !Array.isArray(obj.scenes)) return -1;
  const valid = obj.scenes.filter((s): s is SceneLibraryExport['scenes'][number] =>
    !!s && typeof s.id === 'string' && typeof s.name === 'string' &&
    !!s.meta && typeof s.meta === 'object' && Array.isArray((s.meta as { tokens?: unknown }).tokens));
  if (valid.length === 0) return 0;
  try {
    const db = await openDB();
    const tx = db.transaction([SCENE_STORE, IMG_STORE, MODEL_STORE], 'readwrite');
    for (const s of valid) {
      const rec: SceneRecord = {
        id: s.id,
        name: s.name,
        savedAt: typeof s.savedAt === 'number' ? s.savedAt : Date.now(),
        meta: { ...DEFAULTS, ...s.meta },
        npcInitiative: Array.isArray(s.npcInitiative) ? s.npcInitiative : undefined,
      };
      tx.objectStore(SCENE_STORE).put(rec, s.id);
      if (typeof s.image === 'string' && s.image) {
        tx.objectStore(IMG_STORE).put(s.image, sceneImgKey(s.id));
      }
      // A re-import replaces the scene's 3D model too; a file without one removes it.
      const model = validateScene3D((s as { scene3d?: unknown }).scene3d);
      if (model) tx.objectStore(MODEL_STORE).put(model, sceneImgKey(s.id));
      else tx.objectStore(MODEL_STORE).delete(sceneImgKey(s.id));
    }
    await idbTxDone(tx);
    return valid.length;
  } catch {
    return -1;
  }
}

/**
 * Unscaled map metadata, in the DM's original image pixels — the space that
 * 3D packages are registered to. The regular hook rescales grid values for a
 * player's downscaled image; the eye view must not.
 */
export function useBattleMapMeta() {
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** Current map state outside React (raw, unscaled: DM side). */
export function getBattleMapState() {
  return state;
}

/** Patch several tokens at once outside React (DM shortcuts). */
export function updateBattleMapTokens(patches: Record<string, Partial<Omit<MapToken, 'id'>>>) {
  _updateTokens(patches);
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useBattleMapStore() {
  const snap = useSyncExternalStore(subscribe, getSnapshot);
  const s = snap._imgScale;

  return {
    mapImage: snap.mapImage,
    tokens: snap.tokens,
    templates: snap.templates,
    gridCellSize: snap.gridCellSize * s,
    gridOffsetX: snap.gridOffsetX * s,
    gridOffsetY: snap.gridOffsetY * s,
    gridVisible: snap.gridVisible,
    gridColor: snap.gridColor,
    fogEnabled: snap.fogEnabled,
    fogRevealed: snap.fogRevealed,
    pendingMove: snap.pendingMove,
    lightingEnabled: snap.lightingEnabled,
    ambientLightDefault: snap.ambientLightDefault,
    ambientLightCells: snap.ambientLightCells,
    lightSources: snap.lightSources,
    lightMaskCells: snap.lightMaskCells,
    // Wall lines live in original-image px; scale for player-side downscaled maps
    wallLines: s === 1 ? snap.wallLines : snap.wallLines.map((w) => ({
      ...w,
      points: w.points.map((p) => ({ x: p.x * s, y: p.y * s })),
    })),
    lightBordersDm: snap.lightBordersDm,
    lightBordersPlayer: snap.lightBordersPlayer,
    lightFlicker: snap.lightFlicker,
    imgScale: s,
    setMapImage:      useCallback((url: string) => _setMapImage(url), []),
    addToken:         useCallback((t: Omit<MapToken, 'id'>) => _addToken(t), []),
    updateToken:      useCallback((id: string, u: Partial<Omit<MapToken, 'id'>>) => _updateToken(id, u), []),
    moveToken:        useCallback((id: string, col: number, row: number) => _moveToken(id, col, row), []),
    removeToken:      useCallback((id: string) => _removeToken(id), []),
    updateTokens:     useCallback((p: Record<string, Partial<Omit<MapToken, 'id'>>>) => _updateTokens(p), []),
    removeTokens:     useCallback((ids: string[]) => _removeTokens(ids), []),
    addTemplate:      useCallback((t: Omit<MapTemplate, 'id'>) => _addTemplate(t), []),
    updateTemplate:   useCallback((id: string, u: Partial<Omit<MapTemplate, 'id'>>) => _updateTemplate(id, u), []),
    removeTemplate:   useCallback((id: string) => _removeTemplate(id), []),
    updateGridConfig: useCallback((u: Parameters<typeof _updateGrid>[0]) => _updateGrid(u), []),
    clearMap:         useCallback(() => _clearMap(), []),
    setFogEnabled:    useCallback((enabled: boolean) => _setFogEnabled(enabled), []),
    revealFog:        useCallback((cells: string[]) => _revealFog(cells), []),
    coverFog:         useCallback((cells: string[]) => _coverFog(cells), []),
    setPendingMove:   useCallback((move: PendingMove | null) => _setPendingMove(move), []),
    setLightingEnabled:  useCallback((enabled: boolean) => _setLightingEnabled(enabled), []),
    setAmbientLightDefault: useCallback((level: AmbientLightLevel) => _setAmbientLightDefault(level), []),
    paintAmbientLight:   useCallback((cells: string[], level: AmbientLightLevel) => _paintAmbientLight(cells, level), []),
    clearAmbientLight:   useCallback((cells: string[]) => _clearAmbientLight(cells), []),
    addLightSource:      useCallback((s: Omit<MapLightSource, 'id'>) => _addLightSource(s), []),
    moveLightSource:     useCallback((id: string, col: number, row: number) => _moveLightSource(id, col, row), []),
    updateLightSource:   useCallback((id: string, u: Partial<Omit<MapLightSource, 'id'>>) => _updateLightSource(id, u), []),
    removeLightSource:   useCallback((id: string) => _removeLightSource(id), []),
    maskLight:           useCallback((cells: string[]) => _maskLight(cells), []),
    unmaskLight:         useCallback((cells: string[]) => _unmaskLight(cells), []),
    setLightBorders:     useCallback((u: Parameters<typeof _setLightBorders>[0]) => _setLightBorders(u), []),
    addWallLine:         useCallback((points: Array<{ x: number; y: number }>) => _addWallLine(points), []),
    removeWallLine:      useCallback((id: string) => _removeWallLine(id), []),
  };
}
