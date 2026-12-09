import { describe, expect, it } from 'vitest';
import { STATUSES, statusLabel, statusSentence, type Category, type CustomList } from '../src';

describe('statusLabel', () => {
  it('leaves anime and tv wording as stored', () => {
    for (const c of ['anime', 'tv'] as Category[]) for (const s of STATUSES) expect(statusLabel(s, c)).toBe(s);
  });
  it('uses play wording for games', () => {
    expect(statusLabel('Watching / In Progress', 'games')).toBe('Playing');
    expect(statusLabel('Rewatching', 'games')).toBe('Replaying');
    expect(statusLabel('Plan to watch', 'games')).toBe('Plan to play');
    for (const s of ['Completed', 'On Hold', 'Dropped'] as const) expect(statusLabel(s, 'games')).toBe(s);
  });
  it('uses read wording for books', () => {
    expect(statusLabel('Watching / In Progress', 'books')).toBe('Reading');
    expect(statusLabel('Rewatching', 'books')).toBe('Rereading');
    expect(statusLabel('Plan to watch', 'books')).toBe('Plan to read');
    for (const s of ['Completed', 'On Hold', 'Dropped'] as const) expect(statusLabel(s, 'books')).toBe(s);
  });
  it('uses read wording for manga', () => {
    expect(statusLabel('Watching / In Progress', 'manga')).toBe('Reading');
    expect(statusLabel('Rewatching', 'manga')).toBe('Rereading');
    expect(statusLabel('Plan to watch', 'manga')).toBe('Plan to read');
    for (const s of ['Completed', 'On Hold', 'Dropped'] as const) expect(statusLabel(s, 'manga')).toBe(s);
  });
  it('says Watched for a finished video and keeps the watch wording otherwise', () => {
    expect(statusLabel('Completed', 'youtube')).toBe('Watched');
    expect(statusLabel('Plan to watch', 'youtube')).toBe('Plan to watch');
    expect(statusLabel('Watching / In Progress', 'youtube')).toBe('Watching / In Progress');
    for (const s of ['On Hold', 'Dropped', 'Rewatching'] as const) expect(statusLabel(s, 'youtube')).toBe(s);
    expect(statusLabel('Completed', 'movies')).toBe('Completed');
  });
  it('keeps stored wording on movies (watch wording, like TV)', () => {
    for (const s of STATUSES) expect(statusLabel(s, 'movies')).toBe(s);
  });

  it('Albums and Songs have only "Plan to listen" (Dan, 2026-12-09); feed: "wants to listen to X"', () => {
    for (const c of ['albums', 'songs'] as Category[]) {
      expect(statusLabel('Plan to watch', c)).toBe('Plan to listen');
      expect(statusSentence('Plan to watch', c, false)).toEqual({ verb: 'wants to listen to', suffix: '' });
      expect(statusSentence('Plan to watch', c, true)).toEqual({ verb: 'want to listen to', suffix: '' });
    }
  });
});

describe('statusSentence', () => {
  const line = (st: Parameters<typeof statusSentence>[0], c: Category, own = false) => {
    const w = statusSentence(st, c, own);
    return `${w.verb} X${w.suffix}`;
  };
  it('started / finished / dropped on every list', () => {
    for (const c of ['anime', 'games', 'books', 'manga', 'youtube'] as Category[]) {
      expect(line('Watching / In Progress', c)).toBe('started X');
      expect(line('Completed', c)).toBe('finished X');
      expect(line('Dropped', c)).toBe('dropped X');
    }
  });
  it('uses the list verb for planning and going again, and agrees with You', () => {
    expect(line('Plan to watch', 'anime')).toBe('wants to watch X');
    expect(line('Plan to watch', 'manga')).toBe('wants to read X');
    expect(line('Plan to watch', 'games', true)).toBe('want to play X');
    expect(line('Rewatching', 'tv')).toBe('started rewatching X');
    expect(line('Rewatching', 'books')).toBe('started rereading X');
    expect(line('Rewatching', 'games')).toBe('is replaying X');
    expect(line('Rewatching', 'games', true)).toBe('are replaying X');
    expect(line('On Hold', 'anime')).toBe('put X on hold');
  });
});

describe('custom lists: Plan to … in their own words (Dan, 2026-12-09)', () => {
  const list = (over: Partial<CustomList>): CustomList => ({
    id: 'abc12345', key: 'c_abc12345', name: 'Restaurants', noun: 'restaurant', icon: '', creatorLabel: null, hasStatus: true, statusWords: 'try',
    hasPlan: false, planVerb: 'try', showTags: true, showYear: false, showGenres: false, showProgress: false, showLink: false,
    searchSource: null, createdAt: '', ...over,
  });
  it('with statuses: the status words until the list names its own ("Plan to eat"), other statuses unchanged', () => {
    expect(statusLabel('Plan to watch', 'c_abc12345', [list({})])).toBe('Want to try');
    const own = [list({ hasPlan: true, planVerb: 'eat' })];
    expect(statusLabel('Plan to watch', 'c_abc12345', own)).toBe('Plan to eat');
    expect(statusLabel('Watching / In Progress', 'c_abc12345', own)).toBe('Trying');
    expect(statusSentence('Plan to watch', 'c_abc12345', false, own)).toEqual({ verb: 'wants to eat', suffix: '' });
  });
  it('without statuses: only Plan to …, when switched on', () => {
    expect(statusLabel('Plan to watch', 'c_abc12345', [list({ hasStatus: false, hasPlan: true, planVerb: 'drink' })])).toBe('Plan to drink');
  });
});
