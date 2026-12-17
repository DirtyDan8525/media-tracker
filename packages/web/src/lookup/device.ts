import { anilist, type Details, type FetchDeps, type LookupInfo } from '@media-tracker/shared';
import { isSpotifyLink, type LookupQuery } from './query';

// AniList blocks Cloudflare's IPs, so the Worker cannot reach it; this device can. The logic is
// the Worker's own (@media-tracker/shared), run here with the browser's fetch. The service worker
// caches nothing at runtime, so these cross-origin calls always reach the network.

// Called as a plain function: a detached window.fetch throws "Illegal invocation".
const deps = (): FetchDeps => ({ fetch: (input, init) => fetch(input, init) });

/** AniList's best match for an anime lookup, or null when it is not an anime term, finds nothing or fails (the server then tries). */
export async function searchOnDevice(q: LookupQuery): Promise<LookupInfo | null> {
  if (q.category !== 'anime' || isSpotifyLink(q.term)) return null;
  try {
    return await anilist.search({ term: q.term }, deps());
  } catch {
    return null;
  }
}

/** AniList details from this device. Resolves to `failed` when AniList could not answer (so the caller leaves the entry as it is). */
export async function detailsOnDevice(sourceId: string): Promise<{ details: Details | null; failed?: boolean }> {
  try {
    return { details: await anilist.details(sourceId, deps()) };
  } catch {
    return { details: null, failed: true };
  }
}

/** Discover (Dan, 2026-12-16): anime matches straight from AniList; null when AniList can't be reached (the caller asks the server, which uses Kitsu). */
export async function browseAnimeOnDevice(term: string): Promise<LookupInfo[] | null> {
  try {
    return await anilist.browse(term, deps());
  } catch {
    return null;
  }
}

/** Discover: AniList's trending anime; null when AniList can't be reached. */
export async function trendingAnimeOnDevice(): Promise<LookupInfo[] | null> {
  try {
    return await anilist.trending(deps());
  } catch {
    return null;
  }
}

/** Discover: AniList's streaming links and recommendations for an anime; null when AniList can't be reached. */
export async function animeExtrasOnDevice(sourceId: string): Promise<anilist.AnimeExtras | null> {
  try {
    return await anilist.extras(sourceId, deps());
  } catch {
    return null;
  }
}

/** Next episodes from AniList on this device; null when AniList can't be reached. */
export async function nextEpisodesOnDevice(ids: string[]): Promise<anilist.NextEpisode[] | null> {
  try {
    return await anilist.nextEpisodes(ids, deps());
  } catch {
    return null;
  }
}

/**
 * Coming next: anime sequels from AniList, 25 titles a request, about 2 s apart (AniList allows 30 requests a minute when
 * busy). `complete` false when it stopped early (AniList busy or down): what it found so far still counts.
 */
export async function upcomingSequelsOnDevice(ids: string[]): Promise<{ items: anilist.UpcomingSequel[]; complete: boolean } | null> {
  const out: anilist.UpcomingSequel[] = [];
  const step = anilist.SEQUEL_BATCH;
  for (let i = 0; i < ids.length; i += step) {
    if (i > 0) await new Promise((r) => setTimeout(r, 2100));
    try {
      out.push(...await anilist.upcomingSequels(ids.slice(i, i + step), deps()));
    } catch {
      return i === 0 ? null : { items: out, complete: false };
    }
  }
  return { items: out, complete: true };
}

/** AniList ids by exact name, 10 a request about 2 s apart; null for a batch AniList didn't answer (try again later). */
export async function findAniListIdsOnDevice(titles: string[]): Promise<(string | null | undefined)[]> {
  const out: (string | null | undefined)[] = [];
  const step = anilist.FIND_BATCH;
  for (let i = 0; i < titles.length; i += step) {
    if (i > 0) await new Promise((r) => setTimeout(r, 2100));
    const batch = titles.slice(i, i + step);
    try {
      out.push(...await anilist.findIds(batch, deps()));
    } catch {
      // undefined: not asked (AniList busy); the rest are left for next time.
      out.push(...batch.map(() => undefined), ...titles.slice(i + step).map(() => undefined));
      break;
    }
  }
  return out;
}
