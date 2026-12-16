// Release calendar (route /calendar; Dan, 2026-12-16): what's coming up on your lists, by day. Next episodes of the anime
// you're watching (AniList, from this device), and any title with a release date ahead that you haven't finished or dropped.
import type { Category, Entry } from '@media-tracker/shared';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { useNextEpisodes } from '../../data/airing';
import { useAllEntries } from '../../data/useEntries';
import { CoverImage } from '../../design/components/CoverImage';
import { EmptyState } from '../../design/components/EmptyState';
import { listCfg, listLabel } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import { PageHeader } from '../../shell/PageHeader';
import { useEnabledLists } from '../../shell/useLists';
import '../../design/calendar.css';

const DONE = new Set(['Completed', 'Dropped']);
/** How far ahead it looks. */
const HORIZON_DAYS = 366;

export interface CalItem { key: string; day: string; time: number; entry: Entry; line: string }

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Upcoming items, soonest first. Release dates are whole days ('YYYY-MM-DD'); episodes have a time. */
export function calendarItems(entries: Entry[], next: Map<string, { episode: number; airingAt: number }>, now = new Date()): CalItem[] {
  const today = dayKey(now);
  const until = dayKey(new Date(now.getTime() + HORIZON_DAYS * 86_400_000));
  const out: CalItem[] = [];
  for (const e of entries) {
    const n = next.get(e.id);
    if (n) {
      const at = new Date(n.airingAt * 1000);
      out.push({ key: `ep-${e.id}`, day: dayKey(at), time: at.getTime(), entry: e, line: `Episode ${n.episode} · ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` });
      continue;
    }
    if (e.status && DONE.has(e.status)) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.releaseDate) || e.releaseDate < today || e.releaseDate > until) continue;
    const [y, m, d] = e.releaseDate.split('-').map(Number) as [number, number, number];
    out.push({ key: `rel-${e.id}`, day: e.releaseDate, time: new Date(y, m - 1, d).getTime(), entry: e, line: `${listLabel(e.category)} · out` });
  }
  return out.filter((i) => i.day >= today).sort((a, b) => a.time - b.time);
}

function dayTitle(day: string, now = new Date()): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  const diff = Math.round((date.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', ...(y !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

export function CalendarScreen() {
  const enabled = useEnabledLists();
  const lists = useMemo<Category[]>(() => enabled.filter((c) => c !== 'youtube'), [enabled]);
  const { data, isPending } = useAllEntries(lists);
  const next = useNextEpisodes(lists.includes('anime'));
  const items = useMemo(() => calendarItems(lists.flatMap((c) => data[c] ?? []), next), [data, lists, next]);
  const days = useMemo(() => {
    const m = new Map<string, CalItem[]>();
    for (const i of items) m.set(i.day, [...(m.get(i.day) ?? []), i]);
    return [...m];
  }, [items]);

  return (
    <div className="screen">
      <PageHeader title="Calendar" sub="New episodes and releases on your lists" backTo="/" backUsesHistory />
      <div className="screen__body calendar-page">
        {isPending && items.length === 0 ? (
          <div className="calendar__loading" aria-busy="true" />
        ) : days.length === 0 ? (
          <EmptyState icon="calendar" title="Nothing coming up"
            body="Titles you're watching that are still airing, and anything on your lists with a release date ahead, show up here." />
        ) : (
          days.map(([day, list]) => (
            <section key={day} className="calendar__day" aria-labelledby={`cal-${day}`}>
              <h2 id={`cal-${day}`} className="calendar__date">{dayTitle(day)}</h2>
              <ul className="plain-list stack-10">
                {list.map((i) => (
                  <li key={i.key}>
                    <Link className="calendar__item" to={`/entry/${i.entry.id}`} state={backState('Calendar')}>
                      <CoverImage src={i.entry.coverUrl} alt="" square={listCfg(i.entry.category).square} width={48} />
                      <span className="calendar__text">
                        <span className="calendar__title">{i.entry.title}</span>
                        <span className="calendar__line">{i.line}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
