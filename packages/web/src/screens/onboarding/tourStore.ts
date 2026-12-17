// The first-run tour's state (Dan, 2026-12-17): which step is showing, or none. A tiny store so More / Help can restart it.
import { useSyncExternalStore } from 'react';

export const TOUR_STEPS = 5;
let step: number | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export const useTourStep = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => step, () => step);
export const startTour = () => { step = 0; emit(); };
export const setTourStep = (n: number) => { step = n; emit(); };
export const endTour = () => { step = null; emit(); };
