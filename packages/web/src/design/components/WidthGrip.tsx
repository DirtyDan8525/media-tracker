import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { WidthStore } from '../widthStore';

/**
 * The handle on a docked panel's inner edge (beside the content): drag, or arrow keys, to make it wider or narrower; double-click
 * resets. Panels dock opposite the nav, so on the right their inner edge is the left one and dragging left widens them.
 */
export function WidthGrip({ store, width, label }: { store: WidthStore; width: number; label: string }) {
  const drag = useRef<{ x: number; w: number; sign: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const signOf = (el: Element) => (el.closest('.frame--nav-right') ? 1 : -1);
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, w: width, sign: signOf(e.currentTarget) };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) store.set(d.w + d.sign * (e.clientX - d.x));
  };
  const onUp = () => { drag.current = null; setDragging(false); };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const sign = signOf(e.currentTarget);
    const step = e.key === 'ArrowRight' ? store.nudge * sign : e.key === 'ArrowLeft' ? -store.nudge * sign : 0;
    if (step !== 0) store.set(width + step);
    else if (e.key === 'Home') store.set(store.min);
    else if (e.key === 'End') store.set(store.max);
    else return;
    e.preventDefault();
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      title="Drag to resize. Arrow keys resize by 16 px. Double-click to reset."
      aria-valuenow={width} aria-valuemin={store.min} aria-valuemax={store.max}
      className={`width-grip${dragging ? ' is-dragging' : ''}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onKeyDown={onKey} onDoubleClick={() => store.set(null)} />
  );
}
