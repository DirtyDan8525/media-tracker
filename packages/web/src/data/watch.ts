// Where to watch and More like this (Dan, 2026-12-16). Movies and TV from TMDB via the Worker (JustWatch data);
// anime from AniList on this device (its own streaming links and recommendations). Cached a day per title.
import type { Category, LookupInfo, SourceId } from '@media-tracker/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { animeExtrasOnDevice } from '../lookup/device';
import { cleanResults } from './discover';

export interface TitleMedia { category: Category; title: string; releaseDate: string; source: SourceId | null; sourceId: string | null }
export interface Provider { name: string; logo: string }
export interface WatchInfo { link: string; stream: Provider[]; free: Provider[]; rent: Provider[]; buy: Provider[] }
export interface StreamLink { site: string; url: string; icon: string; color: string }

const DAY = 24 * 60 * 60 * 1000;
const yearOf = (d: string) => (/^\d{4}/.test(d) ? d.slice(0, 4) : '');
const isTmdbList = (c: Category) => c === 'movies' || c === 'tv';
const isAniList = (t: TitleMedia) => t.category === 'anime' && t.source === 'anilist' && !!t.sourceId;

function qs(t: TitleMedia): string {
  return new URLSearchParams({ category: t.category, source: t.source ?? '', sourceId: t.sourceId ?? '', title: t.title, year: yearOf(t.releaseDate) }).toString();
}

function useAnimeExtras(t: TitleMedia) {
  return useQuery({
    queryKey: ['discover', 'anime-extras', t.sourceId],
    queryFn: () => animeExtrasOnDevice(t.sourceId!),
    enabled: isAniList(t),
    staleTime: DAY, gcTime: DAY, retry: false,
  });
}

/** TMDB's US providers for movies and TV; AniList's streaming links for anime. */
export function useWhereToWatch(t: TitleMedia): { tmdb: WatchInfo | null; anime: StreamLink[] } {
  const tmdb = useQuery({
    queryKey: ['discover', 'watch', qs(t)],
    queryFn: async () => (await api.get<{ watch: WatchInfo | null }>(`/api/discover/watch?${qs(t)}`)).watch,
    enabled: isTmdbList(t.category) && t.title.trim() !== '',
    staleTime: DAY, gcTime: DAY, retry: false,
  });
  const anime = useAnimeExtras(t);
  return { tmdb: tmdb.data ?? null, anime: anime.data?.streaming ?? [] };
}

/** Recommendations: TMDB for movies and TV, AniList for anime. */
export function useMoreLikeThis(t: TitleMedia): { results: LookupInfo[]; loading: boolean } {
  const tmdb = useQuery({
    queryKey: ['discover', 'similar', qs(t)],
    queryFn: async () => cleanResults((await api.get<{ results: LookupInfo[] }>(`/api/discover/similar?${qs(t)}`)).results ?? []),
    enabled: isTmdbList(t.category) && t.title.trim() !== '',
    staleTime: DAY, gcTime: DAY, retry: false,
  });
  const anime = useAnimeExtras(t);
  if (t.category === 'anime') return { results: cleanResults(anime.data?.similar ?? []), loading: isAniList(t) && anime.isPending };
  return { results: tmdb.data ?? [], loading: isTmdbList(t.category) && tmdb.isPending };
}
