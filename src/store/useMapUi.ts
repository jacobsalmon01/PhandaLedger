/**
 * The DM battle map's UI state: what is selected, which tool is on, which
 * menus are open. It lives here rather than inside <BattleMap> so other
 * panels (the new DM screen's toolbar, inspector and combat board) can read
 * and change it.
 *
 * Not persisted and not broadcast: it is the DM's local view state. Uses the
 * same useSyncExternalStore pattern as the main store.
 *
 * <BattleMap> also registers a few imperative commands (zoom, fit, upload…)
 * that only it can carry out, because they need its viewport and refs.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { SceneSummary } from './useBattleMapStore';
import type { MapTemplate, MapToken } from '../types/battlemap';
import type { Character } from '../types/character';
import type { InitiativeEntry } from '../types/initiative';

export type LightBrush = 'bright' | 'dim' | 'dark' | 'erase';
export type MapMode = 'select' | 'measure' | 'fog' | 'walls' | 'light';

export interface MapUiState {
  selectedTokenId: string | null;
  groupIds: string[];
  selectedTemplateId: string | null;
  selectedLightSourceId: string | null;
  showAddMenu: boolean;
  showAoeMenu: boolean;
  showSceneMenu: boolean;
  confirmLoadScene: SceneSummary | null;
  measureMode: boolean;
  fogMode: boolean;
  fogBrushSize: number;
  lightMode: boolean;
  lightBrushSize: number;
  lightBrushType: LightBrush;
  lightMaskMode: boolean;
  showLightPanel: boolean;
  wallDrawMode: boolean;
  wallSubMode: 'draw' | 'line';
  battleMode: boolean;
  showClearConfirm: boolean;
  showGridPanel: boolean;
  projectorControlMode: boolean;
  /** Mirrors of <BattleMap>'s view state, for display elsewhere (read-only here). */
  zoom: number;
  mapLoaded: boolean;
  /** Name of the scene last loaded or saved (DM display only; kept per browser). */
  sceneName: string | null;
}

const DEFAULTS: MapUiState = {
  selectedTokenId: null,
  groupIds: [],
  selectedTemplateId: null,
  selectedLightSourceId: null,
  showAddMenu: false,
  showAoeMenu: false,
  showSceneMenu: false,
  confirmLoadScene: null,
  measureMode: false,
  fogMode: false,
  fogBrushSize: 1,
  lightMode: false,
  lightBrushSize: 1,
  lightBrushType: 'bright',
  lightMaskMode: false,
  showLightPanel: false,
  wallDrawMode: false,
  wallSubMode: 'draw',
  battleMode: false,
  showClearConfirm: false,
  showGridPanel: false,
  projectorControlMode: false,
  zoom: 1,
  mapLoaded: false,
  sceneName: null,
};

const SCENE_NAME_KEY = 'phandaLedger_dmSceneName';
function storedSceneName(): string | null {
  try { return localStorage.getItem(SCENE_NAME_KEY); } catch { return null; }
}

/** Remember which scene the DM is on (shown in the new DM screen's top bar). */
export function setSceneName(name: string | null) {
  try { if (name) localStorage.setItem(SCENE_NAME_KEY, name); else localStorage.removeItem(SCENE_NAME_KEY); } catch { /* private mode */ }
  setMapUi({ sceneName: name });
}

let state: MapUiState = { ...DEFAULTS, sceneName: storedSceneName() };
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function getMapUi(): MapUiState {
  return state;
}

export function setMapUi(patch: Partial<MapUiState>) {
  let changed = false;
  for (const k in patch) {
    if (!Object.is(state[k as keyof MapUiState], patch[k as keyof MapUiState])) { changed = true; break; }
  }
  if (!changed) return;
  state = { ...state, ...patch };
  emit();
}

/** Back to defaults (when the map unmounts, as local state used to). */
export function resetMapUi() {
  state = { ...DEFAULTS, sceneName: state.sceneName };
  emit();
}

type Setter<T> = (v: T | ((prev: T) => T)) => void;

const setters = new Map<keyof MapUiState, Setter<unknown>>();

function setterFor<K extends keyof MapUiState>(key: K): Setter<MapUiState[K]> {
  let s = setters.get(key);
  if (!s) {
    s = (v) => {
      const next = typeof v === 'function' ? (v as (p: unknown) => unknown)(state[key]) : v;
      setMapUi({ [key]: next } as Partial<MapUiState>);
    };
    setters.set(key, s);
  }
  return s as Setter<MapUiState[K]>;
}

/** Like useState, but the value lives in this store. */
export function useMapUiField<K extends keyof MapUiState>(key: K): [MapUiState[K], Setter<MapUiState[K]>] {
  const get = useCallback(() => state[key], [key]);
  const value = useSyncExternalStore(subscribe, get, get);
  return [value, setterFor(key)];
}

/** The whole state (re-renders on any change). */
export function useMapUi(): MapUiState {
  return useSyncExternalStore(subscribe, getMapUi, getMapUi);
}

/** The tool mode the booleans add up to. */
export function currentMode(s: Pick<MapUiState, 'measureMode' | 'fogMode' | 'wallDrawMode' | 'lightMode'>): MapMode {
  if (s.measureMode) return 'measure';
  if (s.fogMode) return 'fog';
  if (s.wallDrawMode) return 'walls';
  if (s.lightMode) return 'light';
  return 'select';
}

// ── Commands only <BattleMap> can carry out ─────────────────────────────────

export interface MapCommands {
  zoomBy(factor: number): void;
  fitToView(): void;
  uploadMap(): void;
  toggleProjectorControl(): void;
  setMode(mode: MapMode): void;
  revealAllFog(): void;
  coverAllFog(): void;
  cancelMove(): void;
  promoteTokens(targets: MapToken[], name: string, init: string, hp: string): void;
  promoteBatchFor(token: MapToken): MapToken[];
  focusToken(id: string): void;
  /** Remove the selected light, token or template (as Delete does). */
  deleteSelected(): void;
  /** Place things in the middle of the current view (the add-token, spell-area and light menus). */
  addPartyToken(ch: Character): void;
  addNpcToken(entry: InitiativeEntry, opts: { hidden: boolean; size: number }): void;
  addCustomTokens(opts: { label: string; color: string; size: number; count: number; hidden: boolean }): void;
  addTemplate(opts: { type: MapTemplate['type']; size: number; color: string }): void;
  addLightSource(opts: { label: string; brightRadius: number; dimRadius: number; attachedTokenId?: string }): void;
  /** Battle mode: accept the pending ghost move. */
  confirmMove(): void;
  /** Remove the map image, tokens, spell areas, fog and lights, and reset the view. */
  clearMap(): void;
}

let commands: Partial<MapCommands> = {};

export function registerMapCommands(c: Partial<MapCommands>): () => void {
  commands = c;
  return () => { if (commands === c) commands = {}; };
}

/** Call a command if the map is mounted; returns its result or undefined. */
export const mapCommands: MapCommands = new Proxy({} as MapCommands, {
  get(_t, prop: string) {
    return (...args: unknown[]) => {
      const fn = (commands as Record<string, ((...a: unknown[]) => unknown) | undefined>)[prop];
      return fn ? fn(...args) : undefined;
    };
  },
});
