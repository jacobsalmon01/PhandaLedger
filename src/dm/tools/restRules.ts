/** Rest rules and time helpers (moved from the old RestsSection). */
import { useSyncExternalStore } from 'react';
import type { Character } from '../../types/character';

/** Short rests between long rests. */
export const SR_MAX = 2;
export const LONG_REST_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** "22:30" → "10:30 PM": the label saved as lastLongRestAt. */
export function formatRestLabel(timeValue: string): string {
  const [h, m] = timeValue.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return timeValue;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

/** "22:30" → that time today, or yesterday when it is still in the future. */
export function timestampFromTime(timeValue: string): number {
  const [h, m] = timeValue.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  if (d.getTime() > Date.now()) d.setDate(d.getDate() - 1);
  return d.getTime();
}

export function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Whole hours until a long rest that starts at `at` is 24 h after the last one (0 when it is). */
export function hoursUntilLongRest(ch: Pick<Character, 'lastLongRestTimestamp'> | null | undefined, at: number): number {
  const last = ch?.lastLongRestTimestamp ?? null;
  if (!last) return 0;
  const since = at - last;
  return since < LONG_REST_COOLDOWN_MS ? Math.ceil((LONG_REST_COOLDOWN_MS - since) / 3600000) : 0;
}

/** Adventurers a party short rest applies to. */
export const canShortRest = (c: Character) => !c.dead && c.shortRestsUsed < SR_MAX;

/** One-line state for the Rests panel header: "1/2 short rests". */
export function restSummary(ch: Character | null | undefined): string {
  if (!ch) return '';
  return `${SR_MAX - ch.shortRestsUsed}/${SR_MAX} short rests`;
}

// A clock that ticks once a minute, for "ready in N h" (Date.now() is not allowed during render)
let now = Date.now();
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;
function subscribeClock(l: () => void) {
  clockListeners.add(l);
  if (!clockTimer) clockTimer = setInterval(() => { now = Date.now(); clockListeners.forEach((f) => f()); }, 60_000);
  return () => {
    clockListeners.delete(l);
    if (!clockListeners.size && clockTimer) { clearInterval(clockTimer); clockTimer = null; }
  };
}
export function useMinuteClock(): number {
  return useSyncExternalStore(subscribeClock, () => now, () => now);
}
