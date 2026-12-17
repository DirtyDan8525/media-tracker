// Calendar tidy-up (Dan, 2026-12-17): items you hide or snooze, kept on this device (the calendar itself is worked out here).
import { useSyncExternalStore } from 'react';

const KEY = 'mt-calendar-prefs-v1';
export interface CalendarPrefs { hidden: string[]; snoozed: Record<string, number> }
const EMPTY: CalendarPrefs = { hidden: [], snoozed: {} };
let cache: CalendarPrefs | null = null;
const listeners = new Set<() => void>();

function read(): CalendarPrefs {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<CalendarPrefs> | null;
    cache = { hidden: Array.isArray(raw?.hidden) ? raw!.hidden : [], snoozed: raw?.snoozed && typeof raw.snoozed === 'object' ? raw.snoozed : {} };
  } catch { cache = EMPTY; }
  return cache;
}
function write(next: CalendarPrefs) {
  // Snoozes that have run out are dropped as we go.
  const now = Date.now();
  const snoozed = Object.fromEntries(Object.entries(next.snoozed).filter(([, until]) => until > now));
  cache = { hidden: [...new Set(next.hidden)].slice(-500), snoozed };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* full: fine */ }
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function useCalendarPrefs(): CalendarPrefs { return useSyncExternalStore(subscribe, read, read); }

/** Whether an item is out of sight right now. */
export function isTucked(prefs: CalendarPrefs, key: string, now = Date.now()): boolean {
  return prefs.hidden.includes(key) || (prefs.snoozed[key] ?? 0) > now;
}
export const hideItem = (key: string) => write({ ...read(), hidden: [...read().hidden, key] });
export const unhideItem = (key: string) => { const p = read(); write({ hidden: p.hidden.filter((k) => k !== key), snoozed: Object.fromEntries(Object.entries(p.snoozed).filter(([k]) => k !== key)) }); };
export const snoozeItem = (key: string, days: number, now = Date.now()) => write({ ...read(), snoozed: { ...read().snoozed, [key]: now + days * 86_400_000 } });
export const showEverything = () => write(EMPTY);
/** For tests. */
export function resetCalendarPrefs() { cache = null; try { localStorage.removeItem(KEY); } catch { /* fine */ } }
