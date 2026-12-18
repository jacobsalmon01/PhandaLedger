/**
 * Per-browser preferences for the DM screen: which look (Clean or Classic).
 * Kept in localStorage under its own key, apart from the party data.
 * (The old phandaLedger_dmLayout key from the legacy-layout days is ignored.)
 */
import { useSyncExternalStore } from 'react';

export type DmTheme = 'clean' | 'classic';

const THEME_KEY = 'phandaLedger_dmTheme';

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

let prefs = {
  theme: read<DmTheme>(THEME_KEY, ['clean', 'classic'], 'clean'),
};
const listeners = new Set<() => void>();

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* private mode: session only */ }
}

export function setDmTheme(theme: DmTheme) {
  prefs = { ...prefs, theme };
  save(THEME_KEY, theme);
  listeners.forEach((l) => l());
}

export function useDmPrefs() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => prefs,
    () => prefs,
  );
}

/** True while focus is in a field the DM is typing into (shortcuts stay quiet). */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  // Checkboxes and buttons take no typing, so shortcuts keep working after a click on one
  if (tag === 'INPUT') return !['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes((el as HTMLInputElement).type);
  return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}
