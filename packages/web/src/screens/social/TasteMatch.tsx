// Taste match (Dan, 2026-12-17): one line on a friend's profile — how close your ratings are on titles you've both rated —
// that opens to where you agree most and differ most. Worked out here from both lists; nothing new is stored.
import { bothRated, formatRating, isBuiltinCategory, type BothRatedRow, type Category, type FriendEntry } from '@media-tracker/shared';
import { useMemo, useState } from 'react';
import { useAllEntries } from '../../data/useEntries';
import { useEnabledLists } from '../../shell/useLists';
import '../../design/taste.css';

export const MIN_SHARED = 3;

/** 100% = the same numbers everywhere; each point apart on average costs 20%. Null under MIN_SHARED shared titles. */
export function tasteScore(rows: Pick<BothRatedRow, 'diff'>[]): number | null {
  if (rows.length < MIN_SHARED) return null;
  const mean = rows.reduce((n, r) => n + r.diff, 0) / rows.length;
  return Math.max(0, Math.min(100, Math.round(100 * (1 - mean / 5))));
}

const phrase = (p: number) => (p >= 85 ? 'very close' : p >= 70 ? 'close' : p >= 50 ? 'mixed' : 'very different');

export function TasteMatch({ name, rows }: { name: string; rows: FriendEntry[] }) {
  const lists = useEnabledLists();
  const cats = useMemo<Category[]>(() => lists.filter((c) => isBuiltinCategory(c) && c !== 'youtube'), [lists]);
  const mine = useAllEntries(cats);
  const [open, setOpen] = useState(false);
  const shared = useMemo(
    () => (mine.isPending ? [] : cats.flatMap((c) => bothRated(mine.data[c] ?? [], rows.filter((r) => r.category === c)))),
    [mine.data, mine.isPending, cats, rows],
  );
  if (mine.isPending) return null;
  const score = tasteScore(shared);
  if (score === null) {
    return <p className="taste taste--none">Rate {MIN_SHARED} of the same titles as {name} to see your taste match.</p>;
  }
  const byDiff = [...shared].sort((a, b) => a.diff - b.diff || b.mine + b.theirs - (a.mine + a.theirs));
  const agree = byDiff.slice(0, 3);
  const differ = byDiff.slice(-3).reverse().filter((r) => r.diff >= 1 && !agree.includes(r));
  const row = (r: BothRatedRow) => (
    <li key={`${r.myId}-${r.theirId}`}><span className="taste__title">{r.title}</span><span className="taste__nums">you {formatRating(r.mine)} · {name} {formatRating(r.theirs)}</span></li>
  );
  return (
    <div className="taste">
      <button type="button" className="taste__line" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="taste__score">{score}%</span>
        <span>taste match · {phrase(score)} · {shared.length} titles you've both rated</span>
        <span className="taste__chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="taste__more">
          <div><h3>You agree most on</h3><ul className="plain-list">{agree.map(row)}</ul></div>
          {differ.length > 0 && <div><h3>You differ most on</h3><ul className="plain-list">{differ.map(row)}</ul></div>}
        </div>
      )}
    </div>
  );
}
