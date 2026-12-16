// Search → Discover (Dan, 2026-12-16): titles from the databases, to read about without adding them.
// Anime comes from AniList on this device (the Worker is blocked there), with the server's Kitsu as the fallback;
// everything else from GET /api/discover/search. Results are cached for an hour per list and search.
import type { BuiltinCategory, LookupInfo } from '@media-tracker/shared';
import { useQueries } from '@tanstack/react-query';
import { api } from '../api/client';
import { browseAnimeOnDevice, trendingAnimeOnDevice } from '../lookup/device';

export type DiscoverFilter = 'all' | 'anime' | 'movies' | 'tv' | 'games' | 'books' | 'manga' | 'music';

export const DISCOVER_FILTERS: readonly { value: DiscoverFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'anime', label: 'Anime' },
  { value: 'movies', label: 'Movies' },
  { value: 'tv', label: 'TV' },
  { value: 'games', label: 'Games' },
  { value: 'books', label: 'Books' },
  { value: 'manga', label: 'Manga' },
  { value: 'music', label: 'Music' },
];

/** The lists each filter searches. All skips manga and songs (their chips have them) to keep it to six calls. */
export const FILTER_LISTS: Record<DiscoverFilter, readonly BuiltinCategory[]> = {
  all: ['anime', 'movies', 'tv', 'games', 'books', 'albums'],
  anime: ['anime'],
  movies: ['movies'],
  tv: ['tv'],
  games: ['games'],
  books: ['books'],
  manga: ['manga'],
  music: ['albums', 'songs'],
};

/** Results per list under All; a single list shows all of them (up to 10). */
export const ALL_LIMIT = 4;
const STALE = 60 * 60 * 1000;
export const MIN_TERM = 2;

export interface DiscoverGroup {
  category: BuiltinCategory;
  results: LookupInfo[];
  loading: boolean;
  failed: boolean;
}

/** Drops results without an id (the preview needs one) and repeats of the same source id. */
export function cleanResults(list: LookupInfo[]): LookupInfo[] {
  const seen = new Set<string>();
  return list.filter((r) => {
    if (!r.sourceId || !r.title) return false;
    const key = `${r.source}:${r.sourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fetchList(category: BuiltinCategory, term: string): Promise<LookupInfo[]> {
  if (category === 'anime') {
    const onDevice = await browseAnimeOnDevice(term);
    if (onDevice) return cleanResults(onDevice);
  }
  const res = await api.get<{ results: LookupInfo[] }>(`/api/discover/search?category=${category}&q=${encodeURIComponent(term)}`);
  return cleanResults(res.results ?? []);
}

/** Discover's groups for a search (already debounced by the caller); none under 2 characters. */
export function useDiscover(term: string, filter: DiscoverFilter): DiscoverGroup[] {
  const q = term.trim().replace(/\s+/g, ' ');
  const on = q.length >= MIN_TERM;
  const lists = FILTER_LISTS[filter];
  const results = useQueries({
    queries: lists.map((category) => ({
      queryKey: ['discover', category, q.toLowerCase()],
      queryFn: () => fetchList(category, q),
      enabled: on,
      staleTime: STALE,
      gcTime: STALE,
      retry: 1,
    })),
  });
  if (!on) return [];
  return lists.map((category, i) => {
    const r = results[i]!;
    return { category, results: r.data ?? [], loading: r.isPending, failed: r.isError };
  });
}

export interface TrendingRow { category: BuiltinCategory; title: string; results: LookupInfo[]; loading: boolean }

/** The trending rows, in this order (Dan, 2026-12-16): AniList, TMDB, Steam top sellers, Deezer charts, Open Library, Kitsu. */
export const TRENDING_ROWS: readonly { category: BuiltinCategory; title: string }[] = [
  { category: 'anime', title: 'Trending anime' },
  { category: 'movies', title: 'Trending movies' },
  { category: 'tv', title: 'Trending TV' },
  { category: 'games', title: 'Top selling games' },
  { category: 'albums', title: 'Top albums' },
  { category: 'songs', title: 'Top songs' },
  { category: 'books', title: 'Trending books' },
  { category: 'manga', title: 'Trending manga' },
];

async function fetchTrending(category: BuiltinCategory): Promise<LookupInfo[]> {
  if (category === 'anime') {
    const onDevice = await trendingAnimeOnDevice();
    if (onDevice && onDevice.length) return cleanResults(onDevice);
  }
  return cleanResults((await api.get<{ results: LookupInfo[] }>(`/api/discover/trending?category=${category}`)).results ?? []);
}

/** Search before you type: one row per list you have turned on. */
export function useTrending(lists: readonly string[]): TrendingRow[] {
  const rows = TRENDING_ROWS.filter((r) => lists.includes(r.category));
  const results = useQueries({
    queries: rows.map((r) => ({
      queryKey: ['discover', 'trending', r.category],
      queryFn: () => fetchTrending(r.category),
      staleTime: STALE, gcTime: STALE, retry: 1,
    })),
  });
  return rows.map((r, i) => ({ ...r, results: results[i]!.data ?? [], loading: results[i]!.isPending }));
}

/** A trending TMDB show (`tv:<id>`) as its TVmaze show; null when TVmaze doesn't know it. */
export async function resolveTv(sourceId: string): Promise<LookupInfo | null> {
  const id = /^tv:(\d{1,9})$/.exec(sourceId)?.[1];
  if (!id) return null;
  return (await api.get<{ info: LookupInfo | null }>(`/api/discover/tv?tmdb=${id}`)).info;
}

// ---- handing a result to the preview page -----------------------------------------

const STORE_KEY = 'mt-discover-pick';

/** The preview's address for a result. */
export const discoverPath = (category: BuiltinCategory, info: Pick<LookupInfo, 'source' | 'sourceId'>): string =>
  `/discover/${category}/${info.source}/${encodeURIComponent(info.sourceId ?? '')}`;

/** Remembered for a reload of the preview (router state is lost on a hard refresh in some browsers). */
export function rememberPick(category: BuiltinCategory, info: LookupInfo): void {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ category, info }));
  } catch {
    // private mode or full: the router state still carries it
  }
}

export function recallPick(category: string, source: string, sourceId: string): LookupInfo | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { category?: string; info?: LookupInfo };
    const i = v.info;
    return v.category === category && i && i.source === source && i.sourceId === sourceId && typeof i.title === 'string' ? i : null;
  } catch {
    return null;
  }
}
