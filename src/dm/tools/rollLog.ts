/** The dice panel's recent rolls (this session), shared with the panel header. */
import { useSyncExternalStore } from 'react';
import type { Natural } from './dice';

export interface RollEntry { id: number; label: string; value: number; detail: string; nat: Natural }

let log: RollEntry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

export function pushRoll(e: Omit<RollEntry, 'id'>) {
  log = [{ ...e, id: nextId++ }, ...log].slice(0, 8);
  listeners.forEach((l) => l());
}

export function clearRolls() {
  log = [];
  listeners.forEach((l) => l());
}

export function useRollLog(): RollEntry[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => log, () => log);
}
