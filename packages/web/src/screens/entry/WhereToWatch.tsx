// Where to watch (Dan, 2026-12-16): streaming services for movies, TV (TMDB, data from JustWatch) and anime (AniList's links).
import { isBuiltinCategory } from '@media-tracker/shared';
import { useMoreLikeThis, useWhereToWatch, type Provider, type TitleMedia } from '../../data/watch';
import { TrendingStrip } from '../search/Discover';
import '../../design/watch.css';

function Logos({ label, list, link }: { label: string; list: Provider[]; link: string }) {
  if (list.length === 0) return null;
  return (
    <div className="watch__group">
      <span className="watch__label">{label}</span>
      <ul className="watch__logos plain-list">
        {list.map((p) => (
          <li key={p.name}>
            <a className="watch__logo" href={link} target="_blank" rel="noopener noreferrer" title={p.name} aria-label={`${label}: ${p.name} (opens in a new tab)`}>
              <img src={p.logo} alt="" width={40} height={40} loading="lazy" referrerPolicy="no-referrer" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const WATCH_SECTION_ID = 'where-to-watch';

/** Next to Play trailer (Dan, 2026-12-16): the section sits low on the page, so this jumps to it. Only when there's something to show. */
export function WatchJump({ media }: { media: TitleMedia }) {
  const { tmdb, anime } = useWhereToWatch(media);
  if (!tmdb && anime.length === 0) return null;
  return (
    <button type="button" className="btn btn--secondary detail__watch"
      onClick={() => document.getElementById(WATCH_SECTION_ID)?.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}>
      Where to watch
    </button>
  );
}

export function WhereToWatch({ media }: { media: TitleMedia }) {
  const { tmdb, anime } = useWhereToWatch(media);
  if (!tmdb && anime.length === 0) return null;
  return (
    <section id={WATCH_SECTION_ID} className="detail__section watch" aria-labelledby="where-to-watch-h">
      <h2 id="where-to-watch-h" className="detail__h">Where to watch</h2>
      {tmdb && (
        <>
          <div className="watch__row">
            {/* Dan, 2026-12-16: quieter. Streaming first; rent only when nothing streams; buy only when there's nothing else. */}
            <Logos label="Stream" list={tmdb.stream} link={tmdb.link} />
            <Logos label="Free" list={tmdb.free} link={tmdb.link} />
            {tmdb.stream.length + tmdb.free.length === 0 && <Logos label="Rent" list={tmdb.rent} link={tmdb.link} />}
            {tmdb.stream.length + tmdb.free.length + tmdb.rent.length === 0 && <Logos label="Buy" list={tmdb.buy} link={tmdb.link} />}
          </div>
          <p className="watch__credit">
            US · Data from <a href="https://www.justwatch.com/" target="_blank" rel="noopener noreferrer">JustWatch</a>
            {tmdb.link && <> · <a href={tmdb.link} target="_blank" rel="noopener noreferrer">All options</a></>}
          </p>
        </>
      )}
      {anime.length > 0 && (
        <ul className="watch__links plain-list">
          {anime.map((l) => (
            <li key={l.site}>
              <a className="watch__site" href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`Watch on ${l.site} (opens in a new tab)`}
                style={l.color ? { ['--site' as string]: l.color } : undefined}>
                {l.icon && <img src={l.icon} alt="" width={20} height={20} loading="lazy" referrerPolicy="no-referrer" />}
                {l.site}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** More like this: a swipeable row of recommendations that open in the Discover preview. */
export function MoreLikeThis({ media }: { media: TitleMedia }) {
  const { results } = useMoreLikeThis(media);
  if (!isBuiltinCategory(media.category) || results.length === 0) return null;
  return (
    <section className="detail__section more-like" aria-labelledby="more-like-this">
      <h2 id="more-like-this" className="detail__h">More like this</h2>
      <TrendingStrip category={media.category} results={results} />
    </section>
  );
}
