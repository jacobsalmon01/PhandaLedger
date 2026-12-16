/**
 * Every DM action by name: the command palette lists these, the shortcut
 * overlay lists the ones with keys, and the global key handler runs them.
 */
import { combatUi } from '../store/useCombatUi';
import { getAppState } from '../store/useStore';
import { getBattleMapState, updateBattleMapTokens } from '../store/useBattleMapStore';
import { getMapUi, mapCommands, setMapUi } from '../store/useMapUi';
import { MODES, openMapMenu, pickMode } from './mapActions';
import { setDmTheme } from './prefs';
import { shell } from './shellState';
import { nextTurn } from './turns';
import { SR_MAX } from './tools/restRules';

function selectedCharacter() {
  const { characters, selectedId } = getAppState();
  return characters.find((c) => c.id === selectedId);
}

export interface DmCommand {
  id: string;
  label: string;
  group: string;
  keys?: string;
  run: () => void;
  /** Hidden from the palette when false. */
  when?: () => boolean;
}

function toggleHidden() {
  const ui = getMapUi();
  const tokens = getBattleMapState().tokens;
  const ids = ui.groupIds.length >= 2 ? ui.groupIds : ui.selectedTokenId ? [ui.selectedTokenId] : [];
  if (!ids.length) return;
  const sel = tokens.filter((t) => ids.includes(t.id));
  const hide = sel.some((t) => !t.hidden);
  const patch: Record<string, { hidden: boolean | undefined }> = {};
  for (const id of ids) patch[id] = { hidden: hide || undefined };
  updateBattleMapTokens(patch);
}


export function baseCommands(ctx: { addCharacter: () => void }): DmCommand[] {
  return [
    { id: 'next', label: 'Next turn', group: 'Combat', keys: 'N / Space / →', run: () => nextTurn(1) },
    { id: 'prev', label: 'Previous turn', group: 'Combat', keys: '←', run: () => nextTurn(-1) },
    { id: 'end', label: 'End combat (keep the roster)', group: 'Combat', run: () => combatUi.endCombat() },
    ...MODES.map((m) => ({ id: `mode-${m.id}`, label: `${m.label} mode`, group: 'Map', keys: m.key, run: () => pickMode(m.id, false) })),
    { id: 'add-token', label: 'Add token…', group: 'Map', keys: 'T', run: () => openMapMenu('add', document.querySelector('[data-dm="add-token"]')) },
    { id: 'add-aoe', label: 'Spell area…', group: 'Map', keys: 'A', run: () => openMapMenu('aoe', document.querySelector('[data-dm="add-aoe"]')) },
    { id: 'hide', label: 'Hide / reveal selected', group: 'Map', keys: 'H', run: toggleHidden },
    { id: 'damage', label: 'Damage / heal selected', group: 'Map', keys: 'D', run: () => shell.focusDamage() },
    { id: 'delete', label: 'Remove selected token, area or light', group: 'Map', keys: 'Delete', run: () => mapCommands.deleteSelected() },
    { id: 'clear-sel', label: 'Clear selection / leave mode', group: 'Map', keys: 'Esc', run: () => setMapUi({ selectedTokenId: null, groupIds: [], selectedTemplateId: null, selectedLightSourceId: null }) },
    { id: 'group', label: 'Select a group: Shift+click, Shift+drag', group: 'Map', keys: 'Shift', run: () => pickMode('select', false) },
    { id: 'zoom-in', label: 'Zoom in', group: 'View', keys: 'Wheel', run: () => mapCommands.zoomBy(1.25) },
    { id: 'zoom-out', label: 'Zoom out', group: 'View', run: () => mapCommands.zoomBy(0.8) },
    { id: 'fit', label: 'Fit map to view', group: 'View', run: () => mapCommands.fitToView() },
    { id: 'projector', label: 'Adjust projector view', group: 'View', run: () => mapCommands.toggleProjectorControl() },
    { id: 'battle', label: 'Limit moves to speed (battle mode)', group: 'Map', run: () => setMapUi({ battleMode: !getMapUi().battleMode }) },
    { id: 'reveal-all', label: 'Reveal all fog', group: 'Map', run: () => mapCommands.revealAllFog() },
    { id: 'cover-all', label: 'Cover all with fog', group: 'Map', run: () => mapCommands.coverAllFog() },
    { id: 'upload', label: 'Upload map image…', group: 'Map', run: () => mapCommands.uploadMap() },
    { id: 'grid', label: 'Grid settings…', group: 'Map', run: () => openMapMenu('grid', document.querySelector('[data-dm="map-menu"]')) },
    { id: 'scenes', label: 'Scenes: load, save, import, export…', group: 'Map', run: () => document.querySelector<HTMLButtonElement>('[data-dm="scene"]')?.click() },
    { id: 'clear-map', label: 'Clear map…', group: 'Map', run: () => setMapUi({ showClearConfirm: true }) },
    { id: 'sheet', label: 'Back to map / open sheet', group: 'Party', keys: 'Esc', run: () => shell.toggleSheet() },
    { id: 'new', label: 'New adventurer', group: 'Party', run: () => { ctx.addCharacter(); shell.openSheet(); } },
    { id: 'party-data', label: 'Import / export party…', group: 'Party', run: () => shell.open('party-data') },
    { id: 'share', label: 'Share via link…', group: 'Party', run: () => shell.open('share') },
    { id: 'short-rest', label: 'Short rest…', group: 'Party', run: () => shell.open('rest-short'), when: () => (selectedCharacter()?.shortRestsUsed ?? SR_MAX) < SR_MAX },
    { id: 'long-rest', label: 'Long rest…', group: 'Party', run: () => shell.open('rest-long'), when: () => !!selectedCharacter() },
    { id: 'print', label: 'Print sheets…', group: 'Party', run: () => shell.open('print'), when: () => getAppState().characters.length > 0 },
    { id: 'compendium', label: 'Spell compendium…', group: 'Party', run: () => shell.open('compendium') },
    { id: 'clean', label: 'Look: Clean', group: 'Settings', run: () => setDmTheme('clean') },
    { id: 'classic', label: 'Look: Classic', group: 'Settings', run: () => setDmTheme('classic') },
    { id: 'shortcuts', label: 'Keyboard shortcuts', group: 'Settings', keys: '?', run: () => shell.open('shortcuts') },
    { id: 'palette', label: 'Command palette', group: 'Settings', keys: 'Ctrl+K', run: () => shell.open('palette') },
  ];
}

/** Single-key shortcuts (no modifiers), checked by the shell's key handler. */
export function keyCommand(e: KeyboardEvent): (() => void) | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const modeKey = MODES.find((m) => m.key.toLowerCase() === k);
  if (modeKey) return () => pickMode(modeKey.id, false);
  switch (k) {
    case 'n': case 'ArrowRight': return () => nextTurn(1);
    case ' ': return () => nextTurn(1);
    case 'ArrowLeft': return () => nextTurn(-1);
    case 't': return () => openMapMenu('add', document.querySelector('[data-dm="add-token"]'));
    case 'a': return () => openMapMenu('aoe', document.querySelector('[data-dm="add-aoe"]'));
    case 'h': return toggleHidden;
    case 'd': return () => shell.focusDamage();
    case '?': return () => shell.open('shortcuts');
  }
  return null;
}

