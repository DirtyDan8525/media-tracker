// Search → Discover (Dan, 2026-12-16): look titles up in the databases without adding them.
//   GET /api/discover/search?category=movies&q=dune  -> { results: LookupInfo[] }  (up to 10, best first)
//   GET /api/discover/trending?category=movies       -> { results: LookupInfo[] }  (anime normally comes from the device)
//   GET /api/discover/tv?tmdb=1399                    -> { info: LookupInfo | null } (a trending TMDB show as its TVmaze show)
// Both are mounted on the authed api router. A source that fails answers an empty list (200), and isn't cached.
import { Hono } from 'hono';
import { isBuiltinCategory, type BuiltinCategory, type LookupInfo } from '@media-tracker/shared';
import type { AppEnv } from '../auth/user';
import type { Env } from '../env';
import { getCached, putCached } from './cache';
import * as deezer from './sources/deezer';
import * as igdb from './sources/igdb';
import * as kitsu from './sources/kitsu';
import * as openlibrary from './sources/openlibrary';
import * as steam from './sources/steam';
import * as tmdb from './sources/tmdb';
import * as tvmaze from './sources/tvmaze';
import type { LookupDeps } from './sources/index';

export const discover = new Hono<AppEnv>();

const MAX_Q = 120;
const SEARCH_FRESH_MS = 24 * 60 * 60 * 1000; // a day: new titles show up the next day at the latest
const TRENDING_FRESH_MS = 6 * 60 * 60 * 1000;
const deps = (env: Env): LookupDeps => ({ fetch: (input, init) => globalThis.fetch(input, init), env });

/** The lists Discover searches (custom lists search one of these). */
export const DISCOVER_LISTS: readonly BuiltinCategory[] = ['anime', 'movies', 'tv', 'games', 'books', 'manga', 'albums', 'songs'];

/** One list's results for a search; [] when the source is down or not set up. */
export async function browseList(category: BuiltinCategory, q: string, d: LookupDeps): Promise<LookupInfo[]> {
  switch (category) {
    case 'anime': return kitsu.browse(q, false, d);
    case 'manga': return kitsu.browse(q, true, d);
    case 'movies': return d.env.TMDB_KEY ? tmdb.browse(q, d) : [];
    case 'tv': return tvmaze.browse(q, d);
    // IGDB when its keys are set and it answers; otherwise the Steam store.
    case 'games': {
      const fromIgdb = d.env.IGDB_ID && d.env.IGDB_SECRET ? await igdb.browse(q, d) : [];
      return fromIgdb.length ? fromIgdb : steam.browse(q, d);
    }
    case 'books': return openlibrary.browse(q, d);
    case 'albums': return deezer.browse(q, false, d);
    case 'songs': return deezer.browse(q, true, d);
    default: return [];
  }
}

type Stored = { at: number; results: LookupInfo[] };

async function cached(env: Env, key: string, freshMs: number, run: () => Promise<LookupInfo[]>): Promise<LookupInfo[]> {
  const hit = await getCached<Stored>(env.DB, 'discover', key).catch(() => null);
  if (hit && Array.isArray(hit.results) && Date.now() - hit.at < freshMs) return hit.results;
  let results: LookupInfo[] = [];
  try {
    results = await run();
  } catch {
    return hit?.results ?? []; // the source failed: yesterday's answer beats none
  }
  if (results.length) await putCached(env.DB, 'discover', key, { at: Date.now(), results } satisfies Stored).catch(() => undefined);
  return results;
}

// 1 cache read (+1 write on a miss) + the source's calls.
discover.get('/search', async (c) => {
  const category = c.req.query('category');
  const q = (c.req.query('q') ?? '').trim().replace(/\s+/g, ' ');
  if (!isBuiltinCategory(category) || !DISCOVER_LISTS.includes(category) || q.length < 2 || q.length > MAX_Q) return c.json({ error: 'invalid' }, 400);
  const results = await cached(c.env, `search|${category}|${q.toLowerCase()}`, SEARCH_FRESH_MS, () => browseList(category, q, deps(c.env)));
  return c.json({ results });
});

/** What "Trending …" shows for each list. */
export const TRENDING: Partial<Record<BuiltinCategory, (d: LookupDeps) => Promise<LookupInfo[]>>> = {
  anime: (d) => kitsu.trending(false, d),
  movies: (d) => (d.env.TMDB_KEY ? tmdb.trending(d) : Promise.resolve([])),
  tv: (d) => (d.env.TMDB_KEY ? tmdb.trendingTv(d) : Promise.resolve([])),
  games: (d) => steam.trending(d),
  books: (d) => openlibrary.trending(d),
  manga: (d) => kitsu.trending(true, d),
  albums: (d) => deezer.chart(false, d),
  songs: (d) => deezer.chart(true, d),
};

discover.get('/trending', async (c) => {
  const category = c.req.query('category');
  const run = isBuiltinCategory(category) ? TRENDING[category] : undefined;
  if (!run) return c.json({ error: 'invalid' }, 400);
  const results = await cached(c.env, `trending|${category}`, TRENDING_FRESH_MS, () => run(deps(c.env)));
  return c.json({ results });
});

// A trending show from TMDB, as the TVmaze show the TV list uses. Cached for a month (ids don't change).
discover.get('/tv', async (c) => {
  const id = c.req.query('tmdb') ?? '';
  if (!/^\d{1,9}$/.test(id)) return c.json({ error: 'invalid' }, 400);
  if (!c.env.TMDB_KEY) return c.json({ info: null });
  const hit = await getCached<{ info: LookupInfo | null }>(c.env.DB, 'discover', `tv|${id}`).catch(() => null);
  if (hit) return c.json({ info: hit.info });
  const d = deps(c.env);
  const ids = await tmdb.tvExternalIds(id, d).catch(() => null);
  if (!ids) return c.json({ info: null });
  const info = await tvmaze.lookupExternal(ids, d).catch(() => null);
  if (info) await putCached(c.env.DB, 'discover', `tv|${id}`, { info }).catch(() => undefined);
  return c.json({ info });
});
