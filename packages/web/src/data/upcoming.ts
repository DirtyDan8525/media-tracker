// Coming next for the calendar (Dan, 2026-12-17): from everything you've watched (all but Dropped), the sequels and
// new seasons that are on the way. Anime from AniList on this device (kept 12 h in this browser: a big list takes a few
// requests), TV new episodes (TVmaze) and movie sequels (TMDB collections) from the Worker, 20 titles a request.
import type { Entry, LookupInfo } from '@media-tracker/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../api/client';
import { upcomingSequelsOnDevice } from '../lookup/device';
import type { anilist } from '@media-tracker/shared';

const HOURS_12 = 12 * 60 * 60 * 1000;
const CHUNK = 20;
const counts = (e: Entry) => e.status !== 'Dropped';

export interface ServerUpcoming { fromId: string; info: LookupInfo | null; date: string; at: number | null; label: string }
export interface ComingNext {
  anime: { item: anilist.UpcomingSequel; from: Entry }[];
  tv: { item: ServerUpcoming; from: Entry }[];
  movies: { item: ServerUpcoming; from: Entry }[];
  loading: boolean;
}

const STORE = 'mt-coming-next-anime';

async function animeSequels(ids: string[]): Promise<anilist.UpcomingSequel[]> {
  const key = ids.join(',');
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      const v = JSON.parse(raw) as { at: number; key: string; items: anilist.UpcomingSequel[] };
      if (v.key === key && Date.now() - v.at < HOURS_12 && Array.isArray(v.items)) return v.items;
    }
  } catch { /* storage off or bad: ask again */ }
  const items = await upcomingSequelsOnDevice(ids);
  if (items === null) throw new Error('AniList unreachable');
  try { localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), key, items })); } catch { /* full: fine */ }
  return items;
}

const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));

export function useComingNext(anime: Entry[], tv: Entry[], movies: Entry[], enabled: boolean): ComingNext {
  const animeFrom = useMemo(() => anime.filter((e) => counts(e) && e.source === 'anilist' && e.sourceId), [anime]);
  const tvFrom = useMemo(() => tv.filter((e) => counts(e) && e.source === 'tvmaze' && e.sourceId && /^\d+$/.test(e.sourceId)), [tv]);
  const movieFrom = useMemo(() => movies.filter((e) => counts(e) && e.source === 'tmdb' && e.sourceId && /^\d+$/.test(e.sourceId)), [movies]);
  const animeIds = useMemo(() => [...new Set(animeFrom.map((e) => e.sourceId!))].sort(), [animeFrom]);
  const tvIds = useMemo(() => [...new Set(tvFrom.map((e) => e.sourceId!))].sort(), [tvFrom]);
  const movieIds = useMemo(() => [...new Set(movieFrom.map((e) => e.sourceId!))].sort(), [movieFrom]);

  const a = useQuery({
    queryKey: ['coming-next', 'anime', animeIds.join(',')],
    queryFn: () => animeSequels(animeIds),
    enabled: enabled && animeIds.length > 0,
    staleTime: HOURS_12, gcTime: HOURS_12, retry: 1,
  });
  const server = useQueries({
    queries: [
      ...chunks(tvIds).map((ids) => ({ category: 'tv' as const, ids })),
      ...chunks(movieIds).map((ids) => ({ category: 'movies' as const, ids })),
    ].map(({ category, ids }) => ({
      queryKey: ['coming-next', category, ids.join(',')],
      queryFn: async () => ({ category, items: (await api.get<{ items: ServerUpcoming[] }>(`/api/discover/upcoming?category=${category}&ids=${ids.join(',')}`)).items ?? [] }),
      enabled,
      staleTime: HOURS_12, gcTime: HOURS_12, retry: 1,
    })),
  });

  return useMemo(() => {
    const byAni = new Map(animeFrom.map((e) => [e.sourceId!, e]));
    const ownedAni = new Set(anime.map((e) => e.sourceId).filter(Boolean));
    const seen = new Set<string>();
    const animeOut = (a.data ?? [])
      .filter((s) => !ownedAni.has(s.info.sourceId ?? '') && byAni.has(s.fromId))
      .filter((s) => (seen.has(s.info.sourceId!) ? false : (seen.add(s.info.sourceId!), true)))
      .map((s) => ({ item: s, from: byAni.get(s.fromId)! }));
    const byTv = new Map(tvFrom.map((e) => [e.sourceId!, e]));
    const byMovie = new Map(movieFrom.map((e) => [e.sourceId!, e]));
    const ownedMovies = new Set(movies.map((e) => e.sourceId).filter(Boolean));
    const tvOut: ComingNext['tv'] = [];
    const movieOut: ComingNext['movies'] = [];
    const seenMovies = new Set<string>();
    for (const q of server) {
      for (const it of q.data?.items ?? []) {
        if (q.data!.category === 'tv') {
          const from = byTv.get(it.fromId);
          if (from) tvOut.push({ item: it, from });
        } else {
          const from = byMovie.get(it.fromId);
          const sid = it.info?.sourceId ?? '';
          if (from && sid && !ownedMovies.has(sid) && !seenMovies.has(sid)) {
            seenMovies.add(sid);
            movieOut.push({ item: it, from });
          }
        }
      }
    }
    return { anime: animeOut, tv: tvOut, movies: movieOut, loading: a.isFetching || server.some((q) => q.isPending && q.fetchStatus !== 'idle') };
    // server is a new array each render: its answers' update times say when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.data, a.isFetching, animeFrom, anime, tvFrom, movieFrom, movies, server.map((q) => `${q.dataUpdatedAt}:${q.fetchStatus}`).join(',')]);
}
