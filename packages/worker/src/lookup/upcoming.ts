// Coming next for the calendar (Dan, 2026-12-17): new episodes of your TV shows (TVmaze) and upcoming sequels of your
// movies (TMDB collections). Anime sequels come from AniList on the device. Each title's answer is cached a day.
import type { LookupInfo } from '@media-tracker/shared';
import type { Env } from '../env';
import { getCached, putCached } from './cache';
import { fetchJson, paced } from './http';
import type { LookupDeps } from './sources/index';
import { tmdbRequest, toInfo as movieInfo, type Movie } from './sources/tmdb';
import { tmdbIdFor } from './watch';

export interface Upcoming {
  /** The id on your list (TVmaze show id, TMDB movie id) this belongs to. */
  fromId: string;
  /** The coming title: for TV, your show itself; for movies, the sequel. */
  info: LookupInfo | null;
  /** 'YYYY-MM-DD', or '' when not dated yet. */
  date: string;
  /** Unix seconds, for TV episodes with an air time. */
  at: number | null;
  /** "S2 E1", "Sequel". */
  label: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^\d{1,9}$/;
export const MAX_IDS = 20;

async function memo<T>(env: Env, key: string, ms: number, run: () => Promise<T>): Promise<T> {
  const hit = await getCached<{ at: number; v: T }>(env.DB, 'discover', key).catch(() => null);
  if (hit && Date.now() - hit.at < ms) return hit.v;
  const v = await run();
  await putCached(env.DB, 'discover', key, { at: Date.now(), v }).catch(() => undefined);
  return v;
}

interface Ep { season?: number; number?: number | null; airdate?: string; airstamp?: string | null; type?: string }

/** A show's next episode (TVmaze), today or later. */
export async function tvNext(env: Env, d: LookupDeps, id: string, today: string): Promise<Upcoming | null> {
  if (!ID_RE.test(id)) return null;
  const next = await memo(env, `up|tv|${id}`, DAY_MS, async () => {
    const r = await paced('tvmaze', 500, () => fetchJson<{ _embedded?: { nextepisode?: Ep } }>(`https://api.tvmaze.com/shows/${id}?embed=nextepisode`, {}, d));
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error('tvmaze failed');
    return r.body?._embedded?.nextepisode ?? null;
  });
  if (!next || !next.airdate || next.airdate < today) return null;
  const at = next.airstamp ? Math.floor(Date.parse(next.airstamp) / 1000) : null;
  const label = next.number === 1 && next.season ? `Season ${next.season} starts` : `S${next.season ?? '?'}${next.number ? ` E${next.number}` : ''}`;
  return { fromId: id, info: null, date: next.airdate, at: Number.isFinite(at) ? at : null, label };
}

/** Sequels in a movie's collection that aren't out yet (TMDB). */
export async function movieSequels(env: Env, d: LookupDeps, id: string, today: string): Promise<Upcoming[]> {
  if (!ID_RE.test(id) || !env.TMDB_KEY) return [];
  const tmdb = async <T>(path: string) => {
    const { url, init } = tmdbRequest(path, env.TMDB_KEY!);
    return fetchJson<T>(url, init, d);
  };
  const coll = await memo(env, `up|movie|${id}`, 7 * DAY_MS, async () => {
    const r = await tmdb<{ belongs_to_collection?: { id?: number } | null }>(`/movie/${id}`);
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error('tmdb failed');
    return r.body?.belongs_to_collection?.id ?? null;
  });
  if (!coll) return [];
  const parts = await memo(env, `up|collection|${coll}`, DAY_MS, async () => {
    const r = await tmdb<{ parts?: Movie[] }>(`/collection/${coll}`);
    if (r.status !== 200) throw new Error('tmdb failed');
    return (r.body?.parts ?? []).filter((p) => p && p.id && p.title);
  });
  return parts
    .filter((p) => String(p.id) !== id && (!p.release_date || p.release_date >= today))
    .map((p) => ({ fromId: id, info: movieInfo(p, '', ''), date: p.release_date || '', at: null, label: 'Sequel' }));
}

// ---- By title (Dan, 2026-12-17): titles matched elsewhere or not at all are found on TMDB by name -------------------


export interface UpcomingRef { key: string; source: string; sourceId: string; title: string; year: string }
export const MAX_REFS = 10;

/** The TMDB id of a show or movie on your list, remembered a week (ids don't change). null: TMDB has no exact match. */
async function tmdbIdOf(env: Env, d: LookupDeps, kind: 'tv' | 'movie', r: UpcomingRef): Promise<string | null> {
  const k = `up|id|${kind}|${r.source}:${r.sourceId}|${r.title.toLowerCase()}|${r.year}`;
  return memo(env, k, 7 * DAY_MS, () => tmdbIdFor(kind, r, d));
}

interface TmdbShow { status?: string; next_episode_to_air?: { air_date?: string | null; season_number?: number; episode_number?: number } | null }

/** A show's next episode or season (TMDB); "no date yet" for a returning show with nothing scheduled. */
export async function tmdbTvNext(env: Env, d: LookupDeps, key: string, id: string, today: string): Promise<Upcoming | null> {
  const show = await memo(env, `up|tmdbtv|${id}`, DAY_MS, async () => {
    const { url, init } = tmdbRequest(`/tv/${id}`, env.TMDB_KEY!);
    const r = await fetchJson<TmdbShow>(url, init, d);
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error('tmdb failed');
    return { status: r.body?.status ?? '', next: r.body?.next_episode_to_air ?? null };
  });
  if (!show) return null;
  const n = show.next;
  if (n && n.air_date && n.air_date >= today) {
    const label = n.episode_number === 1 && n.season_number ? `Season ${n.season_number} starts` : `S${n.season_number ?? '?'} E${n.episode_number ?? '?'}`;
    return { fromId: key, info: null, date: n.air_date, at: null, label };
  }
  if (n && !n.air_date) return { fromId: key, info: null, date: '', at: null, label: `Season ${n.season_number ?? '?'} coming · no date yet` };
  if (show.status === 'Returning Series' || show.status === 'In Production') return { fromId: key, info: null, date: '', at: null, label: 'More coming · no date yet' };
  return null;
}

/** What's coming for up to 10 titles on your list, found by id or by name. fromId is the title's key (its entry id). */
export async function upcomingFor(env: Env, d: LookupDeps, category: 'tv' | 'movies', refs: UpcomingRef[], today: string): Promise<Upcoming[]> {
  if (!env.TMDB_KEY) return [];
  const out: Upcoming[] = [];
  for (const r of refs) {
    try {
      const id = await tmdbIdOf(env, d, category === 'tv' ? 'tv' : 'movie', r);
      if (!id) continue;
      if (category === 'tv') {
        const u = await tmdbTvNext(env, d, r.key, id, today);
        if (u) out.push(u);
      } else {
        out.push(...(await movieSequels(env, d, id, today)).map((u) => ({ ...u, fromId: r.key })));
      }
    } catch {
      // One title failing leaves the rest.
    }
  }
  return out;
}

export function parseRefs(body: unknown): { category: 'tv' | 'movies'; refs: UpcomingRef[] } | null {
  const b = body as { category?: unknown; items?: unknown } | null;
  if (!b || (b.category !== 'tv' && b.category !== 'movies') || !Array.isArray(b.items) || b.items.length === 0 || b.items.length > MAX_REFS) return null;
  const refs: UpcomingRef[] = [];
  for (const raw of b.items) {
    const i = raw as Partial<Record<keyof UpcomingRef, unknown>> | null;
    const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : null);
    const key = str(i?.key, 64);
    const title = str(i?.title, 300);
    if (!key || !/^[A-Za-z0-9_-]+$/.test(key) || !title?.trim()) return null;
    refs.push({ key, title, source: str(i?.source, 20) ?? '', sourceId: str(i?.sourceId, 40) ?? '', year: /^\d{4}$/.test(String(i?.year ?? '')) ? String(i!.year) : '' });
  }
  return { category: b.category, refs };
}
