/** Map tool modes and menu openers shared by the toolbar, shortcuts and command palette. */
import { BrickWall, CloudFog, Lightbulb, MousePointer2, Ruler } from 'lucide-react';
import { currentMode, getMapUi, mapCommands, setMapUi, type MapMode } from '../store/useMapUi';

export const MODES: { id: MapMode; label: string; key: string; icon: typeof Ruler; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: MousePointer2, hint: 'Click a token to inspect it. Shift+click or Shift+drag to select a group; drag to move them together.' },
  { id: 'measure', label: 'Measure', key: 'M', icon: Ruler, hint: 'Drag from a square to measure. 5 ft per square.' },
  { id: 'fog', label: 'Fog', key: 'F', icon: CloudFog, hint: 'Drag to reveal. Hold Shift to cover again.' },
  { id: 'walls', label: 'Walls', key: 'W', icon: BrickWall, hint: 'Draw walls that block light and sight. Enter or double-click finishes a line; Shift+click a wall to erase it.' },
  { id: 'light', label: 'Light', key: 'L', icon: Lightbulb, hint: 'Paint bright, dim or dark areas, or place a torch or lantern.' },
];

/** Open one of the map's popover menus under an element (closes the others). */
export function openMapMenu(menu: 'add' | 'aoe' | 'grid' | 'light', el: Element | null) {
  const r = el?.getBoundingClientRect();
  const anchor = r ? { top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 300)) } : { top: 120, left: 300 };
  const s = { showAddMenu: false, showAoeMenu: false, showGridPanel: false, showSceneMenu: false };
  if (menu === 'add') setMapUi({ ...s, showAddMenu: true, tokenMenuAnchor: anchor });
  if (menu === 'aoe') setMapUi({ ...s, showAoeMenu: true, aoeMenuAnchor: anchor });
  if (menu === 'grid') setMapUi({ ...s, showGridPanel: true, gridPanelAnchor: anchor });
  if (menu === 'light') setMapUi({ showLightPanel: true, lightPanelAnchor: anchor });
}

/** Switch tool mode the way the map's own buttons did (pressing the active one returns to Select). */
export function pickMode(mode: MapMode, toggle = true) {
  const s = getMapUi();
  const cur = currentMode(s);
  const next = toggle && cur === mode && mode !== 'select' ? 'select' : mode;
  mapCommands.setMode(next);
  if (next === 'light') openMapMenu('light', document.querySelector('[data-dm-mode="light"]'));
}


