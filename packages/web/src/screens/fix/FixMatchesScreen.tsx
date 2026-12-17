// Fix matches (route /fix-matches; Dan, 2026-12-17): every title the app couldn't pin down, in one place. Titles it wasn't sure
// about (pick the right one), titles nothing was found for, and anime not linked to AniList (the calendar can't check those
// for sequels). Each row opens the title, straight into picking or re-fetching its match.
import { isBuiltinCategory, type Category, type Entry } from '@media-tracker/shared';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { useAllEntries } from '../../data/useEntries';
import { CoverImage } from '../../design/components/CoverImage';
import { EmptyState } from '../../design/components/EmptyState';
import { Skeleton } from '../../design/components/Skeleton';
import { listCfg, listLabel } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import { PageHeader } from '../../shell/PageHeader';
import { useEnabledLists } from '../../shell/useLists';
import '../../design/fix.css';

export interface FixGroups { pick: Entry[]; none: Entry[]; anime: Entry[] }

export function fixGroups(entries: Entry[]): FixGroups {
  const pick = entries.filter((e) => e.detailsState === 'needs_review');
  const seen = new Set(pick.map((e) => e.id));
  const none = entries.filter((e) => !seen.has(e.id) && e.lookupState === 'not_found');
  for (const e of none) seen.add(e.id);
  const anime = entries.filter((e) => !seen.has(e.id) && e.category === 'anime' && e.source !== 'anilist' && e.status !== 'Plan to watch');
  return { pick, none, anime };
}

export function useFixGroups(): { groups: FixGroups; isPending: boolean; count: number } {
  const enabled = useEnabledLists();
  const lists = useMemo<Category[]>(() => enabled.filter((c) => isBuiltinCategory(c) && c !== 'youtube'), [enabled]);
  const { data, isPending } = useAllEntries(lists);
  const groups = useMemo(() => fixGroups(lists.flatMap((c) => data[c] ?? [])), [data, lists]);
  return { groups, isPending, count: groups.pick.length + groups.none.length + groups.anime.length };
}

function Group({ id, title, hint, rows, fix }: { id: string; title: string; hint: string; rows: Entry[]; fix: boolean }) {
  if (rows.length === 0) return null;
  return (
    <section className="fix__group" aria-labelledby={id}>
      <h2 id={id} className="fix__h">{title} <span className="fix__n">{rows.length}</span></h2>
      <p className="fix__hint">{hint}</p>
      <ul className="plain-list fix__list">
        {rows.map((e) => (
          <li key={e.id}>
            <Link className="fix__row" to={`/entry/${e.id}${fix ? '?fix=1' : ''}`} state={backState('Fix matches')}>
              <CoverImage src={e.coverUrl} alt="" width={40} square={listCfg(e.category).square} />
              <span className="fix__text"><span className="fix__title">{e.title}</span><span className="fix__sub">{listLabel(e.category)}{e.creator ? ` · ${e.creator}` : ''}</span></span>
              <span className="fix__go">{fix ? 'Re-fetch' : 'Pick'} ›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FixMatchesScreen() {
  const { groups, isPending, count } = useFixGroups();
  return (
    <div className="screen">
      <PageHeader title="Fix matches" sub="Titles the app couldn't match for sure. A right match fills in covers, details, where to watch and the calendar." backUsesHistory backTo="/settings" />
      <div className="screen__body fix-page">
        {isPending ? (
          <div className="stack-10" aria-busy="true"><Skeleton height={56} /><Skeleton height={56} /><Skeleton height={56} /></div>
        ) : count === 0 ? (
          <EmptyState icon="info" title="Everything is matched" body="Nothing needs fixing right now." />
        ) : (
          <>
            <Group id="fix-pick" title="Pick the right match" hint="We found a few possible matches and weren't sure which one is right." rows={groups.pick} fix={false} />
            <Group id="fix-none" title="No match found" hint="Nothing turned up under this name. Try a different spelling or the original title." rows={groups.none} fix />
            <Group id="fix-anime" title="Anime not linked to AniList" hint="The calendar can only check these for sequels and new seasons once they're matched on AniList." rows={groups.anime} fix />
          </>
        )}
      </div>
    </div>
  );
}
