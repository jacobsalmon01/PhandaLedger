/**
 * State of the new DM screen's own chrome: which overlay or dialog is open.
 * Separate from the map UI store (selection, tools) and from AppState
 * (nothing here is saved or broadcast).
 */
import { useSyncExternalStore } from 'react';

export type DmDialog = null | 'shortcuts' | 'palette' | 'compendium' | 'print' | 'party-data' | 'share' | 'rest-short' | 'rest-long';
export type SheetTab = 'stats' | 'combat' | 'spells' | 'character' | 'inventory';

interface ShellState {
  sheetOpen: boolean;
  dialog: DmDialog;
  /** Bumped to ask the inspector to focus its HP amount field (key D). */
  damageFocus: number;
  sheetTab: SheetTab;
}

const TAB_KEY = 'phandaLedger_dmSheetTab';
function storedTab(): SheetTab {
  try {
    const v = sessionStorage.getItem(TAB_KEY);
    if (v === 'stats' || v === 'combat' || v === 'spells' || v === 'character' || v === 'inventory') return v;
  } catch { /* no session storage */ }
  return 'stats';
}

let state: ShellState = { sheetOpen: false, dialog: null, damageFocus: 0, sheetTab: storedTab() };
const listeners = new Set<() => void>();

function set(patch: Partial<ShellState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const shell = {
  openSheet: () => set({ sheetOpen: true }),
  closeSheet: () => set({ sheetOpen: false }),
  toggleSheet: () => set({ sheetOpen: !state.sheetOpen }),
  open: (dialog: DmDialog) => set({ dialog }),
  close: () => set({ dialog: null }),
  focusDamage: () => set({ damageFocus: state.damageFocus + 1 }),
  setSheetTab: (sheetTab: SheetTab) => {
    try { sessionStorage.setItem(TAB_KEY, sheetTab); } catch { /* ignore */ }
    set({ sheetTab });
  },
  get: () => state,
};

export function useShell(): ShellState {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => state,
    () => state,
  );
}
