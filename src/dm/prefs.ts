/**
 * Per-browser preferences for the DM screen: which layout (new or legacy)
 * and which look (Clean or Classic). Kept in localStorage under their own
 * keys, apart from the party data.
 */
import { useSyncExternalStore } from 'react';

export type DmLayout = 'new' | 'legacy';
export type DmTheme = 'clean' | 'classic';

const LAYOUT_KEY = 'phandaLedger_dmLayout';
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
  layout: read<DmLayout>(LAYOUT_KEY, ['new', 'legacy'], 'new'),
  theme: read<DmTheme>(THEME_KEY, ['clean', 'classic'], 'clean'),
};
const listeners = new Set<() => void>();

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* private mode: session only */ }
}

export function setDmLayout(layout: DmLayout) {
  prefs = { ...prefs, layout };
  save(LAYOUT_KEY, layout);
  listeners.forEach((l) => l());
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
