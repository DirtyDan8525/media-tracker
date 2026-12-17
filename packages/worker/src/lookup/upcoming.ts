// Coming next for the calendar (Dan, 2026-12-17): new episodes of your TV shows (TVmaze) and upcoming sequels of your
// movies (TMDB collections). Anime sequels come from AniList on the device. Each title's answer is cached a day.
import type { LookupInfo } from '@media-tracker/shared';
import type { Env } from '../env';
import { getCached, putCached } from './cache';
import { fetchJson, paced } from './http';
import type { LookupDeps } from './sources/index';
import { tmdbRequest, toInfo as movieInfo, type Movie } from './sources/tmdb';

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
