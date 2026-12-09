import { customListOf, type CustomList, type StatusWords } from './customLists';
import { CATEGORY_CONFIG, isBuiltinCategory, type BuiltinCategory, type Category, type Status } from './types';

type Verbs = { active: string; again: string; plan: string; done?: string };

const READ: Verbs = { active: 'Reading', again: 'Rereading', plan: 'Plan to read' };
const PLAY: Verbs = { active: 'Playing', again: 'Replaying', plan: 'Plan to play' };

const VERBS: Partial<Record<BuiltinCategory, Verbs>> = {
  games: PLAY,
  books: READ,
  manga: READ,
  // Videos keep the watch wording; only a finished one says Watched.
  youtube: { active: 'Watching / In Progress', again: 'Rewatching', plan: 'Plan to watch', done: 'Watched' },
};

/** A custom list's chosen words ('watch' keeps the stored wording, like Anime and TV). */
const WORDS: Record<StatusWords, Verbs | undefined> = {
  watch: undefined,
  read: READ,
  play: PLAY,
  try: { active: 'Trying', again: 'Going again', plan: 'Want to try', done: 'Been' },
};

/**
 * What to show the user for a stored status on a given list. Display only: the stored value
 * (STATUSES), the API, URL filters and imports never change. Anime, TV and lists without a Status
 * column keep the stored wording. A custom list's words come from `lists` (its owner's custom lists).
 */
export function statusLabel(status: Status, category: Category, lists?: Iterable<CustomList> | ReadonlyMap<string, CustomList>): string {
  // A list with only a "Plan to …" list (Albums, Songs, a custom list without statuses): its own verb (Dan, 2026-12-09).
  const only = planOnlyVerb(category, lists);
  if (only !== null) return status === 'Plan to watch' ? `Plan to ${only}` : status;
  // A custom list with statuses and its own plan words ("Plan to eat"; Dan, 2026-12-09).
  const own = ownPlanVerb(category, lists);
  if (own !== null && status === 'Plan to watch') return `Plan to ${own}`;
  const v = isBuiltinCategory(category) ? VERBS[category] : WORDS[customListOf(category, lists)?.statusWords ?? 'watch'];
  if (!v) return status;
  switch (status) {
    case 'Watching / In Progress': return v.active;
    case 'Rewatching': return v.again;
    case 'Plan to watch': return v.plan;
    case 'Completed': return v.done ?? status;
    default: return status;
  }
}

/** The verb of a list that has a "Plan to …" list but no statuses ("listen"), else null. */
export function planOnlyVerb(category: Category, lists?: Iterable<CustomList> | ReadonlyMap<string, CustomList>): string | null {
  if (isBuiltinCategory(category)) return CATEGORY_CONFIG[category].hasStatus ? null : CATEGORY_CONFIG[category].planVerb;
  const l = customListOf(category, lists);
  return l && !l.hasStatus && l.hasPlan ? l.planVerb || 'try' : null;
}

/** A custom list with statuses whose "Plan to …" has its own verb (hasPlan on a list with statuses), else null. */
export function ownPlanVerb(category: Category, lists?: Iterable<CustomList> | ReadonlyMap<string, CustomList>): string | null {
  if (isBuiltinCategory(category)) return null;
  const l = customListOf(category, lists);
  return l && l.hasStatus && l.hasPlan && l.planVerb ? l.planVerb : null;
}

/** The verb a custom list's status words give "Plan to …" ("Want to try" → "try"). */
export const familyPlanVerb = (w: StatusWords): string => w;

/** The words of a feed line around the title: "<who> <verb> <title><suffix>". */
export interface StatusSentence { verb: string; suffix: string }

type Family = 'watch' | 'read' | 'play' | 'try';

function familyOf(category: Category, lists?: Iterable<CustomList> | ReadonlyMap<string, CustomList>): Family {
  if (isBuiltinCategory(category)) return category === 'games' ? 'play' : category === 'books' || category === 'manga' ? 'read' : 'watch';
  return customListOf(category, lists)?.statusWords ?? 'watch';
}

/**
 * How the Activity feed phrases a status change ("started Elden Ring", "finished Frieren", "dropped X",
 * "wants to read X"). `own` picks "You want to" over "Ren wants to". Display only, like statusLabel.
 */
export function statusSentence(
  status: Status,
  category: Category,
  own: boolean,
  lists?: Iterable<CustomList> | ReadonlyMap<string, CustomList>,
): StatusSentence {
  const only = planOnlyVerb(category, lists) ?? ownPlanVerb(category, lists);
  if (only !== null && status === 'Plan to watch') return { verb: `${own ? 'want' : 'wants'} to ${only}${only === 'listen' ? ' to' : ''}`, suffix: '' };
  const f = familyOf(category, lists);
  switch (status) {
    case 'Watching / In Progress': return { verb: 'started', suffix: '' };
    case 'Rewatching':
      return f === 'play' ? { verb: own ? 'are replaying' : 'is replaying', suffix: '' }
        : f === 'try' ? { verb: own ? 'are going back to' : 'is going back to', suffix: '' }
        : { verb: f === 'read' ? 'started rereading' : 'started rewatching', suffix: '' };
    case 'Completed': return { verb: 'finished', suffix: '' };
    case 'Dropped': return { verb: 'dropped', suffix: '' };
    case 'Plan to watch': return { verb: `${own ? 'want' : 'wants'} to ${f === 'watch' ? 'watch' : f === 'read' ? 'read' : f === 'play' ? 'play' : 'try'}`, suffix: '' };
    default: return { verb: 'put', suffix: ' on hold' };
  }
}
