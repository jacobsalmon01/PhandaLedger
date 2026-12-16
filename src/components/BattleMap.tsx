import React, { useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import { tokensInBox, toggleId, unionIds, groupShift, promotableInGroup, sharedLabelBase } from '../utils/tokenGroups';
import { createPortal } from 'react-dom';
import {
  useBattleMapStore,
  listScenes, saveSceneAs, overwriteScene, renameScene, deleteScene, loadScene,
  exportSceneLibrary, importSceneLibrary,
  currentCreatureKinds, onCurrentModelChange,
  type SceneSummary,
} from '../store/useBattleMapStore';
import { triggerDownload } from '../utils/importExport';
import { useStore } from '../store/useStore';
import { useCombatUi } from '../store/useCombatUi';
import { useMapUiField, setMapUi, setSceneName, resetMapUi, registerMapCommands, type MapMode } from '../store/useMapUi';
import { isPlayerMode, isProjectorMode, broadcastProjectorViewport, onProjectorViewportReceived, onTurnBannerReceived, onScene3dInfo, type TurnBanner } from '../store/wsClient';
import type { Scene3DInfo } from '../types/scene3d';

// three.js lives in this chunk; it only loads when a player opens the eye view.
const EyeView = lazy(() => import('./EyeView'));
import type { ProjectorViewport, ProjectorViewportFrame } from '../store/wsClient';
import type { MapToken, MapTemplate, MapLightSource, AmbientLightLevel } from '../types/battlemap';
import type { Character } from '../types/character';
import { npcNameSeries, type InitiativeEntry } from '../types/initiative';
import { getConditionDef } from '../types/conditions';
import { uuid } from '../utils/uuid';
import { wallSegments, visibilityPolygon, originInWall, polylineSegments, simplifyPolyline, distToSegment, pointInPolygon, type Point as VisPoint, type VisPolyPoint } from '../utils/visibility';


// ── Zoom limits ─────────────────────────────────────────────────────────────
// Keep conservative to avoid crashing mobile Safari (GPU texture memory limits
// when CSS scale() is applied across multiple overlay canvases).
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 5;

// ── Canvas memory safety ────────────────────────────────────────────────────
// Large map images can allocate multiple canvases at full resolution, exceeding
// mobile Safari's GPU memory budget and crashing the page. Cap the backing
// store to 2048² pixels; CSS width/height still matches the image so the
// browser upscales the lower-res overlay — perfectly fine for grid/fog/light.
const MAX_CANVAS_AREA = 4_194_304; // 2048 * 2048

function canvasScaleFor(w: number, h: number): number {
  const px = w * h;
  return px > MAX_CANVAS_AREA ? Math.sqrt(MAX_CANVAS_AREA / px) : 1;
}

/** Resize a canvas backing store (capped), apply the coordinate transform, and clear. */
function prepCanvas(
  canvas: HTMLCanvasElement,
  imgW: number,
  imgH: number,
  scale: number,
): CanvasRenderingContext2D | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const w = Math.round(imgW * scale);
  const h = Math.round(imgH * scale);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, imgW, imgH);
  return ctx;
}

// ── Token color palette ──────────────────────────────────────────────────────

// NPC/custom token colors — includes Crimson (red) to mark enemies
const TOKEN_COLORS = [
  { name: 'Cerulean', hex: '#4a6fa5' },
  { name: 'Crimson',  hex: '#9b3a3a' },
  { name: 'Emerald',  hex: '#4a7a3a' },
  { name: 'Amethyst', hex: '#6b4a8a' },
  { name: 'Amber',    hex: '#b8703a' },
  { name: 'Teal',     hex: '#3a7a7a' },
  { name: 'Gold',     hex: '#c8a44e' },
  { name: 'Silver',   hex: '#8a8a8a' },
];

// Party character token colors — Crimson excluded so red is reserved for NPCs
const PC_TOKEN_COLORS = TOKEN_COLORS.filter((c) => c.name !== 'Crimson');

// ── Token size options ────────────────────────────────────────────────────────

const TOKEN_SIZES = [
  { size: 0.5, label: 'Tiny' },
  { size: 1,   label: 'Med'  },
  { size: 2,   label: 'Large' },
  { size: 3,   label: 'Huge' },
  { size: 4,   label: 'Garg' },
];

// ── AoE constants ─────────────────────────────────────────────────────────────

const AOE_COLORS = [
  { name: 'Flame',   hex: '#e8532e' },
  { name: 'Frost',   hex: '#4aa0ff' },
  { name: 'Void',    hex: '#c84aff' },
  { name: 'Venom',   hex: '#4add6e' },
  { name: 'Radiant', hex: '#ffd040' },
  { name: 'Storm',   hex: '#40ddff' },
];

const AOE_SIZES: Record<MapTemplate['type'], number[]> = {
  circle: [5, 10, 15, 20, 30],
  cone:   [15, 30, 45, 60],
  line:   [30, 60, 100],
  cube:   [5, 10, 15, 20],
};

const AOE_DEFAULTS: Record<MapTemplate['type'], number> = {
  circle: 20,
  cone:   30,
  line:   60,
  cube:   15,
};

// ── Shape icon (tiny preview SVGs for AoE menu) ───────────────────────────────

function ShapeIcon({ type }: { type: MapTemplate['type'] }) {
  const s = 22;
  const cx = s / 2, cy = s / 2, r = s * 0.4;
  switch (type) {
    case 'circle':
      return (
        <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
          <circle cx={cx} cy={cy} r={r} fill="currentColor" fillOpacity={0.3}
            stroke="currentColor" strokeWidth={1.5} />
        </svg>
      );
    case 'cone': {
      const tx = cx, ty = cy + r * 0.3;
      const x1 = cx - r * 0.95, y1 = cy - r * 0.7;
      const x2 = cx + r * 0.95, y2 = cy - r * 0.7;
      return (
        <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
          <path d={`M ${tx} ${ty} L ${x1} ${y1} Q ${cx} ${cy - r} ${x2} ${y2} Z`}
            fill="currentColor" fillOpacity={0.3} stroke="currentColor" strokeWidth={1.5} />
        </svg>
      );
    }
    case 'line': {
      const hw = s * 0.14;
      return (
        <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
          <rect x={s * 0.1} y={cy - hw} width={s * 0.8} height={hw * 2}
            fill="currentColor" fillOpacity={0.3} stroke="currentColor" strokeWidth={1.5} rx={2} />
        </svg>
      );
    }
    case 'cube': {
      const hw = r * 0.78;
      return (
        <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
          <rect x={cx - hw} y={cy - hw} width={hw * 2} height={hw * 2}
            fill="currentColor" fillOpacity={0.3} stroke="currentColor" strokeWidth={1.5} />
        </svg>
      );
    }
  }
}

/** Compact token label for an NPC entry: "Goblin 3" → "G3", "Dire Wolf 12" → "DW12". */
function npcTokenLabel(name: string): string {
  const m = name.match(/^(.*?)\s*(\d+)$/);
  const base = (m ? m[1] : name).trim();
  const num = m ? m[2] : '';
  const initials = base.split(/\s+/).map((w) => w[0] ?? '').join('').toUpperCase();
  return (initials.slice(0, Math.max(1, Math.min(2, 4 - num.length))) + num) || '?';
}

// ── Add Token dropdown ────────────────────────────────────────────────────────

function AddTokenMenu({
  characters,
  npcEntries,
  tokens,
  onAddPartyToken,
  onAddNpcToken,
  onAddCustomToken,
  style,
}: {
  characters: Character[];
  npcEntries: InitiativeEntry[];
  tokens: MapToken[];
  onAddPartyToken: (ch: Character) => void;
  onAddNpcToken: (entry: InitiativeEntry, opts: { hidden: boolean; size: number }) => void;
  onAddCustomToken: (opts: { label: string; color: string; size: number; count: number; hidden: boolean }) => void;
  style?: React.CSSProperties;
}) {
  const [label, setLabel] = useState('');
  const [color, setColor] = useState(TOKEN_COLORS[1].hex);
  const [size, setSize] = useState(1);
  const [count, setCount] = useState(1);
  const [hidden, setHidden] = useState(false);
  // Per-enemy spawn configurator (expanded row)
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [spawnSize, setSpawnSize] = useState(1);
  const [spawnHidden, setSpawnHidden] = useState(false);

  const placedCharIds = new Set(
    tokens.filter((t) => t.characterId).map((t) => t.characterId!),
  );
  const placedEntryIds = new Set(
    tokens.filter((t) => t.initiativeEntryId).map((t) => t.initiativeEntryId!),
  );

  return (
    <div className="bm-add-menu" style={style} onClick={(e) => e.stopPropagation()}>
      <div className="bm-add-menu__scroll">
      {characters.length > 0 && (
        <div className="bm-add-menu__section">
          <div className="bm-add-menu__heading">Party</div>
          <div className="bm-add-menu__party-list">
            {characters.map((ch, i) => {
              const placed = placedCharIds.has(ch.id);
              return (
                <button
                  key={ch.id}
                  className={`bm-add-menu__party-item${placed ? ' bm-add-menu__party-item--placed' : ''}`}
                  onClick={() => { if (!placed) onAddPartyToken(ch); }}
                  disabled={placed}
                >
                  <span
                    className="bm-add-menu__party-initial"
                    style={{ background: PC_TOKEN_COLORS[i % PC_TOKEN_COLORS.length].hex }}
                  >
                    {(ch.name || '?')[0].toUpperCase()}
                  </span>
                  <span className="bm-add-menu__party-name">
                    {ch.name || 'Unnamed'}
                  </span>
                  {placed && <span className="bm-add-menu__party-check">{'\u2713'}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {npcEntries.length > 0 && (
        <div className="bm-add-menu__section">
          <div className="bm-add-menu__heading">Enemies</div>
          <div className="bm-add-menu__party-list">
            {npcEntries.map((entry) => {
              const placed = placedEntryIds.has(entry.id);
              const expanded = expandedEntryId === entry.id;
              return (
                <div key={entry.id} className={`bm-npc-row${expanded ? ' bm-npc-row--expanded' : ''}`}>
                  <div className="bm-npc-row__main">
                    <button
                      className={`bm-add-menu__party-item${placed ? ' bm-add-menu__party-item--placed' : ''}`}
                      onClick={() => { if (!placed) onAddNpcToken(entry, { hidden, size: 1 }); }}
                      disabled={placed}
                      title={placed ? 'Already on the map' : `Place ${entry.name}${hidden ? ' (hidden from players)' : ''}`}
                    >
                      <span
                        className="bm-add-menu__party-initial"
                        style={{ background: '#c0392b' }}
                      >
                        {(entry.name || '?')[0].toUpperCase()}
                      </span>
                      <span className="bm-add-menu__party-name">
                        {entry.name}
                        {(entry.maxHp ?? 0) > 0 && (
                          <span className="bm-add-menu__party-sub"> {entry.hp ?? 0}/{entry.maxHp}</span>
                        )}
                      </span>
                      {placed && <span className="bm-add-menu__party-check">{'✓'}</span>}
                    </button>
                    {!placed && (
                      <button
                        className={`bm-npc-row__cfg${expanded ? ' bm-npc-row__cfg--open' : ''}`}
                        title="Spawn options — size and visibility"
                        onClick={() => {
                          if (expanded) {
                            setExpandedEntryId(null);
                          } else {
                            setExpandedEntryId(entry.id);
                            setSpawnSize(1);
                            setSpawnHidden(hidden);
                          }
                        }}
                      >
                        <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M2.5 4l3 3 3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      </button>
                    )}
                  </div>
                  {expanded && !placed && (
                    <div className="bm-npc-spawn">
                      <div className="bm-npc-spawn__sizes">
                        {TOKEN_SIZES.map(({ size: s, label: sizeLabel }) => (
                          <button
                            key={s}
                            className={`bm-add-menu__size-btn${spawnSize === s ? ' bm-add-menu__size-btn--active' : ''}`}
                            onClick={() => setSpawnSize(s)}
                          >
                            {sizeLabel}
                          </button>
                        ))}
                      </div>
                      <div className="bm-npc-spawn__row">
                        <button
                          className={`bm-npc-spawn__hidden${spawnHidden ? ' bm-npc-spawn__hidden--on' : ''}`}
                          title={spawnHidden ? 'Will spawn hidden from players' : 'Spawn hidden from players'}
                          onClick={() => setSpawnHidden(!spawnHidden)}
                        >
                          <svg width="12" height="12" viewBox="0 0 14 14" fill="none"><path d="M1.5 7s2.2-3.8 5.5-3.8S12.5 7 12.5 7s-2.2 3.8-5.5 3.8S1.5 7 1.5 7z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><circle cx="7" cy="7" r="1.7" stroke="currentColor" strokeWidth="1.2"/><path d="M2.5 11.5l9-9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
                          <span>Hidden</span>
                        </button>
                        <button
                          className="bm-npc-spawn__place"
                          onClick={() => {
                            onAddNpcToken(entry, { hidden: spawnHidden, size: spawnSize });
                            setExpandedEntryId(null);
                          }}
                        >
                          Place
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Custom</div>
        <div className="bm-add-menu__custom">
          <input
            className="bm-add-menu__input"
            placeholder={count > 1 ? 'Prefix (e.g. O)' : 'Label...'}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={count > 1 ? 2 : 4}
          />
          <div className="bm-add-menu__colors">
            {TOKEN_COLORS.map((c) => (
              <button
                key={c.hex}
                className={`bm-add-menu__swatch${color === c.hex ? ' bm-add-menu__swatch--active' : ''}`}
                style={{ backgroundColor: c.hex }}
                onClick={() => setColor(c.hex)}
                title={c.name}
              />
            ))}
          </div>
          <div className="bm-add-menu__size-row">
            <span className="bm-add-menu__size-label">Size</span>
            <div className="bm-add-menu__size-btns">
              {TOKEN_SIZES.map(({ size: s, label }) => (
                <button
                  key={s}
                  className={`bm-add-menu__size-btn${size === s ? ' bm-add-menu__size-btn--active' : ''}`}
                  onClick={() => setSize(s)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="bm-add-menu__size-row">
            <span className="bm-add-menu__size-label">Count</span>
            <div className="bm-add-menu__count-row">
              <button
                className="bm-add-menu__count-btn"
                onClick={() => setCount((c) => Math.max(1, c - 1))}
                disabled={count <= 1}
              >
                −
              </button>
              <input
                type="number"
                className="bm-add-menu__count"
                min={1}
                max={20}
                value={count}
                onChange={(e) => setCount(Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1)))}
              />
              <button
                className="bm-add-menu__count-btn"
                onClick={() => setCount((c) => Math.min(20, c + 1))}
                disabled={count >= 20}
              >
                +
              </button>
              {count > 1 && (
                <span className="bm-add-menu__count-hint">
                  → {(label || '?').toUpperCase().slice(0, 2)}1…{(label || '?').toUpperCase().slice(0, 2)}{count}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
      <label className="bm-add-menu__hidden-toggle">
        <input
          type="checkbox"
          checked={hidden}
          onChange={(e) => setHidden(e.target.checked)}
        />
        <span>Hidden from players</span>
      </label>
      <button
        className="bm-add-menu__place-btn"
        onClick={() => {
          onAddCustomToken({ label: label || '?', color, size, count, hidden });
          setLabel('');
        }}
      >
        {count > 1 ? `Place ${count} Tokens` : 'Place Token'}
      </button>
    </div>
  );
}

// ── Add AoE menu ──────────────────────────────────────────────────────────────

function AddAoeMenu({
  onAdd,
  style,
}: {
  onAdd: (opts: { type: MapTemplate['type']; size: number; color: string }) => void;
  style?: React.CSSProperties;
}) {
  const [type, setType] = useState<MapTemplate['type']>('circle');
  const [size, setSize] = useState(AOE_DEFAULTS.circle);
  const [sizeInput, setSizeInput] = useState(String(AOE_DEFAULTS.circle));
  const [color, setColor] = useState(AOE_COLORS[0].hex);

  function handleTypeChange(t: MapTemplate['type']) {
    setType(t);
    const def = AOE_DEFAULTS[t];
    setSize(def);
    setSizeInput(String(def));
  }

  function handlePresetSize(ft: number) {
    setSize(ft);
    setSizeInput(String(ft));
  }

  function commitSizeInput() {
    const parsed = parseFloat(sizeInput);
    if (!isNaN(parsed) && parsed > 0) {
      setSize(parsed);
      setSizeInput(String(parsed));
    } else {
      setSizeInput(String(size));
    }
  }

  return (
    <div className="bm-add-menu" style={style} onClick={(e) => e.stopPropagation()}>
      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Shape</div>
        <div className="bm-add-menu__shape-icons">
          {(['circle', 'cone', 'line', 'cube'] as MapTemplate['type'][]).map((t) => (
            <button
              key={t}
              className={`bm-add-menu__shape-icon${type === t ? ' bm-add-menu__shape-icon--active' : ''}`}
              onClick={() => handleTypeChange(t)}
              title={t.charAt(0).toUpperCase() + t.slice(1)}
            >
              <ShapeIcon type={t} />
              <span>{t}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Size</div>
        <div className="bm-add-menu__ft-row">
          {AOE_SIZES[type].map((ft) => (
            <button
              key={ft}
              className={`bm-add-menu__ft-btn${size === ft ? ' bm-add-menu__ft-btn--active' : ''}`}
              onClick={() => handlePresetSize(ft)}
            >
              {ft}
            </button>
          ))}
          <input
            className="bm-add-menu__ft-input"
            type="number"
            min="1"
            step="0.5"
            value={sizeInput}
            onChange={(e) => setSizeInput(e.target.value)}
            onBlur={commitSizeInput}
            onKeyDown={(e) => { if (e.key === 'Enter') { commitSizeInput(); (e.target as HTMLInputElement).blur(); } }}
          />
          <span className="bm-add-menu__ft-unit">ft</span>
        </div>
      </div>

      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Color</div>
        <div className="bm-add-menu__colors">
          {AOE_COLORS.map((c) => (
            <button
              key={c.hex}
              className={`bm-add-menu__swatch${color === c.hex ? ' bm-add-menu__swatch--active' : ''}`}
              style={{ backgroundColor: c.hex }}
              onClick={() => setColor(c.hex)}
              title={c.name}
            />
          ))}
        </div>
      </div>

      <button
        className="bm-add-menu__place-btn"
        onClick={() => onAdd({ type, size, color })}
      >
        Place Template
      </button>
    </div>
  );
}

// ── Scene library menu ────────────────────────────────────────────────────────

function SceneMenu({
  hasMap,
  npcEntries,
  onLoadRequest,
  style,
}: {
  hasMap: boolean;
  npcEntries: InitiativeEntry[];
  onLoadRequest: (scene: SceneSummary) => void;
  style?: React.CSSProperties;
}) {
  const [scenes, setScenes] = useState<SceneSummary[] | null>(null);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [armed, setArmed] = useState<{ id: string; action: 'delete' | 'overwrite' } | null>(null);
  const [savedFlash, setSavedFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ioStatus, setIoStatus] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  // Clear the "✓ Saved" flash after a moment
  useEffect(() => {
    if (!savedFlash) return;
    const t = setTimeout(() => setSavedFlash(null), 1800);
    return () => clearTimeout(t);
  }, [savedFlash]);

  useEffect(() => {
    if (!ioStatus) return;
    const t = setTimeout(() => setIoStatus(null), 3000);
    return () => clearTimeout(t);
  }, [ioStatus]);

  async function handleExportLibrary() {
    const lib = await exportSceneLibrary();
    if (!lib || lib.scenes.length === 0) {
      setIoStatus('Nothing to export');
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(`phandaLedger-scenes-${date}.json`, lib);
    setIoStatus(`${lib.scenes.length} exported`);
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const n = await importSceneLibrary(parsed);
      if (n < 0) {
        setIoStatus('Not a scene file');
      } else {
        setIoStatus(`${n} imported`);
        refresh();
      }
    } catch {
      setIoStatus('Not a scene file');
    }
  }

  function refresh() {
    listScenes().then(setScenes);
  }
  useEffect(refresh, []);

  // Two-step destructive buttons disarm after a moment
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 2500);
    return () => clearTimeout(t);
  }, [armed]);

  async function handleSaveAs() {
    const name = newName.trim();
    if (!name || !hasMap || busy) return;
    setBusy(true);
    if (await saveSceneAs(name, npcEntries)) setSceneName(name);
    setNewName('');
    refresh();
    setBusy(false);
  }

  async function commitRename(id: string) {
    const name = renameVal.trim();
    if (name) await renameScene(id, name);
    setRenamingId(null);
    refresh();
  }

  function fmtDate(ts: number) {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  return (
    <div className="bm-add-menu bm-scene-menu" style={style} onClick={(e) => e.stopPropagation()}>
      <div className="bm-add-menu__scroll">
        <div className="bm-add-menu__section">
          <div className="bm-add-menu__heading">Saved Scenes</div>
          {scenes === null ? (
            <div className="bm-scene-empty">Loading{'…'}</div>
          ) : scenes.length === 0 ? (
            <div className="bm-scene-empty">
              No scenes yet. Set up a map — tokens, fog, lighting — and save it below to swap floors instantly later.
            </div>
          ) : (
            <div className="bm-scene-list">
              {scenes.map((s) => renamingId === s.id ? (
                <div key={s.id} className="bm-scene-row bm-scene-row--renaming">
                  <input
                    className="bm-add-menu__input"
                    value={renameVal}
                    autoFocus
                    maxLength={40}
                    onChange={(e) => setRenameVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(s.id);
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                  />
                  <button className="bm-scene-row__btn" title="Save name" onClick={() => commitRename(s.id)}>
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2.5 7l3 3 5-6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </button>
                </div>
              ) : (
                <div key={s.id} className="bm-scene-row" onClick={() => onLoadRequest(s)} title={`Load "${s.name}"`}>
                  <div className="bm-scene-row__info">
                    <span className="bm-scene-row__name">{s.name}</span>
                    <span className="bm-scene-row__meta">
                      {s.tokenCount} token{s.tokenCount === 1 ? '' : 's'}
                      {s.npcCount > 0 && <> {'·'} {s.npcCount} foe{s.npcCount === 1 ? '' : 's'}</>}
                      {s.has3d && <> {'·'} 3D</>}
                      {' '}{'·'} {fmtDate(s.savedAt)}
                    </span>
                  </div>
                  <div className="bm-scene-row__actions" onClick={(e) => e.stopPropagation()}>
                    {savedFlash === s.id ? (
                      <span className="bm-scene-row__flash">✓ Saved</span>
                    ) : armed?.id === s.id ? (
                      <button
                        className="bm-scene-row__btn bm-scene-row__btn--armed bm-scene-row__btn--confirm"
                        title={armed.action === 'overwrite'
                          ? 'Overwrite this scene with the current map and enemy roster'
                          : 'Permanently delete this scene'}
                        onClick={async () => {
                          const action = armed.action;
                          setArmed(null);
                          if (action === 'overwrite') {
                            const ok = await overwriteScene(s.id, npcEntries);
                            if (ok) { setSavedFlash(s.id); setSceneName(s.name); }
                          } else {
                            await deleteScene(s.id);
                          }
                          refresh();
                        }}
                      >
                        {armed.action === 'overwrite' ? 'Overwrite?' : 'Delete?'}
                      </button>
                    ) : (
                      <>
                        <button
                          className="bm-scene-row__btn"
                          title="Overwrite with current map state"
                          disabled={!hasMap}
                          onClick={() => setArmed({ id: s.id, action: 'overwrite' })}
                        >
                          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 1.5v6M4 5l2.5 2.5L9 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M2 9v1.5a1 1 0 001 1h7a1 1 0 001-1V9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
                        </button>
                        <button
                          className="bm-scene-row__btn"
                          title="Rename"
                          onClick={() => { setRenamingId(s.id); setRenameVal(s.name); }}
                        >
                          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M8.5 2l2.5 2.5L5 10.5l-3 .5.5-3L8.5 2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/></svg>
                        </button>
                        <button
                          className="bm-scene-row__btn"
                          title="Delete scene"
                          onClick={() => setArmed({ id: s.id, action: 'delete' })}
                        >
                          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2.5 3.5h8M5 3.5V2.5a1 1 0 011-1h1a1 1 0 011 1v1M4 3.5l.5 7a1 1 0 001 .5h2a1 1 0 001-.5l.5-7" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="bm-scene-io">
        <button
          className="bm-scene-io__btn"
          disabled={!scenes || scenes.length === 0}
          onClick={handleExportLibrary}
          title="Download every scene — maps, layouts, and enemy rosters — as one .json for another machine or backup"
        >
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M6 1.5v6M3.5 5L6 7.5 8.5 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M1.5 8.5v1a1 1 0 001 1h7a1 1 0 001-1v-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
          Export
        </button>
        <button
          className="bm-scene-io__btn"
          onClick={() => importFileRef.current?.click()}
          title="Import scenes from a .json file — same scenes update, new ones are added"
        >
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M6 7.5v-6M3.5 4L6 1.5 8.5 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M1.5 8.5v1a1 1 0 001 1h7a1 1 0 001-1v-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
          Import
        </button>
        <input
          ref={importFileRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
        {ioStatus && <span className="bm-scene-io__status">{ioStatus}</span>}
      </div>
      <div className="bm-scene-save">
        <input
          className="bm-add-menu__input"
          placeholder={hasMap ? 'Scene name…' : 'Upload a map first…'}
          value={newName}
          maxLength={40}
          disabled={!hasMap}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAs(); }}
        />
      </div>
      <button
        className="bm-add-menu__place-btn"
        disabled={!hasMap || !newName.trim() || busy}
        onClick={handleSaveAs}
      >
        Save Current Scene
      </button>
    </div>
  );
}

// ── Template SVG shape ────────────────────────────────────────────────────────

function TemplateShape({
  template,
  gridCellSize,
  gridOffsetX,
  gridOffsetY,
  isSelected,
  isDragging,
  dragCell,
  displayRotation,
  onPointerDown,
  onRotateHandlePointerDown,
}: {
  template: MapTemplate;
  gridCellSize: number;
  gridOffsetX: number;
  gridOffsetY: number;
  isSelected: boolean;
  isDragging: boolean;
  dragCell: { col: number; row: number } | null;
  displayRotation: number;
  onPointerDown: (e: React.PointerEvent, t: MapTemplate) => void;
  onRotateHandlePointerDown: (e: React.PointerEvent, t: MapTemplate) => void;
}) {
  const col = isDragging && dragCell ? dragCell.col : template.col;
  const row = isDragging && dragCell ? dragCell.row : template.row;
  const ox = gridOffsetX + (col + 0.5) * gridCellSize;
  const oy = gridOffsetY + (row + 0.5) * gridCellSize;
  const rot = displayRotation * (Math.PI / 180);
  const r = (template.size / 5) * gridCellSize;
  const { color } = template;
  const fillOpacity = isSelected ? 0.38 : 0.22;
  const strokeW = isSelected ? 2.5 : 1.5;
  const handleR = Math.max(6, gridCellSize * 0.09);

  let shapeEl: React.ReactElement;
  let handleX = ox, handleY = oy;
  let showHandle = false;

  switch (template.type) {
    case 'circle': {
      shapeEl = (
        <circle cx={ox} cy={oy} r={r}
          fill={color} fillOpacity={fillOpacity}
          stroke={color} strokeWidth={strokeW} strokeOpacity={0.9}
          className="bm-template__shape"
        />
      );
      break;
    }
    case 'cone': {
      const x1 = ox + r * Math.cos(rot - Math.PI / 4);
      const y1 = oy + r * Math.sin(rot - Math.PI / 4);
      const x2 = ox + r * Math.cos(rot + Math.PI / 4);
      const y2 = oy + r * Math.sin(rot + Math.PI / 4);
      shapeEl = (
        <path
          d={`M ${ox} ${oy} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`}
          fill={color} fillOpacity={fillOpacity}
          stroke={color} strokeWidth={strokeW} strokeOpacity={0.9}
          className="bm-template__shape"
        />
      );
      handleX = ox + r * Math.cos(rot);
      handleY = oy + r * Math.sin(rot);
      showHandle = true;
      break;
    }
    case 'line': {
      const hw = gridCellSize / 2;
      const perp = rot + Math.PI / 2;
      const ex = ox + Math.cos(rot) * r;
      const ey = oy + Math.sin(rot) * r;
      shapeEl = (
        <path
          d={`M ${ox + Math.cos(perp) * hw} ${oy + Math.sin(perp) * hw}` +
             ` L ${ox - Math.cos(perp) * hw} ${oy - Math.sin(perp) * hw}` +
             ` L ${ex - Math.cos(perp) * hw} ${ey - Math.sin(perp) * hw}` +
             ` L ${ex + Math.cos(perp) * hw} ${ey + Math.sin(perp) * hw} Z`}
          fill={color} fillOpacity={fillOpacity}
          stroke={color} strokeWidth={strokeW} strokeOpacity={0.9}
          className="bm-template__shape"
        />
      );
      handleX = ex;
      handleY = ey;
      showHandle = true;
      break;
    }
    case 'cube': {
      const hw = r / 2;
      const rc = (cx: number, cy: number): [number, number] => [
        ox + cx * Math.cos(rot) - cy * Math.sin(rot),
        oy + cx * Math.sin(rot) + cy * Math.cos(rot),
      ];
      const [c0, c1, c2, c3] = [rc(-hw, -hw), rc(hw, -hw), rc(hw, hw), rc(-hw, hw)];
      shapeEl = (
        <path
          d={`M ${c0[0]} ${c0[1]} L ${c1[0]} ${c1[1]} L ${c2[0]} ${c2[1]} L ${c3[0]} ${c3[1]} Z`}
          fill={color} fillOpacity={fillOpacity}
          stroke={color} strokeWidth={strokeW} strokeOpacity={0.9}
          className="bm-template__shape"
        />
      );
      handleX = c1[0];
      handleY = c1[1];
      showHandle = true;
      break;
    }
  }

  return (
    <g
      className={`bm-template${isSelected ? ' bm-template--selected' : ''}`}
      onPointerDown={(e) => onPointerDown(e, template)}
      style={{
        cursor: 'move',
        filter: isSelected
          ? `drop-shadow(0 0 ${Math.max(4, gridCellSize * 0.08)}px ${color}99)`
          : undefined,
      }}
    >
      {shapeEl!}
      {showHandle && !isPlayerMode && (
        <circle
          cx={handleX} cy={handleY} r={handleR}
          fill="#fff" fillOpacity={0.92}
          stroke={color} strokeWidth={2}
          className="bm-template__handle"
          onPointerDown={(e) => onRotateHandlePointerDown(e, template)}
          style={{ cursor: 'grab' }}
        />
      )}
    </g>
  );
}

// ── Light source presets ─────────────────────────────────────────────────────

const LIGHT_PRESETS = [
  { label: 'Torch',    bright: 20, dim: 20 },
  { label: 'Lantern',  bright: 30, dim: 30 },
  { label: 'Candle',   bright: 5,  dim: 5  },
  { label: 'Daylight', bright: 60, dim: 60 },
];

// ── Torch icon (rustic skeuomorphic light-source marker) ─────────────────────

function TorchIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size * (32 / 24)}
      viewBox="0 0 24 32"
      fill="none"
      aria-hidden="true"
      className="bm-torch-icon"
    >
      <defs>
        <radialGradient id="bmTorchGlow" cx="50%" cy="35%" r="60%">
          <stop offset="0%" stopColor="#ffb347" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#ffb347" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bmTorchFlame" x1="12" y1="2" x2="12" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffe9a3" />
          <stop offset="45%" stopColor="#ffb62e" />
          <stop offset="100%" stopColor="#e0561d" />
        </linearGradient>
        <linearGradient id="bmTorchCore" x1="12" y1="6" x2="12" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff8d8" />
          <stop offset="100%" stopColor="#ffcf4d" />
        </linearGradient>
        <linearGradient id="bmTorchWood" x1="11" y1="17" x2="13" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8a6138" />
          <stop offset="100%" stopColor="#4a3018" />
        </linearGradient>
      </defs>
      {/* warm glow behind the flame */}
      <ellipse className="bm-torch-icon__glow" cx="12" cy="10" rx="10" ry="9" fill="url(#bmTorchGlow)" />
      {/* outer flame */}
      <path
        className="bm-torch-icon__flame"
        d="M12 1.5c1.2 2.6 4.6 4.4 4.6 8 0 2.9-2 5-4.6 5s-4.6-2.1-4.6-5c0-2.4 1.5-3.7 2.5-5.4.7-1.1 1.6-1.6 2.1-2.6z"
        fill="url(#bmTorchFlame)"
      />
      {/* inner core */}
      <path
        className="bm-torch-icon__core"
        d="M12 6.2c.7 1.4 2.3 2.3 2.3 4.2 0 1.6-1 2.7-2.3 2.7s-2.3-1.1-2.3-2.7c0-1.9 1.6-2.8 2.3-4.2z"
        fill="url(#bmTorchCore)"
      />
      {/* charred head with rope binding */}
      <path d="M9.2 13.6h5.6l-.5 4H9.7l-.5-4z" fill="#4a3421" stroke="#2e1f12" strokeWidth="0.6" />
      <path d="M9.4 14.7h5.2M9.55 16.1h4.9" stroke="#8a6a3c" strokeWidth="0.7" strokeLinecap="round" />
      {/* tapered wooden handle with grain */}
      <path d="M10.9 17.6h2.2L12.7 30a.7.7 0 01-1.4 0l-.4-12.4z" fill="url(#bmTorchWood)" stroke="#2e1f12" strokeWidth="0.6" />
      <path d="M11.6 19l.2 8.5" stroke="#a87f4e" strokeWidth="0.5" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

// ── Lighting panel (unified dropdown) ────────────────────────────────────────

function LightingPanel({
  tokens,
  lightingEnabled,
  ambientLightDefault,
  lightBrushType,
  lightBrushSize,
  lightMaskMode,
  lightBordersDm,
  lightBordersPlayer,
  lightFlicker,
  onSetLightingEnabled,
  onSetAmbientLightDefault,
  onSetBrushType,
  onSetBrushSize,
  onSetMaskMode,
  onSetLightBorders,
  onAddLightSource,
  style,
}: {
  tokens: MapToken[];
  lightingEnabled: boolean;
  ambientLightDefault: AmbientLightLevel;
  lightBrushType: 'bright' | 'dim' | 'dark' | 'erase';
  lightBrushSize: number;
  lightMaskMode: boolean;
  lightBordersDm: boolean;
  lightBordersPlayer: boolean;
  lightFlicker: boolean;
  onSetLightingEnabled: (v: boolean) => void;
  onSetAmbientLightDefault: (v: AmbientLightLevel) => void;
  onSetBrushType: (v: 'bright' | 'dim' | 'dark' | 'erase') => void;
  onSetBrushSize: (v: number) => void;
  onSetMaskMode: (v: boolean) => void;
  onSetLightBorders: (u: { lightBordersDm?: boolean; lightBordersPlayer?: boolean; lightFlicker?: boolean }) => void;
  onAddLightSource: (opts: { label: string; brightRadius: number; dimRadius: number; attachedTokenId?: string }) => void;
  style?: React.CSSProperties;
}) {
  const [srcLabel, setSrcLabel] = useState('Torch');
  const [srcBright, setSrcBright] = useState(20);
  const [srcDim, setSrcDim] = useState(20);
  const [attachTo, setAttachTo] = useState('');

  const AMBIENT_LEVELS: { value: AmbientLightLevel; label: string; icon: string }[] = [
    { value: 'bright', label: 'Bright', icon: '\u2600' },
    { value: 'dim',    label: 'Dim',    icon: '\u263D' },
    { value: 'dark',   label: 'Dark',   icon: '\u2B24' },
  ];

  const BRUSH_TYPES: { value: typeof lightBrushType; label: string; desc: string }[] = [
    { value: 'bright', label: 'Bright', desc: 'Full light' },
    { value: 'dim',    label: 'Dim',    desc: 'Half light' },
    { value: 'dark',   label: 'Dark',   desc: 'Darkness' },
    { value: 'erase',  label: 'Erase',  desc: 'Reset to default' },
  ];

  return (
    <div className="bm-add-menu bm-light-panel" style={style} onClick={(e) => e.stopPropagation()}>
      <div className="bm-add-menu__scroll">
      {/* ── Enable ── */}
      <div className="bm-add-menu__section">
        <label className="bm-light-panel__enable">
          <input type="checkbox" checked={lightingEnabled} onChange={(e) => onSetLightingEnabled(e.target.checked)} />
          <span className="bm-light-panel__enable-label">Enable Lighting</span>
        </label>
      </div>

      {/* ── Ambient Default ── */}
      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Map Default</div>
        <div className="bm-light-panel__ambient-row">
          {AMBIENT_LEVELS.map((lvl) => (
            <button
              key={lvl.value}
              className={`bm-light-panel__ambient-btn${ambientLightDefault === lvl.value ? ' bm-light-panel__ambient-btn--active' : ''}`}
              onClick={() => onSetAmbientLightDefault(lvl.value)}
            >
              <span className="bm-light-panel__ambient-icon">{lvl.icon}</span>
              <span>{lvl.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Paint Brush ── */}
      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Paint Brush</div>
        <div className="bm-light-panel__brush-grid">
          {BRUSH_TYPES.map((b) => (
            <button
              key={b.value}
              className={`bm-light-panel__brush-btn${lightBrushType === b.value && !lightMaskMode ? ' bm-light-panel__brush-btn--active' : ''}`}
              onClick={() => { onSetBrushType(b.value); onSetMaskMode(false); }}
            >
              <span className="bm-light-panel__brush-name">{b.label}</span>
              <span className="bm-light-panel__brush-desc">{b.desc}</span>
            </button>
          ))}
        </div>
        <div className="bm-light-panel__brush-options">
          <button
            className={`bm-light-panel__mask-btn${lightMaskMode ? ' bm-light-panel__mask-btn--active' : ''}`}
            onClick={() => onSetMaskMode(!lightMaskMode)}
            title="Paint walls that block light sources. Shift+click to remove."
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="2" y="2" width="10" height="10" rx="1" stroke="currentColor" strokeWidth="1.3"/><path d="M2 5h10M5 2v10" stroke="currentColor" strokeWidth="1" opacity="0.5"/></svg>
            <span>Wall Mask</span>
          </button>
          <div className="bm-light-panel__size">
            <span>Size</span>
            <input
              type="number"
              min={1}
              max={50}
              step={1}
              value={lightBrushSize}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!isNaN(v) && v >= 1 && v <= 50) onSetBrushSize(v);
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              className="bm-add-menu__ft-input"
            />
          </div>
        </div>
      </div>

      {/* ── Radius outlines ── */}
      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Radius Outlines</div>
        <div className="bm-light-panel__borders">
          <label className="bm-light-panel__border-toggle" title="Show dashed bright/dim radius circles on your DM view">
            <input
              type="checkbox"
              checked={lightBordersDm}
              onChange={(e) => onSetLightBorders({ lightBordersDm: e.target.checked })}
            />
            <span>DM view</span>
          </label>
          <label className="bm-light-panel__border-toggle" title="Show dashed bright/dim radius circles on player devices and the projector">
            <input
              type="checkbox"
              checked={lightBordersPlayer}
              onChange={(e) => onSetLightBorders({ lightBordersPlayer: e.target.checked })}
            />
            <span>Players {'&'} projector</span>
          </label>
          <label className="bm-light-panel__border-toggle" title="Animate the torch markers' flames (light radii stay perfectly still)">
            <input
              type="checkbox"
              checked={lightFlicker}
              onChange={(e) => onSetLightBorders({ lightFlicker: e.target.checked })}
            />
            <span>Animated flames</span>
          </label>
        </div>
      </div>

      {/* ── Place Light Source ── */}
      <div className="bm-add-menu__section">
        <div className="bm-add-menu__heading">Place Light Source</div>
        <div className="bm-light-panel__presets">
          {LIGHT_PRESETS.map((p) => (
            <button
              key={p.label}
              className={`bm-light-panel__preset${srcLabel === p.label && srcBright === p.bright && srcDim === p.dim ? ' bm-light-panel__preset--active' : ''}`}
              onClick={() => { setSrcLabel(p.label); setSrcBright(p.bright); setSrcDim(p.dim); }}
            >
              <span className="bm-light-panel__preset-icon"><TorchIcon size={11} /></span>
              <span className="bm-light-panel__preset-name">{p.label}</span>
              <span className="bm-light-panel__preset-radii">{p.bright}/{p.dim} ft</span>
            </button>
          ))}
        </div>
        <div className="bm-light-panel__custom">
          <input
            className="bm-add-menu__input"
            placeholder="Label..."
            value={srcLabel}
            onChange={(e) => setSrcLabel(e.target.value)}
            maxLength={12}
          />
          <div className="bm-light-panel__radii">
            <label>
              <span>Bright</span>
              <input type="number" min={0} max={120} step={5} value={srcBright} onChange={(e) => setSrcBright(parseInt(e.target.value, 10) || 0)} className="bm-add-menu__ft-input" />
              <span className="bm-light-panel__unit">ft</span>
            </label>
            <label>
              <span>Dim</span>
              <input type="number" min={0} max={120} step={5} value={srcDim} onChange={(e) => setSrcDim(parseInt(e.target.value, 10) || 0)} className="bm-add-menu__ft-input" />
              <span className="bm-light-panel__unit">ft</span>
            </label>
          </div>
          {tokens.length > 0 && (
            <div className="bm-light-panel__attach">
              <label>Attach to token</label>
              <select value={attachTo} onChange={(e) => setAttachTo(e.target.value)} className="bm-add-menu__select">
                <option value="">None</option>
                {tokens.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
      </div>
      <button
        className="bm-add-menu__place-btn bm-add-menu__place-btn--amber"
        onClick={() => {
          onAddLightSource({
            label: srcLabel || 'Light',
            brightRadius: srcBright,
            dimRadius: srcDim,
            attachedTokenId: attachTo || undefined,
          });
        }}
      >
        Place Light Source
      </button>
    </div>
  );
}

// ── BattleMap component ───────────────────────────────────────────────────────

// Facing picker layout for a token's 3D figure (degrees; -1 = centre gap)
const COMPASS: Array<[string, number]> = [['NW', 315], ['N', 0], ['NE', 45], ['W', 270], ['', -1], ['E', 90], ['SW', 225], ['S', 180], ['SE', 135]];

export function BattleMap({ layout = 'legacy' }: { layout?: 'legacy' | 'dm' } = {}) {
  const {
    mapImage, tokens, templates,
    gridCellSize, gridOffsetX, gridOffsetY, gridVisible, gridColor,
    fogEnabled, fogRevealed, pendingMove,
    lightingEnabled, ambientLightDefault, ambientLightCells, lightSources, lightMaskCells,
    imgScale,
    setMapImage, addToken, updateToken, moveToken, removeToken, updateTokens, removeTokens,
    addTemplate, updateTemplate, removeTemplate,
    updateGridConfig, clearMap,
    setFogEnabled, revealFog, coverFog, setPendingMove,
    setLightingEnabled, setAmbientLightDefault,
    paintAmbientLight, clearAmbientLight,
    addLightSource, moveLightSource, removeLightSource,
    maskLight, unmaskLight,
    lightBordersDm, lightBordersPlayer, lightFlicker, setLightBorders,
    wallLines, addWallLine, removeWallLine,
  } = useBattleMapStore();
  const { characters, initiative, replaceNpcEntries, addInitiativeEntry, selectedId } = useStore();
  const { activeId: activeTurnId } = useCombatUi();

  // ── Player eye view (3D, from the player's own token) ──
  const [scene3dInfo, setScene3dInfo] = useState<Scene3DInfo | null>(null);
  const [eyeViewOpen, setEyeViewOpen] = useState(false);
  useEffect(() => (isPlayerMode && !isProjectorMode ? onScene3dInfo(setScene3dInfo) : undefined), []);
  const ownTokenOnMap = !!selectedId && tokens.some((t) => t.characterId === selectedId);

  // ── DM: which 3D figure a token shows in players' eye views ──
  const [creatureKinds, setCreatureKinds] = useState<string[]>(() => (isPlayerMode ? [] : currentCreatureKinds()));
  useEffect(() => (isPlayerMode ? undefined : onCurrentModelChange(() => setCreatureKinds(currentCreatureKinds()))), []);
  const [figureAnchor, setFigureAnchor] = useMapUiField('figureAnchor');

  // ── View state ──
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const cScale = useMemo(() => canvasScaleFor(imgSize.w, imgSize.h), [imgSize.w, imgSize.h]);

  // ── Interaction state ──
  const [dragTokenId, setDragTokenId] = useState<string | null>(null);
  const [dragPos, setDragPos] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [selectedTokenId, setSelectedTokenId] = useMapUiField('selectedTokenId');
  // Group selection (DM): two or more tokens picked with Shift+click or a
  // Shift+drag box. Moved together, added to the combat board together.
  const [groupIds, setGroupIds] = useMapUiField('groupIds');
  const [groupDrag, setGroupDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [selectBox, setSelectBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [groupPromoteAnchor, setGroupPromoteAnchor] = useMapUiField('groupPromoteAnchor');
  const [groupDeleteArmed, setGroupDeleteArmed] = useMapUiField('groupDeleteArmed');
  const groupSet = useMemo(() => new Set(groupIds), [groupIds]);
  const groupTokens = useMemo(() => tokens.filter((t) => groupSet.has(t.id)), [tokens, groupSet]);
  const [showAddMenu, setShowAddMenu] = useMapUiField('showAddMenu');
  const [measureMode, setMeasureMode] = useMapUiField('measureMode');
  const [measureStart, setMeasureStart] = useState<{ col: number; row: number } | null>(null);
  const [measureEnd, setMeasureEnd] = useState<{ col: number; row: number } | null>(null);

  // ── Template interaction state ──
  const [selectedTemplateId, setSelectedTemplateId] = useMapUiField('selectedTemplateId');
  const [dragTemplateId, setDragTemplateId] = useState<string | null>(null);
  const [dragTemplateCell, setDragTemplateCell] = useState<{ col: number; row: number } | null>(null);
  const [rotationPreview, setRotationPreview] = useState<{ id: string; angle: number } | null>(null);
  const [showAoeMenu, setShowAoeMenu] = useMapUiField('showAoeMenu');

  // ── Fog of war state ──
  const [fogMode, setFogMode] = useMapUiField('fogMode');
  const [fogBrushSize, setFogBrushSize] = useMapUiField('fogBrushSize');
  const [fogBrushPreview, setFogBrushPreview] = useState<string[]>([]);

  // ── Lighting state ──
  const [lightMode, setLightMode] = useMapUiField('lightMode');
  const [lightBrushSize, setLightBrushSize] = useMapUiField('lightBrushSize');
  const [lightBrushType, setLightBrushType] = useMapUiField('lightBrushType');
  const [lightBrushPreview, setLightBrushPreview] = useState<string[]>([]);
  const [lightMaskMode, setLightMaskMode] = useMapUiField('lightMaskMode');
  const [showLightPanel, setShowLightPanel] = useMapUiField('showLightPanel');
  const [lightPanelAnchor, setLightPanelAnchor] = useMapUiField('lightPanelAnchor');
  const [selectedLightSourceId, setSelectedLightSourceId] = useMapUiField('selectedLightSourceId');
  // Picking a template or light ends the group, like picking a single token does
  useEffect(() => {
    if (selectedTemplateId || selectedLightSourceId) setGroupIds([]);
  }, [selectedTemplateId, selectedLightSourceId, setGroupIds]);
  useEffect(() => { setGroupDeleteArmed(false); }, [groupIds, setGroupDeleteArmed]);
  const [dragLightSourceId, setDragLightSourceId] = useState<string | null>(null);
  const [dragLightPos, setDragLightPos] = useState({ x: 0, y: 0 });
  const lightCanvasRef = useRef<HTMLCanvasElement>(null);
  const lightPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const lightPanelWrapRef = useRef<HTMLDivElement>(null);

  // ── Battle mode (movement-limited dragging for PC tokens) ──
  const [battleMode, setBattleMode] = useMapUiField('battleMode');
  const [activePcMove, setActivePcMove] = useState<{
    tokenId: string;
    originCol: number;
    originRow: number;
    speedFt: number;
    characterName: string;
  } | null>(null);
  const moveCanvasRef = useRef<HTMLCanvasElement>(null);

  // ── Confirm clear ──
  const [showClearConfirm, setShowClearConfirm] = useMapUiField('showClearConfirm');

  // ── Grid config panel ──
  const [showGridPanel, setShowGridPanel] = useMapUiField('showGridPanel');
  const gridPanelRef = useRef<HTMLDivElement>(null);
  const [gridPanelAnchor, setGridPanelAnchor] = useMapUiField('gridPanelAnchor');

  // ── Projector control (DM side) ──
  const [projectorControlMode, setProjectorControlMode] = useMapUiField('projectorControlMode');
  const savedDmViewportRef = useRef<{ zoom: number; panX: number; panY: number } | null>(null);
  const lastProjectorViewportRef = useRef<ProjectorViewportFrame | null>(null);
  const lastProjectorEmitRef = useRef(0);

  // ── Projector receiving (projector side) ──
  const hasReceivedProjectorViewportRef = useRef(false);
  const lastReceivedViewportRef = useRef<ProjectorViewportFrame | null>(null);
  const [projectorSelectedTokenId, setProjectorSelectedTokenId] = useState<string | null>(null);

  // ── Refs ──
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addMenuWrapRef = useRef<HTMLDivElement>(null);
  const [tokenMenuAnchor, setTokenMenuAnchor] = useMapUiField('tokenMenuAnchor');
  const aoeMenuWrapRef = useRef<HTMLDivElement>(null);
  const [aoeMenuAnchor, setAoeMenuAnchor] = useMapUiField('aoeMenuAnchor');
  const sceneMenuWrapRef = useRef<HTMLDivElement>(null);
  const [sceneMenuAnchor, setSceneMenuAnchor] = useMapUiField('sceneMenuAnchor');
  const [showSceneMenu, setShowSceneMenu] = useMapUiField('showSceneMenu');
  const [confirmLoadScene, setConfirmLoadScene] = useMapUiField('confirmLoadScene');
  // Player-mode tap-to-inspect card (touch devices have no hover tooltips)
  const [inspectTokenId, setInspectTokenId] = useState<string | null>(null);

  // Vector wall drawing (freehand caves + straight walls, not tile-bound)
  const [wallDrawMode, setWallDrawMode] = useMapUiField('wallDrawMode');
  const [wallSubMode, setWallSubMode] = useMapUiField('wallSubMode');
  const [wallDraftPoints, setWallDraftPoints] = useState<Array<{ x: number; y: number }> | null>(null);
  const [wallCursor, setWallCursor] = useState<{ x: number; y: number } | null>(null);
  const wallStrokeRef = useRef(false);
  const lastWallClickRef = useRef<{ t: number; x: number; y: number } | null>(null);

  function commitWallDraft(points = wallDraftPoints) {
    if (points && points.length >= 2) {
      addWallLine(simplifyPolyline(points, Math.max(1.5, gridCellSize * 0.04)));
    }
    setWallDraftPoints(null);
  }

  // Projector: combat turn banner streamed from the DM
  const [turnBanner, setTurnBanner] = useState<TurnBanner | null>(null);
  useEffect(() => {
    if (!isProjectorMode) return;
    return onTurnBannerReceived(setTurnBanner);
  }, []);

  // Promote an unlinked token to the combat board (map-first flow)
  const [showPromoteMenu, setShowPromoteMenu] = useMapUiField('showPromoteMenu');
  const [promoteAnchor, setPromoteAnchor] = useMapUiField('promoteAnchor');
  const [promoteName, setPromoteName] = useState('');
  const [promoteInit, setPromoteInit] = useState('');
  const [promoteHp, setPromoteHp] = useState('');
  const [promoteAll, setPromoteAll] = useState(true);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement>(null);
  const fogPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const measureCanvasRef = useRef<HTMLCanvasElement>(null);
  const zoomRef = useRef(1);
  const panXRef = useRef(0);
  const panYRef = useRef(0);
  const measureEndRef = useRef<{ col: number; row: number } | null>(null);
  const dragTemplateCellRef = useRef<{ col: number; row: number } | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number; midX: number; midY: number } | null>(null);

  // ── Interaction ref ──
  const interactionRef = useRef<{
    type: 'none' | 'drag' | 'pan' | 'measure' | 'pinch' | 'template-drag' | 'template-rotate' | 'fog' | 'ghost-drag' | 'light-paint' | 'light-mask' | 'light-drag' | 'group-drag' | 'select-box';
    tokenId: string | null;
    templateId: string | null;
    fogStrokeAction: 'reveal' | 'cover';
    fogStrokeCells: Set<string>;
    lightStrokeCells: Set<string>;
    lightSourceId: string | null;
    startPointerX: number;
    startPointerY: number;
    startTokenX: number;
    startTokenY: number;
    startPanX: number;
    startPanY: number;
    currentDragX: number;
    currentDragY: number;
    templateWorldX: number;
    templateWorldY: number;
    templateOriginX: number;
    templateOriginY: number;
  }>({
    type: 'none', tokenId: null, templateId: null,
    fogStrokeAction: 'reveal' as const, fogStrokeCells: new Set<string>(),
    lightStrokeCells: new Set<string>(), lightSourceId: null as string | null,
    startPointerX: 0, startPointerY: 0,
    startTokenX: 0, startTokenY: 0,
    startPanX: 0, startPanY: 0,
    currentDragX: 0, currentDragY: 0,
    templateWorldX: 0, templateWorldY: 0,
    templateOriginX: 0, templateOriginY: 0,
  });

  // Keep refs in sync with state
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => { panXRef.current = panX; }, [panX]);
  useEffect(() => { panYRef.current = panY; }, [panY]);

  // ── Projector: receive viewport from DM ──
  // The DM's world coordinates are based on the full-size image. The projector
  // may have a downscaled image (_imgScale < 1). The pan formula cancels the
  // scale factor, but the zoom must be divided by imgScale so the smaller image
  // is rendered at the correct physical size.
  const imgScaleRef = useRef(imgScale);
  imgScaleRef.current = imgScale;

  useEffect(() => {
    if (!isProjectorMode) return;
    return onProjectorViewportReceived((vp: ProjectorViewport) => {
      // Always update selected token for darkvision
      setProjectorSelectedTokenId(vp.selectedTokenId ?? null);
      // Selection-only updates carry no viewport — leave the view untouched.
      if (vp.zoom === undefined || vp.centerWorldX === undefined || vp.centerWorldY === undefined) return;
      const frame: ProjectorViewportFrame = { zoom: vp.zoom, centerWorldX: vp.centerWorldX, centerWorldY: vp.centerWorldY, selectedTokenId: vp.selectedTokenId };
      lastReceivedViewportRef.current = frame;
      hasReceivedProjectorViewportRef.current = true;
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const s = imgScaleRef.current;
      const localZoom = s < 1 ? frame.zoom / s : frame.zoom;
      const newPanX = rect.width / 2 - frame.centerWorldX * frame.zoom;
      const newPanY = rect.height / 2 - frame.centerWorldY * frame.zoom;
      setZoom(localZoom); zoomRef.current = localZoom;
      setPanX(newPanX); panXRef.current = newPanX;
      setPanY(newPanY); panYRef.current = newPanY;
    });
  }, []);

  // ── Projector: reapply viewport on window resize ──
  useEffect(() => {
    if (!isProjectorMode) return;
    function handleResize() {
      const vp = lastReceivedViewportRef.current;
      if (!vp || !viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const s = imgScaleRef.current;
      const localZoom = s < 1 ? vp.zoom / s : vp.zoom;
      const newPanX = rect.width / 2 - vp.centerWorldX * vp.zoom;
      const newPanY = rect.height / 2 - vp.centerWorldY * vp.zoom;
      setZoom(localZoom); zoomRef.current = localZoom;
      setPanX(newPanX); panXRef.current = newPanX;
      setPanY(newPanY); panYRef.current = newPanY;
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // ── Projector darkvision token ──
  // What the projector's lighting view should be "seen through". During combat
  // this is the active combatant's token — the table watches whoever's turn it
  // is, so their darkvision shows for everyone and disappears when the turn
  // passes to an NPC or a character without a token. Outside combat it falls
  // back to the DM's manual selection (the "show the table what X sees" tool).
  // The DM's own map view always uses local selection, so clicking around to
  // drag monsters never disturbs the projector.
  const activeTurnEntry = activeTurnId !== null ? initiative.find((e) => e.id === activeTurnId) : undefined;
  const projectorDvTokenId = activeTurnId !== null
    ? (activeTurnEntry?.characterId
        ? tokens.find((t) => t.characterId === activeTurnEntry.characterId)?.id ?? null
        : null)
    : selectedTokenId;

  // ── DM: broadcast viewport to projector when in control mode ──
  // Throttled (leading + trailing, ~50ms) rather than debounced, so the
  // projector receives a steady stream of updates *during* a pan/zoom and can
  // animate smoothly between them — instead of only catching the final frame.
  useEffect(() => {
    if (!projectorControlMode) return;
    const PROJECTOR_EMIT_MS = 50;
    function emit() {
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const centerWorldX = (rect.width / 2 - panX) / zoom;
      const centerWorldY = (rect.height / 2 - panY) / zoom;
      const vp: ProjectorViewportFrame = { zoom, centerWorldX, centerWorldY, selectedTokenId: projectorDvTokenId };
      lastProjectorViewportRef.current = vp;
      lastProjectorEmitRef.current = performance.now();
      broadcastProjectorViewport(vp);
    }
    const elapsed = performance.now() - lastProjectorEmitRef.current;
    if (elapsed >= PROJECTOR_EMIT_MS) {
      emit();
      return;
    }
    // Schedule the trailing edge so the final position always lands.
    const timer = setTimeout(emit, PROJECTOR_EMIT_MS - elapsed);
    return () => clearTimeout(timer);
  }, [projectorControlMode, zoom, panX, panY, projectorDvTokenId]);

  // ── DM: broadcast darkvision token to projector (even outside control mode) ──
  useEffect(() => {
    if (isPlayerMode || isProjectorMode || projectorControlMode) return;
    const last = lastProjectorViewportRef.current;
    // With a framed viewport, resend it with the new token; before the DM has
    // ever framed one, send a selection-only update so the projector's default
    // fit view stays put but the darkvision still follows the turn.
    broadcastProjectorViewport(
      last ? { ...last, selectedTokenId: projectorDvTokenId } : { selectedTokenId: projectorDvTokenId },
    );
  }, [projectorDvTokenId, projectorControlMode]);

  // ── Helpers ──

  function tokenWorldPos(token: MapToken) {
    return {
      x: gridOffsetX + token.col * gridCellSize,
      y: gridOffsetY + token.row * gridCellSize,
    };
  }

  function getCellsInBrush(col: number, row: number, size: number): string[] {
    const cells: string[] = [];
    const r = (size - 1) / 2;
    for (let dc = -Math.ceil(r); dc <= Math.ceil(r); dc++) {
      for (let dr = -Math.ceil(r); dr <= Math.ceil(r); dr++) {
        if (Math.sqrt(dc * dc + dr * dr) <= r + 0.5) {
          cells.push(`${col + dc},${row + dr}`);
        }
      }
    }
    return cells;
  }

  function getLightPos(ls: MapLightSource) {
    if (ls.attachedTokenId) {
      const t = tokens.find((tk) => tk.id === ls.attachedTokenId);
      if (t) return { col: t.col, row: t.row };
    }
    return { col: ls.col, row: ls.row };
  }

  function templateOriginWorld(t: MapTemplate) {
    return {
      x: gridOffsetX + (t.col + 0.5) * gridCellSize,
      y: gridOffsetY + (t.row + 0.5) * gridCellSize,
    };
  }

  function snapToGrid(worldX: number, worldY: number, step = 1) {
    const invStep = 1 / step;
    return {
      col: Math.round((worldX - gridOffsetX) / gridCellSize * invStep) / invStep,
      row: Math.round((worldY - gridOffsetY) / gridCellSize * invStep) / invStep,
    };
  }

  function screenToCell(clientX: number, clientY: number) {
    const rect = viewportRef.current!.getBoundingClientRect();
    const worldX = (clientX - rect.left - panXRef.current) / zoomRef.current;
    const worldY = (clientY - rect.top - panYRef.current) / zoomRef.current;
    return {
      col: Math.floor((worldX - gridOffsetX) / gridCellSize),
      row: Math.floor((worldY - gridOffsetY) / gridCellSize),
    };
  }

  function screenToWorld(clientX: number, clientY: number) {
    const rect = viewportRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - panXRef.current) / zoomRef.current,
      y: (clientY - rect.top - panYRef.current) / zoomRef.current,
    };
  }

  function viewportCenter() {
    if (!viewportRef.current) return { col: 0, row: 0 };
    const rect = viewportRef.current.getBoundingClientRect();
    const worldX = (rect.width / 2 - panXRef.current) / zoomRef.current;
    const worldY = (rect.height / 2 - panYRef.current) / zoomRef.current;
    return snapToGrid(worldX, worldY);
  }

  // ── Fit to view ──

  function fitToViewWithSize(w: number, h: number) {
    if (!viewportRef.current || !w || !h) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const pad = 20;
    const scaleX = (rect.width - pad * 2) / w;
    const scaleY = (rect.height - pad * 2) / h;
    const newZoom = Math.min(scaleX, scaleY);
    const newPanX = (rect.width - w * newZoom) / 2;
    const newPanY = (rect.height - h * newZoom) / 2;
    setZoom(newZoom); zoomRef.current = newZoom;
    setPanX(newPanX); panXRef.current = newPanX;
    setPanY(newPanY); panYRef.current = newPanY;
  }

  function fitToView() { fitToViewWithSize(imgSize.w, imgSize.h); }

  function zoomBy(factor: number) {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const cx = rect.width / 2, cy = rect.height / 2;
    const currentZoom = zoomRef.current;
    const newZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, currentZoom * factor));
    const wx = (cx - panXRef.current) / currentZoom;
    const wy = (cy - panYRef.current) / currentZoom;
    const newPanX = cx - wx * newZoom;
    const newPanY = cy - wy * newZoom;
    zoomRef.current = newZoom; panXRef.current = newPanX; panYRef.current = newPanY;
    setZoom(newZoom); setPanX(newPanX); setPanY(newPanY);
  }

  // ── Image upload ──

  function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
        setMapImage(dataUrl);
        requestAnimationFrame(() => fitToViewWithSize(img.naturalWidth, img.naturalHeight));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function handleImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const img = e.currentTarget;
    const w = img.naturalWidth, h = img.naturalHeight;
    if (imgSize.w !== w || imgSize.h !== h) setImgSize({ w, h });
    // Projector: skip fitToView if already receiving viewport from DM
    if (isProjectorMode && hasReceivedProjectorViewportRef.current) return;
    fitToViewWithSize(w, h);
  }

  // ── Grid canvas rendering ──

  useEffect(() => {
    const canvas = gridCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h) return;
    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;
    if (!gridVisible) return;

    const offX = ((gridOffsetX % gridCellSize) + gridCellSize) % gridCellSize;
    const offY = ((gridOffsetY % gridCellSize) + gridCellSize) % gridCellSize;

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = offX; x <= imgSize.w + gridCellSize; x += gridCellSize) {
      ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, imgSize.h);
    }
    for (let y = offY; y <= imgSize.h + gridCellSize; y += gridCellSize) {
      ctx.moveTo(0, y + 0.5); ctx.lineTo(imgSize.w, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = gridColor + 'cc';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = offX; x <= imgSize.w + gridCellSize; x += gridCellSize) {
      ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, imgSize.h);
    }
    for (let y = offY; y <= imgSize.h + gridCellSize; y += gridCellSize) {
      ctx.moveTo(0, y + 0.5); ctx.lineTo(imgSize.w, y + 0.5);
    }
    ctx.stroke();
  }, [imgSize, gridCellSize, gridOffsetX, gridOffsetY, gridVisible, gridColor, cScale]);

  // ── Fog of war canvas rendering ──

  useEffect(() => {
    const canvas = fogCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h) return;
    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;

    if (!fogEnabled) return;

    // Fill entire canvas with fog
    ctx.fillStyle = isPlayerMode ? 'rgba(0, 0, 0, 1.0)' : 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(0, 0, imgSize.w, imgSize.h);

    // Punch holes for revealed cells
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    for (const key of fogRevealed) {
      const sep = key.indexOf(',');
      const col = parseInt(key.substring(0, sep), 10);
      const row = parseInt(key.substring(sep + 1), 10);
      ctx.fillRect(
        gridOffsetX + col * gridCellSize,
        gridOffsetY + row * gridCellSize,
        gridCellSize,
        gridCellSize,
      );
    }
    ctx.globalCompositeOperation = 'source-over';
  }, [fogEnabled, fogRevealed, imgSize, gridCellSize, gridOffsetX, gridOffsetY, cScale]);

  // ── Fog brush preview canvas ──

  useEffect(() => {
    const canvas = fogPreviewCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h || isPlayerMode) return;
    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;

    if (!fogMode || fogBrushPreview.length === 0) return;

    ctx.fillStyle = 'rgba(100, 200, 255, 0.25)';
    ctx.strokeStyle = 'rgba(100, 200, 255, 0.6)';
    ctx.lineWidth = 1;
    for (const key of fogBrushPreview) {
      const sep = key.indexOf(',');
      const col = parseInt(key.substring(0, sep), 10);
      const row = parseInt(key.substring(sep + 1), 10);
      const x = gridOffsetX + col * gridCellSize;
      const y = gridOffsetY + row * gridCellSize;
      ctx.fillRect(x, y, gridCellSize, gridCellSize);
      ctx.strokeRect(x + 0.5, y + 0.5, gridCellSize - 1, gridCellSize - 1);
    }
  }, [fogMode, fogBrushPreview, imgSize, gridCellSize, gridOffsetX, gridOffsetY, cScale]);

  // ── Per-token light level ──
  // Mirrors the light-canvas math (ambient default → painted ambient cells →
  // wall stamping → light sources with line-of-sight) so tokens standing in
  // darkness dim with the scene instead of floating fully lit above it.
  // Uses each token's committed grid cell, so a drag preview doesn't thrash it.
  // Only non-bright levels are stored; absence means fully lit.
  const tokenLightLevels = useMemo(() => {
    const levels = new Map<string, 'dim' | 'dark'>();
    if (!lightingEnabled || !imgSize.w) return levels;

    const ambientMap = new Map<string, AmbientLightLevel>();
    for (const entry of ambientLightCells) {
      const colonIdx = entry.lastIndexOf(':');
      if (colonIdx > 0) {
        ambientMap.set(entry.substring(0, colonIdx), entry.substring(colonIdx + 1) as AmbientLightLevel);
      }
    }
    const maskSet = new Set(lightMaskCells);
    const gridGeom = { cellSize: gridCellSize, offsetX: gridOffsetX, offsetY: gridOffsetY };
    const hasOccluders = lightMaskCells.length > 0 || wallLines.length > 0;

    // Visibility polygon per light, computed lazily — only when a non-bright
    // token is actually inside that light's radius.
    const polyCache = new Map<string, VisPolyPoint[] | null>();
    function lightPoly(id: string, origin: VisPoint, totalPx: number): VisPolyPoint[] | null {
      if (!hasOccluders || originInWall(lightMaskCells, gridGeom, origin)) return null;
      let poly = polyCache.get(id);
      if (poly === undefined) {
        poly = visibilityPolygon(origin, totalPx, [
          ...wallSegments(lightMaskCells, gridGeom, origin, totalPx),
          ...polylineSegments(wallLines, origin, totalPx),
        ]);
        polyCache.set(id, poly);
      }
      return poly;
    }

    for (const token of tokens) {
      const cellKey = `${token.col},${token.row}`;
      // Wall cells are stamped back to full darkness — no light reaches them.
      if (maskSet.has(cellKey)) {
        levels.set(token.id, 'dark');
        continue;
      }

      let level: AmbientLightLevel = ambientMap.get(cellKey) ?? ambientLightDefault;
      if (level !== 'bright') {
        const tx = gridOffsetX + (token.col + 0.5) * gridCellSize;
        const ty = gridOffsetY + (token.row + 0.5) * gridCellSize;
        for (const ls of lightSources) {
          const pos = getLightPos(ls);
          const cx = gridOffsetX + (pos.col + 0.5) * gridCellSize;
          const cy = gridOffsetY + (pos.row + 0.5) * gridCellSize;
          const brightPx = (ls.brightRadius / 5) * gridCellSize;
          const totalPx = ((ls.brightRadius + ls.dimRadius) / 5) * gridCellSize;
          if (totalPx <= 0) continue;
          const dist = Math.hypot(tx - cx, ty - cy);
          if (dist > totalPx) continue;
          const reach: AmbientLightLevel = dist <= brightPx ? 'bright' : 'dim';
          if (reach === 'dim' && level === 'dim') continue; // no upgrade — skip LOS work
          const poly = lightPoly(ls.id, { x: cx, y: cy }, totalPx);
          if (poly && poly.length >= 3 && !pointInPolygon({ x: tx, y: ty }, poly)) continue;
          if (reach === 'bright') {
            level = 'bright';
            break;
          }
          level = 'dim';
        }
      }
      if (level !== 'bright') levels.set(token.id, level);
    }
    return levels;
    // getLightPos only reads `tokens`, which is already a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightingEnabled, ambientLightDefault, ambientLightCells, lightSources, lightMaskCells, wallLines, tokens, imgSize.w, gridCellSize, gridOffsetX, gridOffsetY]);

  // ── Light canvas rendering ──

  useEffect(() => {
    const canvas = lightCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h) return;

    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;

    if (!lightingEnabled) return;

    // Opacity values — brutally obvious for players, reduced for DM
    const DARK_ALPHA = isPlayerMode ? 0.88 : 0.55;
    const DIM_ALPHA  = isPlayerMode ? 0.45 : 0.25;

    // Step 1: Fill entire canvas with the ambient default darkness
    const defaultAlpha = ambientLightDefault === 'dark' ? DARK_ALPHA
      : ambientLightDefault === 'dim' ? DIM_ALPHA : 0;

    if (defaultAlpha > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${defaultAlpha})`;
      ctx.fillRect(0, 0, imgSize.w, imgSize.h);
    }

    // Step 2: Apply ambient cell overrides
    // Build ambient override map
    const ambientMap = new Map<string, AmbientLightLevel>();
    for (const entry of ambientLightCells) {
      const colonIdx = entry.lastIndexOf(':');
      if (colonIdx > 0) {
        ambientMap.set(entry.substring(0, colonIdx), entry.substring(colonIdx + 1) as AmbientLightLevel);
      }
    }

    if (ambientMap.size > 0) {
      for (const [key, level] of ambientMap) {
        const sep = key.indexOf(',');
        const c = parseInt(key.substring(0, sep), 10);
        const r = parseInt(key.substring(sep + 1), 10);
        const x = gridOffsetX + c * gridCellSize;
        const y = gridOffsetY + r * gridCellSize;
        const cellAlpha = level === 'dark' ? DARK_ALPHA : level === 'dim' ? DIM_ALPHA : 0;

        if (cellAlpha !== defaultAlpha) {
          // Erase cell, then re-fill at the override level
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = 'rgba(0, 0, 0, 1)';
          ctx.fillRect(x, y, gridCellSize, gridCellSize);
          ctx.globalCompositeOperation = 'source-over';
          if (cellAlpha > 0) {
            ctx.fillStyle = `rgba(0, 0, 0, ${cellAlpha})`;
            ctx.fillRect(x, y, gridCellSize, gridCellSize);
          }
        }
      }
    }

    // Build mask set
    const maskSet = new Set(lightMaskCells);

    // Line-of-sight: visibility polygon per light so walls truly cast shadows
    // (not just stay dark themselves). Null = nothing occludes, skip clipping.
    const gridGeom = { cellSize: gridCellSize, offsetX: gridOffsetX, offsetY: gridOffsetY };
    const hasOccluders = lightMaskCells.length > 0 || wallLines.length > 0;
    const clipPolys = new Map<string, VisPolyPoint[] | null>();
    if (lightSources.length > 0 && hasOccluders) {
      for (const ls of lightSources) {
        const pos = getLightPos(ls);
        const origin = {
          x: gridOffsetX + (pos.col + 0.5) * gridCellSize,
          y: gridOffsetY + (pos.row + 0.5) * gridCellSize,
        };
        const totalPx = ((ls.brightRadius + ls.dimRadius) / 5) * gridCellSize;
        // A light sitting on a wall cell renders unoccluded so the DM can see
        // and fix the misplacement (the wall re-stamp darkens its cell anyway)
        if (totalPx <= 0 || originInWall(lightMaskCells, gridGeom, origin)) {
          clipPolys.set(ls.id, null);
          continue;
        }
        const segs = [
          ...wallSegments(lightMaskCells, gridGeom, origin, totalPx),
          ...polylineSegments(wallLines, origin, totalPx),
        ];
        clipPolys.set(ls.id, visibilityPolygon(origin, totalPx, segs));
      }
    }

    function withClip(poly: VisPoint[] | null | undefined, fn: () => void) {
      if (!poly || poly.length < 3) {
        fn();
        return;
      }
      ctx!.save();
      ctx!.beginPath();
      ctx!.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) ctx!.lineTo(poly[i].x, poly[i].y);
      ctx!.closePath();
      ctx!.clip();
      fn();
      ctx!.restore();
    }

    // Soft shadow edges: paint the light into an offscreen buffer, multiply by
    // a blurred visibility mask, and stamp the result. The penumbra (~1/3 of a
    // cell) is centered on the exact visibility boundary, so the dotted rules
    // line below sits at 50% brightness — soft to the eye, crisp for rulings.
    // Falls back to a hard clipped edge where canvas filters are unsupported.
    const PENUMBRA = Math.max(6, Math.min(24, gridCellSize * 0.3));
    const supportsFilter = 'filter' in ctx;

    function stampLight(
      op: GlobalCompositeOperation,
      poly: VisPolyPoint[] | null | undefined,
      cx: number,
      cy: number,
      radius: number,
      paint: (c: CanvasRenderingContext2D) => void,
    ) {
      const prev = ctx!.globalCompositeOperation;
      const hardFallback = () => {
        ctx!.globalCompositeOperation = op;
        withClip(poly ?? null, () => paint(ctx!));
        ctx!.globalCompositeOperation = prev;
      };
      if (!poly || poly.length < 3) {
        ctx!.globalCompositeOperation = op;
        paint(ctx!);
        ctx!.globalCompositeOperation = prev;
        return;
      }
      if (!supportsFilter) {
        hardFallback();
        return;
      }
      const pad = PENUMBRA * 2 + 4;
      const ox = cx - radius - pad;
      const oy = cy - radius - pad;
      const w = (radius + pad) * 2;
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.ceil(w * cScale));
      off.height = off.width;
      const octx = off.getContext('2d');
      if (!octx) {
        hardFallback();
        return;
      }
      octx.scale(cScale, cScale);
      octx.translate(-ox, -oy);
      paint(octx);
      octx.globalCompositeOperation = 'destination-in';
      octx.filter = `blur(${PENUMBRA}px)`;
      octx.beginPath();
      octx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) octx.lineTo(poly[i].x, poly[i].y);
      octx.closePath();
      octx.fillStyle = '#fff';
      octx.fill();
      octx.filter = 'none';
      ctx!.globalCompositeOperation = op;
      ctx!.drawImage(off, ox, oy, w, w);
      ctx!.globalCompositeOperation = prev;
    }

    // Step 3: Carve smooth circular light from each light source using radial gradients
    if (lightSources.length > 0) {
      for (const ls of lightSources) {
        const pos = getLightPos(ls);
        // Center of the light source cell in pixel coords
        const cx = gridOffsetX + (pos.col + 0.5) * gridCellSize;
        const cy = gridOffsetY + (pos.row + 0.5) * gridCellSize;
        const brightPx = (ls.brightRadius / 5) * gridCellSize;
        const totalPx = ((ls.brightRadius + ls.dimRadius) / 5) * gridCellSize;

        if (totalPx <= 0) continue;

        stampLight('destination-out', clipPolys.get(ls.id), cx, cy, totalPx, (c) => {
          // Radial gradient: center is fully opaque (erases darkness completely),
          // edge of bright radius starts tapering, dim radius edge is transparent
          const grad = c.createRadialGradient(cx, cy, 0, cx, cy, totalPx);
          grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
          // Hold full brightness through the bright radius
          if (brightPx > 0 && brightPx < totalPx) {
            grad.addColorStop(brightPx / totalPx, 'rgba(0, 0, 0, 1)');
            // At the bright/dim boundary, erase enough to bring dark down to dim
            const dimErase = (DARK_ALPHA - DIM_ALPHA) / DARK_ALPHA;
            grad.addColorStop(brightPx / totalPx + 0.001, `rgba(0, 0, 0, ${Math.max(0, dimErase).toFixed(2)})`);
          }
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          c.fillStyle = grad;
          c.beginPath();
          c.arc(cx, cy, totalPx, 0, Math.PI * 2);
          c.fill();
        });
      }

      // Step 3b: warm cast — an amber wash over the lit area, so torchlight
      // paints surfaces gold instead of merely removing darkness. Hot near the
      // flame, cooling through the bright radius, gone at the dim edge. Walls
      // (Step 4) stamp back over it, and darkvision (Step 5) stays colorless —
      // only flames cast warmth.
      for (const ls of lightSources) {
        const pos = getLightPos(ls);
        const cx = gridOffsetX + (pos.col + 0.5) * gridCellSize;
        const cy = gridOffsetY + (pos.row + 0.5) * gridCellSize;
        const brightPx = (ls.brightRadius / 5) * gridCellSize;
        const totalPx = ((ls.brightRadius + ls.dimRadius) / 5) * gridCellSize;
        if (totalPx <= 0) continue;

        stampLight('source-over', clipPolys.get(ls.id), cx, cy, totalPx, (c) => {
          const peak = isPlayerMode ? 0.20 : 0.15;
          const warm = c.createRadialGradient(cx, cy, 0, cx, cy, totalPx);
          warm.addColorStop(0, `rgba(255, 214, 130, ${Math.max(0, peak).toFixed(3)})`);
          if (brightPx > 0 && brightPx < totalPx) {
            warm.addColorStop(brightPx / totalPx, `rgba(255, 166, 60, ${Math.max(0, peak * 0.55).toFixed(3)})`);
          }
          warm.addColorStop(1, 'rgba(255, 140, 40, 0)');
          c.fillStyle = warm;
          c.beginPath();
          c.arc(cx, cy, totalPx, 0, Math.PI * 2);
          c.fill();
        });
      }
    }

    // Step 4: Re-stamp masked cells back to full darkness (light sources can't penetrate walls)
    if (maskSet.size > 0) {
      for (const key of maskSet) {
        const sep = key.indexOf(',');
        const mc = parseInt(key.substring(0, sep), 10);
        const mr = parseInt(key.substring(sep + 1), 10);
        const x = gridOffsetX + mc * gridCellSize;
        const y = gridOffsetY + mr * gridCellSize;

        // Erase whatever is there, then fill with dark
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0, 0, 0, 1)';
        ctx.fillRect(x, y, gridCellSize, gridCellSize);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgba(0, 0, 0, ${DARK_ALPHA})`;
        ctx.fillRect(x, y, gridCellSize, gridCellSize);
      }
    }

    // Step 5: Darkvision — if a token with darkvision is selected, lighten dark→dim in their radius.
    // A token's own `darkvision` (set via the token toolbar) always wins; otherwise a PC token
    // falls back to its linked Character's darkvision. NPC/custom tokens default to 0 unless
    // given an explicit override, since they have no Character to inherit from.
    const dvTokenId = isProjectorMode ? projectorSelectedTokenId : selectedTokenId;
    if (dvTokenId) {
      const selToken = tokens.find((t) => t.id === dvTokenId);
      if (selToken) {
        const ch = selToken.characterId ? characters.find((c) => c.id === selToken.characterId) : undefined;
        const dv = selToken.darkvision != null ? selToken.darkvision : (ch?.darkvision || 0);
        if (dv > 0) {
          const cx = gridOffsetX + (selToken.col + 0.5) * gridCellSize;
          const cy = gridOffsetY + (selToken.row + 0.5) * gridCellSize;
          const dvPx = (dv / 5) * gridCellSize;

          // Darkvision: erase darkness down to dim level (not to bright)
          // Amount to erase = difference between dark and dim alpha
          const dvErase = (DARK_ALPHA - DIM_ALPHA) / DARK_ALPHA;
          // Eyes obey walls too — clip darkvision to the token's line of sight
          let dvPoly: VisPolyPoint[] | null = null;
          if (hasOccluders && !originInWall(lightMaskCells, gridGeom, { x: cx, y: cy })) {
            dvPoly = visibilityPolygon({ x: cx, y: cy }, dvPx, [
              ...wallSegments(lightMaskCells, gridGeom, { x: cx, y: cy }, dvPx),
              ...polylineSegments(wallLines, { x: cx, y: cy }, dvPx),
            ]);
          }
          stampLight('destination-out', dvPoly, cx, cy, dvPx, (c) => {
            const grad = c.createRadialGradient(cx, cy, 0, cx, cy, dvPx);
            grad.addColorStop(0, `rgba(0, 0, 0, ${dvErase.toFixed(2)})`);
            grad.addColorStop(0.85, `rgba(0, 0, 0, ${dvErase.toFixed(2)})`);
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            c.fillStyle = grad;
            c.beginPath();
            c.arc(cx, cy, dvPx, 0, Math.PI * 2);
            c.fill();
          });
        }
      }
    }

    // Step 6: Draw dashed boundary circles for each light source (toggleable
    // per audience: DM view vs player/projector views)
    const showLightBorders = (isPlayerMode || isProjectorMode) ? lightBordersPlayer : lightBordersDm;
    if (showLightBorders) {
      ctx.save();
      ctx.lineWidth = 1.5;
      for (const ls of lightSources) {
        const pos = getLightPos(ls);
        const cx = gridOffsetX + (pos.col + 0.5) * gridCellSize;
        const cy = gridOffsetY + (pos.row + 0.5) * gridCellSize;
        const brightPx = (ls.brightRadius / 5) * gridCellSize;
        const totalPx = ((ls.brightRadius + ls.dimRadius) / 5) * gridCellSize;

        // Rings clip to line of sight too — no dashed hints of lights beyond walls
        withClip(clipPolys.get(ls.id), () => {
          // Bright/dim boundary
          if (brightPx > 0) {
            ctx.strokeStyle = 'rgba(255, 220, 100, 0.45)';
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.arc(cx, cy, brightPx, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Dim/dark boundary
          if (totalPx > 0 && totalPx !== brightPx) {
            ctx.strokeStyle = 'rgba(180, 180, 220, 0.35)';
            ctx.setLineDash([4, 6]);
            ctx.beginPath();
            ctx.arc(cx, cy, totalPx, 0, Math.PI * 2);
            ctx.stroke();
          }
        });
      }
      ctx.setLineDash([]);
      ctx.restore();

      // Dotted "rules line" along shadow boundaries — the exact lit/unlit
      // adjudication line, sitting at the center of the soft penumbra.
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 225, 140, 0.5)';
      ctx.setLineDash([2, 5]);
      for (const ls of lightSources) {
        const poly = clipPolys.get(ls.id);
        if (!poly || poly.length < 3) continue;
        const pos = getLightPos(ls);
        const lx = gridOffsetX + (pos.col + 0.5) * gridCellSize;
        const ly = gridOffsetY + (pos.row + 0.5) * gridCellSize;
        const totalPx = ((ls.brightRadius + ls.dimRadius) / 5) * gridCellSize;
        ctx.beginPath();
        for (let i = 0; i < poly.length; i++) {
          const p = poly[i];
          const q = poly[(i + 1) % poly.length];
          // A radial jump between consecutive points is a shadow edge (wall
          // corner casting a boundary); open-sky arcs and wall faces are not.
          if (Math.abs(p.dist - q.dist) > gridCellSize * 0.4) {
            const near = p.dist < q.dist ? p : q;
            const far = p.dist < q.dist ? q : p;
            if (near.dist >= totalPx) continue;
            const farD = Math.min(far.dist, totalPx);
            ctx.moveTo(near.x, near.y);
            ctx.lineTo(lx + Math.cos(far.angle) * farD, ly + Math.sin(far.angle) * farD);
          }
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // DM-only: draw hatching on masked cells so the DM can see where walls are
    if (!isPlayerMode && lightMode && maskSet.size > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.4)';
      ctx.lineWidth = 1;
      for (const key of maskSet) {
        const sep = key.indexOf(',');
        const mc = parseInt(key.substring(0, sep), 10);
        const mr = parseInt(key.substring(sep + 1), 10);
        const x = gridOffsetX + mc * gridCellSize;
        const y = gridOffsetY + mr * gridCellSize;
        ctx.beginPath();
        const step = Math.max(6, gridCellSize / 5);
        for (let d = -gridCellSize; d < gridCellSize * 2; d += step) {
          ctx.moveTo(x + d, y);
          ctx.lineTo(x + d + gridCellSize, y + gridCellSize);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [lightingEnabled, lightMode, ambientLightDefault, ambientLightCells, lightSources, lightMaskCells, wallLines, lightBordersDm, lightBordersPlayer, tokens, characters, selectedTokenId, projectorSelectedTokenId, imgSize, gridCellSize, gridOffsetX, gridOffsetY, cScale]);

  // ── Light brush preview canvas ──

  useEffect(() => {
    const canvas = lightPreviewCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h || isPlayerMode) return;
    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;

    // Vector walls — DM annotation, visible while drawing walls or painting light
    if (wallDrawMode || lightMode) {
      ctx.save();
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.6)';
      for (const w of wallLines) {
        ctx.beginPath();
        ctx.moveTo(w.points[0].x, w.points[0].y);
        for (let i = 1; i < w.points.length; i++) ctx.lineTo(w.points[i].x, w.points[i].y);
        ctx.stroke();
      }
      if (wallDraftPoints && wallDraftPoints.length > 0) {
        ctx.strokeStyle = 'rgba(255, 170, 90, 0.9)';
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(wallDraftPoints[0].x, wallDraftPoints[0].y);
        for (let i = 1; i < wallDraftPoints.length; i++) ctx.lineTo(wallDraftPoints[i].x, wallDraftPoints[i].y);
        if (wallSubMode === 'line' && wallCursor) ctx.lineTo(wallCursor.x, wallCursor.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (wallSubMode === 'line') {
          ctx.fillStyle = 'rgba(255, 200, 120, 0.9)';
          for (const p of wallDraftPoints) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    if (!lightMode || lightBrushPreview.length === 0) return;

    const isMask = lightMaskMode;
    ctx.fillStyle = isMask ? 'rgba(255, 80, 80, 0.25)' : 'rgba(255, 200, 80, 0.25)';
    ctx.strokeStyle = isMask ? 'rgba(255, 80, 80, 0.6)' : 'rgba(255, 200, 80, 0.6)';
    ctx.lineWidth = 1;
    for (const key of lightBrushPreview) {
      const sep = key.indexOf(',');
      const col = parseInt(key.substring(0, sep), 10);
      const row = parseInt(key.substring(sep + 1), 10);
      const x = gridOffsetX + col * gridCellSize;
      const y = gridOffsetY + row * gridCellSize;
      ctx.fillRect(x, y, gridCellSize, gridCellSize);
      ctx.strokeRect(x + 0.5, y + 0.5, gridCellSize - 1, gridCellSize - 1);
    }
  }, [lightMode, lightMaskMode, lightBrushPreview, wallDrawMode, wallLines, wallDraftPoints, wallCursor, wallSubMode, imgSize, gridCellSize, gridOffsetX, gridOffsetY, cScale]);

  // ── Measure canvas rendering ──

  useEffect(() => {
    const canvas = measureCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h) return;
    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;

    if (!measureStart || !measureEnd) return;

    const sx = gridOffsetX + (measureStart.col + 0.5) * gridCellSize;
    const sy = gridOffsetY + (measureStart.row + 0.5) * gridCellSize;
    const ex = gridOffsetX + (measureEnd.col + 0.5) * gridCellSize;
    const ey = gridOffsetY + (measureEnd.row + 0.5) * gridCellSize;

    const dx = measureEnd.col - measureStart.col;
    const dy = measureEnd.row - measureStart.row;
    const distFt = Math.round(Math.sqrt(dx * dx + dy * dy) * 5);
    const squares = Math.max(Math.abs(dx), Math.abs(dy));
    const label = `${distFt} ft  (${squares} sq)`;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 4;
    ctx.setLineDash([Math.max(6, gridCellSize * 0.1), Math.max(3, gridCellSize * 0.05)]);
    ctx.strokeStyle = 'rgba(255, 80, 80, 0.95)';
    ctx.lineWidth = Math.max(2, gridCellSize * 0.04);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    ctx.fillStyle = 'rgba(255, 80, 80, 0.95)';
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(4, gridCellSize * 0.08), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 80, 80, 0.95)';
    ctx.lineWidth = Math.max(2, gridCellSize * 0.04);
    ctx.beginPath();
    ctx.arc(ex, ey, Math.max(5, gridCellSize * 0.1), 0, Math.PI * 2);
    ctx.stroke();

    const fontSize = Math.max(13, gridCellSize * 0.22);
    ctx.font = `bold ${fontSize}px Cinzel, Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2 - fontSize * 0.8;
    const metrics = ctx.measureText(label);
    const pad = fontSize * 0.35;

    ctx.fillStyle = 'rgba(14, 12, 10, 0.82)';
    const rx = mx - metrics.width / 2 - pad;
    const ry = my - fontSize * 0.6 - pad * 0.5;
    const rw = metrics.width + pad * 2;
    const rh = fontSize * 1.2 + pad;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, rh / 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 80, 80, 0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.fillText(label, mx, my);
    ctx.restore();
  }, [measureStart, measureEnd, imgSize, gridCellSize, gridOffsetX, gridOffsetY, cScale]);

  // ── Move mode canvas rendering (movement range + path line) ──

  useEffect(() => {
    const canvas = moveCanvasRef.current;
    if (!canvas || !imgSize.w || !imgSize.h) return;
    const ctx = prepCanvas(canvas, imgSize.w, imgSize.h, cScale);
    if (!ctx) return;

    // Use local moveMode for DM, or pendingMove for players
    const pm = pendingMove;
    if (!pm) return;

    const originX = gridOffsetX + (pm.originCol + 0.5) * gridCellSize;
    const originY = gridOffsetY + (pm.originRow + 0.5) * gridCellSize;
    const destX = gridOffsetX + (pm.destCol + 0.5) * gridCellSize;
    const destY = gridOffsetY + (pm.destRow + 0.5) * gridCellSize;
    const radiusPx = (pm.speedFt / 5) * gridCellSize;

    // Draw movement range circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(originX, originY, radiusPx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(80, 180, 255, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(80, 180, 255, 0.45)';
    ctx.lineWidth = Math.max(2, gridCellSize * 0.04);
    ctx.setLineDash([Math.max(6, gridCellSize * 0.1), Math.max(3, gridCellSize * 0.05)]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw path line from origin to dest
    if (pm.destCol !== pm.originCol || pm.destRow !== pm.originRow) {
      const dx = pm.destCol - pm.originCol;
      const dy = pm.destRow - pm.originRow;
      const ratio = Math.sqrt(dx * dx + dy * dy) * 5 / pm.speedFt;

      // Color based on movement usage
      const pathColor = ratio > 1 ? 'rgba(220, 80, 80, 0.8)'
        : ratio > 0.75 ? 'rgba(220, 180, 60, 0.8)'
        : 'rgba(80, 220, 120, 0.8)';

      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(destX, destY);
      ctx.strokeStyle = pathColor;
      ctx.lineWidth = Math.max(3, gridCellSize * 0.06);
      ctx.setLineDash([Math.max(8, gridCellSize * 0.12), Math.max(4, gridCellSize * 0.06)]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Origin dot
      ctx.fillStyle = pathColor;
      ctx.beginPath();
      ctx.arc(originX, originY, Math.max(5, gridCellSize * 0.1), 0, Math.PI * 2);
      ctx.fill();

      // Destination dot
      ctx.strokeStyle = pathColor;
      ctx.lineWidth = Math.max(2, gridCellSize * 0.04);
      ctx.beginPath();
      ctx.arc(destX, destY, Math.max(6, gridCellSize * 0.12), 0, Math.PI * 2);
      ctx.stroke();

    }

    ctx.restore();
  }, [pendingMove, imgSize, gridCellSize, gridOffsetX, gridOffsetY, cScale]);

  // ── Zoom (non-passive wheel) ──

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const currentZoom = zoomRef.current;
      const factor = e.ctrlKey
        ? 1 - e.deltaY * 0.01
        : e.deltaY > 0 ? 0.92 : 1 / 0.92;
      const newZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, currentZoom * factor));
      const rect = el!.getBoundingClientRect();
      const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
      const wx = (cx - panXRef.current) / currentZoom;
      const wy = (cy - panYRef.current) / currentZoom;
      zoomRef.current = newZoom;
      panXRef.current = cx - wx * newZoom;
      panYRef.current = cy - wy * newZoom;
      setZoom(newZoom); setPanX(panXRef.current); setPanY(panYRef.current);
    }

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // The viewport only mounts once there is a map: bind again when it appears
  }, [!!mapImage]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Token drag ──

  function handleTokenPointerDown(e: React.PointerEvent, token: MapToken) {
    e.stopPropagation();
    e.preventDefault();
    if (isPlayerMode) {
      // Touch devices have no hover — tapping a token toggles a small readout
      // card (name, HP, conditions). Not on the projector: nobody taps it.
      if (!isProjectorMode) {
        setInspectTokenId((cur) => (cur === token.id ? null : token.id));
      }
      return;
    }

    // Shift+click: add this token to the group, or take it out
    if (e.shiftKey) {
      const current = groupTokens.length >= 2 ? groupIds : selectedTokenId ? [selectedTokenId] : [];
      applySelection(toggleId(current, token.id));
      return;
    }

    // Pressing a token in the group drags the whole group
    if (groupTokens.length >= 2 && groupSet.has(token.id)) {
      if (activePcMove) handleCancelMove();
      const pos = tokenWorldPos(token);
      interactionRef.current = {
        ...interactionRef.current,
        type: 'group-drag',
        tokenId: token.id,
        templateId: null,
        startPointerX: e.clientX,
        startPointerY: e.clientY,
        startTokenX: pos.x,
        startTokenY: pos.y,
        currentDragX: pos.x,
        currentDragY: pos.y,
      };
      setGroupDrag({ dx: 0, dy: 0 });
      setShowAddMenu(false);
      setShowAoeMenu(false);
      setShowSceneMenu(false);
      viewportRef.current?.setPointerCapture(e.pointerId);
      return;
    }
    if (groupIds.length) setGroupIds([]);

    // Cancel active move if clicking a different token
    if (activePcMove && token.id !== activePcMove.tokenId) {
      handleCancelMove();
    }

    // In battle mode, PC token drag auto-enters movement mode
    if (battleMode && token.characterId && !activePcMove) {
      const ch = characters.find((c) => c.id === token.characterId);
      if (ch) {
        const speedFt = ch.speed || 30;
        setActivePcMove({
          tokenId: token.id,
          originCol: token.col,
          originRow: token.row,
          speedFt,
          characterName: ch.name,
        });
        setPendingMove({
          tokenId: token.id,
          originCol: token.col,
          originRow: token.row,
          destCol: token.col,
          destRow: token.row,
          speedFt,
        });
      }
    }

    const pos = tokenWorldPos(token);
    interactionRef.current = {
      ...interactionRef.current,
      type: 'drag',
      tokenId: token.id,
      templateId: null,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startTokenX: pos.x,
      startTokenY: pos.y,
      currentDragX: pos.x,
      currentDragY: pos.y,
    };

    setDragTokenId(token.id);
    setDragPos(pos);
    setSelectedTokenId(token.id);
    setSelectedTemplateId(null);
    setSelectedLightSourceId(null);
    setShowAddMenu(false);
    setShowAoeMenu(false);
    setShowSceneMenu(false);

    viewportRef.current?.setPointerCapture(e.pointerId);
  }

  // ── Ghost token drag (adjust prospective position) ──

  function handleGhostPointerDown(e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (isPlayerMode || !pendingMove || !activePcMove) return;

    const ghostWorldX = gridOffsetX + pendingMove.destCol * gridCellSize;
    const ghostWorldY = gridOffsetY + pendingMove.destRow * gridCellSize;

    interactionRef.current = {
      ...interactionRef.current,
      type: 'ghost-drag',
      tokenId: pendingMove.tokenId,
      templateId: null,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startTokenX: ghostWorldX,
      startTokenY: ghostWorldY,
      currentDragX: ghostWorldX,
      currentDragY: ghostWorldY,
    };

    setDragTokenId('__ghost__');
    setDragPos({ x: ghostWorldX, y: ghostWorldY });

    viewportRef.current?.setPointerCapture(e.pointerId);
  }

  // ── Template drag ──

  function handleTemplatePointerDown(e: React.PointerEvent, template: MapTemplate) {
    e.stopPropagation();
    e.preventDefault();
    if (isPlayerMode) return;

    const origin = templateOriginWorld(template);
    interactionRef.current = {
      ...interactionRef.current,
      type: 'template-drag',
      tokenId: null,
      templateId: template.id,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      templateWorldX: origin.x,
      templateWorldY: origin.y,
    };

    setDragTemplateId(template.id);
    setSelectedTemplateId(template.id);
    setSelectedTokenId(null);
    setSelectedLightSourceId(null);
    setShowAddMenu(false);
    setShowAoeMenu(false);
    setShowSceneMenu(false);

    viewportRef.current?.setPointerCapture(e.pointerId);
  }

  // ── Template rotation handle ──

  function handleRotateHandlePointerDown(e: React.PointerEvent, template: MapTemplate) {
    e.stopPropagation();
    e.preventDefault();
    if (isPlayerMode) return;

    const origin = templateOriginWorld(template);
    interactionRef.current = {
      ...interactionRef.current,
      type: 'template-rotate',
      tokenId: null,
      templateId: template.id,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      templateOriginX: origin.x,
      templateOriginY: origin.y,
    };

    viewportRef.current?.setPointerCapture(e.pointerId);
  }

  // ── Viewport pan / measure ──

  function handleViewportPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;

    setInspectTokenId(null);

    activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewportRef.current?.setPointerCapture(e.pointerId);

    if (activeTouchesRef.current.size >= 2) {
      if (interactionRef.current.type === 'pan') setIsPanning(false);
      const pts = Array.from(activeTouchesRef.current.values());
      pinchStartRef.current = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        zoom: zoomRef.current,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
      interactionRef.current.type = 'pinch';
      return;
    }

    if (wallDrawMode && !isPlayerMode) {
      const w = screenToWorld(e.clientX, e.clientY);
      if (e.shiftKey) {
        // Erase: delete the wall line under the cursor (min 8 world px so it's
        // forgiving when zoomed in, scaling up when zoomed out)
        const tol = Math.max(8, 12 / zoomRef.current);
        const hit = wallLines.find((wl) => {
          for (let i = 0; i < wl.points.length - 1; i++) {
            if (distToSegment(w, { x1: wl.points[i].x, y1: wl.points[i].y, x2: wl.points[i + 1].x, y2: wl.points[i + 1].y }) <= tol) return true;
          }
          return false;
        });
        if (hit) removeWallLine(hit.id);
        return;
      }
      if (wallSubMode === 'line') {
        // Double-click finishes. Chromium leaves pointerdown.detail at 0, so time the clicks too.
        const last = lastWallClickRef.current;
        const now = performance.now();
        lastWallClickRef.current = { t: now, x: e.clientX, y: e.clientY };
        if (e.detail >= 2 || (last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6)) {
          lastWallClickRef.current = null;
          commitWallDraft();
          return;
        }
        setWallDraftPoints((cur) => [...(cur ?? []), w]);
        return;
      }
      // Freehand: start a stroke, sampled in pointermove
      wallStrokeRef.current = true;
      setWallDraftPoints([w]);
      return;
    }

    if (lightMode && !isPlayerMode) {
      const cell = screenToCell(e.clientX, e.clientY);
      const brushCells = getCellsInBrush(cell.col, cell.row, lightBrushSize);
      const iType = lightMaskMode ? 'light-mask' as const : 'light-paint' as const;
      interactionRef.current = {
        ...interactionRef.current,
        type: iType,
        tokenId: null,
        templateId: null,
        lightStrokeCells: new Set(brushCells),
      };
      if (lightMaskMode) {
        if (e.shiftKey) unmaskLight(brushCells);
        else maskLight(brushCells);
      } else {
        if (lightBrushType === 'erase') clearAmbientLight(brushCells);
        else paintAmbientLight(brushCells, lightBrushType);
      }
      return;
    }

    if (fogMode && !isPlayerMode) {
      const cell = screenToCell(e.clientX, e.clientY);
      const action = e.shiftKey ? 'cover' : 'reveal';
      const brushCells = getCellsInBrush(cell.col, cell.row, fogBrushSize);
      interactionRef.current = {
        ...interactionRef.current,
        type: 'fog',
        tokenId: null,
        templateId: null,
        fogStrokeAction: action,
        fogStrokeCells: new Set(brushCells),
      };
      if (action === 'reveal') revealFog(brushCells);
      else coverFog(brushCells);
      return;
    }

    if (measureMode) {
      const cell = screenToCell(e.clientX, e.clientY);
      setMeasureStart(cell);
      setMeasureEnd(cell);
      measureEndRef.current = cell;
      interactionRef.current = { ...interactionRef.current, type: 'measure' };
      return;
    }

    // Shift+drag on empty map: draw a box to select tokens
    if (e.shiftKey && !isPlayerMode) {
      const w = screenToWorld(e.clientX, e.clientY);
      interactionRef.current = { ...interactionRef.current, type: 'select-box', tokenId: null, templateId: null };
      setSelectBox({ x0: w.x, y0: w.y, x1: w.x, y1: w.y });
      setShowAddMenu(false);
      setShowAoeMenu(false);
      setShowSceneMenu(false);
      return;
    }

    interactionRef.current = {
      ...interactionRef.current,
      type: 'pan',
      tokenId: null,
      templateId: null,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startPanX: panXRef.current,
      startPanY: panYRef.current,
    };

    setIsPanning(true);
    setSelectedTokenId(null);
    setGroupIds([]);
    setSelectedTemplateId(null);
    setShowAddMenu(false);
    setShowAoeMenu(false);
    setShowSceneMenu(false);
    setShowGridPanel(false);
    if (activePcMove) handleCancelMove();
  }

  // ── Pointer move ──

  function handlePointerMove(e: React.PointerEvent) {
    const ix = interactionRef.current;

    if (activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (wallDrawMode && !isPlayerMode) {
      const w = screenToWorld(e.clientX, e.clientY);
      setWallCursor(w);
      if (wallStrokeRef.current) {
        setWallDraftPoints((cur) => {
          if (!cur) return [w];
          const last = cur[cur.length - 1];
          // Sample sparsely; the commit-time simplify does the real smoothing
          if (Math.hypot(w.x - last.x, w.y - last.y) < 4 / zoomRef.current) return cur;
          return [...cur, w];
        });
        return;
      }
    }

    if (ix.type === 'pinch' && activeTouchesRef.current.size >= 2 && pinchStartRef.current) {
      const pts = Array.from(activeTouchesRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const prev = pinchStartRef.current;

      const newZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, prev.zoom * (dist / prev.dist)));
      const rect = viewportRef.current!.getBoundingClientRect();
      const wx = (prev.midX - rect.left - panXRef.current) / zoomRef.current;
      const wy = (prev.midY - rect.top - panYRef.current) / zoomRef.current;
      const newPanX = (midX - rect.left) - wx * newZoom;
      const newPanY = (midY - rect.top) - wy * newZoom;

      zoomRef.current = newZoom; panXRef.current = newPanX; panYRef.current = newPanY;
      setZoom(newZoom); setPanX(newPanX); setPanY(newPanY);

      prev.dist = dist; prev.zoom = newZoom; prev.midX = midX; prev.midY = midY;

    } else if (ix.type === 'measure') {
      const cell = screenToCell(e.clientX, e.clientY);
      const prev = measureEndRef.current;
      if (!prev || prev.col !== cell.col || prev.row !== cell.row) {
        measureEndRef.current = cell;
        setMeasureEnd(cell);
      }

    } else if (ix.type === 'ghost-drag' && activePcMove && pendingMove) {
      const dx = (e.clientX - ix.startPointerX) / zoomRef.current;
      const dy = (e.clientY - ix.startPointerY) / zoomRef.current;
      ix.currentDragX = ix.startTokenX + dx;
      ix.currentDragY = ix.startTokenY + dy;
      setDragPos({ x: ix.currentDragX, y: ix.currentDragY });

      // Snap to grid and clamp to movement range
      const { col, row } = snapToGrid(ix.currentDragX, ix.currentDragY);
      const cdx = col - activePcMove.originCol;
      const cdy = row - activePcMove.originRow;
      const distFt = Math.sqrt(cdx * cdx + cdy * cdy) * 5;
      const maxCells = activePcMove.speedFt / 5;
      let destCol = col, destRow = row;
      if (distFt > activePcMove.speedFt && (cdx !== 0 || cdy !== 0)) {
        const dist = Math.sqrt(cdx * cdx + cdy * cdy);
        const scale = maxCells / dist;
        destCol = Math.round(activePcMove.originCol + cdx * scale);
        destRow = Math.round(activePcMove.originRow + cdy * scale);
      }
      setPendingMove({
        ...pendingMove,
        destCol,
        destRow,
      });

    } else if (ix.type === 'drag') {
      const dx = (e.clientX - ix.startPointerX) / zoomRef.current;
      const dy = (e.clientY - ix.startPointerY) / zoomRef.current;
      ix.currentDragX = ix.startTokenX + dx;
      ix.currentDragY = ix.startTokenY + dy;
      setDragPos({ x: ix.currentDragX, y: ix.currentDragY });

      // Live update pendingMove during battle mode drag
      if (activePcMove && ix.tokenId === activePcMove.tokenId && pendingMove) {
        const { col, row } = snapToGrid(ix.currentDragX, ix.currentDragY);
        const cdx = col - activePcMove.originCol;
        const cdy = row - activePcMove.originRow;
        const distFt = Math.sqrt(cdx * cdx + cdy * cdy) * 5;
        const maxCells = activePcMove.speedFt / 5;
        let destCol = col, destRow = row;
        if (distFt > activePcMove.speedFt && (cdx !== 0 || cdy !== 0)) {
          const dist = Math.sqrt(cdx * cdx + cdy * cdy);
          const scale = maxCells / dist;
          destCol = Math.round(activePcMove.originCol + cdx * scale);
          destRow = Math.round(activePcMove.originRow + cdy * scale);
        }
        setPendingMove({ ...pendingMove, destCol, destRow });
      }

    } else if (ix.type === 'group-drag') {
      const dx = (e.clientX - ix.startPointerX) / zoomRef.current;
      const dy = (e.clientY - ix.startPointerY) / zoomRef.current;
      ix.currentDragX = ix.startTokenX + dx;
      ix.currentDragY = ix.startTokenY + dy;
      setGroupDrag({ dx, dy });

    } else if (ix.type === 'select-box') {
      const w = screenToWorld(e.clientX, e.clientY);
      setSelectBox((b) => (b ? { ...b, x1: w.x, y1: w.y } : b));

    } else if (ix.type === 'template-drag') {
      const dx = (e.clientX - ix.startPointerX) / zoomRef.current;
      const dy = (e.clientY - ix.startPointerY) / zoomRef.current;
      const { col, row } = snapToGrid(ix.templateWorldX + dx, ix.templateWorldY + dy);
      const prev = dragTemplateCellRef.current;
      if (!prev || prev.col !== col || prev.row !== row) {
        dragTemplateCellRef.current = { col, row };
        setDragTemplateCell({ col, row });
      }

    } else if (ix.type === 'template-rotate') {
      const world = screenToWorld(e.clientX, e.clientY);
      const angle = Math.atan2(
        world.y - ix.templateOriginY,
        world.x - ix.templateOriginX,
      ) * (180 / Math.PI);
      setRotationPreview({ id: ix.templateId!, angle });

    } else if (ix.type === 'fog') {
      const cell = screenToCell(e.clientX, e.clientY);
      const brushCells = getCellsInBrush(cell.col, cell.row, fogBrushSize);
      const newCells = brushCells.filter((c) => !ix.fogStrokeCells.has(c));
      if (newCells.length > 0) {
        for (const c of newCells) ix.fogStrokeCells.add(c);
        if (ix.fogStrokeAction === 'reveal') revealFog(newCells);
        else coverFog(newCells);
      }

    } else if (ix.type === 'light-paint' || ix.type === 'light-mask') {
      const cell = screenToCell(e.clientX, e.clientY);
      const brushCells = getCellsInBrush(cell.col, cell.row, lightBrushSize);
      const newCells = brushCells.filter((c) => !ix.lightStrokeCells.has(c));
      if (newCells.length > 0) {
        for (const c of newCells) ix.lightStrokeCells.add(c);
        if (ix.type === 'light-mask') {
          if (e.shiftKey) unmaskLight(newCells);
          else maskLight(newCells);
        } else {
          if (lightBrushType === 'erase') clearAmbientLight(newCells);
          else paintAmbientLight(newCells, lightBrushType);
        }
      }

    } else if (ix.type === 'light-drag') {
      const dx = (e.clientX - ix.startPointerX) / zoomRef.current;
      const dy = (e.clientY - ix.startPointerY) / zoomRef.current;
      ix.currentDragX = ix.startTokenX + dx;
      ix.currentDragY = ix.startTokenY + dy;
      setDragLightPos({ x: ix.currentDragX, y: ix.currentDragY });

    } else if (ix.type === 'pan') {
      const newPanX = ix.startPanX + (e.clientX - ix.startPointerX);
      const newPanY = ix.startPanY + (e.clientY - ix.startPointerY);
      panXRef.current = newPanX; panYRef.current = newPanY;
      setPanX(newPanX); setPanY(newPanY);
    }

    // Update fog brush preview on hover
    if (fogMode && !isPlayerMode) {
      const cell = screenToCell(e.clientX, e.clientY);
      setFogBrushPreview(getCellsInBrush(cell.col, cell.row, fogBrushSize));
    }

    // Update light brush preview on hover
    if (lightMode && !isPlayerMode) {
      const cell = screenToCell(e.clientX, e.clientY);
      setLightBrushPreview(getCellsInBrush(cell.col, cell.row, lightBrushSize));
    }
  }

  // ── Pointer up ──

  function handlePointerUp(e: React.PointerEvent) {
    const ix = interactionRef.current;
    activeTouchesRef.current.delete(e.pointerId);
    viewportRef.current?.releasePointerCapture(e.pointerId);

    if (wallStrokeRef.current) {
      wallStrokeRef.current = false;
      commitWallDraft();
      return;
    }

    if (ix.type === 'pinch') {
      if (activeTouchesRef.current.size < 2) {
        pinchStartRef.current = null;
        ix.type = 'none'; ix.tokenId = null; ix.templateId = null;
      }
      return;
    }

    if (ix.type === 'group-drag' && ix.tokenId) {
      const leader = tokens.find((t) => t.id === ix.tokenId);
      const moved = Math.hypot(e.clientX - ix.startPointerX, e.clientY - ix.startPointerY) > 3;
      if (leader && moved) {
        const { dCol, dRow } = groupShift(leader, ix.currentDragX, ix.currentDragY,
          { offsetX: gridOffsetX, offsetY: gridOffsetY, cell: gridCellSize });
        if (dCol !== 0 || dRow !== 0) {
          const patches: Record<string, { col: number; row: number }> = {};
          for (const t of groupTokens) patches[t.id] = { col: t.col + dCol, row: t.row + dRow };
          updateTokens(patches);
        }
      } else if (leader && !moved) {
        // A plain click on a group member narrows the selection to it
        applySelection([leader.id]);
      }
      setGroupDrag(null);
    } else if (ix.type === 'select-box') {
      if (selectBox) {
        const inside = tokensInBox(tokens, selectBox, { offsetX: gridOffsetX, offsetY: gridOffsetY, cell: gridCellSize });
        const current = groupTokens.length >= 2 ? groupIds : selectedTokenId ? [selectedTokenId] : [];
        applySelection(unionIds(current, inside.map((t) => t.id)));
      }
      setSelectBox(null);
    } else if (ix.type === 'ghost-drag') {
      // Ghost drag finished — pendingMove.dest was already updated live during move
      setDragTokenId(null);
    } else if (ix.type === 'drag' && ix.tokenId) {
      const dragged = tokens.find((t) => t.id === ix.tokenId);
      const snapStep = dragged?.size === 0.5 ? 0.5 : 1;
      const { col, row } = snapToGrid(ix.currentDragX, ix.currentDragY, snapStep);

      if (activePcMove && ix.tokenId === activePcMove.tokenId) {
        // Battle mode: clamp to movement range and update pendingMove destination
        const dx = col - activePcMove.originCol;
        const dy = row - activePcMove.originRow;
        const distFt = Math.sqrt(dx * dx + dy * dy) * 5;
        const maxCells = activePcMove.speedFt / 5;
        let destCol = col, destRow = row;
        if (distFt > activePcMove.speedFt && (dx !== 0 || dy !== 0)) {
          const dist = Math.sqrt(dx * dx + dy * dy);
          const scale = maxCells / dist;
          destCol = Math.round(activePcMove.originCol + dx * scale);
          destRow = Math.round(activePcMove.originRow + dy * scale);
        }
        setPendingMove({
          tokenId: ix.tokenId,
          originCol: activePcMove.originCol,
          originRow: activePcMove.originRow,
          destCol,
          destRow,
          speedFt: activePcMove.speedFt,
        });
        // Token stays at origin until confirmed
        setDragTokenId(null);
      } else {
        moveToken(ix.tokenId, col, row);
        setDragTokenId(null);
      }
    } else if (ix.type === 'template-drag' && ix.templateId) {
      const cell = dragTemplateCellRef.current;
      if (cell) updateTemplate(ix.templateId, { col: cell.col, row: cell.row });
      dragTemplateCellRef.current = null;
      setDragTemplateId(null);
      setDragTemplateCell(null);
    } else if (ix.type === 'template-rotate' && ix.templateId) {
      if (rotationPreview?.id === ix.templateId) {
        updateTemplate(ix.templateId, { rotation: rotationPreview.angle });
      }
      setRotationPreview(null);
    } else if (ix.type === 'fog') {
      ix.fogStrokeCells = new Set();
    } else if (ix.type === 'light-paint' || ix.type === 'light-mask') {
      ix.lightStrokeCells = new Set();
    } else if (ix.type === 'light-drag' && ix.lightSourceId) {
      const { col, row } = snapToGrid(ix.currentDragX, ix.currentDragY);
      moveLightSource(ix.lightSourceId, col, row);
      setDragLightSourceId(null);
    } else if (ix.type === 'pan') {
      setIsPanning(false);
    }

    ix.type = 'none'; ix.tokenId = null; ix.templateId = null; ix.lightSourceId = null;
  }

  function handlePointerCancel(e: React.PointerEvent) {
    activeTouchesRef.current.delete(e.pointerId);
    viewportRef.current?.releasePointerCapture(e.pointerId);
    const ix = interactionRef.current;
    if (ix.type === 'pinch' && activeTouchesRef.current.size < 2) pinchStartRef.current = null;
    if (ix.type === 'drag' || ix.type === 'ghost-drag') setDragTokenId(null);
    if (ix.type === 'fog') ix.fogStrokeCells = new Set();
    if (ix.type === 'light-paint' || ix.type === 'light-mask') ix.lightStrokeCells = new Set();
    if (ix.type === 'light-drag') setDragLightSourceId(null);
    if (ix.type === 'pan') setIsPanning(false);
    if (ix.type === 'template-drag') {
      dragTemplateCellRef.current = null;
      setDragTemplateId(null);
      setDragTemplateCell(null);
    }
    if (ix.type === 'template-rotate') setRotationPreview(null);
    if (ix.type === 'group-drag') setGroupDrag(null);
    if (ix.type === 'select-box') setSelectBox(null);
    ix.type = 'none'; ix.tokenId = null; ix.templateId = null;
  }

  /** Select these tokens: two or more make a group, one is an ordinary selection. */
  function applySelection(ids: string[]) {
    const live = ids.filter((id) => tokens.some((t) => t.id === id));
    if (live.length >= 2) {
      setGroupIds(live);
      setSelectedTokenId(null);
    } else {
      setGroupIds([]);
      setSelectedTokenId(live[0] ?? null);
    }
    setSelectedTemplateId(null);
    setSelectedLightSourceId(null);
    setGroupDeleteArmed(false);
    setGroupPromoteAnchor(null);
  }

  // ── Token add handlers ──

  function handleAddPartyToken(ch: Character) {
    const center = viewportCenter();
    addToken({
      label: (ch.name || '?').slice(0, 2).toUpperCase(),
      color: PC_TOKEN_COLORS[characters.indexOf(ch) % PC_TOKEN_COLORS.length].hex,
      col: center.col, row: center.row, size: 1,
      characterId: ch.id,
    });
    setShowAddMenu(false);
  }

  // Close the promote popover whenever the selection moves elsewhere
  useEffect(() => {
    setFigureAnchor(null);
    setShowPromoteMenu(false);
  }, [selectedTokenId, setFigureAnchor, setShowPromoteMenu]);

  /** Sibling tokens a promote can batch over: unlinked, same color, same label prefix. */
  function promoteBatchFor(token: MapToken): MapToken[] {
    const labelBase = (token.label || '').replace(/\d+$/, '');
    return tokens
      .filter((t) =>
        !t.characterId && !t.initiativeEntryId && t.color === token.color &&
        (t.label || '').replace(/\d+$/, '') === labelBase)
      .sort((a, b) => {
        const na = parseInt((a.label.match(/(\d+)$/) ?? [])[1] ?? '', 10);
        const nb = parseInt((b.label.match(/(\d+)$/) ?? [])[1] ?? '', 10);
        if (isNaN(na) || isNaN(nb)) return 0;
        return na - nb;
      });
  }

  function handlePromoteTokens(toks: MapToken[]) {
    const base = promoteName.trim() || 'Enemy';
    const names = npcNameSeries(initiative, base, toks.length);
    const init = parseInt(promoteInit, 10) || 0;
    const hp = parseInt(promoteHp, 10) || 0;
    toks.forEach((tok, i) => {
      const id = uuid();
      addInitiativeEntry({
        id,
        name: names[i],
        initiative: init,
        type: 'npc',
        ...(hp > 0 ? { hp, maxHp: hp } : {}),
      });
      updateToken(tok.id, { initiativeEntryId: id, label: npcTokenLabel(names[i]) });
    });
    setShowPromoteMenu(false);
  }

  function handleAddNpcToken(entry: InitiativeEntry, opts: { hidden: boolean; size: number }) {
    const center = viewportCenter();
    addToken({
      label: npcTokenLabel(entry.name),
      color: '#c0392b',
      col: center.col, row: center.row, size: opts.size,
      initiativeEntryId: entry.id,
      hidden: opts.hidden || undefined,
    });
  }

  function handleAddCustomToken(opts: { label: string; color: string; size: number; count: number; hidden: boolean }) {
    const center = viewportCenter();
    const count = Math.max(1, opts.count);
    // Single token → label as-is. A group → prefix + auto-number (O1, O2, …),
    // spread across a small cluster so they don't stack on one cell.
    const prefix = (opts.label || '?').toUpperCase();
    const perRow = Math.min(5, count);
    for (let i = 0; i < count; i++) {
      const label = count > 1 ? `${prefix.slice(0, 2)}${i + 1}` : prefix.slice(0, 4);
      addToken({
        label: label || '?',
        color: opts.color,
        col: center.col + (i % perRow),
        row: center.row + Math.floor(i / perRow),
        size: opts.size,
        hidden: opts.hidden || undefined,
      });
    }
  }



  // ── Move mode handlers ──

  function handleConfirmMove() {
    if (!activePcMove || !pendingMove) return;
    moveToken(pendingMove.tokenId, pendingMove.destCol, pendingMove.destRow);
    setPendingMove(null);
    setActivePcMove(null);
  }

  function handleCancelMove() {
    if (!activePcMove) return;
    setPendingMove(null);
    setActivePcMove(null);
  }

  // ── Shared map UI: commands other panels can call, and a reset on unmount ──

  function allCellKeys(): string[] {
    if (!imgSize.w || !imgSize.h) return [];
    const cols = Math.ceil(imgSize.w / gridCellSize);
    const rows = Math.ceil(imgSize.h / gridCellSize);
    const all: string[] = [];
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++)
        all.push(`${c},${r}`);
    return all;
  }

  function setToolMode(mode: MapMode) {
    // Same side effects as switching with the toolbar buttons.
    setMeasureStart(null); setMeasureEnd(null);
    setFogBrushPreview([]); setLightBrushPreview([]);
    setWallDraftPoints(null); setWallCursor(null); wallStrokeRef.current = false;
    setMeasureMode(mode === 'measure');
    setFogMode(mode === 'fog');
    setWallDrawMode(mode === 'walls');
    setLightMode(mode === 'light');
    setShowLightPanel(mode === 'light');
  }

  useEffect(() => {
    if (isPlayerMode) return;
    return registerMapCommands({
      zoomBy,
      fitToView,
      uploadMap: () => fileInputRef.current?.click(),
      toggleProjectorControl,
      setMode: setToolMode,
      revealAllFog: () => { const all = allCellKeys(); if (all.length) revealFog(all); },
      coverAllFog: () => { const all = allCellKeys(); if (all.length) coverFog(all); },
      cancelMove: handleCancelMove,
      deleteSelected: () => {
        if (selectedLightSourceId) { removeLightSource(selectedLightSourceId); setSelectedLightSourceId(null); }
        else if (selectedTokenId) { removeToken(selectedTokenId); setSelectedTokenId(null); }
        else if (selectedTemplateId) { removeTemplate(selectedTemplateId); setSelectedTemplateId(null); }
      },
      promoteBatchFor,
      promoteTokens: (toks, name, init, hp) => {
        const base = name.trim() || 'Enemy';
        const names = npcNameSeries(initiative, base, toks.length);
        const ini = parseInt(init, 10) || 0;
        const h = parseInt(hp, 10) || 0;
        toks.forEach((tok, i) => {
          const id = uuid();
          addInitiativeEntry({ id, name: names[i], initiative: ini, type: 'npc', ...(h > 0 ? { hp: h, maxHp: h } : {}) });
          updateToken(tok.id, { initiativeEntryId: id, label: npcTokenLabel(names[i]) });
        });
      },
      focusToken: (id) => {
        const t = tokens.find((x) => x.id === id);
        if (!t || !viewportRef.current) return;
        const rect = viewportRef.current.getBoundingClientRect();
        const wx = gridOffsetX + (t.col + t.size / 2) * gridCellSize;
        const wy = gridOffsetY + (t.row + t.size / 2) * gridCellSize;
        const sx = panXRef.current + wx * zoomRef.current;
        const sy = panYRef.current + wy * zoomRef.current;
        // Only pan when the token is off screen (or near the edge).
        if (sx > 40 && sy > 40 && sx < rect.width - 40 && sy < rect.height - 40) return;
        const nx = rect.width / 2 - wx * zoomRef.current;
        const ny = rect.height / 2 - wy * zoomRef.current;
        panXRef.current = nx; panYRef.current = ny;
        setPanX(nx); setPanY(ny);
      },
    });
  });
  useEffect(() => { setMapUi({ zoom }); }, [zoom]);
  useEffect(() => { setMapUi({ mapLoaded: !!mapImage }); }, [mapImage]);
  useEffect(() => () => resetMapUi(), []);

  // ── Template add handler ──

  function handleAddTemplate(opts: { type: MapTemplate['type']; size: number; color: string }) {
    const center = viewportCenter();
    addTemplate({
      type: opts.type, col: center.col, row: center.row,
      size: opts.size, rotation: 0, color: opts.color,
    });
    setShowAoeMenu(false);
    setShowSceneMenu(false);
  }

  // ── Light source handlers ──

  function handleAddLightSource(opts: { label: string; brightRadius: number; dimRadius: number; attachedTokenId?: string }) {
    const center = viewportCenter();
    addLightSource({
      label: opts.label,
      col: center.col,
      row: center.row,
      brightRadius: opts.brightRadius,
      dimRadius: opts.dimRadius,
      attachedTokenId: opts.attachedTokenId,
    });
  }

  function handleLightSourcePointerDown(e: React.PointerEvent, ls: MapLightSource) {
    e.stopPropagation();
    e.preventDefault();
    if (isPlayerMode) return;

    const pos = getLightPos(ls);
    const worldX = gridOffsetX + pos.col * gridCellSize;
    const worldY = gridOffsetY + pos.row * gridCellSize;

    interactionRef.current = {
      ...interactionRef.current,
      type: 'light-drag',
      tokenId: null,
      templateId: null,
      lightSourceId: ls.id,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startTokenX: worldX,
      startTokenY: worldY,
      currentDragX: worldX,
      currentDragY: worldY,
    };

    setDragLightSourceId(ls.id);
    setDragLightPos({ x: worldX, y: worldY });
    setSelectedLightSourceId(ls.id);
    setSelectedTokenId(null);
    setSelectedTemplateId(null);
    setShowAddMenu(false);
    setShowAoeMenu(false);
    setShowSceneMenu(false);
    setShowLightPanel(false);

    viewportRef.current?.setPointerCapture(e.pointerId);
  }

  // ── Keyboard: Delete / Escape ──

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Typing in a field keeps its keys; a focused checkbox or button does not
      const active = document.activeElement as HTMLInputElement | null;
      const tag = active?.tagName;
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'color'].includes(active!.type))) return;
      if (e.key === 'Escape') {
        if (activePcMove) { handleCancelMove(); return; }
        if (groupIds.length) { setGroupIds([]); return; }
        if (wallDrawMode) {
          if (wallDraftPoints) { setWallDraftPoints(null); wallStrokeRef.current = false; }
          else { setWallDrawMode(false); setWallCursor(null); }
          return;
        }
        if (fogMode) { setFogMode(false); setFogBrushPreview([]); }
        if (lightMode) { setLightMode(false); setLightBrushPreview([]); }
        setMeasureMode(false);
        setMeasureStart(null);
        setMeasureEnd(null);
        setSelectedLightSourceId(null);
        return;
      }
      if (e.key === 'Enter' && wallDrawMode && wallDraftPoints) {
        commitWallDraft();
        return;
      }
      if (isPlayerMode) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedLightSourceId) { removeLightSource(selectedLightSourceId); setSelectedLightSourceId(null); }
        else if (selectedTokenId) { removeToken(selectedTokenId); setSelectedTokenId(null); }
        else if (selectedTemplateId) { removeTemplate(selectedTemplateId); setSelectedTemplateId(null); }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTokenId, selectedTemplateId, selectedLightSourceId, removeToken, removeTemplate, removeLightSource, activePcMove, fogMode, lightMode, wallDrawMode, wallDraftPoints, groupIds]);

  // ── Clear map ──

  function handleClearMap() {
    setShowClearConfirm(false);
    clearMap();
    setSceneName(null);
    setImgSize({ w: 0, h: 0 });
    setSelectedTokenId(null); setDragTokenId(null); setGroupIds([]);
    setSelectedTemplateId(null); setDragTemplateId(null);
    setDragTemplateCell(null); setRotationPreview(null);
    setFogMode(false); setFogBrushPreview([]);
    setLightMode(false); setLightBrushPreview([]); setSelectedLightSourceId(null);
    setActivePcMove(null); setPendingMove(null); setBattleMode(false);
    dragTemplateCellRef.current = null;
    setZoom(1); zoomRef.current = 1;
    setPanX(0); panXRef.current = 0;
    setPanY(0); panYRef.current = 0;
  }

  // ── Projector control toggle (DM) ──

  function toggleProjectorControl() {
    if (!projectorControlMode) {
      // Toggle ON — save DM viewport, load last projector viewport if available
      savedDmViewportRef.current = { zoom, panX, panY };
      if (lastProjectorViewportRef.current && viewportRef.current) {
        const vp = lastProjectorViewportRef.current;
        const rect = viewportRef.current.getBoundingClientRect();
        const newPanX = rect.width / 2 - vp.centerWorldX * vp.zoom;
        const newPanY = rect.height / 2 - vp.centerWorldY * vp.zoom;
        setZoom(vp.zoom); zoomRef.current = vp.zoom;
        setPanX(newPanX); panXRef.current = newPanX;
        setPanY(newPanY); panYRef.current = newPanY;
      }
      setProjectorControlMode(true);
    } else {
      // Toggle OFF — restore saved DM viewport
      if (savedDmViewportRef.current) {
        const sv = savedDmViewportRef.current;
        setZoom(sv.zoom); zoomRef.current = sv.zoom;
        setPanX(sv.panX); panXRef.current = sv.panX;
        setPanY(sv.panY); panYRef.current = sv.panY;
      }
      setProjectorControlMode(false);
    }
  }

  // ── Lighting and grid panels (shared by both toolbars) ──

  function lightPanelEl(anchor: { top: number; left: number }) {
    return createPortal(
                <LightingPanel
                  tokens={tokens}
                  lightingEnabled={lightingEnabled}
                  ambientLightDefault={ambientLightDefault}
                  lightBrushType={lightBrushType}
                  lightBrushSize={lightBrushSize}
                  lightMaskMode={lightMaskMode}
                  onSetLightingEnabled={setLightingEnabled}
                  onSetAmbientLightDefault={setAmbientLightDefault}
                  onSetBrushType={(v) => { setLightBrushType(v); }}
                  onSetBrushSize={setLightBrushSize}
                  onSetMaskMode={setLightMaskMode}
                  lightBordersDm={lightBordersDm}
                  lightBordersPlayer={lightBordersPlayer}
                  lightFlicker={lightFlicker}
                  onSetLightBorders={setLightBorders}
                  onAddLightSource={handleAddLightSource}
                  style={{ position: 'fixed', top: anchor.top, left: anchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                />,
                document.body);
  }

  function gridPanelEl(anchor: { top: number; left: number }) {
    return createPortal(
                <div className="bm-grid-panel" style={{ position: 'fixed', top: anchor.top, left: anchor.left, zIndex: 1100 }} onClick={(e) => e.stopPropagation()}>
                  <div className="bm-grid-panel__row">
                    <label className="bm-grid-panel__label">
                      <input type="checkbox" checked={gridVisible} onChange={(e) => updateGridConfig({ gridVisible: e.target.checked })} />
                      Show Grid
                    </label>
                    <label className="bm-toolbar__color-wrap" title="Grid colour">
                      <input type="color" className="bm-grid-color" value={gridColor} onChange={(e) => updateGridConfig({ gridColor: e.target.value })} />
                    </label>
                  </div>
                  <div className="bm-grid-panel__row">
                    <span className="bm-grid-panel__label">Cell Size</span>
                    <input type="range" className="bm-grid-slider" min={10} max={200} value={gridCellSize} onChange={(e) => updateGridConfig({ gridCellSize: Number(e.target.value) })} />
                    <span className="bm-grid-panel__val">{gridCellSize}px</span>
                  </div>
                  <div className="bm-grid-panel__row">
                    <span className="bm-grid-panel__label">Offset X</span>
                    <button className="bm-toolbar__step" onClick={() => updateGridConfig({ gridOffsetX: gridOffsetX - 1 })}>{'\u2212'}</button>
                    <span className="bm-grid-panel__val">{gridOffsetX}</span>
                    <button className="bm-toolbar__step" onClick={() => updateGridConfig({ gridOffsetX: gridOffsetX + 1 })}>+</button>
                  </div>
                  <div className="bm-grid-panel__row">
                    <span className="bm-grid-panel__label">Offset Y</span>
                    <button className="bm-toolbar__step" onClick={() => updateGridConfig({ gridOffsetY: gridOffsetY - 1 })}>{'\u2212'}</button>
                    <span className="bm-grid-panel__val">{gridOffsetY}</span>
                    <button className="bm-toolbar__step" onClick={() => updateGridConfig({ gridOffsetY: gridOffsetY + 1 })}>+</button>
                  </div>
                </div>,
                document.body);
  }

  // ── Load-scene confirm modal (shared by empty and loaded states) ──

  const loadSceneConfirmModal = confirmLoadScene && (
    <div className="lr-modal-overlay" onClick={() => setConfirmLoadScene(null)}>
      <div className="lr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="lr-modal__header">
          <span className="lr-modal__title">Load Scene</span>
        </div>
        <div className="lr-modal__body">
          <p className="ie-modal-desc">
            Load {'“'}{confirmLoadScene.name}{'”'}? This replaces the current map, tokens, fog,
            lighting, and enemy roster on the combat board for you and all players. The party and
            their board entries are kept. Save the current setup as a scene first if you want to
            come back to it.
          </p>
        </div>
        <div className="lr-modal__footer">
          <button className="lr-modal__btn lr-modal__btn--cancel" onClick={() => setConfirmLoadScene(null)}>
            Cancel
          </button>
          <button
            className="lr-modal__btn lr-modal__btn--confirm"
            onClick={async () => {
              const scene = confirmLoadScene;
              setConfirmLoadScene(null);
              setShowSceneMenu(false);
              setSelectedTokenId(null);
              setSelectedTemplateId(null);
              setSelectedLightSourceId(null);
              const result = await loadScene(scene.id);
              if (result) setSceneName(scene.name);
              // Swap the board's NPC roster to the scene's combatants so
              // token links resolve (pre-coupling scenes leave it alone)
              if (result?.npcInitiative) replaceNpcEntries(result.npcInitiative);
            }}
          >
            Load Scene
          </button>
        </div>
      </div>
    </div>
  );

  // ── Render: empty state ──

  if (!mapImage) {
    return (
      <main className="main bm">
        <div className="bm-empty">
          <div className="bm-empty__icon">{'\u2694'}</div>
          <div className="bm-empty__title">Battle Map</div>
          <div className="bm-empty__text">
            {isPlayerMode || isProjectorMode
              ? 'The DM has not loaded a battle map yet.'
              : 'Upload a map image to begin placing tokens and tracking combat positions.'}
          </div>
          {!isPlayerMode && !isProjectorMode && (
            <>
              <button className="bm-empty__btn" onClick={() => fileInputRef.current?.click()}>
                Upload Map
              </button>
              <button
                className="bm-empty__btn bm-empty__btn--ghost"
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setSceneMenuAnchor({ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 280)) });
                  setShowSceneMenu((v) => !v);
                }}
              >
                Scenes {'&'} Import
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUpload} hidden />
              {showSceneMenu && sceneMenuAnchor && createPortal(
                <SceneMenu
                  hasMap={false}
                  npcEntries={initiative.filter((e) => e.type === 'npc')}
                  onLoadRequest={(s) => setConfirmLoadScene(s)}
                  style={{ position: 'fixed', top: sceneMenuAnchor.top, left: sceneMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                />,
                document.body
              )}
            </>
          )}
        </div>
        {loadSceneConfirmModal}
      </main>
    );
  }

  // ── Render: map loaded ──

  return (
    <main className="main bm">

      {/* New DM screen: its own toolbar and inspector drive these menus */}
      {!isPlayerMode && layout === 'dm' && (
        <>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUpload} hidden />
          {showAddMenu && tokenMenuAnchor && createPortal(
            <AddTokenMenu
              characters={characters}
              npcEntries={initiative.filter((e) => e.type === 'npc')}
              tokens={tokens}
              onAddPartyToken={handleAddPartyToken}
              onAddNpcToken={handleAddNpcToken}
              onAddCustomToken={handleAddCustomToken}
              style={{ position: 'fixed', top: tokenMenuAnchor.top, left: tokenMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
            />,
            document.body
          )}
          {showAoeMenu && aoeMenuAnchor && createPortal(
            <AddAoeMenu
              onAdd={handleAddTemplate}
              style={{ position: 'fixed', top: aoeMenuAnchor.top, left: aoeMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
            />,
            document.body
          )}
          {showLightPanel && lightPanelAnchor && lightPanelEl(lightPanelAnchor)}
          {showSceneMenu && sceneMenuAnchor && createPortal(
            <SceneMenu
              hasMap={mapImage !== null}
              npcEntries={initiative.filter((e) => e.type === 'npc')}
              onLoadRequest={(s) => setConfirmLoadScene(s)}
              style={{ position: 'fixed', top: sceneMenuAnchor.top, left: sceneMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
            />,
            document.body
          )}
          {showGridPanel && gridPanelAnchor && gridPanelEl(gridPanelAnchor)}
        </>
      )}

      {/* DM toolbar */}
      {!isPlayerMode && layout !== 'dm' && (
        <div className="bm-toolbar">
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUpload} hidden />

          {/* ── Left: map & placement ── */}
          <div className="bm-toolbar__group">
            <button className="bm-toolbar__icon-btn" onClick={() => fileInputRef.current?.click()} title="Upload map image">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2v8M4 6l4-4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M2 11v2a1 1 0 001 1h10a1 1 0 001-1v-2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
            </button>

            <span className="bm-toolbar__div" />

            <div ref={addMenuWrapRef}>
              <button
                className={`bm-toolbar__icon-btn bm-toolbar__icon-btn--gold${showAddMenu ? ' bm-toolbar__icon-btn--active' : ''}`}
                onClick={() => {
                  const next = !showAddMenu;
                  if (next && addMenuWrapRef.current) {
                    const rect = addMenuWrapRef.current.getBoundingClientRect();
                    setTokenMenuAnchor({ top: rect.bottom + 6, left: Math.max(8, rect.left) });
                  }
                  setShowAddMenu(next);
                  setShowAoeMenu(false);
                  setShowSceneMenu(false);
                  setShowGridPanel(false);
                }}
                title="Place token"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="6" r="3" stroke="currentColor" strokeWidth="1.5"/><path d="M3 14c0-2.8 2.2-5 5-5s5 2.2 5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M13 3v4M11 5h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
              </button>
              {showAddMenu && tokenMenuAnchor && createPortal(
                <AddTokenMenu
                  characters={characters}
                  npcEntries={initiative.filter((e) => e.type === 'npc')}
                  tokens={tokens}
                  onAddPartyToken={handleAddPartyToken}
                  onAddNpcToken={handleAddNpcToken}
                  onAddCustomToken={handleAddCustomToken}
                  style={{ position: 'fixed', top: tokenMenuAnchor.top, left: tokenMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                />,
                document.body
              )}
            </div>

            <div ref={aoeMenuWrapRef}>
              <button
                className={`bm-toolbar__icon-btn bm-toolbar__icon-btn--purple${showAoeMenu ? ' bm-toolbar__icon-btn--active' : ''}`}
                onClick={() => {
                  const next = !showAoeMenu;
                  if (next && aoeMenuWrapRef.current) {
                    const rect = aoeMenuWrapRef.current.getBoundingClientRect();
                    setAoeMenuAnchor({ top: rect.bottom + 6, left: Math.max(8, rect.left) });
                  }
                  setShowAoeMenu(next);
                  setShowAddMenu(false);
                  setShowGridPanel(false);
                }}
                title="Place area-of-effect template"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2"/><circle cx="8" cy="8" r="2" fill="currentColor" fillOpacity="0.4"/></svg>
              </button>
              {showAoeMenu && aoeMenuAnchor && createPortal(
                <AddAoeMenu
                  onAdd={handleAddTemplate}
                  style={{ position: 'fixed', top: aoeMenuAnchor.top, left: aoeMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                />,
                document.body
              )}
            </div>

            <span className="bm-toolbar__div" />

            <button
              className={`bm-toolbar__icon-btn${measureMode ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--blue' : ''}`}
              onClick={() => {
                const next = !measureMode;
                setMeasureMode(next);
                setMeasureStart(null);
                setMeasureEnd(null);
                if (next) { setFogMode(false); setFogBrushPreview([]); setLightMode(false); setLightBrushPreview([]); }
              }}
              title="Measure distance (5 ft/square)"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 14L14 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M10 2h4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M6 14H2v-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>

            <button
              className={`bm-toolbar__icon-btn${fogMode ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--cyan' : ''}`}
              onClick={() => {
                const next = !fogMode;
                setFogMode(next);
                if (!next) setFogBrushPreview([]);
                if (next) { setMeasureMode(false); setMeasureStart(null); setMeasureEnd(null); setLightMode(false); setLightBrushPreview([]); }
              }}
              title="Fog of war — click to reveal, shift+click to cover"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 10c1-1.5 2.5-2 4-1s3 .5 4-1 2.5-2 4-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M2 6c1-1.5 2.5-2 4-1s3 .5 4-1 2.5-2 4-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.5"/></svg>
            </button>

            {fogMode && (
              <div className="bm-toolbar__fog-inline">
                <label className="bm-toolbar__fog-toggle" title="Enable fog of war">
                  <input type="checkbox" checked={fogEnabled} onChange={(e) => setFogEnabled(e.target.checked)} />
                </label>
                <input
                  className="bm-toolbar__fog-brush-input"
                  type="number"
                  min="1"
                  max="50"
                  step="1"
                  value={fogBrushSize}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!isNaN(v) && v >= 1 && v <= 50) setFogBrushSize(v);
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  title="Brush diameter (cells)"
                />
                <button
                  className="bm-toolbar__fog-btn"
                  onClick={() => {
                    if (!imgSize.w || !imgSize.h) return;
                    const cols = Math.ceil(imgSize.w / gridCellSize);
                    const rows = Math.ceil(imgSize.h / gridCellSize);
                    const all: string[] = [];
                    for (let c = 0; c < cols; c++)
                      for (let r = 0; r < rows; r++)
                        all.push(`${c},${r}`);
                    revealFog(all);
                  }}
                  title="Reveal all"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="1.2"/><path d="M4 6l1.5 1.5L8 4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
                <button
                  className="bm-toolbar__fog-btn"
                  onClick={() => {
                    if (!imgSize.w || !imgSize.h) return;
                    const cols = Math.ceil(imgSize.w / gridCellSize);
                    const rows = Math.ceil(imgSize.h / gridCellSize);
                    const all: string[] = [];
                    for (let c = 0; c < cols; c++)
                      for (let r = 0; r < rows; r++)
                        all.push(`${c},${r}`);
                    coverFog(all);
                  }}
                  title="Cover all"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1.5" y="1.5" width="9" height="9" rx="1" stroke="currentColor" strokeWidth="1.2"/><path d="M4 4l4 4M8 4l-4 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
                </button>
              </div>
            )}

            <button
              className={`bm-toolbar__icon-btn${wallDrawMode ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--amber' : ''}`}
              onClick={() => {
                const next = !wallDrawMode;
                setWallDrawMode(next);
                setWallDraftPoints(null);
                setWallCursor(null);
                wallStrokeRef.current = false;
                if (next) {
                  setFogMode(false); setFogBrushPreview([]);
                  setMeasureMode(false); setMeasureStart(null); setMeasureEnd(null);
                  setLightMode(false); setLightBrushPreview([]); setShowLightPanel(false);
                }
              }}
              title="Draw walls — freehand or straight lines that block light (shift+click erases)"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1.5 5.5h13M1.5 10.5h13M5 1.5v4M11 1.5v4M8 5.5v5M5 10.5v4M11 10.5v4" stroke="currentColor" strokeWidth="1.2"/><rect x="1.5" y="1.5" width="13" height="13" stroke="currentColor" strokeWidth="1.2"/></svg>
            </button>

            {wallDrawMode && (
              <div className="bm-toolbar__fog-inline">
                <button
                  className={`bm-toolbar__fog-btn${wallSubMode === 'draw' ? ' bm-toolbar__fog-btn--active' : ''}`}
                  onClick={() => { setWallSubMode('draw'); setWallDraftPoints(null); }}
                  title="Freehand — drag to trace curved cave walls"
                >
                  Draw
                </button>
                <button
                  className={`bm-toolbar__fog-btn${wallSubMode === 'line' ? ' bm-toolbar__fog-btn--active' : ''}`}
                  onClick={() => { setWallSubMode('line'); setWallDraftPoints(null); }}
                  title="Straight lines — click to place corners, double-click or Enter to finish"
                >
                  Line
                </button>
              </div>
            )}

            <div ref={lightPanelWrapRef}>
              <button
                className={`bm-toolbar__icon-btn${lightMode ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--amber' : ''}`}
                onClick={() => {
                  const next = !lightMode;
                  setLightMode(next);
                  if (!next) { setLightBrushPreview([]); setShowLightPanel(false); }
                  if (next) {
                    setFogMode(false); setFogBrushPreview([]); setMeasureMode(false); setMeasureStart(null); setMeasureEnd(null);
                    if (lightPanelWrapRef.current) {
                      const rect = lightPanelWrapRef.current.getBoundingClientRect();
                      setLightPanelAnchor({ top: rect.bottom + 6, left: Math.max(8, rect.left) });
                    }
                    setShowLightPanel(true);
                  }
                }}
                title="Lighting — paint ambient light levels and place light sources"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="6" r="4" stroke="currentColor" strokeWidth="1.5"/><path d="M6 10v2a2 2 0 004 0v-2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M5 3L4 1.5M11 3l1-1.5M8 2V0.5M3 6H1.5M14.5 6H13" stroke="currentColor" strokeWidth="1" strokeLinecap="round" opacity="0.6"/></svg>
              </button>
              {showLightPanel && lightPanelAnchor && lightPanelEl(lightPanelAnchor)}
            </div>

            <div ref={sceneMenuWrapRef}>
              <button
                className={`bm-toolbar__icon-btn${showSceneMenu ? ' bm-toolbar__icon-btn--active' : ''}`}
                onClick={() => {
                  const next = !showSceneMenu;
                  if (next && sceneMenuWrapRef.current) {
                    const rect = sceneMenuWrapRef.current.getBoundingClientRect();
                    setSceneMenuAnchor({ top: rect.bottom + 6, left: Math.max(8, rect.left) });
                  }
                  setShowSceneMenu(next);
                  setShowAddMenu(false);
                  setShowAoeMenu(false);
                  setShowGridPanel(false);
                }}
                title="Scenes — save and load complete map setups (map, tokens, fog, lighting)"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2l6 3-6 3-6-3 6-3z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M2 8l6 3 6-3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/><path d="M2 11l6 3 6-3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" opacity="0.55"/></svg>
              </button>
              {showSceneMenu && sceneMenuAnchor && createPortal(
                <SceneMenu
                  hasMap={mapImage !== null}
                  npcEntries={initiative.filter((e) => e.type === 'npc')}
                  onLoadRequest={(s) => setConfirmLoadScene(s)}
                  style={{ position: 'fixed', top: sceneMenuAnchor.top, left: sceneMenuAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                />,
                document.body
              )}
            </div>
          </div>

          {/* ── Center: battle mode toggle + active move ── */}
          <div className="bm-toolbar__group bm-toolbar__group--battle">
            <button
              className={`bm-toolbar__battle-toggle${battleMode ? ' bm-toolbar__battle-toggle--active' : ''}`}
              onClick={() => {
                const next = !battleMode;
                setBattleMode(next);
                if (!next && activePcMove) handleCancelMove();
              }}
              title={battleMode ? 'Battle mode ON — PC drags limited by speed' : 'Free mode — unrestricted movement'}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1l1.5 3.5L13 5l-3 2.5L11 12 7 9.5 3 12l1-4.5L1 5l4.5-.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" fill={battleMode ? 'currentColor' : 'none'} fillOpacity="0.25"/>
              </svg>
              <span>{battleMode ? 'Battle' : 'Free'}</span>
            </button>
          </div>

          {/* ── Right: view & danger ── */}
          <div className="bm-toolbar__group">
            <div className="bm-toolbar__zoom">
              <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--sm" onClick={() => zoomBy(0.8)} title="Zoom out">{'\u2212'}</button>
              <span className="bm-toolbar__zoom-value">{Math.round(zoom * 100)}%</span>
              <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--sm" onClick={() => zoomBy(1.25)} title="Zoom in">+</button>
              <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--sm" onClick={fitToView} title="Fit to view">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1" y="1" width="10" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2"/><rect x="3.5" y="3.5" width="5" height="5" rx="0.5" fill="currentColor" fillOpacity="0.3"/></svg>
              </button>
            </div>

            <span className="bm-toolbar__div" />

            <button
              className={`bm-toolbar__icon-btn bm-toolbar__icon-btn--cyan${projectorControlMode ? ' bm-toolbar__icon-btn--active' : ''}`}
              onClick={toggleProjectorControl}
              title={projectorControlMode ? 'Stop adjusting projector' : 'Adjust projector view'}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <rect x="1" y="3" width="14" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.3"/>
                <path d="M6 14h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
                <path d="M8 12v2" stroke="currentColor" strokeWidth="1.3"/>
              </svg>
            </button>

            <span className="bm-toolbar__div" />

            <div ref={gridPanelRef}>
              <button
                className={`bm-toolbar__icon-btn${showGridPanel ? ' bm-toolbar__icon-btn--active' : ''}`}
                onClick={() => {
                  const next = !showGridPanel;
                  if (next && gridPanelRef.current) {
                    const rect = gridPanelRef.current.getBoundingClientRect();
                    setGridPanelAnchor({ top: rect.bottom + 6, left: Math.min(rect.left, window.innerWidth - 260) });
                  }
                  setShowGridPanel(next);
                  setShowAddMenu(false);
                  setShowAoeMenu(false);
                  setShowSceneMenu(false);
                }}
                title="Grid settings"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1 5.5h14M1 10.5h14M5.5 1v14M10.5 1v14" stroke="currentColor" strokeWidth="1.2" opacity="0.9"/></svg>
              </button>
              {showGridPanel && gridPanelAnchor && gridPanelEl(gridPanelAnchor)}
            </div>

            {groupTokens.length >= 2 && (() => {
              const targets = promotableInGroup(groupTokens);
              const skipped = groupTokens.length - targets.length;
              const previewNames = npcNameSeries(initiative, promoteName.trim() || 'Enemy', Math.max(1, targets.length));
              const anyVisible = groupTokens.some((t) => !t.hidden);
              return (
                <>
                  <span className="bm-toolbar__div" />
                  <span
                    className="bm-toolbar__group-count"
                    title="Shift+click a token to add or remove it, Shift+drag a box to add more, drag any of them to move them together, Esc to clear"
                  >
                    {groupTokens.length} selected
                  </span>
                  <button
                    className={`bm-toolbar__icon-btn${groupPromoteAnchor ? ' bm-toolbar__icon-btn--active' : ''}`}
                    title={targets.length ? `Add ${targets.length} to the combat board` : 'Every selected token is a party member or already on the combat board'}
                    aria-label="Add group to combat board"
                    disabled={targets.length === 0}
                    onClick={(e) => {
                      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      if (!groupPromoteAnchor) setPromoteName(sharedLabelBase(targets));
                      setGroupPromoteAnchor((v) => (v ? null : { top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 230)) }));
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2.5 11.5L10.5 3.5M10.5 3.5V5.7M10.5 3.5H8.3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M11.5 11.5L3.5 3.5M3.5 3.5V5.7M3.5 3.5h2.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M4.2 9.8l-1.7 1.7M9.8 9.8l1.7 1.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                  </button>
                  {groupPromoteAnchor && targets.length > 0 && createPortal(
                    <div
                      className="bm-add-menu bm-promote-menu"
                      style={{ position: 'fixed', top: groupPromoteAnchor.top, left: groupPromoteAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="bm-add-menu__section">
                        <div className="bm-add-menu__heading">Add {targets.length} to Combat Board</div>
                        <input
                          className="bm-add-menu__input"
                          placeholder="Enemy name…"
                          aria-label="Group name"
                          value={promoteName}
                          autoFocus
                          maxLength={30}
                          onChange={(e) => setPromoteName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { handlePromoteTokens(targets); setGroupPromoteAnchor(null); } }}
                        />
                        <div className="bm-promote__nums">
                          <label>
                            <span>Init</span>
                            <input type="number" className="bm-add-menu__ft-input" value={promoteInit} onChange={(e) => setPromoteInit(e.target.value)} />
                          </label>
                          <label>
                            <span>HP</span>
                            <input type="number" className="bm-add-menu__ft-input" placeholder="—" value={promoteHp} onChange={(e) => setPromoteHp(e.target.value)} />
                          </label>
                        </div>
                        <div className="bm-promote__hint">
                          {previewNames.length > 1
                            ? <>join as {'“'}{previewNames[0]}{'”'}{'…'}{'“'}{previewNames[previewNames.length - 1]}{'”'}, same Init</>
                            : <>joins as {'“'}{previewNames[0]}{'”'}</>}
                          {skipped > 0 && <><br />{skipped} party or already on the board: left as they are</>}
                        </div>
                      </div>
                      <button
                        className="bm-add-menu__place-btn"
                        onClick={() => { handlePromoteTokens(targets); setGroupPromoteAnchor(null); }}
                      >
                        {targets.length > 1 ? `Add ${targets.length} to Combat` : 'Add to Combat'}
                      </button>
                    </div>,
                    document.body
                  )}
                  <button
                    className={`bm-toolbar__icon-btn${!anyVisible ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--blue' : ''}`}
                    title={anyVisible ? `Hide all ${groupTokens.length} from players` : `Reveal all ${groupTokens.length} to players`}
                    aria-label={anyVisible ? 'Hide group' : 'Reveal group'}
                    onClick={() => {
                      const patches: Record<string, { hidden: boolean }> = {};
                      for (const t of groupTokens) patches[t.id] = { hidden: anyVisible };
                      updateTokens(patches);
                    }}
                  >
                    {anyVisible ? (
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1.5 7s2.2-3.8 5.5-3.8S12.5 7 12.5 7s-2.2 3.8-5.5 3.8S1.5 7 1.5 7z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><circle cx="7" cy="7" r="1.7" stroke="currentColor" strokeWidth="1.2"/></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1.5 7s2.2-3.8 5.5-3.8S12.5 7 12.5 7s-2.2 3.8-5.5 3.8S1.5 7 1.5 7z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><circle cx="7" cy="7" r="1.7" stroke="currentColor" strokeWidth="1.2"/><path d="M2.5 11.5l9-9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
                    )}
                  </button>
                  {groupDeleteArmed ? (
                    <button
                      className="bm-toolbar__text-btn bm-toolbar__text-btn--danger"
                      onClick={() => { removeTokens(groupTokens.map((t) => t.id)); setGroupIds([]); setGroupDeleteArmed(false); }}
                      onBlur={() => setGroupDeleteArmed(false)}
                      autoFocus
                    >
                      Remove {groupTokens.length}?
                    </button>
                  ) : (
                    <button
                      className="bm-toolbar__icon-btn bm-toolbar__icon-btn--danger"
                      title={`Remove all ${groupTokens.length} from the map`}
                      aria-label="Remove group"
                      onClick={() => setGroupDeleteArmed(true)}
                    >
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3 4h8M5.5 4V3a1 1 0 011-1h1a1 1 0 011 1v1M4.5 4l.5 7.5a1 1 0 001 .5h2a1 1 0 001-.5L10 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </button>
                  )}
                  <button className="bm-toolbar__icon-btn" title="Clear selection (Esc)" aria-label="Clear selection" onClick={() => setGroupIds([])}>
                    <svg width="12" height="12" viewBox="0 0 14 14" fill="none"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
                  </button>
                </>
              );
            })()}

            {(selectedTokenId || selectedTemplateId || selectedLightSourceId) && (
              <>
                <span className="bm-toolbar__div" />
                {(() => {
                  const selToken = selectedTokenId ? tokens.find((t) => t.id === selectedTokenId) : null;
                  if (!selToken) return null;
                  const promotable = !selToken.characterId && !selToken.initiativeEntryId;
                  const batch = promotable ? promoteBatchFor(selToken) : [];
                  const batchActive = promoteAll && batch.length > 1;
                  const promoteTargets = batchActive ? batch : [selToken];
                  const previewNames = npcNameSeries(initiative, promoteName.trim() || 'Enemy', promoteTargets.length);
                  const labelBase = (selToken.label || '').replace(/\d+$/, '');
                  const linkedCh = selToken.characterId ? characters.find((c) => c.id === selToken.characterId) : undefined;
                  const inheritedDv = linkedCh?.darkvision || 0;
                  return (
                    <>
                    {promotable && (
                      <button
                        className={`bm-toolbar__icon-btn${showPromoteMenu ? ' bm-toolbar__icon-btn--active' : ''}`}
                        title="Add to combat board"
                        onClick={(e) => {
                          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setPromoteAnchor({ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 230)) });
                          setPromoteAll(true);
                          setShowPromoteMenu((v) => !v);
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2.5 11.5L10.5 3.5M10.5 3.5V5.7M10.5 3.5H8.3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M11.5 11.5L3.5 3.5M3.5 3.5V5.7M3.5 3.5h2.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M4.2 9.8l-1.7 1.7M9.8 9.8l1.7 1.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                      </button>
                    )}
                    {promotable && showPromoteMenu && promoteAnchor && createPortal(
                      <div
                        className="bm-add-menu bm-promote-menu"
                        style={{ position: 'fixed', top: promoteAnchor.top, left: promoteAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="bm-add-menu__section">
                          <div className="bm-add-menu__heading">Add to Combat Board</div>
                          <input
                            className="bm-add-menu__input"
                            placeholder="Enemy name…"
                            value={promoteName}
                            autoFocus
                            maxLength={30}
                            onChange={(e) => setPromoteName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handlePromoteTokens(promoteTargets); }}
                          />
                          <div className="bm-promote__nums">
                            <label>
                              <span>Init</span>
                              <input type="number" className="bm-add-menu__ft-input" value={promoteInit} onChange={(e) => setPromoteInit(e.target.value)} />
                            </label>
                            <label>
                              <span>HP</span>
                              <input type="number" className="bm-add-menu__ft-input" placeholder="—" value={promoteHp} onChange={(e) => setPromoteHp(e.target.value)} />
                            </label>
                          </div>
                          {batch.length > 1 && (
                            <label className="bm-promote__all" title="Create one combatant per matching token — same name (auto-numbered), Init, and HP for each">
                              <input
                                type="checkbox"
                                checked={promoteAll}
                                onChange={(e) => setPromoteAll(e.target.checked)}
                              />
                              <span>All {batch.length} {'“'}{labelBase || '?'}{'”'} tokens</span>
                            </label>
                          )}
                          {(previewNames.length > 1 || previewNames[0] !== (promoteName.trim() || 'Enemy')) && (
                            <div className="bm-promote__hint">
                              {previewNames.length > 1
                                ? <>join as {'“'}{previewNames[0]}{'”'}{'…'}{'“'}{previewNames[previewNames.length - 1]}{'”'}</>
                                : <>joins as {'“'}{previewNames[0]}{'”'}</>}
                            </div>
                          )}
                        </div>
                        <button className="bm-add-menu__place-btn" onClick={() => handlePromoteTokens(promoteTargets)}>
                          {promoteTargets.length > 1 ? `Add ${promoteTargets.length} to Combat` : 'Add to Combat'}
                        </button>
                      </div>,
                      document.body
                    )}
                    {!selToken.characterId && creatureKinds.length > 0 && (
                      <button
                        className={`bm-toolbar__icon-btn${figureAnchor ? ' bm-toolbar__icon-btn--active' : ''}${selToken.kind ? ' bm-toolbar__icon-btn--gold' : ''}`}
                        title={selToken.kind ? `3D figure: ${selToken.kind}` : 'Choose a 3D figure for players\u2019 eye view'}
                        aria-label="3D figure"
                        onClick={(e) => {
                          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setFigureAnchor((v) => (v ? null : { top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 240)) }));
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5l5 2.7v5.6L7 12.5 2 9.8V4.2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><path d="M2 4.2l5 2.7 5-2.7M7 6.9v5.6" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/></svg>
                      </button>
                    )}
                    {!selToken.characterId && figureAnchor && createPortal(
                      <div
                        className="bm-add-menu bm-figure-menu"
                        style={{ position: 'fixed', top: figureAnchor.top, left: figureAnchor.left, right: 'auto', marginTop: 0, zIndex: 1100 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="bm-add-menu__section">
                          <div className="bm-add-menu__heading">3D figure</div>
                          <select
                            className="bm-add-menu__input bm-figure-menu__kind"
                            aria-label="Figure"
                            value={selToken.kind ?? ''}
                            onChange={(e) => updateToken(selToken.id, { kind: e.target.value || undefined })}
                          >
                            <option value="">Plain pillar</option>
                            {selToken.kind && !creatureKinds.includes(selToken.kind) && (
                              <option value={selToken.kind}>{selToken.kind} (not in this model)</option>
                            )}
                            {creatureKinds.map((k) => <option key={k} value={k}>{k}</option>)}
                          </select>
                        </div>
                        <div className="bm-add-menu__section">
                          <div className="bm-add-menu__heading">Faces {Math.round(selToken.facing ?? 0)}{'\u00b0'}</div>
                          <div className="bm-figure-menu__compass">
                            {COMPASS.map(([name, deg]) => deg < 0 ? <span key="mid" /> : (
                              <button
                                key={name}
                                className={`bm-figure-menu__dir${Math.round(selToken.facing ?? 0) === deg ? ' bm-figure-menu__dir--on' : ''}`}
                                onClick={() => updateToken(selToken.id, { facing: deg })}
                              >{name}</button>
                            ))}
                          </div>
                        </div>
                        <div className="bm-add-menu__section">
                          {([
                            ['asleep', 'Asleep', 'Lies asleep and never turns'],
                            ['alert', 'Alert', 'Turns to the nearest party member it can see, even out of combat'],
                            ['pinned', 'Never turns', 'Keeps this facing, even in combat'],
                          ] as const).map(([field, text, hint]) => (
                            <label key={field} className="bm-promote__all" title={hint}>
                              <input
                                type="checkbox"
                                checked={!!selToken[field]}
                                onChange={(e) => updateToken(selToken.id, { [field]: e.target.checked || undefined })}
                              />
                              <span>{text}</span>
                            </label>
                          ))}
                          <div className="bm-promote__hint">In combat, figures turn to the nearest party member they can see.</div>
                        </div>
                      </div>,
                      document.body
                    )}
                    <button
                      className={`bm-toolbar__icon-btn${selToken.hidden ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--blue' : ''}`}
                      onClick={() => updateToken(selToken.id, { hidden: !selToken.hidden })}
                      title={selToken.hidden ? 'Hidden from players — click to reveal' : 'Hide from players'}
                    >
                      {selToken.hidden ? (
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1.5 7s2.2-3.8 5.5-3.8S12.5 7 12.5 7s-2.2 3.8-5.5 3.8S1.5 7 1.5 7z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><circle cx="7" cy="7" r="1.7" stroke="currentColor" strokeWidth="1.2"/><path d="M2.5 11.5l9-9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1.5 7s2.2-3.8 5.5-3.8S12.5 7 12.5 7s-2.2 3.8-5.5 3.8S1.5 7 1.5 7z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><circle cx="7" cy="7" r="1.7" stroke="currentColor" strokeWidth="1.2"/></svg>
                      )}
                    </button>
                    <div
                      className="bm-toolbar__dv"
                      title={
                        selToken.darkvision != null
                          ? `Darkvision override: ${selToken.darkvision} ft — clear to inherit`
                          : `Darkvision: ${inheritedDv} ft${linkedCh ? ' (from character)' : ''} — set to override`
                      }
                    >
                      <svg className="bm-toolbar__dv-icon" width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden>
                        <path d="M7 1.3a5.7 5.7 0 105.7 5.7A4.5 4.5 0 017 1.3z" fill="currentColor" opacity="0.8"/>
                      </svg>
                      <input
                        type="number"
                        className="bm-toolbar__dv-input"
                        min={0}
                        step={5}
                        placeholder={String(inheritedDv)}
                        value={selToken.darkvision ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') { updateToken(selToken.id, { darkvision: undefined }); return; }
                          const v = parseInt(raw, 10);
                          if (!isNaN(v) && v >= 0) updateToken(selToken.id, { darkvision: v });
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                      />
                    </div>
                    <div
                      className="bm-toolbar__dv bm-toolbar__elev"
                      title={(selToken.elevation ?? 0) > 0
                        ? `Height: ${selToken.elevation} ft above the floor — clear for the ground`
                        : 'Height above the floor in feet (flying, levitating, up on a ledge)'}
                    >
                      <svg className="bm-toolbar__dv-icon" width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden>
                        <path d="M7 12.5V2.5M3.2 6.2L7 2.4l3.8 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                      <input
                        type="number"
                        className="bm-toolbar__dv-input"
                        aria-label="Height above the floor (ft)"
                        min={0}
                        step={5}
                        placeholder="0"
                        value={selToken.elevation ?? ''}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          updateToken(selToken.id, { elevation: !isNaN(v) && v > 0 ? v : undefined });
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                      />
                    </div>
                    </>
                  );
                })()}
                <button
                  className="bm-toolbar__icon-btn bm-toolbar__icon-btn--danger"
                  onClick={() => {
                    if (selectedLightSourceId) { removeLightSource(selectedLightSourceId); setSelectedLightSourceId(null); }
                    else if (selectedTokenId) { removeToken(selectedTokenId); setSelectedTokenId(null); }
                    else if (selectedTemplateId) { removeTemplate(selectedTemplateId); setSelectedTemplateId(null); }
                  }}
                  title="Remove selected"
                >
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3 4h8M5.5 4V3a1 1 0 011-1h1a1 1 0 011 1v1M4.5 4l.5 7.5a1 1 0 001 .5h2a1 1 0 001-.5L10 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
              </>
            )}

            <span className="bm-toolbar__div" />

            <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--danger" onClick={() => setShowClearConfirm(true)} title="Clear map">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
            </button>
          </div>
        </div>
      )}

      {/* Clear map confirmation */}
      {showClearConfirm && (
        <div className="lr-modal-overlay" onClick={() => setShowClearConfirm(false)}>
          <div className="lr-modal" onClick={(e) => e.stopPropagation()}>
            <div className="lr-modal__header">
              <span className="lr-modal__title">Clear Battle Map</span>
            </div>
            <div className="lr-modal__body">
              <p className="ie-modal-desc">
                This will remove the map image, all tokens, templates, and fog of war. This cannot be undone.
              </p>
            </div>
            <div className="lr-modal__footer">
              <button className="lr-modal__btn lr-modal__btn--cancel" onClick={() => setShowClearConfirm(false)}>
                Cancel
              </button>
              <button className="lr-modal__btn lr-modal__btn--confirm lr-modal__btn--danger" onClick={handleClearMap}>
                Clear Map
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Load scene confirmation */}
      {loadSceneConfirmModal}

      {/* Projector control indicator */}
      {projectorControlMode && (
        <div className="bm-projector-indicator">Adjusting Projector View</div>
      )}

      {/* Player toolbar */}
      {isPlayerMode && !isProjectorMode && (
        <div className="bm-toolbar bm-toolbar--player">
          <div className="bm-toolbar__group">
            <div className="bm-toolbar__zoom">
              <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--sm" onClick={() => zoomBy(0.8)} title="Zoom out">{'\u2212'}</button>
              <span className="bm-toolbar__zoom-value">{Math.round(zoom * 100)}%</span>
              <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--sm" onClick={() => zoomBy(1.25)} title="Zoom in">+</button>
              <button className="bm-toolbar__icon-btn bm-toolbar__icon-btn--sm" onClick={fitToView} title="Fit to view">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1" y="1" width="10" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2"/><rect x="3.5" y="3.5" width="5" height="5" rx="0.5" fill="currentColor" fillOpacity="0.3"/></svg>
              </button>
            </div>
            <span className="bm-toolbar__div" />
            {scene3dInfo && (
              <button
                className="bm-toolbar__icon-btn bm-toolbar__icon-btn--gold bm-eye-btn"
                onClick={() => setEyeViewOpen(true)}
                disabled={!ownTokenOnMap}
                title={ownTokenOnMap ? 'See from my token (3D)' : 'Your character has no token on this map'}
                aria-label="See from my token"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.3"/></svg>
              </button>
            )}
            <button
              className={`bm-toolbar__icon-btn${measureMode ? ' bm-toolbar__icon-btn--active bm-toolbar__icon-btn--blue' : ''}`}
              onClick={() => { setMeasureMode(!measureMode); setMeasureStart(null); setMeasureEnd(null); }}
              title="Measure distance (5 ft/square)"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 14L14 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M10 2h4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M6 14H2v-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
        </div>
      )}

      {eyeViewOpen && scene3dInfo && createPortal(
        <Suspense fallback={<div className="eye-view"><div className="eye-view__note">Loading the 3D map…</div></div>}>
          <EyeView onClose={() => setEyeViewOpen(false)} />
        </Suspense>,
        document.body,
      )}

      {/* Map viewport */}
      <div
        ref={viewportRef}
        className={[
          'bm-viewport',
          isPanning && 'bm-viewport--panning',
          dragTokenId && 'bm-viewport--dragging',
          measureMode && 'bm-viewport--measuring',
          fogMode && 'bm-viewport--fog',
          wallDrawMode && 'bm-viewport--wall',
          lightMode && 'bm-viewport--light',
          isProjectorMode && 'bm-viewport--projector',
        ].filter(Boolean).join(' ')}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div
          className="bm-world"
          style={{ transform: `translate(${panX}px, ${panY}px) scale(${zoom})` }}
        >
          <img
            src={mapImage}
            className="bm-image"
            onLoad={handleImageLoad}
            draggable={false}
            alt=""
          />

          <canvas
            ref={gridCanvasRef}
            className="bm-grid-canvas"
            style={{ width: imgSize.w, height: imgSize.h }}
          />

          {/* Lighting overlay — between grid and fog */}
          <canvas
            ref={lightCanvasRef}
            className="bm-light-canvas"
            style={{ width: imgSize.w, height: imgSize.h }}
          />

          {/* Fog of war — DM sees at 50% opacity here, players get z-index:200 via CSS */}
          <canvas
            ref={fogCanvasRef}
            className="bm-fog-canvas"
            style={{ width: imgSize.w, height: imgSize.h }}
          />

          {/* Fog brush preview (DM only) */}
          {!isPlayerMode && fogMode && (
            <canvas
              ref={fogPreviewCanvasRef}
              className="bm-fog-preview-canvas"
              style={{ width: imgSize.w, height: imgSize.h }}
            />
          )}

          {/* Light brush preview + vector wall annotations (DM only) */}
          {!isPlayerMode && (lightMode || wallDrawMode) && (
            <canvas
              ref={lightPreviewCanvasRef}
              className="bm-light-preview-canvas"
              style={{ width: imgSize.w, height: imgSize.h }}
            />
          )}

          {/* AoE template SVG layer — between grid and tokens */}
          {templates.length > 0 && (
            <svg
              className="bm-aoe-layer"
              style={{ width: imgSize.w, height: imgSize.h }}
              viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
            >
              {templates.map((t) => {
                const isDragging = dragTemplateId === t.id;
                const isSelected = selectedTemplateId === t.id;
                const displayRotation = rotationPreview?.id === t.id
                  ? rotationPreview.angle
                  : t.rotation;
                return (
                  <TemplateShape
                    key={t.id}
                    template={t}
                    gridCellSize={gridCellSize}
                    gridOffsetX={gridOffsetX}
                    gridOffsetY={gridOffsetY}
                    isSelected={isSelected}
                    isDragging={isDragging}
                    dragCell={isDragging ? dragTemplateCell : null}
                    displayRotation={displayRotation}
                    onPointerDown={handleTemplatePointerDown}
                    onRotateHandlePointerDown={handleRotateHandlePointerDown}
                  />
                );
              })}
            </svg>
          )}

          {!isPlayerMode && (
            <canvas
              ref={measureCanvasRef}
              className="bm-measure-canvas"
              style={{ width: imgSize.w, height: imgSize.h }}
            />
          )}

          <canvas
            ref={moveCanvasRef}
            className="bm-measure-canvas"
            style={{ width: imgSize.w, height: imgSize.h }}
          />

          {/* Ghost token at prospective move destination */}
          {pendingMove && (pendingMove.destCol !== pendingMove.originCol || pendingMove.destRow !== pendingMove.originRow) && (() => {
            const ghostToken = tokens.find((t) => t.id === pendingMove.tokenId);
            if (!ghostToken) return null;
            const ghostSize = ghostToken.size * gridCellSize;
            const isDraggingGhost = dragTokenId === '__ghost__';
            const ghostX = isDraggingGhost ? dragPos.x : gridOffsetX + pendingMove.destCol * gridCellSize;
            const ghostY = isDraggingGhost ? dragPos.y : gridOffsetY + pendingMove.destRow * gridCellSize;
            const dx = pendingMove.destCol - pendingMove.originCol;
            const dy = pendingMove.destRow - pendingMove.originRow;
            const usedFt = Math.round(Math.sqrt(dx * dx + dy * dy) * 5);
            const totalFt = activePcMove?.speedFt ?? pendingMove.speedFt;
            const hasMoved = pendingMove.destCol !== pendingMove.originCol || pendingMove.destRow !== pendingMove.originRow;
            return (
              <>
                <div
                  className={[
                    'bm-token',
                    'bm-token--ghost',
                    isDraggingGhost && 'bm-token--dragging',
                  ].filter(Boolean).join(' ')}
                  style={{
                    left: ghostX, top: ghostY,
                    width: ghostSize, height: ghostSize,
                    backgroundColor: ghostToken.color,
                  }}
                  onPointerDown={!isPlayerMode ? handleGhostPointerDown : undefined}
                >
                  <span
                    className="bm-token__label"
                    style={{ fontSize: Math.min(20, Math.max(9, ghostSize * 0.22)) * (ghostToken.label.length <= 1 ? 1 : ghostToken.label.length === 2 ? 0.82 : 0.66) }}
                  >
                    {ghostToken.label}
                  </span>
                </div>
                {/* Movement HUD anchored below ghost token */}
                {!isDraggingGhost && (
                  <div
                    className="bm-move-hud"
                    style={{
                      left: ghostX + ghostSize / 2,
                      top: ghostY + ghostSize + 6,
                    }}
                  >
                    <div className={`bm-move-hud__usage ${usedFt > totalFt ? 'bm-move-hud__usage--over' : usedFt >= totalFt * 0.75 ? 'bm-move-hud__usage--warn' : ''}`}>
                      <span className="bm-move-hud__used">{usedFt}</span>
                      <span className="bm-move-hud__sep">/</span>
                      <span className="bm-move-hud__total">{totalFt} ft</span>
                    </div>
                    {!isPlayerMode && (
                      <div className="bm-move-hud__actions">
                        <button
                          className="bm-move-hud__btn bm-move-hud__btn--confirm"
                          onPointerDown={(e) => { e.stopPropagation(); handleConfirmMove(); }}
                          disabled={!hasMoved}
                          title="Confirm move"
                        >
                          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3 7l3 3L11 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        </button>
                        <button
                          className="bm-move-hud__btn bm-move-hud__btn--cancel"
                          onPointerDown={(e) => { e.stopPropagation(); handleCancelMove(); }}
                          title="Cancel move (Esc)"
                        >
                          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}

          {/* Light source icons */}
          {lightSources.map((ls) => {
            const pos = getLightPos(ls);
            const isDragging = dragLightSourceId === ls.id;
            const isSelected = selectedLightSourceId === ls.id;
            const worldX = isDragging ? dragLightPos.x : gridOffsetX + pos.col * gridCellSize;
            const worldY = isDragging ? dragLightPos.y : gridOffsetY + pos.row * gridCellSize;
            return (
              <div
                key={ls.id}
                className={[
                  'bm-light-source',
                  isSelected && 'bm-light-source--selected',
                  isDragging && 'bm-light-source--dragging',
                  lightFlicker && 'bm-light-source--flicker',
                ].filter(Boolean).join(' ')}
                style={{
                  left: worldX,
                  top: worldY,
                  width: gridCellSize,
                  height: gridCellSize,
                }}
                onPointerDown={(e) => handleLightSourcePointerDown(e, ls)}
                title={`${ls.label} (${ls.brightRadius}/${ls.dimRadius} ft)`}
              >
                <TorchIcon size={Math.max(14, gridCellSize * 0.42)} />
              </div>
            );
          })}

          {tokens.map((token) => {
            const inGroup = groupTokens.length >= 2 && groupSet.has(token.id);
            const isDragging = dragTokenId === token.id || (inGroup && !!groupDrag);
            const isSelected = selectedTokenId === token.id || inGroup;
            const basePos = tokenWorldPos(token);
            const pos = dragTokenId === token.id ? dragPos
              : inGroup && groupDrag ? { x: basePos.x + groupDrag.dx, y: basePos.y + groupDrag.dy }
              : basePos;
            const size = token.size * gridCellSize;
            // Compute font from original (unscaled) cell size, then scale to match world coords.
            // Shrink for multi-character labels (e.g. "O1", "Da") so 2–3 chars fit the circle
            // instead of clipping to an ellipsis.
            const originalSize = imgScale < 1 ? size / imgScale : size;
            const lenScale = token.label.length <= 1 ? 1 : token.label.length === 2 ? 0.82 : 0.66;
            const fontSize = Math.min(20, Math.max(9, originalSize * 0.22)) * lenScale * imgScale;

            // HP bar + condition pips: PC tokens read their Character, NPC
            // tokens read their linked initiative entry.
            const ch = token.characterId ? characters.find((c) => c.id === token.characterId) : undefined;
            const linkedEntry = !ch && token.initiativeEntryId
              ? initiative.find((e) => e.id === token.initiativeEntryId)
              : undefined;
            const hpView = ch && ch.hp.max > 0
              ? { current: ch.hp.current, max: ch.hp.max, temp: ch.hp.temp }
              : linkedEntry && (linkedEntry.maxHp ?? 0) > 0
                ? { current: linkedEntry.hp ?? 0, max: linkedEntry.maxHp!, temp: 0 }
                : null;
            const isDead = ch?.dead || (linkedEntry && (linkedEntry.maxHp ?? 0) > 0 && (linkedEntry.hp ?? 0) <= 0);
            // Enemy/NPC HP is DM-only: hide the bar on the projector and player
            // devices so a draining bar can't telegraph an enemy's remaining
            // health. Party (PC) tokens still show HP to everyone; condition
            // pips stay visible regardless.
            const hideEnemyHp = (isProjectorMode || isPlayerMode) && !ch && !!linkedEntry;
            let hpBar: React.ReactNode = null;
            if (hpView && !hideEnemyHp) {
              const hpPct = Math.max(0, Math.min(1, hpView.current / hpView.max));
              const tempPct = Math.min(1 - hpPct, hpView.temp / hpView.max);
              const barColor = hpPct <= 0.25 ? '#c0392b'
                : hpPct <= 0.5 ? '#d4a017'
                : '#4a7a3a';
              hpBar = (
                <div className="bm-token__hp">
                  <div
                    className="bm-token__hp-fill"
                    style={{ width: `${Math.round(hpPct * 100)}%`, backgroundColor: barColor }}
                  />
                  {tempPct > 0 && (
                    <div
                      className="bm-token__hp-temp"
                      style={{ width: `${Math.round(tempPct * 100)}%`, left: `${Math.round(hpPct * 100)}%` }}
                    />
                  )}
                </div>
              );
            }

            const condOwner = ch ?? linkedEntry;
            let condPips: React.ReactNode = null;
            const ownerConditions = condOwner?.conditions ?? [];
            if (ownerConditions.length > 0) {
              const MAX_PIPS = 3;
              const shown = ownerConditions.slice(0, MAX_PIPS);
              const title = ownerConditions
                .map((e) => (e.rounds !== undefined ? `${e.name} (${e.rounds} rnd)` : e.name))
                .join(', ');
              condPips = (
                <div className="bm-token__conds" title={title}>
                  {shown.map((entry) => {
                    const def = getConditionDef(entry);
                    if (!def) return null;
                    const isExh = entry.name.startsWith('Exhaustion ');
                    return (
                      <span key={entry.name} className={`bm-token__cond bm-token__cond--${def.tier}`}>
                        {isExh ? entry.name.split(' ')[1] : def.icon}
                      </span>
                    );
                  })}
                  {ownerConditions.length > MAX_PIPS && (
                    <span className="bm-token__cond bm-token__cond--more">+{ownerConditions.length - MAX_PIPS}</span>
                  )}
                </div>
              );
            }

            const litLevel = tokenLightLevels.get(token.id);

            return (
              <div
                key={token.id}
                className={[
                  'bm-token',
                  isDragging && 'bm-token--dragging',
                  isSelected && 'bm-token--selected',
                  inGroup && 'bm-token--grouped',
                  token.hidden && 'bm-token--hidden',
                  isDead && 'bm-token--dead',
                  litLevel && `bm-token--light-${litLevel}`,
                ].filter(Boolean).join(' ')}
                style={{
                  left: pos.x, top: pos.y,
                  width: size, height: size,
                  backgroundColor: token.color,
                }}
                data-token-id={token.id}
                onPointerDown={(e) => handleTokenPointerDown(e, token)}
                title={linkedEntry ? `${linkedEntry.name}${hpView && !hideEnemyHp ? ` — ${hpView.current}/${hpView.max}` : ''}` : undefined}
              >
                <span className="bm-token__label" style={{ fontSize }}>
                  {token.label}
                </span>
                {(token.elevation ?? 0) > 0 && (
                  <span className="bm-token__elev" style={{ fontSize: Math.max(7, size * 0.2) }} title={`${token.elevation} ft up`}>
                    {'\u2191'}{token.elevation}
                  </span>
                )}
                {hpBar}
                {condPips}
              </div>
            );
          })}

          {/* Shift+drag selection box */}
          {selectBox && (
            <div
              className="bm-select-box"
              style={{
                left: Math.min(selectBox.x0, selectBox.x1),
                top: Math.min(selectBox.y0, selectBox.y1),
                width: Math.abs(selectBox.x1 - selectBox.x0),
                height: Math.abs(selectBox.y1 - selectBox.y0),
                borderWidth: 1.5 / zoom,
              }}
            />
          )}

          {/* Player tap-to-inspect card */}
          {isPlayerMode && !isProjectorMode && inspectTokenId && (() => {
            const tok = tokens.find((t) => t.id === inspectTokenId);
            if (!tok) return null;
            const ch = tok.characterId ? characters.find((c) => c.id === tok.characterId) : undefined;
            const entry = !ch && tok.initiativeEntryId ? initiative.find((en) => en.id === tok.initiativeEntryId) : undefined;
            const name = ch?.name || entry?.name || tok.label;
            const hp = ch && ch.hp.max > 0
              ? { cur: ch.hp.current, max: ch.hp.max }
              : entry && (entry.maxHp ?? 0) > 0
                ? { cur: entry.hp ?? 0, max: entry.maxHp! }
                : null;
            const conds = ch?.conditions ?? entry?.conditions ?? [];
            const pos = tokenWorldPos(tok);
            const size = tok.size * gridCellSize;
            return (
              <div
                className="bm-inspect"
                style={{
                  left: pos.x + size / 2,
                  top: pos.y + size + 6,
                  transform: `translateX(-50%) scale(${1 / zoom})`,
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="bm-inspect__name">{name}</div>
                {hp && (
                  <div className="bm-inspect__hp">
                    {hp.cur} / {hp.max} <span>HP</span>
                  </div>
                )}
                {conds.length > 0 ? (
                  <div className="bm-inspect__conds">
                    {conds.map((c) => {
                      const def = getConditionDef(c);
                      return (
                        <div key={c.name} className={`bm-inspect__cond bm-inspect__cond--${def?.tier ?? 'caution'}`}>
                          <span className="bm-inspect__cond-icon">{def?.icon ?? '◆'}</span>
                          <span className="bm-inspect__cond-name">{c.name}</span>
                          {c.rounds !== undefined && (
                            <span className="bm-inspect__cond-rounds">{c.rounds} rnd</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="bm-inspect__none">No conditions</div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Combat turn banner — projector mode only */}
        {isProjectorMode && turnBanner && (
          <div className="bm-turn-banner">
            <span className="bm-turn-banner__round">⚔ Round {turnBanner.round}</span>
            <span className="bm-turn-banner__div" />
            <span className="bm-turn-banner__now">{turnBanner.nowName}</span>
            {turnBanner.nextName && (
              <span className="bm-turn-banner__next">next {'·'} {turnBanner.nextName}</span>
            )}
          </div>
        )}

        {/* Compass rose — projector mode only */}
        {isProjectorMode && (
          <div className="bm-compass">
            <svg viewBox="0 0 80 80">
              {/* N arrow (red) */}
              <polygon points="40,14 44,38 36,38" fill="#c0392b" />
              {/* S arrow */}
              <polygon points="40,66 36,42 44,42" fill="#bbb" />
              {/* E arrow */}
              <polygon points="66,40 42,36 42,44" fill="#bbb" />
              {/* W arrow */}
              <polygon points="14,40 38,44 38,36" fill="#bbb" />
              {/* Center dot */}
              <circle cx="40" cy="40" r="3" fill="#d4a017" />
              {/* Labels */}
              <text x="40" y="10" textAnchor="middle" dominantBaseline="middle" fill="#c0392b" fontSize="10" fontWeight="bold" fontFamily="Cinzel, serif">N</text>
              <text x="40" y="74" textAnchor="middle" dominantBaseline="middle" fill="#ccc" fontSize="9" fontFamily="Cinzel, serif">S</text>
              <text x="74" y="40" textAnchor="middle" dominantBaseline="middle" fill="#ccc" fontSize="9" fontFamily="Cinzel, serif">E</text>
              <text x="6" y="40" textAnchor="middle" dominantBaseline="middle" fill="#ccc" fontSize="9" fontFamily="Cinzel, serif">W</text>
            </svg>
          </div>
        )}
      </div>
    </main>
  );
}
