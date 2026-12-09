import { BUILTIN_CATEGORIES, PROGRESS_MAX, REWATCHES_MAX, STATUSES, PLAN_STATUS, isLinkUrl, listConfig, type Category, type CustomList, type Entry, type Tier } from '@media-tracker/shared';

const SOURCES = ['anilist', 'kitsu', 'tmdb', 'wiki', 'tvmaze', 'deezer', 'itunes', 'spotify', 'openlibrary', 'steam', 'igdb', 'youtube'];
const LOOKUP_STATES = ['ok', 'not_found', 'pending'];
const DETAILS_STATES = ['none', 'filled', 'needs_review'];
const DATE_RE = /^(\d{4}|\d{4}-\d{2}-\d{2})$/;

/** The built-in lists (custom lists are checked against their owner's: lists/sql.ts isListOf). */
export const CATEGORIES: Category[] = [...BUILTIN_CATEGORIES];

export type EntryFields = Partial<
  Pick<
    Entry,
    | 'title' | 'typedTitle' | 'status' | 'rating' | 'genres' | 'creator' | 'album' | 'coverUrl' | 'notes'
    | 'releaseDate' | 'synopsis' | 'lengthLabel' | 'origin' | 'detailsState' | 'isPrivate' | 'notesPrivate'
    | 'source' | 'sourceId' | 'lookupState' | 'scoreLocked' | 'progressTotal' | 'startedAt' | 'finishedAt' | 'rewatches' | 'link'
  >
> & { tier?: Tier; progress?: number };

export type EntryValidation = { ok: true; value: EntryFields } | { ok: false };
export type SeasonFields = { label?: string; rating?: number | null; notes?: string; tier?: Tier; scoreLocked?: boolean };
export type SeasonValidation = { ok: true; value: SeasonFields } | { ok: false };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** null or a finite number 0-10 with at most 2 decimals. */
export function isValidRating(r: unknown): r is number | null {
  if (r === null) return true;
  if (typeof r !== 'number' || !Number.isFinite(r) || r < 0 || r > 10) return false;
  return Math.abs(r * 100 - Math.round(r * 100)) < 1e-9;
}

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** A rating tier: 0 (bottom) … 3 (top). Clearing a rating is `rating: null`, never `tier: null`. */
export const isTier = (v: unknown): v is Tier => v === 0 || v === 1 || v === 2 || v === 3;

function isCoverUrl(v: unknown): boolean {
  if (!isStr(v, 2000)) return false;
  if (v === '') return true;
  try {
    const p = new URL(v).protocol;
    return p === 'http:' || p === 'https:';
  } catch {
    return false;
  }
}

/** null, or a real calendar day 'YYYY-MM-DD' from 1900 to a year from now (a plan may sit a little ahead; nothing far). */
export function isValidDay(v: unknown, now = Date.now()): v is string | null {
  if (v === null) return true;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== v) return false;
  return v >= '1900-01-01' && t <= now + 366 * 86_400_000;
}

const isProgressInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= PROGRESS_MAX;

// key -> validator for the simple, category-independent fields.
const FIELD_CHECKS: Record<string, (v: unknown) => boolean> = {
  typedTitle: (v) => isStr(v, 300),
  genres: (v) => isStr(v, 300),
  creator: (v) => isStr(v, 300),
  album: (v) => isStr(v, 300),
  origin: (v) => isStr(v, 300),
  lengthLabel: (v) => isStr(v, 300),
  notes: (v) => isStr(v, 5000),
  synopsis: (v) => isStr(v, 5000),
  coverUrl: isCoverUrl,
  releaseDate: (v) => typeof v === 'string' && (v === '' || DATE_RE.test(v)),
  detailsState: (v) => typeof v === 'string' && DETAILS_STATES.includes(v),
  lookupState: (v) => typeof v === 'string' && LOOKUP_STATES.includes(v),
  isPrivate: (v) => typeof v === 'boolean',
  notesPrivate: (v) => typeof v === 'boolean',
  source: (v) => v === null || (typeof v === 'string' && SOURCES.includes(v)),
  sourceId: (v) => v === null || isStr(v, 300),
  rating: isValidRating,
  tier: isTier,
  scoreLocked: (v) => typeof v === 'boolean',
  progress: isProgressInt,
  progressTotal: (v) => v === null || isProgressInt(v),
  startedAt: (v) => isValidDay(v),
  finishedAt: (v) => isValidDay(v),
  rewatches: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= REWATCHES_MAX,
  link: isLinkUrl,
};

/**
 * Validates a create/patch body. Unknown keys (and server-owned ones such as
 * id, userId, category, importId, createdAt) are dropped. Any bad value fails.
 * `category` is the entry's category (from the body on create, the row on patch); `lists` the owner's custom lists.
 */
export function validateEntryInput(input: unknown, mode: 'create' | 'patch', category: Category, lists: readonly CustomList[] = []): EntryValidation {
  if (!isPlainObject(input)) return { ok: false };
  const out: Record<string, unknown> = {};

  if (mode === 'create' || 'title' in input) {
    const t = input.title;
    if (!isStr(t, 300) || t.trim() === '') return { ok: false };
    out.title = t;
  }
  for (const [key, check] of Object.entries(FIELD_CHECKS)) {
    if (!(key in input)) continue;
    if (!check(input[key])) return { ok: false };
    out[key] = input[key];
  }
  if ('status' in input) {
    const s = input.status;
    if (s !== null && !(typeof s === 'string' && (STATUSES as readonly string[]).includes(s))) return { ok: false };
    const cfg = listConfig(category, lists);
    // A list without statuses takes only "Plan to …" (Albums, Songs, custom lists with it on; Dan, 2026-12-09).
    if (s !== null && !cfg.hasStatus && !(cfg.hasPlan && s === PLAN_STATUS)) return { ok: false };
    out.status = s;
  }
  // There, a rating means you've listened to (tried…) it: it comes off the plan.
  if (typeof out.rating === 'number' && !listConfig(category, lists).hasStatus) out.status = null;
  // Both sent together: the count may not pass the total. (A patch sending one is checked against the stored other.)
  if (typeof out.progress === 'number' && typeof out.progressTotal === 'number' && out.progress > out.progressTotal) return { ok: false };
  return { ok: true, value: out as EntryFields };
}

export function validateSeasonInput(input: unknown): SeasonValidation {
  if (!isPlainObject(input)) return { ok: false };
  const out: SeasonFields = {};
  if ('label' in input) {
    if (!isStr(input.label, 100)) return { ok: false };
    out.label = input.label;
  }
  if ('rating' in input) {
    if (!isValidRating(input.rating)) return { ok: false };
    out.rating = input.rating;
  }
  if ('notes' in input) {
    if (!isStr(input.notes, 5000)) return { ok: false };
    out.notes = input.notes;
  }
  if ('tier' in input) {
    if (!isTier(input.tier)) return { ok: false };
    out.tier = input.tier;
  }
  if ('scoreLocked' in input) {
    if (typeof input.scoreLocked !== 'boolean') return { ok: false };
    out.scoreLocked = input.scoreLocked;
  }
  return { ok: true, value: out };
}
