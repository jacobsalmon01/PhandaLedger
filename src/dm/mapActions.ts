/** Map tool modes and menu openers shared by the toolbar, shortcuts and command palette. */
import { BrickWall, CloudFog, Lightbulb, MousePointer2, Ruler } from 'lucide-react';
import { currentMode, getMapUi, mapCommands, setMapUi, type MapMode } from '../store/useMapUi';

export const MODES: { id: MapMode; label: string; key: string; icon: typeof Ruler; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: MousePointer2, hint: 'Click a token to inspect it. Shift+click or Shift+drag to select a group; drag to move them together.' },
  { id: 'measure', label: 'Measure', key: 'M', icon: Ruler, hint: 'Drag from a square to measure. 5 ft per square.' },
  { id: 'fog', label: 'Fog', key: 'F', icon: CloudFog, hint: 'Drag to reveal. Hold Shift to cover again.' },
  { id: 'walls', label: 'Walls', key: 'W', icon: BrickWall, hint: 'Draw walls that block light and sight. Enter or double-click finishes a line; Shift+click a wall to erase it.' },
  { id: 'light', label: 'Light', key: 'L', icon: Lightbulb, hint: 'Drag to paint the chosen light; Shift+drag removes wall mask. The Lights menu places a torch or lantern.' },
];

/**
 * Open one of the map's menus (closing the others). Each menu is a popover
 * anchored to its own toolbar button, so the element argument is only kept for
 * callers that still pass it.
 */
export function openMapMenu(menu: 'add' | 'aoe' | 'grid' | 'light', _el?: Element | null) {
  const s = { showAddMenu: false, showAoeMenu: false, showGridPanel: false, showSceneMenu: false };
  if (menu === 'add') setMapUi({ ...s, showAddMenu: true });
  if (menu === 'aoe') setMapUi({ ...s, showAoeMenu: true });
  if (menu === 'grid') setMapUi({ ...s, showGridPanel: true });
  if (menu === 'light') setMapUi({ showLightPanel: true });
}

/** Switch tool mode the way the map's own buttons did (pressing the active one returns to Select). */
export function pickMode(mode: MapMode, toggle = true) {
  const s = getMapUi();
  const cur = currentMode(s);
  const next = toggle && cur === mode && mode !== 'select' ? 'select' : mode;
  mapCommands.setMode(next);
}

/** Keep the scene panel open while its load confirmation is up (the dialog sits outside the panel). */
export function holdWhileConfirming(e: Event) {
  if (getMapUi().confirmLoadScene) e.preventDefault();
}
