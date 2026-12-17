// Cover-colour accents (Dan, 2026-12-17): a title page picks up its cover's main colour for the glow behind it and the
// section ticks. Read through the app's own cover proxy (same origin, so the pixels can be read), kept per cover on this device.
import { useEffect, useState } from 'react';

const STORE = 'mt-cover-accents-v1';
const MAX_KEPT = 300;
let memo: Record<string, string> | null = null;
const load = (): Record<string, string> => {
  if (memo) return memo;
  try { memo = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, string>; } catch { memo = {}; }
  return memo!;
};
const keep = (url: string, color: string) => {
  const m = load();
  m[url] = color;
  const keys = Object.keys(m);
  if (keys.length > MAX_KEPT) for (const k of keys.slice(0, keys.length - MAX_KEPT)) delete m[k];
  try { localStorage.setItem(STORE, JSON.stringify(m)); } catch { /* full: fine */ }
};

/** The most colourful common colour of an image, as an HSL string with its lightness held mid-range (readable as a glow). */
export function accentFrom(data: Uint8ClampedArray): string | null {
  // Hue buckets (24 x 15°), weighted by saturation, ignoring near-greys and near-black / near-white pixels.
  const weight = new Array<number>(24).fill(0);
  const sat = new Array<number>(24).fill(0);
  const count = new Array<number>(24).fill(0);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]! / 255, g = data[i + 1]! / 255, b = data[i + 2]! / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (d < 0.12 || l < 0.12 || l > 0.92) continue;
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const k = Math.min(23, Math.floor(h / 15));
    weight[k]! += s;
    sat[k]! += s;
    count[k]! += 1;
  }
  let best = -1;
  for (let k = 0; k < 24; k++) if (weight[k]! > 0 && (best < 0 || weight[k]! > weight[best]!)) best = k;
  if (best < 0) return null;
  const s = Math.round(Math.min(85, Math.max(45, (sat[best]! / count[best]!) * 100)));
  return `hsl(${best * 15 + 7} ${s}% 58%)`;
}

export function useCoverAccent(cover: string | null | undefined): string | null {
  const [color, setColor] = useState<string | null>(() => (cover ? load()[cover] ?? null : null));
  useEffect(() => {
    if (!cover || !/^https:\/\//.test(cover)) { setColor(null); return; }
    const known = load()[cover];
    if (known) { setColor(known); return; }
    let live = true;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 24; c.height = 36;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const found = accentFrom(ctx.getImageData(0, 0, c.width, c.height).data);
        if (found) { keep(cover, found); if (live) setColor(found); }
      } catch { /* unreadable: the theme colour stays */ }
    };
    img.src = `/api/cover?url=${encodeURIComponent(cover)}`;
    return () => { live = false; };
  }, [cover]);
  return color;
}
