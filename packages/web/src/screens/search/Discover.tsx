// Search → Discover (Dan, 2026-12-16): database matches under your lists and people, and trending rows before you type.
import type { BuiltinCategory, LookupInfo } from '@media-tracker/shared';
import { Link } from 'react-router';
import { ALL_LIMIT, DISCOVER_FILTERS, discoverPath, rememberPick, useDiscover, useTrending, type DiscoverFilter } from '../../data/discover';
import { CoverImage } from '../../design/components/CoverImage';
import { SkeletonRow } from '../../design/components/Skeleton';
import { listCfg, listLabel } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import '../../design/discover.css';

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
export function TrendingRows() {
  const rows = useTrending(true);
  return (
    <>
      {rows.map((row) => {
        if (!row.loading && row.results.length === 0) return null;
        const id = `trending-${row.key}`;
        return (
          <section key={row.key} aria-labelledby={id} className="search-group trending">
            <h2 id={id} className="search-group__title">{row.title}</h2>
            {row.loading ? (
              <div aria-busy="true" className="trending__row trending__row--loading" />
            ) : (
              <ul className="trending__row plain-list">
                {row.results.map((info) => (
                  <li key={`${info.source}:${info.sourceId}`} className="trending__item">
                    <Link className="trending__link" {...resultLink(row.category, info)}>
                      <CoverImage src={info.cover} alt="" width={132} fluid />
                      <span className="trending__title">{info.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}
