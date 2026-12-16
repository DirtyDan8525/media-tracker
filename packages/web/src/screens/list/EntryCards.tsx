import { useNextEpisodes, type NextEp } from '../../data/airing';
import { NextEpisode } from './NextEpisode';
import type { Entry } from '@media-tracker/shared';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { effectiveLookupState } from '../../data/entryCache';
import { CoverImage } from '../../design/components/CoverImage';
import { RatingBadge } from '../../design/components/RatingBadge';
import { Skeleton } from '../../design/components/Skeleton';
import { StatusPill } from '../../design/components/StatusPill';
import { LookupNote } from './LookupNote';
import { PrivateLock } from './PrivateLock';
import { listCfg, showsStatus } from '../../lists/registry';

export interface RowActions {
  onRetry: (e: Entry) => void;
  onPaste: (e: Entry) => void;
}

/** Phone list: one card per entry. */
export function EntryCards({ rows, label, ...actions }: { rows: Entry[]; label: string } & RowActions) {
  const next = useNextEpisodes(rows[0]?.category === 'anime');
  return (
    <ul className="stack-10 plain-list" aria-label={label}>
      {rows.map((e, i) => <EntryCard key={e.id} entry={e} index={i} next={next.get(e.id)} {...actions} />)}
    </ul>
  );
}

/** Stagger index for the rise-in: only the first screenful staggers, the rest come in together. */
export const stagger = (i: number) => ({ '--i': Math.min(i, 10) }) as CSSProperties;

function EntryCard({ entry: e, index, next, ...actions }: { entry: Entry; index: number; next?: NextEp } & RowActions) {
  const cfg = listCfg(e.category);
  const square = cfg.square;
  const state = effectiveLookupState(e);
  // A custom list shows what it was made with: its second line, and Year / Genres when those columns are on.
  const meta = [cfg.creatorLabel || !cfg.custom ? e.creator : '', cfg.custom && cfg.showYear ? e.releaseDate.slice(0, 4) : '', cfg.showGenres ? e.genres : '']
    .filter(Boolean).join(' · ');
  // A typed-in custom list has no covers: the card is text only.
  const cover = !cfg.custom || cfg.lookup !== null;

  if (state === 'pending') {
    return (
      <li className="entry-card entry-card--pending rise-in" style={stagger(index)}>
        <Skeleton width={56} height={square ? 56 : 84} radius={10} />
        <div className="entry-card__text">
          <span className="entry-card__title" data-role="title">{e.title}{e.isPrivate && <PrivateLock />}</span>
          <LookupNote entry={e} {...actions} />
        </div>
      </li>
    );
  }
  if (state === 'not_found') {
    return (
      <li className="entry-card rise-in" style={stagger(index)}>
        {cover && <CoverImage src={e.coverUrl} alt={`${e.title} cover`} square={square} />}
        <div className="entry-card__text">
          <Link className="entry-card__title" data-role="title" to={`/entry/${e.id}`}>{e.title}{e.isPrivate && <PrivateLock />}</Link>
          <LookupNote entry={e} {...actions} />
        </div>
        <RatingBadge rating={e.rating} />
      </li>
    );
  }
  return (
    <li className="entry-card entry-card--ok rise-in" style={stagger(index)}>
      <Link className="entry-card__link" to={`/entry/${e.id}`}>
        {cover && <CoverImage src={e.coverUrl} alt={`${e.title} cover`} square={square} />}
        <div className="entry-card__text">
          <span className="entry-card__title" data-role="title">{e.title}{e.isPrivate && <PrivateLock />}</span>
          {meta && <span className="entry-card__meta">{meta}</span>}
          {showsStatus(e.category, e.status) && e.status && <StatusPill status={e.status} category={e.category} />}
          {next && <NextEpisode next={next} />}
        </div>
        <RatingBadge rating={e.rating} className="settle" />
      </Link>
    </li>
  );
}
