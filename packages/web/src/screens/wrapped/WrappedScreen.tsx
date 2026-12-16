// Wrapped / Year in review (route /wrapped?year=; Dan, 2026-12-16): your year in big cards, a share image, and a
// side-by-side with a friend.
import { formatRating, nameOf, type Category, type FriendEntry } from '@media-tracker/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { useAppName } from '../../data/appSettings';
import { useFriends } from '../../data/social';
import { useAllEntries } from '../../data/useEntries';
import { Avatar } from '../../design/components/Avatar';
import { Button } from '../../design/components/Button';
import { CountUp } from '../../design/components/CountUp';
import { CoverImage } from '../../design/components/CoverImage';
import { EmptyState } from '../../design/components/EmptyState';
import { Icon } from '../../design/components/Icon';
import { useToast } from '../../design/components/Toast';
import { listCfg, listLabel } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import { PageHeader } from '../../shell/PageHeader';
import { useSessionMe } from '../../shell/SessionGate';
import { useEnabledLists } from '../../shell/useLists';
import { shareWrapped } from './shareImage';
import { asRow, computeWrapped, MONTHS, sharedWith, wrappedYears, type Wrapped } from './wrapped';
import '../../design/wrapped.css';

export function WrappedScreen() {
  const me = useSessionMe();
  const appName = useAppName();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const lists = useEnabledLists();
  const own = useMemo<Category[]>(() => lists.filter((c) => c !== 'youtube'), [lists]);
  const { data, isPending } = useAllEntries(own);
  const all = useMemo(() => own.flatMap((c) => data[c] ?? []).map(asRow), [own, data]);
  const years = useMemo(() => wrappedYears(all), [all]);
  const asked = Number(params.get('year'));
  const year = years.includes(asked) ? asked : years[0]!;
  const w = useMemo(() => computeWrapped(all, year), [all, year]);
  const [sharing, setSharing] = useState(false);
  const name = me.displayName || `@${me.username}`;

  async function share() {
    setSharing(true);
    try {
      const r = await shareWrapped(w, name, appName);
      if (r === 'downloaded') toast.show('Saved the image');
      if (r === 'failed') toast.show("Couldn't make the image");
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="screen">
      <PageHeader title="Wrapped" sub="Your year on your lists" backTo="/stats" backUsesHistory />
      <div className="screen__body wrapped-page">
        <div className="quick-chips" role="group" aria-label="Year">
          {years.map((y) => (
            <button key={y} type="button" className={`btn btn--chip quick-chip${y === year ? ' is-active' : ''}`} aria-pressed={y === year}
              onClick={() => setParams((p) => { p.set('year', String(y)); return p; }, { replace: true })}>{y}</button>
          ))}
        </div>

        {isPending && all.length === 0 ? (
          <div className="wrapped__loading" aria-busy="true" />
        ) : w.finished === 0 ? (
          <EmptyState icon="gift" title={`Nothing finished in ${year} yet`}
            body={w.added > 0 ? `You added ${w.added} ${w.added === 1 ? 'title' : 'titles'} this year. Finish something and it shows up here.` : 'Mark titles Completed (or give them a finished date) and your year fills in.'} />
        ) : (
          <>
            <section className="wrapped__hero" aria-label={`${year} in numbers`}>
              <p className="wrapped__kicker">{year} Wrapped</p>
              <p className="wrapped__big"><CountUp value={w.finished} /> <span>{w.finished === 1 ? 'title finished' : 'titles finished'}</span></p>
              <div className="wrapped__stats">
                <Stat big={w.average === null ? '–' : formatRating(w.average)} small="Average rating" />
                <Stat big={w.busiestMonth ? MONTHS[w.busiestMonth.month]! : '–'} small={w.busiestMonth ? `Busiest month · ${w.busiestMonth.count} finished` : 'Busiest month'} />
                <Stat big={String(w.added)} small="Added this year" />
              </div>
              <Button variant="primary" className="wrapped__share" disabled={sharing} onClick={() => void share()}>
                <Icon name="share" size={18} />{sharing ? 'Making the image…' : 'Share my Wrapped'}
              </Button>
            </section>

            <div className="wrapped__grid">
              {w.top.length > 0 && (
                <section className="wrapped__card wrapped__card--top" aria-labelledby="wr-top">
                  <h2 id="wr-top" className="wrapped__h">Top rated</h2>
                  <ol className="wrapped__top plain-list">
                    {w.top.map((e, i) => (
                      <li key={e.id}>
                        <Link className="wrapped__top-row" to={`/entry/${e.id}`} state={backState('Wrapped')}>
                          <span className="wrapped__rank">{i + 1}</span>
                          <CoverImage src={e.coverUrl} alt="" square={listCfg(e.category).square} width={48} />
                          <span className="wrapped__top-text"><span className="wrapped__top-title">{e.title}</span><span className="wrapped__muted">{listLabel(e.category)}</span></span>
                          <span className="wrapped__top-rating">{formatRating(e.rating!)}</span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              <section className="wrapped__card" aria-labelledby="wr-lists">
                <h2 id="wr-lists" className="wrapped__h">By list</h2>
                <ul className="wrapped__bars plain-list">
                  {w.byList.map((l) => (
                    <li key={l.category} className="wrapped__bar">
                      <span className="wrapped__bar-label">{listLabel(l.category)}</span>
                      <span className="wrapped__bar-track" aria-hidden="true"><span style={{ width: `${(l.count / w.byList[0]!.count) * 100}%` }} /></span>
                      <span className="wrapped__bar-n">{l.count}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {w.genres.length > 0 && (
                <section className="wrapped__card" aria-labelledby="wr-genres">
                  <h2 id="wr-genres" className="wrapped__h">Top genres</h2>
                  <ol className="wrapped__genres plain-list">
                    {w.genres.map((g, i) => <li key={g.name}><span className="wrapped__rank">{i + 1}</span>{g.name}<span className="wrapped__muted"> · {g.count}</span></li>)}
                  </ol>
                </section>
              )}

              {(w.first || w.last) && (
                <section className="wrapped__card" aria-labelledby="wr-bookends">
                  <h2 id="wr-bookends" className="wrapped__h">Bookends</h2>
                  {w.first && <p className="wrapped__line"><span className="wrapped__muted">First finish</span> {w.first.title} <span className="wrapped__muted">· {fmtDay(w.first.finishedAt!)}</span></p>}
                  {w.last && <p className="wrapped__line"><span className="wrapped__muted">Latest</span> {w.last.title} <span className="wrapped__muted">· {fmtDay(w.last.finishedAt!)}</span></p>}
                </section>
              )}
            </div>

            <Compare mine={w} year={year} />
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ big, small }: { big: string; small: string }) {
  return (
    <div className="wrapped__stat">
      <span className="wrapped__stat-big">{big}</span>
      <span className="wrapped__stat-small">{small}</span>
    </div>
  );
}

const fmtDay = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Side by side with a friend: their totals, titles you both finished, and the ones you both loved. */
function Compare({ mine, year }: { mine: Wrapped; year: number }) {
  const friends = useFriends().data?.friends ?? [];
  const [pick, setPick] = useState<string | null>(null);
  const friend = friends.find((f) => f.id === pick) ?? null;
  const theirs = useQuery({
    queryKey: ['social', 'entries', friend?.username.toLowerCase() ?? '', 'all'],
    queryFn: () => api.get<FriendEntry[]>(`/api/users/${encodeURIComponent(friend!.username)}/entries`),
    enabled: friend !== null,
    staleTime: 60_000,
  });
  const tw = useMemo(() => (theirs.data ? computeWrapped(theirs.data.map(asRow), year) : null), [theirs.data, year]);
  const shared = useMemo(() => (tw ? sharedWith(mine, tw) : null), [mine, tw]);
  if (friends.length === 0) return null;
  return (
    <section className="wrapped__card wrapped__compare" aria-labelledby="wr-compare">
      <h2 id="wr-compare" className="wrapped__h">Compare with a friend</h2>
      <div className="pick__friends" role="group" aria-label="Friend">
        {friends.map((f) => (
          <button key={f.id} type="button" className={`pick__friend${pick === f.id ? ' is-on' : ''}`} aria-pressed={pick === f.id}
            onClick={() => setPick(pick === f.id ? null : f.id)}>
            <Avatar user={f} size={28} /><span>{nameOf(f)}</span>
          </button>
        ))}
      </div>
      {friend && !tw && <div className="wrapped__loading wrapped__loading--sm" aria-busy="true" />}
      {friend && tw && shared && (
        <>
          <div className="wrapped__vs">
            <VsCol label="You" w={mine} />
            <VsCol label={nameOf(friend)} w={tw} />
          </div>
          <p className="wrapped__line">
            {shared.both === 0 ? 'No titles you both finished this year.' : `You both finished ${shared.both} ${shared.both === 1 ? 'title' : 'titles'} this year.`}
          </p>
          {shared.favorites.length > 0 && (
            <>
              <h3 className="wrapped__h3">You both loved</h3>
              <ul className="wrapped__genres plain-list">
                {shared.favorites.map((p) => (
                  <li key={p.mine.id}>{p.mine.title}<span className="wrapped__muted">{` · you ${formatRating(p.mine.rating!)}, ${nameOf(friend)} ${formatRating(p.theirs.rating!)}`}</span></li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

function VsCol({ label, w }: { label: string; w: Wrapped }) {
  return (
    <div className="wrapped__vs-col">
      <span className="wrapped__muted">{label}</span>
      <span className="wrapped__stat-big">{w.finished}</span>
      <span className="wrapped__stat-small">finished · avg {w.average === null ? '–' : formatRating(w.average)}</span>
      {w.top[0] && <span className="wrapped__stat-small">#1 {w.top[0].title}</span>}
    </div>
  );
}
