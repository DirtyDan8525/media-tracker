// Release calendar (route /calendar; Dan, 2026-12-16, 2026-12-17): what's coming up, by day. From your lists: next
// episodes of what you're watching and titles with a release date ahead. Coming next (from everything you've watched,
// Dropped aside): anime sequels and new seasons (AniList), your TV shows' new episodes (TVmaze), movie sequels (TMDB).
// Dates not set yet go by month or year, then "Date not announced".
import { PLAN_STATUS, type BuiltinCategory, type Category, type Entry, type LookupInfo } from '@media-tracker/shared';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { hideItem, isTucked, showEverything, snoozeItem, unhideItem, useCalendarPrefs } from '../../data/calendarPrefs';
import { useAddToMine } from '../../data/social';
import { Button } from '../../design/components/Button';
import { IconButton } from '../../design/components/IconButton';
import { Sheet } from '../../design/components/Sheet';
import { useToast } from '../../design/components/Toast';
import { useNextEpisodes } from '../../data/airing';
import { discoverPath, rememberPick } from '../../data/discover';
import { useComingNext, type ComingNext } from '../../data/upcoming';
import { useAllEntries } from '../../data/useEntries';
import { CoverImage } from '../../design/components/CoverImage';
import { EmptyState } from '../../design/components/EmptyState';
import { listCfg, listLabel, statusText } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import { PageHeader } from '../../shell/PageHeader';
import { useEnabledLists } from '../../shell/useLists';
import '../../design/calendar.css';

const DONE = new Set(['Completed', 'Dropped']);
const HORIZON_DAYS = 366;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** day: 'YYYY-MM-DD', 'YYYY-MM' (month known), 'YYYY' (year known) or 'tba'. */
export interface CalItem {
  key: string; day: string; sort: number; title: string; cover: string; category: Category; line: string;
  /** Your title, or a Discover preview for one you don't have. */
  entryId?: string; preview?: { category: BuiltinCategory; info: LookupInfo };
  /** New on the way, rather than a date on your own title. */
  next?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Sort position: a dated day at its start; a month after its dated days; a year after its months; TBA last. */
function sortOf(day: string): number {
  if (day === 'tba') return Number.MAX_SAFE_INTEGER;
  const [y, m, d] = day.split('-').map(Number) as [number, number?, number?];
  if (d) return new Date(y, m! - 1, d).getTime();
  if (m) return new Date(y, m, 0, 23, 59).getTime() + 1;
  return new Date(y, 11, 31, 23, 59).getTime() + 2;
}

/** Your own titles: next episodes of what you're watching, and release dates ahead on anything not finished or dropped. */
export function calendarItems(entries: Entry[], next: Map<string, { episode: number; airingAt: number }>, now = new Date()): CalItem[] {
  const today = dayKey(now);
  const until = dayKey(new Date(now.getTime() + HORIZON_DAYS * 86_400_000));
  const out: CalItem[] = [];
  for (const e of entries) {
    const base = { title: e.title, cover: e.coverUrl, category: e.category, entryId: e.id };
    const n = next.get(e.id);
    if (n) {
      const at = new Date(n.airingAt * 1000);
      out.push({ ...base, key: `ep-${e.id}`, day: dayKey(at), sort: at.getTime(), line: `Episode ${n.episode} · ${time(at)}` });
      continue;
    }
    if (e.status && DONE.has(e.status)) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.releaseDate) || e.releaseDate < today || e.releaseDate > until) continue;
    out.push({ ...base, key: `rel-${e.id}`, day: e.releaseDate, sort: sortOf(e.releaseDate), line: `${listLabel(e.category)} · out` });
  }
  return out.filter((i) => i.day >= today).sort((a, b) => a.sort - b.sort);
}

/** Coming next: sequels and new seasons of what you've watched. TV shows already in `ownEntries` are left to those. */
export function comingNextItems(c: Pick<ComingNext, 'anime' | 'tv' | 'movies'>, ownEntries: Set<string>, now = new Date()): CalItem[] {
  const today = dayKey(now);
  const out: CalItem[] = [];
  for (const { item, from } of c.anime) {
    const s = item.start;
    let day = 'tba';
    let line = `Sequel to ${from.title}`;
    if (item.status === 'RELEASING' && item.nextAiringAt) {
      const at = new Date(item.nextAiringAt * 1000);
      day = dayKey(at);
      line = `Airing now · Episode ${item.nextEpisode ?? '?'} · ${time(at)} · sequel to ${from.title}`;
    } else if (s) {
      day = s.day && s.month ? `${s.year}-${pad(s.month)}-${pad(s.day)}` : s.month ? `${s.year}-${pad(s.month)}` : String(s.year);
    }
    out.push({ key: `aseq-${item.info.sourceId}`, day, sort: sortOf(day), title: item.info.title, cover: item.info.cover, category: 'anime', line, next: true,
      preview: { category: 'anime', info: item.info } });
  }
  for (const { item, from } of c.tv) {
    if (ownEntries.has(from.id)) continue;
    const at = item.at ? new Date(item.at * 1000) : null;
    const tvDay = item.date || 'tba';
    out.push({ key: `tv-${from.id}`, day: tvDay, sort: at ? at.getTime() : sortOf(tvDay), title: from.title, cover: from.coverUrl, category: 'tv',
      line: at ? `${item.label} · ${time(at)}` : item.label, entryId: from.id, next: true });
  }
  for (const { item, from } of c.movies) {
    if (!item.info) continue;
    const day = item.date || 'tba';
    out.push({ key: `mseq-${item.info.sourceId}`, day, sort: sortOf(day), title: item.info.title, cover: item.info.cover, category: 'movies',
      line: `Sequel to ${from.title}`, next: true, preview: { category: 'movies', info: item.info } });
  }
  // Partial dates compare by what they say: '2027-01' stays while January 2027 hasn't ended.
  return out.filter((i) => i.day === 'tba' || i.day >= today.slice(0, i.day.length));
}

function dayTitle(day: string, now = new Date()): string {
  if (day === 'tba') return 'Date not announced';
  const [y, m, d] = day.split('-').map(Number) as [number, number?, number?];
  if (!m) return `${y} · date to be announced`;
  if (!d) return `${MONTHS[m - 1]} ${y} · day to be announced`;
  const date = new Date(y, m - 1, d);
  const diff = Math.round((date.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', ...(y !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** Everything the calendar shows, soonest first (also Search's "Coming up for you" row). */
export function useCalendar() {
  const enabled = useEnabledLists();
  const lists = useMemo<Category[]>(() => enabled.filter((c) => c !== 'youtube'), [enabled]);
  const { data, isPending } = useAllEntries(lists);
  const next = useNextEpisodes(lists.includes('anime'));
  const coming = useComingNext(data.anime ?? [], data.tv ?? [], data.movies ?? [], !isPending);
  const prefs = useCalendarPrefs();
  const all = useMemo(() => {
    const mine = calendarItems(lists.flatMap((c) => data[c] ?? []), next);
    const ownEntries = new Set(mine.map((i) => i.entryId!).filter(Boolean));
    return [...mine, ...comingNextItems(coming, ownEntries)].sort((a, b) => a.sort - b.sort);
  }, [data, lists, next, coming]);
  // Hidden and snoozed items stay out everywhere (the calendar and Search's row).
  const items = useMemo(() => all.filter((i) => !isTucked(prefs, i.key)), [all, prefs]);
  return { items, coming, isPending, tucked: all.length - items.length };
}

/** "Today", "Sat, Jan 9", "Apr 2027", "2027", "TBA": a short date for a card. */
export function shortDay(day: string, now = new Date()): string {
  if (day === 'tba') return 'TBA';
  const [y, m, d] = day.split('-').map(Number) as [number, number?, number?];
  if (!m) return String(y);
  if (!d) return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const t = dayTitle(day, now);
  if (t === 'Today' || t === 'Tomorrow') return t;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(y !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

export function CalendarScreen() {
  const { items, coming, isPending, tucked } = useCalendar();
  const [menu, setMenu] = useState<CalItem | null>(null);
  const days = useMemo(() => {
    const m = new Map<string, CalItem[]>();
    for (const i of items) m.set(i.day, [...(m.get(i.day) ?? []), i]);
    return [...m];
  }, [items]);

  return (
    <div className="screen">
      <PageHeader title="Calendar" sub="New seasons, sequels, episodes and releases for what's on your lists" backTo="/" backUsesHistory />
      <div className="screen__body calendar-page">
        <p className="calendar__checking" role="status">
          {coming.loading ? 'Checking your lists for sequels and new seasons… ' : 'Checked '}
          {`${coming.checked.anime} of ${coming.animeTotal} anime (found on AniList), ${coming.checked.tv} TV shows and ${coming.checked.movies} movies (TMDB).`}
          {coming.animeRun && ` Anime: ${coming.animeRun.found} upcoming found in ${coming.animeRun.requests} AniList requests${coming.animeRun.refused ? `, ${coming.animeRun.refused} refused` : ''}${coming.animeRun.complete ? '.' : ', stopped early (tries the rest again in 20 minutes).'}${coming.animeRun.error ? ` AniList said: ${coming.animeRun.error}` : ''}`}
          {coming.failed.includes('anime') && ` Couldn't get anime sequels from AniList${coming.aniListError ? ` (AniList said: ${coming.aniListError})` : ''}. Try again in a few minutes.`}
          {coming.failed.includes('tv') && " Some TV and movie checks didn't answer."}
          {!coming.loading && coming.animeTotal > coming.checked.anime && (
            <>{' '}<Link to="/fix-matches" state={backState('Calendar')} className="link-btn">Fix matches</Link> to check the rest.</>
          )}
        </p>
        {isPending && items.length === 0 ? (
          <div className="calendar__loading" aria-busy="true" />
        ) : days.length === 0 ? (
          !coming.loading && (
            <EmptyState icon="calendar" title="Nothing coming up"
              body="New seasons and sequels of what you've watched, episodes of what you're watching, and titles with a release date ahead show up here." />
          )
        ) : (
          days.map(([day, list]) => (
            <section key={day} className="calendar__day" aria-labelledby={`cal-${day}`}>
              <h2 id={`cal-${day}`} className="calendar__date">{dayTitle(day)}</h2>
              <ul className="plain-list stack-10">
                {list.map((i) => (
                  <li key={i.key} className="calendar__row">
                    <Link className={`calendar__item${i.next ? ' calendar__item--next' : ''}`}
                      to={i.entryId ? `/entry/${i.entryId}` : discoverPath(i.preview!.category, i.preview!.info)}
                      state={i.entryId ? backState('Calendar') : { ...backState('Calendar'), discover: i.preview }}
                      onClick={() => { if (i.preview) rememberPick(i.preview.category, i.preview.info); }}>
                      <CoverImage src={i.cover} alt="" square={listCfg(i.category).square} width={48} />
                      <span className="calendar__text">
                        <span className="calendar__title">{i.title}</span>
                        <span className="calendar__line">{i.line}</span>
                      </span>
                      {i.next && <span className="calendar__badge">{i.entryId ? 'New' : 'Not on your list'}</span>}
                    </Link>
                    <IconButton icon="more" look="plain" label={`Options for ${i.title}`} className="calendar__more" onClick={() => setMenu(i)} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {tucked > 0 && (
          <p className="calendar__tucked">
            {tucked === 1 ? '1 item hidden or snoozed.' : `${tucked} items hidden or snoozed.`}{' '}
            <button type="button" className="link-btn" onClick={showEverything}>Show them again</button>
          </p>
        )}
      </div>
      {menu && <ItemMenu item={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** ⋯ on a calendar item: Add to Plan to watch (a title you don't have), Snooze, Hide. Hide can be undone from the toast. */
function ItemMenu({ item, onClose }: { item: CalItem; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const addToMine = useAddToMine();
  const [busy, setBusy] = useState(false);
  const preview = !item.entryId ? item.preview : undefined;
  const plan = preview && listCfg(preview.category).hasPlan ? statusText(PLAN_STATUS, preview.category) : null;
  const done = (text: string, undo = true) => {
    toast.show(text, undo ? { label: 'Undo', onClick: () => unhideItem(item.key) } : undefined);
    onClose();
  };
  async function addPlan() {
    if (!preview) return;
    setBusy(true);
    try {
      const i = preview.info;
      const r = await addToMine({
        category: preview.category, title: i.title, creator: i.creator, album: i.album ?? '', coverUrl: i.cover, genres: i.genres,
        releaseDate: '', synopsis: '', lengthLabel: '', origin: '', source: i.source, sourceId: i.sourceId ?? null, detailsState: 'none',
      }, { plan: true });
      toast.show(r.duplicate ? 'Already on your list' : `Added to ${plan ?? listLabel(preview.category)}`, { label: 'Open', onClick: () => navigate(`/entry/${r.entryId}`) });
      onClose();
    } catch {
      toast.show("Couldn't add it. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open title={item.title} onClose={onClose}>
      <div className="calendar__menu">
        {preview && (
          <Button variant="primary" disabled={busy} onClick={() => void addPlan()}>{busy ? 'Adding…' : `Add to ${plan ?? listLabel(preview.category)}`}</Button>
        )}
        <Button onClick={() => { snoozeItem(item.key, 7); done('Snoozed for a week'); }}>Snooze for a week</Button>
        <Button onClick={() => { snoozeItem(item.key, 30); done('Snoozed for a month'); }}>Snooze for a month</Button>
        <Button onClick={() => { hideItem(item.key); done(`Hid ${item.title}`); }}>Hide it</Button>
      </div>
    </Sheet>
  );
}
