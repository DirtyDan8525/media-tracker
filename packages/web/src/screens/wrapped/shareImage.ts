// The Wrapped share card (Dan, 2026-12-16): a 1080×1350 PNG drawn on a canvas in the current theme's colours. Text only:
// covers come from other sites and would block reading the canvas back.
import { formatRating } from '@media-tracker/shared';
import { listLabel } from '../../lists/registry';
import { MONTHS, type Wrapped } from './wrapped';

const W = 1080;
const H = 1350;

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

export async function wrappedPng(w: Wrapped, name: string, appName: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const bg = cssVar('--bg', '#0f1115');
  const card = cssVar('--card', '#1b1e25');
  const hi = cssVar('--highlight', '#ff7a1a');
  const bright = cssVar('--bright-text', '#ffffff');
  const muted = cssVar('--muted-text', '#9aa0aa');
  const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const f = (weight: number, size: number) => `${weight} ${size}px ${font}`;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, 900);
  glow.addColorStop(0, hi);
  glow.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;

  let y = 120;
  ctx.fillStyle = hi;
  ctx.font = f(800, 34);
  ctx.fillText(`${appName.toUpperCase()} · WRAPPED`, 80, y);
  y += 110;
  ctx.fillStyle = bright;
  ctx.font = f(800, 96);
  ctx.fillText(String(w.year), 80, y);
  y += 60;
  ctx.fillStyle = muted;
  ctx.font = f(500, 38);
  ctx.fillText(fit(ctx, name, W - 160), 80, y);

  // Big numbers
  y += 70;
  const stats: [string, string][] = [
    [String(w.finished), 'finished'],
    [w.average === null ? '–' : formatRating(w.average), 'average rating'],
    [w.busiestMonth ? MONTHS[w.busiestMonth.month]!.slice(0, 3) : '–', 'busiest month'],
  ];
  const colW = (W - 160 - 40) / 3;
  stats.forEach(([big, small], i) => {
    const x = 80 + i * (colW + 20);
    ctx.fillStyle = card;
    ctx.beginPath();
    ctx.roundRect(x, y, colW, 190, 28);
    ctx.fill();
    ctx.fillStyle = bright;
    ctx.font = f(800, 72);
    ctx.fillText(fit(ctx, big, colW - 48), x + 28, y + 100);
    ctx.fillStyle = muted;
    ctx.font = f(600, 28);
    ctx.fillText(small, x + 28, y + 150);
  });
  y += 260;

  // Top 5
  ctx.fillStyle = hi;
  ctx.font = f(800, 30);
  ctx.fillText('TOP RATED', 80, y);
  y += 24;
  w.top.forEach((e, i) => {
    y += 72;
    ctx.fillStyle = bright;
    ctx.font = f(800, 44);
    ctx.fillText(`${i + 1}`, 80, y);
    ctx.font = f(700, 40);
    ctx.fillText(fit(ctx, e.title, W - 160 - 70 - 140), 150, y);
    ctx.fillStyle = hi;
    ctx.font = f(800, 40);
    const r = formatRating(e.rating!);
    ctx.fillText(r, W - 80 - ctx.measureText(r).width, y);
  });
  if (w.top.length === 0) {
    y += 70;
    ctx.fillStyle = muted;
    ctx.font = f(500, 34);
    ctx.fillText('Nothing rated yet', 80, y);
  }

  // Lists and genres
  y = Math.max(y + 90, 1110);
  ctx.fillStyle = muted;
  ctx.font = f(600, 30);
  const lists = w.byList.slice(0, 4).map((l) => `${l.count} ${listLabel(l.category)}`).join(' · ');
  if (lists) ctx.fillText(fit(ctx, lists, W - 160), 80, y);
  const genres = w.genres.slice(0, 3).map((g) => g.name).join(' · ');
  if (genres) {
    y += 50;
    ctx.fillText(fit(ctx, `Top genres: ${genres}`, W - 160), 80, y);
  }
  ctx.fillStyle = hi;
  ctx.fillRect(80, H - 80, 120, 8);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

/** Share sheet with the image when the device can, else a download. */
export async function shareWrapped(w: Wrapped, name: string, appName: string): Promise<'shared' | 'downloaded' | 'failed'> {
  const blob = await wrappedPng(w, name, appName);
  if (!blob) return 'failed';
  const file = new File([blob], `wrapped-${w.year}.png`, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `My ${w.year} Wrapped` });
      return 'shared';
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
