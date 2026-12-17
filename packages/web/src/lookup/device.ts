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
/** Between Coming next requests: ~20 a minute, under AniList's 30 when it's busy (the app's other AniList calls share it). */
const GAP_MS = 3000;
/** AniList said "too many requests": wait this long, then try that batch once more. */
const LIMITED_WAIT_MS = 60_000;
// "HTTP 0" too (Dan, 2026-12-17): AniList's "too many requests" answer has no CORS headers, so the browser only sees a
// failed request.
const limited = (e: unknown) => /rate limited|429|HTTP 0|no answer/i.test(msg(e));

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

/** How far along a sequel chain to look (Season 1 → … → the one coming). */
const CHAIN_DEPTH = 6;

/**
 * Coming next: anime sequels from AniList, 25 titles a request, about 2.5 s apart. Follows each title's sequels that are
 * already out until it reaches one that isn't (Dan, 2026-12-17: watched Season 1, Season 2 is out, Season 3 is coming).
 * A batch AniList refuses is tried again in fives. `complete` false when it stopped early: what it found still counts.
 * fromId on each result is the id you started from.
 */
export async function upcomingSequelsOnDevice(ids: string[]): Promise<{ items: anilist.UpcomingSequel[]; complete: boolean; requests: number; refused: number } | null> {
  const out: anilist.UpcomingSequel[] = [];
  const step = anilist.SEQUEL_BATCH;
  lastError = null;
  const seen = new Set(ids);
  let frontier = new Map(ids.map((id) => [id, id])); // id to ask about -> the id on your list it comes from
  let first = true;
  let requests = 0;
  let refused = 0;
  for (let depth = 0; depth < CHAIN_DEPTH && frontier.size > 0; depth++) {
    const asking = [...frontier.keys()];
    const next = new Map<string, string>();
    const take = (r: Awaited<ReturnType<typeof anilist.sequelStep>>) => {
      for (const u of r.upcoming) out.push({ ...u, fromId: frontier.get(u.fromId) ?? u.fromId });
      for (const x of r.released) {
        if (seen.has(x.id)) continue;
        seen.add(x.id);
        next.set(x.id, frontier.get(x.fromId) ?? x.fromId);
      }
    };
    for (let i = 0; i < asking.length; i += step) {
      await wait(first ? 0 : GAP_MS);
      first = false;
      const batch = asking.slice(i, i + step);
      requests += 1;
      try {
        take(await patiently(() => anilist.sequelStep(batch, deps())));
        continue;
      } catch (e) {
        refused += 1;
        lastError = msg(e);
      }
      let ok = false;
      for (let j = 0; j < batch.length; j += 5) {
        await wait(GAP_MS);
        requests += 1;
        try {
          take(await patiently(() => anilist.sequelStep(batch.slice(j, j + 5), deps())));
          ok = true;
        } catch (e) {
          refused += 1;
          lastError = msg(e);
        }
      }
      if (!ok) return depth === 0 && i === 0 ? null : { items: out, complete: false, requests, refused };
    }
    frontier = next;
  }
  return { items: out, complete: true, requests, refused };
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
