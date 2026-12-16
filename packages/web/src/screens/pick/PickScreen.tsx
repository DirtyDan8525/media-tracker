// Pick for us (route /pick; Dan, 2026-12-16): choose a list and some friends, spin, and land on one title from your
// Plan to … lists. "On everyone's list" keeps only titles you all have; otherwise anything on anyone's.
import { isBuiltinCategory, nameOf, PLAN_STATUS, type Category, type FriendEntry } from '@media-tracker/shared';
import { useQueries } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { useFriends } from '../../data/social';
import { useEntries } from '../../data/useEntries';
import { Avatar } from '../../design/components/Avatar';
import { Button } from '../../design/components/Button';
import { CoverImage } from '../../design/components/CoverImage';
import { EmptyState } from '../../design/components/EmptyState';
import { listCfg, listLabel, statusText } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import { PageHeader } from '../../shell/PageHeader';
import { useEnabledLists } from '../../shell/useLists';
import { buildPool, type Owner, type PlanTitle, type PoolItem } from './pickPool';
import '../../design/pick.css';

const ME: Owner = { key: 'me', label: 'You', username: null };
const STALE = 60_000;
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const toPlan = (e: Pick<FriendEntry, 'id' | 'title' | 'creator' | 'coverUrl' | 'source' | 'sourceId' | 'status'>): PlanTitle =>
  ({ id: e.id, title: e.title, creator: e.creator, coverUrl: e.coverUrl, source: e.source, sourceId: e.sourceId, status: e.status });

export function PickScreen() {
  const [params, setParams] = useSearchParams();
  const enabled = useEnabledLists();
  const lists = useMemo(() => enabled.filter((c) => listCfg(c).hasPlan), [enabled]);
  const asked = params.get('list');
  const category: Category | null = (asked && lists.includes(asked as Category) ? asked as Category : lists[0]) ?? null;
  const custom = category !== null && !isBuiltinCategory(category);
  const friendsQ = useFriends();
  const friends = friendsQ.data?.friends ?? [];
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [everyone, setEveryone] = useState(true);
  const picked = custom ? [] : friends.filter((f) => chosen.has(f.id));

  const mine = useEntries(category ?? 'anime', category !== null);
  const theirs = useQueries({
    queries: picked.map((f) => ({
      queryKey: ['social', 'entries', f.username.toLowerCase(), category ?? 'all'],
      queryFn: () => api.get<FriendEntry[]>(`/api/users/${encodeURIComponent(f.username)}/entries?category=${category}`),
      staleTime: STALE,
    })),
  });
  const loading = mine.isPending || theirs.some((q) => q.isPending);
  const theirData = theirs.map((q) => q.data);
  const pool = useMemo(() => {
    if (!category || loading) return [];
    const people = [
      { owner: ME, entries: (mine.data ?? []).map(toPlan) },
      ...picked.map((f, i) => ({ owner: { key: f.id, label: nameOf(f), username: f.username }, entries: (theirData[i] ?? []).map(toPlan) })),
    ];
    return buildPool(people, category, everyone);
    // theirData is a fresh array each render; its items are stable query results.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, loading, mine.data, everyone, picked.map((f) => f.id).join(','), ...theirData]);

  if (lists.length === 0 || !category) {
    return (
      <div className="screen">
        <PageHeader title="Pick for us" backTo="/" backUsesHistory />
        <div className="screen__body"><EmptyState icon="info" title="No list with a Plan to … list" body="Turn one on in Settings → Lists." /></div>
      </div>
    );
  }
  const planName = statusText(PLAN_STATUS, category);

  return (
    <div className="screen">
      <PageHeader title="Pick for us" sub={`Spin for something from ${planName}`} backTo="/" backUsesHistory />
      <div className="screen__body pick-page">
        <section className="pick__setup" aria-label="What to pick from">
          <div className="quick-chips" role="group" aria-label="List">
            {lists.map((c) => (
              <button key={c} type="button" className={`btn btn--chip quick-chip${c === category ? ' is-active' : ''}`} aria-pressed={c === category}
                onClick={() => setParams((p) => { p.set('list', c); return p; }, { replace: true })}>{listLabel(c)}</button>
            ))}
          </div>
          {custom ? (
            <p className="hint">Custom lists are yours alone, so this picks from your own {planName}.</p>
          ) : friends.length > 0 && (
            <>
              <div className="pick__friends" role="group" aria-label="With">
                {friends.map((f) => {
                  const on = chosen.has(f.id);
                  return (
                    <button key={f.id} type="button" className={`pick__friend${on ? ' is-on' : ''}`} aria-pressed={on}
                      onClick={() => setChosen((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })}>
                      <Avatar user={f} size={28} /><span>{nameOf(f)}</span>
                    </button>
                  );
                })}
              </div>
              {picked.length > 0 && (
                <div className="seg pick__mode" role="radiogroup" aria-label="Titles">
                  <label className={`seg__opt${everyone ? ' seg__opt--on' : ''}`}>
                    <input className="seg__input" type="radio" name="pick-mode" checked={everyone} onChange={() => setEveryone(true)} />On everyone's list
                  </label>
                  <label className={`seg__opt${!everyone ? ' seg__opt--on' : ''}`}>
                    <input className="seg__input" type="radio" name="pick-mode" checked={!everyone} onChange={() => setEveryone(false)} />On anyone's list
                  </label>
                </div>
              )}
            </>
          )}
        </section>
        <Spinner key={`${category}|${everyone}|${picked.map((f) => f.id).join(',')}`} pool={pool} loading={loading} planName={planName} square={listCfg(category).square}
          together={picked.length > 0 && everyone} />
      </div>
    </div>
  );
}

function Spinner({ pool, loading, planName, square, together }: { pool: PoolItem[]; loading: boolean; planName: string; square: boolean; together: boolean }) {
  const [shown, setShown] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function spin() {
    if (pool.length === 0) return;
    const final = Math.floor(Math.random() * pool.length);
    if (reducedMotion() || pool.length === 1) {
      setShown(final);
      return;
    }
    setSpinning(true);
    // About 1.8 s: quick flicks that slow down, ending on the pick.
    const steps = 16;
    let i = 0;
    let at = shown ?? 0;
    const tick = () => {
      i += 1;
      if (i >= steps) {
        setShown(final);
        setSpinning(false);
        return;
      }
      at = (at + 1 + Math.floor(Math.random() * Math.max(1, pool.length - 1))) % pool.length;
      setShown(at);
      timer.current = setTimeout(tick, 40 + i * i * 1.1);
    };
    tick();
  }

  if (loading) return <div className="pick__stage" aria-busy="true"><div className="pick__card pick__card--empty" /></div>;
  if (pool.length === 0) {
    return (
      <EmptyState icon="info" title={together ? 'Nothing you all have' : `Nothing on ${planName}`}
        body={together ? 'Try "On anyone\'s list", or pick fewer friends.' : `Add some titles to ${planName} first.`} />
    );
  }
  const item = shown !== null ? pool[shown] : null;
  const done = item && !spinning;
  return (
    <section className="pick__stage" aria-label="The pick">
      <div className={`pick__card${spinning ? ' is-spinning' : ''}${done ? ' is-done' : ''}`}>
        {item ? (
          <>
            <CoverImage src={item.coverUrl} alt={`${item.title} cover`} square={square} width={200} />
            <h2 className="pick__title">{item.title}</h2>
            {item.creator && <p className="pick__creator">{item.creator}</p>}
          </>
        ) : (
          <p className="pick__prompt">{pool.length} {pool.length === 1 ? 'title' : 'titles'} to pick from</p>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{done ? `Picked ${item.title}` : ''}</p>
      {done && (
        <div className="pick__owners">
          {item.owners.map(({ owner, entryId }) => (
            <Link key={owner.key} className="btn btn--secondary btn--compact" state={backState('Pick for us')}
              to={owner.username ? `/u/${owner.username}/entry/${entryId}` : `/entry/${entryId}`}>
              {owner.username ? `Open ${owner.label}'s` : 'Open yours'}
            </Link>
          ))}
        </div>
      )}
      <Button variant="primary" className="pick__spin" disabled={spinning} onClick={spin}>{item ? 'Spin again' : 'Spin'}</Button>
      <details className="pick__pool">
        <summary>{`All ${pool.length} ${pool.length === 1 ? 'title' : 'titles'}`}</summary>
        <ul className="plain-list">
          {pool.map((p) => <li key={`${p.title}|${p.creator}`}>{p.title}<span className="hint">{` · ${p.owners.map((o) => o.owner.label).join(', ')}`}</span></li>)}
        </ul>
      </details>
    </section>
  );
}
