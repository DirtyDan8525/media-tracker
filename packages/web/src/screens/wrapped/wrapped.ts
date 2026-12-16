// Wrapped / Year in review (Dan, 2026-12-16): the numbers, worked out from the titles alone (no server call).
import { normTitle, type Category, type Entry, type FriendEntry } from '@media-tracker/shared';

type Row = Pick<Entry, 'id' | 'category' | 'title' | 'creator' | 'coverUrl' | 'genres' | 'rating' | 'status' | 'source' | 'sourceId' | 'createdAt'> & { finishedAt?: string | null };

export interface Wrapped {
  year: number;
  finished: number;
  added: number;
  byList: { category: Category; count: number }[];
  top: Row[];
  genres: { name: string; count: number }[];
  busiestMonth: { month: number; count: number } | null;
  average: number | null;
  first: Row | null;
  last: Row | null;
  /** Finished rows, for comparing with a friend. */
  rows: Row[];
}

/**
 * When a title was finished: its finished date; without one, a title marked Completed counts in the year it was added
 * (most imports and older titles have no finished date). '' when it isn't finished.
 */
export function finishedOn(e: Row): string {
  if (e.finishedAt && /^\d{4}-\d{2}-\d{2}/.test(e.finishedAt)) return e.finishedAt.slice(0, 10);
  if (e.status === 'Completed') return e.createdAt.slice(0, 10);
  return '';
}

/** Years that have anything finished or added, newest first, always including this year. */
export function wrappedYears(rows: Row[], now = new Date()): number[] {
  const ys = new Set<number>([now.getFullYear()]);
  for (const e of rows) {
    const f = finishedOn(e);
    if (f) ys.add(Number(f.slice(0, 4)));
    ys.add(Number(e.createdAt.slice(0, 4)));
  }
  return [...ys].filter((y) => y > 1990).sort((a, b) => b - a);
}

export function computeWrapped(all: Row[], year: number): Wrapped {
  const y = String(year);
  const rows = all.filter((e) => finishedOn(e).startsWith(y));
  const added = all.filter((e) => e.createdAt.startsWith(y)).length;
  const lists = new Map<Category, number>();
  const genres = new Map<string, number>();
  const months = new Array<number>(12).fill(0);
  for (const e of rows) {
    lists.set(e.category, (lists.get(e.category) ?? 0) + 1);
    for (const g of e.genres.split(',').map((x) => x.trim()).filter(Boolean)) genres.set(g, (genres.get(g) ?? 0) + 1);
    months[Number(finishedOn(e).slice(5, 7)) - 1]! += 1;
  }
  const rated = rows.filter((e) => e.rating !== null);
  const peak = Math.max(...months);
  const dated = rows.filter((e) => e.finishedAt && e.finishedAt.startsWith(y)).sort((a, b) => a.finishedAt!.localeCompare(b.finishedAt!));
  return {
    year,
    finished: rows.length,
    added,
    byList: [...lists].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    top: [...rated].sort((a, b) => b.rating! - a.rating! || a.title.localeCompare(b.title)).slice(0, 5),
    genres: [...genres].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 5),
    busiestMonth: peak > 0 ? { month: months.indexOf(peak), count: peak } : null,
    average: rated.length ? Math.round((rated.reduce((n, e) => n + e.rating!, 0) / rated.length) * 100) / 100 : null,
    first: dated[0] ?? null,
    last: dated.length > 1 ? dated[dated.length - 1]! : null,
    rows,
  };
}

const keyOf = (e: Row) => (e.source && e.sourceId ? `${e.category}|${e.source}:${e.sourceId}` : `${e.category}|${normTitle(e.title)}`);

/** Titles you both finished this year, and the ones you both rated 8 or more (best first by your two ratings together). */
export function sharedWith(mine: Wrapped, theirs: Wrapped): { both: number; favorites: { mine: Row; theirs: Row }[] } {
  const map = new Map(theirs.rows.map((e) => [keyOf(e), e]));
  const byTitle = new Map(theirs.rows.map((e) => [`${e.category}|${normTitle(e.title)}`, e]));
  const pairs: { mine: Row; theirs: Row }[] = [];
  for (const e of mine.rows) {
    const t = map.get(keyOf(e)) ?? byTitle.get(`${e.category}|${normTitle(e.title)}`);
    if (t) pairs.push({ mine: e, theirs: t });
  }
  const favorites = pairs.filter((p) => (p.mine.rating ?? 0) >= 8 && (p.theirs.rating ?? 0) >= 8)
    .sort((a, b) => (b.mine.rating! + b.theirs.rating!) - (a.mine.rating! + a.theirs.rating!)).slice(0, 5);
  return { both: pairs.length, favorites };
}

export const asRow = (e: Entry | FriendEntry): Row => e as Row;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
