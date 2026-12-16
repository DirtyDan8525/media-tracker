// Pick for us (Dan, 2026-12-16): the titles to spin between.
import { normTitle, PLAN_STATUS, type Category, type SourceId } from '@media-tracker/shared';

export interface PlanTitle { id: string; title: string; creator: string; coverUrl: string; source: SourceId | null; sourceId: string | null; status: string | null }
export interface Owner { key: string; label: string; username: string | null }
export interface PoolItem { title: string; creator: string; coverUrl: string; owners: { owner: Owner; entryId: string }[] }

/** One title across people: the same source id, else the same normalised title (+ creator for lists that use one). */
export function titleKey(e: PlanTitle, category: Category): string {
  if (e.source && e.sourceId) return `s:${e.source}:${e.sourceId}`;
  const byCreator = category !== 'anime' && category !== 'tv';
  return `t:${normTitle(e.title)}${byCreator ? `|${normTitle(e.creator)}` : ''}`;
}

/**
 * Everyone's Plan to … titles merged. `everyone`: only titles on every chosen person's list (with one person, that's
 * their whole plan list); otherwise anything on anyone's. A title merged by title (no source id) still matches one with an id
 * when the titles are equal: a second pass joins those.
 */
export function buildPool(people: { owner: Owner; entries: PlanTitle[] }[], category: Category, everyone: boolean): PoolItem[] {
  const map = new Map<string, PoolItem>();
  const byTitle = new Map<string, string>();
  for (const { owner, entries } of people) {
    for (const e of entries) {
      if (e.status !== PLAN_STATUS) continue;
      let key = titleKey(e, category);
      const tKey = `t:${normTitle(e.title)}`;
      // Same title already in under another key (one person has a source id, the other doesn't): join it.
      const known = byTitle.get(tKey);
      if (!map.has(key) && known) key = known;
      const item = map.get(key) ?? { title: e.title, creator: e.creator, coverUrl: e.coverUrl, owners: [] };
      if (!item.coverUrl && e.coverUrl) item.coverUrl = e.coverUrl;
      if (!item.owners.some((o) => o.owner.key === owner.key)) item.owners.push({ owner, entryId: e.id });
      map.set(key, item);
      if (!byTitle.has(tKey)) byTitle.set(tKey, key);
    }
  }
  const all = [...map.values()];
  const n = people.length;
  const out = everyone ? all.filter((i) => i.owners.length === n) : all;
  // Most people first, then A to Z: a stable order for the list under the spinner.
  return out.sort((a, b) => b.owners.length - a.owners.length || a.title.localeCompare(b.title));
}
