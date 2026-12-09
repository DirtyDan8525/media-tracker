import { useSyncExternalStore } from 'react';

/** A panel width the person can drag, kept on this device (cover viewer, Activity details panel; Dan, 2026-12-08). */
export interface WidthStore {
  key: string; min: number; max: number; def: number; nudge: number;
  clamp: (w: number) => number;
  set: (w: number | null) => void;
  reload: () => void;
  use: () => number;
}

export function createWidthStore(key: string, min: number, max: number, def: number, nudge = 16): WidthStore {
  const clamp = (w: number) => Math.min(max, Math.max(min, Math.round(w)));
  const listeners = new Set<() => void>();
  let current: number | null | undefined;
  const read = (): number | null => {
    try {
      const n = Number(JSON.parse(localStorage.getItem(key) ?? 'null'));
      return Number.isFinite(n) && n > 0 ? clamp(n) : null;
    } catch {
      return null;
    }
  };
  const get = (): number | null => (current === undefined ? (current = read()) : current);
  const set = (w: number | null) => {
    current = w === null ? null : clamp(w);
    try {
      if (current === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(current));
    } catch {
      // keep it in memory
    }
    listeners.forEach((l) => l());
  };
  const reload = () => { current = undefined; listeners.forEach((l) => l()); };
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const use = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, get, () => null) ?? def;
  return { key, min, max, def, nudge, clamp, set, reload, use };
}
