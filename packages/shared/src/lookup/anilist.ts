// AniList anime lookup (port of anime_ and friends from the script), shared by the browser and
// the Worker: AniList blocks Cloudflare's IPs, so the device calls it directly and the Worker
// adapter is a thin wrapper over this. Tolerates typos and loose titles: candidate lists for
// the full title and shorter versions of it are scored by title similarity, and Kitsu's
// typo-tolerant search supplies the official title when nothing scores well.
import { normTitle, similarity, splitYear, trimSynopsis } from '../matching';
import type { Details, LookupInfo } from '../types';
import { SourceFailure, answeredStatus, fetchJsonMeta, logLine, paced, sleep, type FetchDeps } from './http';
import { kitsuTitle } from './kitsu';

const ENDPOINT = 'https://graphql.anilist.co';
const PACE_MS = 700;
const GOOD_SCORE = 0.85; // stop querying once something scores this well
const ACCEPT_SCORE = 0.45;
const YEAR_BONUS = 0.2;
const NEAR_TIE = 0.15;
const MAX_CHOICES = 12;
const MAX_QUERIES = 7;
const DEFAULT_RETRY_WAIT_S = 2;
const MAX_RETRY_WAIT_S = 20; // longer than this: fail over instead of waiting

const ANIME_FIELDS =
  'id format episodes seasonYear startDate { year } title { romaji english } synonyms popularity coverImage { extraLarge large } genres '
  + 'studios(isMain: true) { nodes { name } }';

/** The AniList Media fields this adapter reads. */
export interface Media {
  id: number;
  format?: string | null;
  episodes?: number | null;
  duration?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  title?: { romaji?: string | null; english?: string | null } | null;
  synonyms?: string[] | null;
  popularity?: number | null;
  coverImage?: { extraLarge?: string | null; large?: string | null } | null;
  genres?: string[] | null;
  studios?: { nodes?: { name: string }[] | null } | null;
  description?: string | null;
}

export interface Candidate {
  media: Media;
  score: number;
}

/** Full title first, then the normalised base, its first two words, and each word alone (max 7). */
export function queryVariants(term: string): string[] {
  const name = splitYear(term).name;
  // "Jojo's" -> "Jojo": AniList matches the base word, not the possessive.
  const base = normTitle(name.replace(/['’]s\b/gi, ''));
  const words = base.split(' ').filter((w) => w.length >= 3);
  const seen = new Set<string>();
  return [name, base, words.slice(0, 2).join(' '), ...words]
    .filter((q) => q && q.length >= 2 && !seen.has(q.toLowerCase()) && seen.add(q.toLowerCase()))
    .slice(0, MAX_QUERIES);
}

const yearOf = (m: Media): number => m.seasonYear || m.startDate?.year || 0;

const FORMAT_SUB: Record<string, string> = {
  TV: 'TV series', TV_SHORT: 'TV short', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music video',
};

/** The picker's sub line: "TV series · 2023 · 28 ep". */
export function describe(m: Media): string {
  const fmt = (m.format && FORMAT_SUB[m.format]) || m.format || '';
  return [fmt, yearOf(m) || '', m.episodes ? `${m.episodes} ep` : ''].filter(Boolean).join(' · ');
}

/** Score = closest title match (romaji, English or any synonym), a small nudge for popularity, and a bonus for the typed year. */
export function scoreInto(pool: Map<number, Candidate>, target: string, list: Media[], year = ''): void {
  const maxPop = Math.max(1, ...list.map((m) => m.popularity || 0));
  for (const m of list) {
    const names = [m.title?.romaji, m.title?.english, ...(m.synonyms || [])].filter((n): n is string => !!n);
    const sim = Math.max(0, ...names.map((n) => similarity(target, normTitle(n))));
    const bonus = year && String(yearOf(m)) === year ? YEAR_BONUS : 0;
    const score = sim + 0.05 * ((m.popularity || 0) / maxPop) + bonus;
    const prev = pool.get(m.id);
    if (!prev || score > prev.score) pool.set(m.id, { media: m, score });
  }
}

export function toInfo(m: Media): LookupInfo {
  return {
    title: m.title?.english || m.title?.romaji || '',
    trusted: true,
    cover: m.coverImage?.extraLarge || m.coverImage?.large || '',
    genres: (m.genres || []).join(', '),
    creator: (m.studios?.nodes || []).map((s) => s.name).join(', '),
    source: 'anilist',
    sourceId: String(m.id),
  };
}

/**
 * Best candidate (null under the accept threshold) plus choices: near-ties and every entry
 * of the same series (sequels, movies, OVAs, which AniList stores as separate entries that
 * share the first part of the title), by year, top first.
 */
export function buildResult(pool: Map<number, Candidate>): LookupInfo | null {
  const ranked = [...pool.values()].sort((a, b) => b.score - a.score);
  const top = ranked[0];
  if (!top || top.score < ACCEPT_SCORE) return null;

  const stems = [top.media.title?.english, top.media.title?.romaji]
    .filter((t): t is string => !!t)
    .map((t) => normTitle(t.split(':')[0]!.replace(/\([^)]*\)/g, '')));
  const sameSeries = (m: Media) =>
    [m.title?.english, m.title?.romaji]
      .filter((t): t is string => !!t)
      .some((t) => stems.some((st) => st.length >= 4 && normTitle(t).startsWith(st)));
  const choices = ranked
    .filter((c) => c === top || c.score >= top.score - NEAR_TIE || sameSeries(c.media))
    .slice(0, MAX_CHOICES);

  const info = toInfo(top.media);
  if (choices.length > 1) {
    const rest = choices.slice(1).sort((a, b) => (yearOf(a.media) || 9999) - (yearOf(b.media) || 9999));
    info.choices = [top, ...rest].map((c) => ({ ...toInfo(c.media), sub: describe(c.media) }));
  }
  return info;
}

interface GraphqlReply<T> {
  data?: T;
  errors?: { message?: string; status?: number }[];
}

// One GraphQL POST. A 429 is retried once, after Retry-After (default 2 s); a wait over
// 20 s is not taken, so the chain's own per-source timeout is never reached by our sleeping.
// A 429 we give up on throws SourceFailure, so search stops issuing further variants and the
// details endpoint reports a failure. `answered` is false for other non-answers (network, 5xx).
async function post<T>(query: string, variables: Record<string, unknown>, d: FetchDeps): Promise<{ data: T | null; answered: boolean; error?: string }> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
  };
  for (let attempt = 0; ; attempt++) {
    const r = await fetchJsonMeta<GraphqlReply<T>>(ENDPOINT, init, d);
    const error = r.body?.errors?.map((e) => e?.message).filter(Boolean).join('; ').slice(0, 200) || undefined;
    if (r.status === 200) return { data: r.body?.data ?? null, answered: true, error };
    if (r.status !== 429) {
      logLine(d, `anilist: giving up after status ${r.status}`);
      return { data: null, answered: answeredStatus(r.status), error: error ?? `HTTP ${r.status}` };
    }
    if (attempt > 0) {
      logLine(d, 'anilist: giving up after a second 429');
      throw new SourceFailure('anilist: rate limited');
    }
    const waitS = r.retryAfterSec ?? DEFAULT_RETRY_WAIT_S;
    if (waitS > MAX_RETRY_WAIT_S) {
      logLine(d, `anilist: 429 with Retry-After ${waitS} s, not waiting`);
      throw new SourceFailure('anilist: rate limited');
    }
    logLine(d, `anilist: 429, retrying once after ${waitS} s`);
    await sleep(waitS * 1000);
  }
}

async function candidates(q: string, d: FetchDeps): Promise<Media[]> {
  const query = 'query ($s: String) { Page(perPage: 15) { media(search: $s, type: ANIME, '
    + `sort: [SEARCH_MATCH, POPULARITY_DESC]) { ${ANIME_FIELDS} } } }`;
  const { data, answered } = await post<{ Page?: { media?: Media[] } }>(query, { s: q }, d);
  // Blocked, offline or erroring: more variants will not help, so fail now and let the caller fall back.
  if (!answered) throw new SourceFailure('anilist: request failed');
  return data?.Page?.media || [];
}

/** Searches AniList for `q.term`; null when nothing scores well. Throws SourceFailure when AniList rate-limits us. */
export async function search(q: { term: string }, d: FetchDeps): Promise<LookupInfo | null> {
  const { name, year } = splitYear(q.term);
  const norm = normTitle(name);
  const queries = queryVariants(q.term);

  const pool = new Map<number, Candidate>();
  const bestScore = () => Math.max(0, ...[...pool.values()].map((c) => c.score));
  for (const v of queries) {
    scoreInto(pool, norm, await paced('anilist', PACE_MS, () => candidates(v, d)), year);
    if (bestScore() >= GOOD_SCORE) break;
  }
  if (bestScore() < GOOD_SCORE) {
    const base = normTitle(name.replace(/['’]s\b/gi, ''));
    const official = await kitsuTitle(base, d);
    if (official) {
      // Kitsu already corrected the spelling, so score against its title.
      scoreInto(pool, normTitle(official), await paced('anilist', PACE_MS, () => candidates(official, d)), year);
    }
  }
  return buildResult(pool);
}

// ---- details ----------------------------------------------------------------

const DETAILS_QUERY = 'query ($id: Int) { Media(id: $id, type: ANIME) { id description '
  + 'startDate { year month day } episodes duration format season seasonYear } }';

const FORMAT_LABEL: Record<string, string> = {
  TV: 'TV', TV_SHORT: 'TV Short', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music',
};

const titleCase = (s: string) => s.toLowerCase().replace(/(^|_)(\w)/g, (_, sep: string, c: string) => (sep ? ' ' : '') + c.toUpperCase());

export function formatDetails(m: Media): Details {
  const sd = m.startDate;
  const pad = (n: number) => String(n).padStart(2, '0');
  const releaseDate = sd?.year ? (sd.month && sd.day ? `${sd.year}-${pad(sd.month)}-${pad(sd.day)}` : String(sd.year)) : '';

  const lengthLabel = [m.episodes ? `${m.episodes} ep` : '', m.duration ? `${m.duration} min` : ''].filter(Boolean).join(' · ');

  const format = m.format ? FORMAT_LABEL[m.format] ?? titleCase(m.format) : '';
  const season = [m.season ? titleCase(m.season) : '', m.seasonYear || ''].filter(Boolean).join(' ');
  const origin = [format, season].filter(Boolean).join(' · ');

  return {
    releaseDate, synopsis: m.description ? trimSynopsis(m.description, 600) : '', lengthLabel, origin,
    ...(m.episodes && m.episodes > 0 ? { progressTotal: m.episodes } : {}),
  };
}

/** The four detail fields for an AniList id; null when AniList has no such entry. Throws SourceFailure when it could not answer. */
export async function details(sourceId: string, d: FetchDeps): Promise<Details | null> {
  if (!/^\d{1,9}$/.test(sourceId)) return null;
  const { data, answered } = await paced('anilist', PACE_MS, () => post<{ Media?: Media }>(DETAILS_QUERY, { id: Number(sourceId) }, d));
  if (!answered) throw new SourceFailure('anilist: details request failed');
  return data?.Media ? formatDetails(data.Media) : null;
}

// ---- browse and trending (Search → Discover; Dan, 2026-12-16) -----------------

/** One quick search for Discover: up to `max` anime in AniList's own order (no adult titles). Throws SourceFailure when AniList can't be reached. */
export async function browse(term: string, d: FetchDeps, max = 10): Promise<LookupInfo[]> {
  const query = `query ($s: String, $n: Int) { Page(perPage: $n) { media(search: $s, type: ANIME, isAdult: false, `
    + `sort: [SEARCH_MATCH, POPULARITY_DESC]) { ${ANIME_FIELDS} } } }`;
  const { data, answered } = await post<{ Page?: { media?: Media[] } }>(query, { s: term.trim(), n: max }, d);
  if (!answered) throw new SourceFailure('anilist: request failed');
  return (data?.Page?.media || []).filter((m) => m && m.id).map((m) => ({ ...toInfo(m), sub: describe(m) }));
}

/** What's trending on AniList right now (mostly this season's shows). Throws SourceFailure when AniList can't be reached. */
export async function trending(d: FetchDeps, max = 12): Promise<LookupInfo[]> {
  const query = `query ($n: Int) { Page(perPage: $n) { media(type: ANIME, isAdult: false, sort: TRENDING_DESC) { ${ANIME_FIELDS} } } }`;
  const { data, answered } = await post<{ Page?: { media?: Media[] } }>(query, { n: max }, d);
  if (!answered) throw new SourceFailure('anilist: request failed');
  return (data?.Page?.media || []).filter((m) => m && m.id).map((m) => ({ ...toInfo(m), sub: describe(m) }));
}

// ---- Where to watch and More like this for anime (Dan, 2026-12-16) -------------------

export interface StreamLink { site: string; url: string; icon: string; color: string }
export interface AnimeExtras { streaming: StreamLink[]; similar: LookupInfo[] }

interface ExtrasMedia {
  externalLinks?: { site?: string; url?: string; type?: string; icon?: string | null; color?: string | null; language?: string | null }[] | null;
  recommendations?: { nodes?: { mediaRecommendation?: Media | null }[] | null } | null;
}

/** Streaming sites (AniList's own links: Crunchyroll, Netflix, …; English or no language) and recommendations for an AniList anime. */
export async function extras(sourceId: string, d: FetchDeps): Promise<AnimeExtras | null> {
  if (!/^\d{1,9}$/.test(sourceId)) return null;
  const query = 'query ($id: Int) { Media(id: $id, type: ANIME) { externalLinks { site url type icon color language } '
    + `recommendations(sort: RATING_DESC, perPage: 12) { nodes { mediaRecommendation { ${ANIME_FIELDS} isAdult } } } } }`;
  const { data, answered } = await post<{ Media?: ExtrasMedia | null }>(query, { id: Number(sourceId) }, d);
  if (!answered) throw new SourceFailure('anilist: request failed');
  const m = data?.Media;
  if (!m) return null;
  const seen = new Set<string>();
  const streaming = (m.externalLinks || [])
    .filter((l) => l && l.type === 'STREAMING' && typeof l.url === 'string' && l.url.startsWith('https://') && l.site
      && (!l.language || l.language === 'English'))
    .filter((l) => (seen.has(l.site!) ? false : (seen.add(l.site!), true)))
    .map((l) => ({ site: l.site!, url: l.url!, icon: l.icon && l.icon.startsWith('https://') ? l.icon : '', color: l.color && /^#[0-9a-f]{3,8}$/i.test(l.color) ? l.color : '' }));
  const similar = (m.recommendations?.nodes || [])
    .map((n) => n?.mediaRecommendation)
    .filter((r): r is Media & { isAdult?: boolean } => !!r && !!r.id && !(r as { isAdult?: boolean }).isAdult)
    .map((r) => ({ ...toInfo(r), sub: describe(r) }));
  return { streaming, similar };
}

// ---- Next episodes (Dan, 2026-12-16) --------------------------------------------------

export interface NextEpisode { id: string; episode: number; airingAt: number }

/** The next airing episode of up to 50 AniList anime (Unix seconds); titles that aren't airing are left out. */
export async function nextEpisodes(ids: string[], d: FetchDeps): Promise<NextEpisode[]> {
  const nums = [...new Set(ids.filter((i) => /^\d{1,9}$/.test(i)).map(Number))].slice(0, 50);
  if (nums.length === 0) return [];
  const query = 'query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id nextAiringEpisode { episode airingAt } } } }';
  const { data, answered } = await post<{ Page?: { media?: { id: number; nextAiringEpisode?: { episode?: number; airingAt?: number } | null }[] } }>(query, { ids: nums }, d);
  if (!answered) throw new SourceFailure('anilist: request failed');
  return (data?.Page?.media || [])
    .filter((m) => m && m.nextAiringEpisode && Number.isInteger(m.nextAiringEpisode.episode) && Number.isInteger(m.nextAiringEpisode.airingAt))
    .map((m) => ({ id: String(m.id), episode: m.nextAiringEpisode!.episode!, airingAt: m.nextAiringEpisode!.airingAt! }));
}

// ---- Coming next: sequels and new seasons (Dan, 2026-12-17) --------------------------

export interface PartialDate { year: number; month: number | null; day: number | null }
/** Titles per sequel request. */
export const SEQUEL_BATCH = 25;

export interface UpcomingSequel {
  /** The AniList id of the title on your list it follows. */
  fromId: string;
  info: LookupInfo;
  /** Not out yet, or airing now. */
  status: 'NOT_YET_RELEASED' | 'RELEASING';
  start: PartialDate | null;
  /** Unix seconds of its next episode, when AniList knows it. */
  nextAiringAt: number | null;
  nextEpisode: number | null;
}

interface SequelNode extends Media {
  type?: string | null;
  status?: string | null;
  isAdult?: boolean | null;
  nextAiringEpisode?: { episode?: number | null; airingAt?: number | null } | null;
}

/**
 * Sequels of up to 25 AniList anime that aren't out yet or are airing now (AniList lists each new season as a sequel).
 * Throws SourceFailure when AniList can't be reached.
 */
export async function upcomingSequels(ids: string[], d: FetchDeps): Promise<UpcomingSequel[]> {
  return (await sequelStep(ids, d)).upcoming;
}

/**
 * One step along each title's sequel chain (Dan, 2026-12-17): its sequels that aren't out yet or are airing (`upcoming`),
 * and the ones already out (`released`, to look past: Season 1 → Season 2 (out) → Season 3 (coming)).
 */
export async function sequelStep(ids: string[], d: FetchDeps): Promise<{ upcoming: UpcomingSequel[]; released: { fromId: string; id: string }[] }> {
  const nums = [...new Set(ids.filter((i) => /^\d{1,9}$/.test(i)).map(Number))].slice(0, SEQUEL_BATCH);
  if (nums.length === 0) return { upcoming: [], released: [] };
  // Kept small (Dan, 2026-12-17): AniList refuses a query that asks for too much at once (every relation of every title),
  // so only what the calendar shows; the preview fetches the rest.
  const node = 'id type format status isAdult episodes seasonYear title { romaji english } coverImage { large } '
    + 'startDate { year month day } nextAiringEpisode { episode airingAt }';
  const query = `query ($ids: [Int], $n: Int) { Page(perPage: $n) { media(id_in: $ids, type: ANIME) { id title { romaji english } relations { edges { relationType node { ${node} } } } } } }`;
  const { data, answered, error } = await post<{ Page?: { media?: { id: number; title?: { romaji?: string | null; english?: string | null }; relations?: { edges?: { relationType?: string; node?: SequelNode | null }[] } }[] } }>(query, { ids: nums, n: nums.length }, d);
  // No data is a refusal (a bad or too-big query), not "no sequels".
  if (!answered || !data?.Page) throw new SourceFailure(`anilist: ${error ?? 'no answer'}`);
  const out: UpcomingSequel[] = [];
  const released: { fromId: string; id: string }[] = [];
  for (const m of data.Page.media || []) {
    for (const e of m.relations?.edges || []) {
      const n = e.node;
      if (e.relationType !== 'SEQUEL' || !n || n.type !== 'ANIME' || n.isAdult) continue;
      if (n.status === 'FINISHED') {
        released.push({ fromId: String(m.id), id: String(n.id) });
        continue;
      }
      if (n.status !== 'NOT_YET_RELEASED' && n.status !== 'RELEASING') continue;
      const s = n.startDate;
      const info = { ...toInfo(n), sub: describe(n) };
      // No English title yet (common before a season airs): the English name of the season before plus this one's number.
      if (!n.title?.english) info.title = englishSequelTitle(n.title?.romaji ?? '', m.title?.romaji ?? '', m.title?.english ?? '') ?? info.title;
      out.push({
        fromId: String(m.id),
        info,
        status: n.status,
        start: s && s.year ? { year: s.year, month: s.month ?? null, day: s.day ?? null } : null,
        nextAiringAt: n.nextAiringEpisode?.airingAt ?? null,
        nextEpisode: n.nextAiringEpisode?.episode ?? null,
      });
    }
  }
  return { upcoming: out, released };
}

/** How close a name must be to count when it isn't exact (0-1). */
const NAME_MATCH = 0.88;

/** Titles per name lookup request (one aliased search each). */
export const FIND_BATCH = 10;

/**
 * AniList ids for anime known only by name (Dan, 2026-12-17: titles matched to Kitsu or not at all), up to 10 a request.
 * Only an exact name match (English, romaji or another listed name) counts; else null. Throws SourceFailure when AniList
 * can't be reached.
 */
export async function findIds(titles: string[], d: FetchDeps): Promise<(string | null)[]> {
  const list = titles.slice(0, FIND_BATCH);
  if (list.length === 0) return [];
  const vars = list.map((_, i) => `$t${i}: String`).join(', ');
  const parts = list.map((_, i) => `q${i}: Page(perPage: 5) { media(search: $t${i}, type: ANIME, isAdult: false) { id title { romaji english } synonyms } }`).join(' ');
  const variables = Object.fromEntries(list.map((t, i) => [`t${i}`, t.trim()]));
  const { data, answered, error } = await post<Record<string, { media?: { id: number; title?: { romaji?: string | null; english?: string | null }; synonyms?: string[] | null }[] } | null>>(
    `query (${vars}) { ${parts} }`, variables, d);
  if (!answered || !data) throw new SourceFailure(`anilist: ${error ?? 'no answer'}`);
  return list.map((t, i) => {
    const want = normTitle(t);
    const names = (m: { title?: { romaji?: string | null; english?: string | null }; synonyms?: string[] | null }) =>
      [m.title?.english, m.title?.romaji, ...(m.synonyms || [])].filter((n): n is string => typeof n === 'string').map(normTitle);
    const media = data[`q${i}`]?.media || [];
    // Exact name first; else a near-exact one (punctuation, "Season 2" vs "2nd Season"), only from AniList's best few.
    const hit = media.find((m) => names(m).includes(want)) ?? media.find((m) => names(m).some((n) => similarity(n, want) >= NAME_MATCH));
    return hit ? String(hit.id) : null;
  });
}

// "3rd Season", "Season 3", "Part 2", "4" at the end of a title, with an optional ":" or "-" before it.
const SEASON_TAIL = /\s*[:\-]?\s*(?:(\d+)(?:st|nd|rd|th) Season|Season (\d+)|Part (\d+)|(\d+))\s*$/i;

function splitSeason(title: string): { base: string; tail: string } {
  let base = title.trim();
  const tails: string[] = [];
  for (let i = 0; i < 2; i++) {
    const m = SEASON_TAIL.exec(base);
    if (!m || m.index === 0) break;
    const [, nth, season, part, bare] = m;
    tails.unshift(part ? `Part ${part}` : `Season ${nth ?? season ?? bare}`);
    base = base.slice(0, m.index).trim();
  }
  return { base, tail: tails.join(' ') };
}

/**
 * An English name for a sequel AniList only has in romaji (Dan, 2026-12-17): when it and the season before share the same
 * romaji name apart from the season number, the earlier one's English name plus "Season N" ("Sousou no Frieren 3rd Season"
 * after "Frieren: Beyond Journey's End" -> "Frieren: Beyond Journey's End Season 3"). null when that doesn't fit.
 */
export function englishSequelTitle(romaji: string, prevRomaji: string, prevEnglish: string): string | null {
  if (!romaji || !prevRomaji || !prevEnglish) return null;
  const next = splitSeason(romaji);
  if (!next.tail || splitSeason(prevRomaji).base.toLowerCase() !== next.base.toLowerCase()) return null;
  return `${splitSeason(prevEnglish).base} ${next.tail}`;
}
