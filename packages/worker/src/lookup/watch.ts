// Where to watch and More like this (Dan, 2026-12-16), from TMDB. Streaming data on TMDB comes from JustWatch, which the
// app credits next to the logos. TV titles live on TVmaze: their TMDB id comes from the show's IMDb id (/find), else a title search.
import { normTitle, type LookupInfo } from '@media-tracker/shared';
import { fetchJson, paced } from './http';
import type { LookupDeps } from './sources/index';
import { tmdbRequest, toInfo as movieInfo, type Movie } from './sources/tmdb';

const IMG = 'https://image.tmdb.org/t/p/w500';
const LOGO = 'https://image.tmdb.org/t/p/w92';
const ID_RE = /^\d{1,9}$/;

async function tmdb<T>(path: string, d: LookupDeps) {
  const { url, init } = tmdbRequest(path, d.env.TMDB_KEY ?? '');
  return fetchJson<T>(url, init, d);
}

export type WatchKind = 'movie' | 'tv';

interface Hit { id?: number; title?: string; original_title?: string; name?: string; original_name?: string; release_date?: string; first_air_date?: string; poster_path?: string | null }

/** The TMDB id of a movie or show: its own id, the TVmaze show's IMDb id, else an exact-title search (year when known). */
export async function tmdbIdFor(kind: WatchKind, ref: { source: string; sourceId: string; title: string; year: string }, d: LookupDeps): Promise<string | null> {
  if (ref.source === 'tmdb') {
    const id = kind === 'tv' ? /^tv:(\d{1,9})$/.exec(ref.sourceId)?.[1] : ref.sourceId;
    if (id && ID_RE.test(id)) return id;
  }
  if (kind === 'tv' && ref.source === 'tvmaze' && ID_RE.test(ref.sourceId)) {
    const show = await paced('tvmaze', 800, () => fetchJson<{ externals?: { imdb?: string | null } }>(`https://api.tvmaze.com/shows/${ref.sourceId}`, {}, d));
    const imdb = show.status === 200 ? show.body?.externals?.imdb : null;
    if (imdb && /^tt\d{1,10}$/.test(imdb)) {
      const f = await tmdb<{ tv_results?: Hit[] }>(`/find/${imdb}?external_source=imdb_id`, d);
      const id = f.status === 200 ? f.body?.tv_results?.[0]?.id : undefined;
      if (id && ID_RE.test(String(id))) return String(id);
    }
  }
  const title = ref.title.trim();
  if (!title) return null;
  const yearParam = /^\d{4}$/.test(ref.year) ? (kind === 'movie' ? `&year=${ref.year}` : `&first_air_date_year=${ref.year}`) : '';
  const s = await tmdb<{ results?: Hit[] }>(`/search/${kind}?include_adult=false&query=${encodeURIComponent(title)}${yearParam}`, d);
  if (s.status !== 200) return null;
  const want = normTitle(title);
  const hit = (s.body?.results ?? []).find((h) => [h.title, h.original_title, h.name, h.original_name].some((n) => typeof n === 'string' && normTitle(n) === want));
  return hit?.id && ID_RE.test(String(hit.id)) ? String(hit.id) : null;
}

export interface Provider { name: string; logo: string }
export interface WatchInfo { link: string; stream: Provider[]; free: Provider[]; rent: Provider[]; buy: Provider[] }

interface RawProvider { provider_name?: string; logo_path?: string | null; display_priority?: number }
interface RawRegion { link?: string; flatrate?: RawProvider[]; free?: RawProvider[]; ads?: RawProvider[]; rent?: RawProvider[]; buy?: RawProvider[] }

const providers = (list: RawProvider[] | undefined): Provider[] =>
  (list ?? [])
    .filter((p) => p && typeof p.provider_name === 'string' && p.logo_path)
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
    .slice(0, 8)
    .map((p) => ({ name: p.provider_name!, logo: LOGO + p.logo_path }));

/** US streaming, free (incl. with ads), rent and buy options; null when TMDB has none for the region. */
export function formatWatch(region: RawRegion | undefined): WatchInfo | null {
  if (!region) return null;
  const out: WatchInfo = {
    link: typeof region.link === 'string' && region.link.startsWith('https://') ? region.link : '',
    stream: providers(region.flatrate),
    free: providers([...(region.free ?? []), ...(region.ads ?? [])]),
    rent: providers(region.rent),
    buy: providers(region.buy),
  };
  return out.stream.length || out.free.length || out.rent.length || out.buy.length ? out : null;
}

export async function watchProviders(kind: WatchKind, id: string, d: LookupDeps, region = 'US'): Promise<WatchInfo | null> {
  const r = await tmdb<{ results?: Record<string, RawRegion> }>(`/${kind}/${id}/watch/providers`, d);
  if (r.status !== 200) throw new Error('tmdb watch providers failed');
  return formatWatch(r.body?.results?.[region]);
}

/** TMDB's recommendations for a movie or show (shows as `tv:<id>`, which the Discover preview turns into the TVmaze show). */
export async function similar(kind: WatchKind, id: string, d: LookupDeps, max = 12): Promise<LookupInfo[]> {
  const r = await tmdb<{ results?: Hit[] }>(`/${kind}/${id}/recommendations`, d);
  if (r.status !== 200) throw new Error('tmdb recommendations failed');
  return (r.body?.results ?? []).filter((h) => h && h.id && (h.title || h.name)).slice(0, max).map((h): LookupInfo => (kind === 'movie'
    ? movieInfo(h as Movie, '', '')
    : { title: h.name!, trusted: false, creator: '', genres: '', cover: h.poster_path ? IMG + h.poster_path : '', sub: (h.first_air_date || '').slice(0, 4), source: 'tmdb', sourceId: `tv:${h.id}` }));
}
