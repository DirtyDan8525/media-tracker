// Coming next for the calendar (Dan, 2026-12-17): from everything you've watched (all but Dropped), the sequels and
// new seasons on the way. Anime from AniList on this device: titles matched elsewhere (Kitsu) or not at all are found on
// AniList by exact name first (remembered on this device). TV shows and movies from the Worker (TMDB, found by id or by
// name), 10 titles a request. Results are kept 12 h.
import type { Entry, LookupInfo } from '@media-tracker/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../api/client';
import { findAniListIdsOnDevice, lastAniListError, upcomingSequelsOnDevice } from '../lookup/device';
import type { anilist } from '@media-tracker/shared';

const HOURS_12 = 12 * 60 * 60 * 1000;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const CHUNK = 10;
const counts = (e: Entry) => e.status !== 'Dropped';
const yearOf = (d: string) => (/^\d{4}/.test(d) ? d.slice(0, 4) : '');

export interface ServerUpcoming { fromId: string; info: LookupInfo | null; date: string; at: number | null; label: string }
export interface ComingNext {
  anime: { item: anilist.UpcomingSequel; from: Entry }[];
  tv: { item: ServerUpcoming; from: Entry }[];
  movies: { item: ServerUpcoming; from: Entry }[];
  loading: boolean;
  /** How many titles were checked per list (anime: found on AniList, of `animeTotal`), and which sources couldn't be reached. */
  checked: { anime: number; tv: number; movies: number };
  animeTotal: number;
  failed: ('anime' | 'tv' | 'movies')[];
  /** AniList's own words when it refused (for the calendar's note). */
  aniListError: string | null;
  /** How the last anime check went: requests made, refused, finished or stopped early, AniList's last error. */
  animeRun: { requests: number; refused: number; complete: boolean; error: string | null; found: number } | null;
}

// v3 (2026-12-17): anime found by name too.
const STORE = 'mt-coming-next-anime-v7';
// v2: names matched a little more loosely, so last time's misses are asked again.
const IDS_V = 'mt-anilist-ids-v2';
const IDS = IDS_V;

type IdMemo = Record<string, { id: string; at: number }>;
function readJson<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
function writeJson(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* full or off: asked again next time */ }
}

/** entry id -> AniList id, for anime on your list: its own AniList id, else found by name (misses retried after a week). */
async function aniListIds(entries: Entry[]): Promise<{ map: Map<string, string>; unasked: number }> {
  const memo = readJson<IdMemo>(IDS) ?? {};
  const map = new Map<string, string>();
  const ask: Entry[] = [];
  for (const e of entries) {
    if (e.source === 'anilist' && e.sourceId) map.set(e.id, e.sourceId);
    else {
      const m = memo[e.id];
      if (m && (m.id || Date.now() - m.at < WEEK)) { if (m.id) map.set(e.id, m.id); } else ask.push(e);
    }
  }
  let unasked = 0;
  if (ask.length) {
    const found = await findAniListIdsOnDevice(ask.map((e) => e.title));
    ask.forEach((e, i) => {
      const id = found[i];
      if (id === undefined) { unasked += 1; return; }
      memo[e.id] = { id: id ?? '', at: Date.now() };
      if (id) map.set(e.id, id);
    });
    writeJson(IDS, memo);
  }
  return { map, unasked };
}

type AnimeRun = { requests: number; refused: number; complete: boolean; error: string | null; found: number };
async function animeSequels(entries: Entry[]): Promise<{ items: anilist.UpcomingSequel[]; ids: [string, string][]; run?: AnimeRun }> {
  const key = entries.map((e) => e.id).sort().join(',');
  const cached = readJson<{ at: number; key: string; items: anilist.UpcomingSequel[]; ids: [string, string][]; run?: AnimeRun }>(STORE);
  if (cached && cached.key === key && Date.now() - cached.at < HOURS_12 && Array.isArray(cached.items)) return cached;
  const { map: ids, unasked } = await aniListIds(entries);
  const aniIds = [...new Set(ids.values())].sort();
  // A pause between the name lookups and the sequel requests (same AniList limit).
  if (entries.some((e) => !(e.source === 'anilist' && e.sourceId))) await new Promise((res) => setTimeout(res, 3000));
  const r = aniIds.length ? await upcomingSequelsOnDevice(aniIds) : { items: [], complete: true, requests: 0, refused: 0 };
  if (r === null) throw new Error(lastAniListError() ?? 'AniList unreachable');
  // Names AniList didn't get to count as unfinished too: the next run (in 20 minutes) looks them up.
  const run: AnimeRun = { requests: r.requests, refused: r.refused, complete: r.complete && unasked === 0, error: lastAniListError(), found: r.items.length };
  const value = { key, items: r.items, ids: [...ids], run };
  // A run that stopped early is kept 20 minutes only, so the rest is checked soon.
  writeJson(STORE, { ...value, at: run.complete ? Date.now() : Date.now() - HOURS_12 + 20 * 60 * 1000 });
  return value;
}

const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

export function useComingNext(anime: Entry[], tv: Entry[], movies: Entry[], enabled: boolean): ComingNext {
  const animeFrom = useMemo(() => anime.filter(counts), [anime]);
  const tvFrom = useMemo(() => tv.filter(counts), [tv]);
  const movieFrom = useMemo(() => movies.filter(counts), [movies]);
  const animeKey = useMemo(() => animeFrom.map((e) => e.id).sort().join(','), [animeFrom]);

  const a = useQuery({
    queryKey: ['coming-next', 'anime', animeKey],
    queryFn: () => animeSequels(animeFrom),
    enabled: enabled && animeFrom.length > 0,
    staleTime: HOURS_12, gcTime: HOURS_12, retry: 1,
  });
  const server = useQueries({
    queries: [
      ...chunks(tvFrom).map((list) => ({ category: 'tv' as const, list })),
      ...chunks(movieFrom).map((list) => ({ category: 'movies' as const, list })),
    ].map(({ category, list }) => ({
      queryKey: ['coming-next', category, list.map((e) => e.id).join(',')],
      queryFn: async () => {
        const items = list.map((e) => ({ key: e.id, source: e.source ?? '', sourceId: e.sourceId ?? '', title: e.title, year: yearOf(e.releaseDate) }));
        return { category, items: (await api.post<{ items: ServerUpcoming[] }>('/api/discover/upcoming', { category, items })).items ?? [] };
      },
      enabled,
      staleTime: HOURS_12, gcTime: HOURS_12, retry: 1,
    })),
  });

  return useMemo(() => {
    // Sequels come back by AniList id: back to the title on your list they follow, and skip ones you already have.
    const byAni = new Map<string, Entry>();
    const ownedAni = new Set<string>();
    const byEntry = new Map(animeFrom.map((e) => [e.id, e]));
    for (const [entryId, aniId] of a.data?.ids ?? []) {
      ownedAni.add(aniId);
      const e = byEntry.get(entryId);
      if (e && !byAni.has(aniId)) byAni.set(aniId, e);
    }
    for (const e of anime) if (e.source === 'anilist' && e.sourceId) ownedAni.add(e.sourceId);
    const seen = new Set<string>();
    const animeOut = (a.data?.items ?? [])
      .filter((s) => !ownedAni.has(s.info.sourceId ?? '') && byAni.has(s.fromId))
      .filter((s) => (seen.has(s.info.sourceId!) ? false : (seen.add(s.info.sourceId!), true)))
      .map((s) => ({ item: s, from: byAni.get(s.fromId)! }));
    const byId = new Map([...tvFrom, ...movieFrom].map((e) => [e.id, e]));
    const ownedMovies = new Set(movies.map((e) => e.sourceId).filter(Boolean));
    const tvOut: ComingNext['tv'] = [];
    const movieOut: ComingNext['movies'] = [];
    const seenMovies = new Set<string>();
    for (const q of server) {
      for (const it of q.data?.items ?? []) {
        const from = byId.get(it.fromId);
        if (!from) continue;
        if (q.data!.category === 'tv') tvOut.push({ item: it, from });
        else {
          const sid = it.info?.sourceId ?? '';
          if (sid && !ownedMovies.has(sid) && !seenMovies.has(sid)) {
            seenMovies.add(sid);
            movieOut.push({ item: it, from });
          }
        }
      }
    }
    const failed: ComingNext['failed'] = [];
    if (a.isError) failed.push('anime');
    if (server.some((q) => q.isError && q.data === undefined)) failed.push('tv');
    return {
      anime: animeOut, tv: tvOut, movies: movieOut,
      loading: a.isFetching || server.some((q) => q.isPending && q.fetchStatus !== 'idle'),
      checked: { anime: a.data ? new Set(a.data.ids.map(([, id]) => id)).size : 0, tv: tvFrom.length, movies: movieFrom.length },
      animeTotal: animeFrom.length,
      failed,
      aniListError: a.isError ? (a.error instanceof Error ? a.error.message : null) : null,
      animeRun: a.data?.run ?? null,
    };
    // server is a new array each render: its answers' update times say when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.data, a.isFetching, a.isError, a.error, animeFrom, anime, tvFrom, movieFrom, movies, server.map((q) => `${q.dataUpdatedAt}:${q.fetchStatus}`).join(',')]);
}
