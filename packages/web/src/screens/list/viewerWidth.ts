import { useSyncExternalStore } from 'react';

/** The PC cover viewer's width: dragged by its inner edge within this range, saved on this device (Dan, 2026-12-08). */
export const VIEWER_MIN_W = 320;
export const VIEWER_MAX_W = 520;
export const VIEWER_DEFAULT_W = 340;
export const VIEWER_NUDGE_PX = 16;
export const VIEWER_WIDTH_KEY = 'mt-cover-viewer-w';

export const clampViewerWidth = (w: number): number => Math.min(VIEWER_MAX_W, Math.max(VIEWER_MIN_W, Math.round(w)));

function read(): number | null {
  try {
    const n = Number(JSON.parse(localStorage.getItem(VIEWER_WIDTH_KEY) ?? 'null'));
    return Number.isFinite(n) && n > 0 ? clampViewerWidth(n) : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let current: number | null | undefined;
const get = (): number | null => (current === undefined ? (current = read()) : current);

/** Saves (or, with null, forgets) the width. */
export function setViewerWidth(w: number | null): void {
  current = w === null ? null : clampViewerWidth(w);
  try {
    if (current === null) localStorage.removeItem(VIEWER_WIDTH_KEY);
    else localStorage.setItem(VIEWER_WIDTH_KEY, JSON.stringify(current));
  } catch {
    // keep it in memory
  }
  listeners.forEach((l) => l());
}

/** Re-reads storage (tests). */
export function reloadViewerWidth(): void {
  current = undefined;
  listeners.forEach((l) => l());
}

export function useViewerWidth(): number {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, get, () => null) ?? VIEWER_DEFAULT_W;
}
