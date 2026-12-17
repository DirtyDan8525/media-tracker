import { normTitle, PLAN_STATUS } from '@media-tracker/shared';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAddToMine } from '../../data/social';
import { useAllEntries } from '../../data/useEntries';
import { useToast } from '../../design/components/Toast';
import { statusText } from '../../lists/registry';
import { useOpenAdd } from '../../shell/AddHost';
// Search → Discover (Dan, 2026-12-16): database matches under your lists and people, and trending rows before you type.
import type { BuiltinCategory, LookupInfo } from '@media-tracker/shared';
import { useRef } from 'react';
import { Link } from 'react-router';
import { ALL_LIMIT, DISCOVER_FILTERS, discoverPath, rememberPick, useDiscover, useTrending, type DiscoverFilter } from '../../data/discover';
import { CoverImage } from '../../design/components/CoverImage';
import { Icon } from '../../design/components/Icon';
import { SkeletonRow } from '../../design/components/Skeleton';
import { listCfg, listLabel } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import { useEnabledLists } from '../../shell/useLists';
import '../../design/discover.css';
import { shortDay, useCalendar } from '../calendar/CalendarScreen';

function resultLink(category: BuiltinCategory, info: LookupInfo) {
  return {
    to: discoverPath(category, info),
    state: { ...backState('Search'), discover: { category, info } },
    onClick: () => rememberPick(category, info),
  };
}

/** The line under a result's title: the source's own sub line, else the creator. */
const metaOf = (info: LookupInfo): string => info.sub || info.creator || '';

/** Which of your titles a result is (same source id, else the same title on that list), for "On your list". */
function useOwned(categories: BuiltinCategory[]): (category: BuiltinCategory, info: LookupInfo) => string | null {
  const { data } = useAllEntries(categories);
  return useMemo(() => {
    const bySource = new Map<string, string>();
    const byTitle = new Map<string, string>();
    for (const c of categories) {
      for (const e of data[c] ?? []) {
        if (e.source && e.sourceId) bySource.set(`${c}|${e.source}:${e.sourceId}`, e.id);
        byTitle.set(`${c}|${normTitle(e.title)}`, e.id);
      }
    }
    return (category, info) => bySource.get(`${category}|${info.source}:${info.sourceId}`) ?? byTitle.get(`${category}|${normTitle(info.title)}`) ?? null;
  }, [categories, data]);
}

/**
 * One result. + adds it straight away (Dan, 2026-12-17: friends add from Search): to Plan to … on lists that have it,
 * else to the list; a title you have shows "On your list" and opens yours.
 */
function DiscoverRow({ category, info, showList, owned }: { category: BuiltinCategory; info: LookupInfo; showList: boolean; owned: string | null }) {
  const meta = metaOf(info);
  const addToMine = useAddToMine();
  const toast = useToast();
  const navigate = useNavigate();
  const [state, setState] = useState<'idle' | 'busy' | 'added'>('idle');
  const [added, setMine] = useState<string | null>(null);
  const mine = added ?? owned;
  const cfg = listCfg(category);
  const plan = cfg.hasPlan;
  const where = plan ? statusText(PLAN_STATUS, category) : listLabel(category);
  async function quickAdd() {
    setState('busy');
    try {
      const r = await addToMine({
        category, title: info.title, creator: info.creator, album: info.album ?? '', coverUrl: info.cover, genres: info.genres,
        releaseDate: '', synopsis: '', lengthLabel: '', origin: '', source: info.source, sourceId: info.sourceId ?? null, detailsState: 'none',
      }, { plan });
      setMine(r.entryId);
      setState('added');
      toast.show(r.duplicate ? 'Already on your list' : `Added to ${where}`, { label: 'Open', onClick: () => navigate(`/entry/${r.entryId}`) });
    } catch {
      setState('idle');
      toast.show("Couldn't add it. Try again.");
    }
  }
  return (
    <li className="entry-card entry-card--ok discover-row">
      <Link className="entry-card__link" {...resultLink(category, info)}>
        <span aria-hidden="true"><CoverImage src={info.cover} alt={`${info.title} cover`} square={cfg.square} /></span>
        <div className="entry-card__text">
          <span className="entry-card__title" data-role="title">{info.title}</span>
          {meta && <span className="entry-card__meta">{meta}</span>}
        </div>
        {showList && <span className="discover-row__list">{listLabel(category)}</span>}
      </Link>
      {mine ? (
        <Link className="discover-row__mine" to={`/entry/${mine}`} state={backState('Search')} aria-label={`${info.title} is on your list. Open it`}>
          <Icon name="check" size={16} />{state === 'added' ? 'Added' : 'On your list'}
        </Link>
      ) : (
        <button type="button" className="discover-row__add" disabled={state === 'busy'} onClick={() => void quickAdd()}
          aria-label={`Add ${info.title} to ${where}`} title={`Add to ${where}`}>
          <Icon name="plus" size={20} />
        </button>
      )}
    </li>
  );
}

export function DiscoverSection({ term, filter, onFilter }: { term: string; filter: DiscoverFilter; onFilter: (f: DiscoverFilter) => void }) {
  const groups = useDiscover(term, filter);
  const owned = useOwned(useMemo(() => groups.map((g) => g.category), [groups.map((g) => g.category).join(',')]));
  const openAdd = useOpenAdd();
  if (groups.length === 0) return null;
  const single = groups.length === 1;
  const loading = groups.some((g) => g.loading);
  const shown = groups.filter((g) => g.results.length > 0);
  const failedAll = groups.every((g) => g.failed);
  return (
    <section aria-labelledby="search-discover" className="search-group discover">
      <h2 id="search-discover" className="search-group__title">Discover</h2>
      <div className="quick-chips discover__chips" role="group" aria-label="Discover in">
        {DISCOVER_FILTERS.map((f) => (
          <button key={f.value} type="button" className={`btn btn--chip quick-chip${filter === f.value ? ' is-active' : ''}`}
            aria-pressed={filter === f.value} onClick={() => onFilter(f.value)}>{f.label}</button>
        ))}
      </div>
      {shown.map((g) => {
        const rows = filter === 'all' ? g.results.slice(0, ALL_LIMIT) : g.results;
        return (
          <div key={g.category} className="discover__group">
            {!single && (
              <div className="discover__group-head">
                <h3 className="discover__group-title">{listLabel(g.category)}</h3>
                {filter === 'all' && g.results.length > ALL_LIMIT && (
                  <button type="button" className="link-btn discover__more" onClick={() => onFilter(filterOf(g.category))}>See all</button>
                )}
              </div>
            )}
            <ul className="stack-10 plain-list">
              {rows.map((info) => <DiscoverRow key={`${info.source}:${info.sourceId}`} category={g.category} info={info} showList={false} owned={owned(g.category, info)} />)}
            </ul>
          </div>
        );
      })}
      {loading && <div aria-busy="true" className="stack-10"><SkeletonRow /><SkeletonRow /></div>}
      {!loading && shown.length === 0 && (
        <p className="search-hint">{failedAll ? "Couldn't reach the databases. Try again in a moment." : `Nothing found for “${term.trim()}”.`}</p>
      )}
      {!loading && openAdd && (
        // Not in the databases (or not the right one): the usual Add form with the title typed in.
        <button type="button" className="discover__self" onClick={() => openAdd({ title: term.trim(), ...(single ? { category: groups[0]!.category } : {}) })}>
          <Icon name="plus" size={18} />
          <span>Not finding it? <b>Add “{term.trim()}” yourself</b></span>
        </button>
      )}
    </section>
  );
}

function filterOf(category: BuiltinCategory): DiscoverFilter {
  return category === 'albums' || category === 'songs' ? 'music' : (category as DiscoverFilter);
}

/** Before you type: what's trending, as cover rows you can swipe. */
/** Search before you type (Dan, 2026-12-17): what's coming next from your lists (the calendar's first few), then trending. */
function ComingUp() {
  const { items, coming } = useCalendar();
  const shown = items.filter((i) => i.day !== 'tba').slice(0, 12);
  if (shown.length === 0 && !coming.loading) return null;
  return (
    <section aria-labelledby="coming-up" className="search-group trending coming-up">
      <div className="discover__group-head">
        <h2 id="coming-up" className="search-group__title">Coming up for you</h2>
        <Link className="link-btn discover__more" to="/calendar" state={backState('Search')}>See all</Link>
      </div>
      {shown.length === 0 ? (
        <div aria-busy="true" className="trending__row trending__row--loading" />
      ) : (
        <ul className="trending__row plain-list">
          {shown.map((i) => (
            <li key={i.key} className="trending__item">
              <Link className="trending__link" to={i.entryId ? `/entry/${i.entryId}` : discoverPath(i.preview!.category, i.preview!.info)}
                state={i.entryId ? backState('Search') : { ...backState('Search'), discover: i.preview }}
                onClick={() => { if (i.preview) rememberPick(i.preview.category, i.preview.info); }}>
                <CoverImage src={i.cover} alt="" width={140} square={listCfg(i.category).square} fluid />
                <span className="coming-up__date">{shortDay(i.day)}</span>
                <span className="trending__title">{i.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** `comingUp`: the phone shows the calendar's first few here; PC has an Upcoming releases button in the header. */
export function TrendingRows({ comingUp = true }: { comingUp?: boolean }) {
  const rows = useTrending(useEnabledLists());
  return (
    <>
      {comingUp && <ComingUp />}
      {rows.map((row) => {
        if (!row.loading && row.results.length === 0) return null;
        const id = `trending-${row.category}`;
        return (
          <section key={row.category} aria-labelledby={id} className="search-group trending">
            <h2 id={id} className="search-group__title">{row.title}</h2>
            {row.loading ? (
              <div aria-busy="true" className="trending__row trending__row--loading" />
            ) : (
              <TrendingStrip category={row.category} results={row.results} />
            )}
          </section>
        );
      })}
    </>
  );
}

/** One swipeable row of covers; on PC, ‹ › buttons scroll it a page at a time (a mouse wheel can't scroll sideways). */
export function TrendingStrip({ category, results }: { category: BuiltinCategory; results: LookupInfo[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const page = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(200, el.clientWidth - 140), behavior: 'smooth' });
  };
  const square = listCfg(category).square;
  return (
    <div className="trending__strip">
      <button type="button" className="trending__page trending__page--prev" aria-label={`Scroll ${listLabel(category)} back`} onClick={() => page(-1)}>
        <Icon name="chevron" size={20} />
      </button>
      <ul ref={ref} className={`trending__row plain-list${square ? ' trending__row--square' : ''}`}>
        {results.map((info) => (
          <li key={`${info.source}:${info.sourceId}`} className="trending__item">
            <Link className="trending__link" {...resultLink(category, info)}>
              <CoverImage src={info.cover} alt="" width={140} square={square} fluid />
              <span className="trending__title">{info.title}</span>
              {square && info.creator && <span className="trending__sub">{info.creator}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" className="trending__page trending__page--next" aria-label={`Scroll ${listLabel(category)} on`} onClick={() => page(1)}>
        <Icon name="chevron" size={20} />
      </button>
    </div>
  );
}
