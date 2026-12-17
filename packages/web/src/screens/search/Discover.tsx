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

function DiscoverRow({ category, info, showList }: { category: BuiltinCategory; info: LookupInfo; showList: boolean }) {
  const meta = metaOf(info);
  return (
    <li className="entry-card entry-card--ok discover-row">
      <Link className="entry-card__link" {...resultLink(category, info)}>
        <span aria-hidden="true"><CoverImage src={info.cover} alt={`${info.title} cover`} square={listCfg(category).square} /></span>
        <div className="entry-card__text">
          <span className="entry-card__title" data-role="title">{info.title}</span>
          {meta && <span className="entry-card__meta">{meta}</span>}
        </div>
        {showList && <span className="discover-row__list">{listLabel(category)}</span>}
      </Link>
    </li>
  );
}

export function DiscoverSection({ term, filter, onFilter }: { term: string; filter: DiscoverFilter; onFilter: (f: DiscoverFilter) => void }) {
  const groups = useDiscover(term, filter);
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
              {rows.map((info) => <DiscoverRow key={`${info.source}:${info.sourceId}`} category={g.category} info={info} showList={false} />)}
            </ul>
          </div>
        );
      })}
      {loading && <div aria-busy="true" className="stack-10"><SkeletonRow /><SkeletonRow /></div>}
      {!loading && shown.length === 0 && (
        <p className="search-hint">{failedAll ? "Couldn't reach the databases. Try again in a moment." : `Nothing found for “${term.trim()}”.`}</p>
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

export function TrendingRows() {
  const rows = useTrending(useEnabledLists());
  return (
    <>
      <ComingUp />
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
