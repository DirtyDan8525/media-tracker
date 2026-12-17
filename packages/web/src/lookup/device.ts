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

let lastError: string | null = null;
/** What AniList last said when it refused a Coming next request (shown on the calendar), or null. */
export const lastAniListError = (): string | null => lastError;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Between Coming next requests: ~24 a minute, under AniList's 30 when it's busy (the app's other AniList calls share it). */
const GAP_MS = 2500;
/** AniList said "too many requests": wait this long, then try that batch once more. */
const LIMITED_WAIT_MS = 30_000;
const limited = (e: unknown) => /rate limited|429/i.test(msg(e));

/** One AniList call, waiting out a rate limit once. */
async function patiently<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!limited(e)) throw e;
    await wait(LIMITED_WAIT_MS);
    return run();
  }
}
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^anilist:\s*/, '') : String(e));

/**
 * Coming next: anime sequels from AniList, 25 titles a request, about 2 s apart (AniList allows 30 requests a minute when
 * busy). A batch AniList refuses is tried again in fives, in case it was too big. `complete` false when it stopped early:
 * what it found so far still counts.
 */
export async function upcomingSequelsOnDevice(ids: string[]): Promise<{ items: anilist.UpcomingSequel[]; complete: boolean } | null> {
  const out: anilist.UpcomingSequel[] = [];
  const step = anilist.SEQUEL_BATCH;
  lastError = null;
  for (let i = 0; i < ids.length; i += step) {
    await wait(i > 0 ? GAP_MS : 0);
    const batch = ids.slice(i, i + step);
    try {
      out.push(...await patiently(() => anilist.upcomingSequels(batch, deps())));
      continue;
    } catch (e) {
      lastError = msg(e);
    }
    let ok = false;
    for (let j = 0; j < batch.length; j += 5) {
      await wait(GAP_MS);
      try {
        out.push(...await patiently(() => anilist.upcomingSequels(batch.slice(j, j + 5), deps())));
        ok = true;
      } catch (e) {
        lastError = msg(e);
      }
    }
    if (!ok) return i === 0 ? null : { items: out, complete: false };
  }
  return { items: out, complete: true };
}

/** AniList ids by exact name, 10 a request about 2 s apart; null for a batch AniList didn't answer (try again later). */
export async function findAniListIdsOnDevice(titles: string[]): Promise<(string | null | undefined)[]> {
  const out: (string | null | undefined)[] = [];
  const step = anilist.FIND_BATCH;
  for (let i = 0; i < titles.length; i += step) {
    if (i > 0) await wait(GAP_MS);
    const batch = titles.slice(i, i + step);
    try {
      out.push(...await patiently(() => anilist.findIds(batch, deps())));
    } catch (e) {
      lastError = msg(e);
      // undefined: not asked (AniList busy); the rest are left for next time.
      out.push(...batch.map(() => undefined), ...titles.slice(i + step).map(() => undefined));
      break;
    }
  }
  return out;
}
