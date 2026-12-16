// Next episodes (Dan, 2026-12-16): for anime you're watching, AniList's next airing episode, read on this device (the Worker
// can't reach AniList). Shown on list rows and title pages; uploaded to the Worker when "New episodes" alerts are on.
import { ACTIVE_STATUSES, type Entry } from '@media-tracker/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { api } from '../api/client';
import { nextEpisodesOnDevice } from '../lookup/device';
import { useSessionMe } from '../shell/SessionGate';
import { useEnabledLists } from '../shell/useLists';
import { useEntries } from './useEntries';

export interface NextEp { entryId: string; episode: number; airingAt: number }

const HOUR = 60 * 60 * 1000;
export const watchingAniList = (e: Entry) => e.category === 'anime' && e.source === 'anilist' && !!e.sourceId && !!e.status && ACTIVE_STATUSES.includes(e.status);

/** entry id -> its next episode, for the anime you're watching that are still airing. */
export function useNextEpisodes(enabled = true): Map<string, NextEp> {
  return useNextEpisodesState(enabled).map;
}

/** Plus `ready`: AniList answered (or there's nothing to ask), so the map is the real answer, not "not loaded yet". */
function useNextEpisodesState(enabled: boolean): { map: Map<string, NextEp>; ready: boolean } {
  // Off: no anime list read at all (screens that don't show anime).
  const { data } = useEntries('anime', enabled);
  const watching = useMemo(() => (data ?? []).filter(watchingAniList), [data]);
  const ids = watching.map((e) => e.sourceId!).sort();
  const q = useQuery({
    queryKey: ['airing', ids.join(',')],
    queryFn: () => nextEpisodesOnDevice(ids),
    enabled: enabled && ids.length > 0,
    staleTime: HOUR, gcTime: HOUR, retry: 1,
  });
  const map = useMemo(() => {
    const out = new Map<string, NextEp>();
    for (const n of q.data ?? []) {
      for (const e of watching) if (e.sourceId === n.id) out.set(e.id, { entryId: e.id, episode: n.episode, airingAt: n.airingAt });
    }
    return out;
  }, [q.data, watching]);
  // A failed AniList read (null) is not "nothing airing": the Worker's rows are left alone then.
  const ready = enabled && data !== undefined && (ids.length === 0 || (q.isSuccess && q.data !== null));
  return { map, ready };
}

const UPLOADED = 'mt-airing-uploaded';

/** Keeps the Worker's copy (for the episode pushes) up to date. Mounted once in the app frame. */
export function AiringUploader() {
  const me = useSessionMe();
  const animeOn = useEnabledLists().includes('anime');
  const on = me.settings.notify.episodes === true && animeOn;
  const { map: next, ready } = useNextEpisodesState(on);
  const items = [...next.values()].sort((a, b) => a.entryId.localeCompare(b.entryId));
  const key = on && ready ? JSON.stringify(items) : '';
  useEffect(() => {
    if (!key) return;
    let last: string | null = null;
    try { last = sessionStorage.getItem(UPLOADED); } catch { /* storage off */ }
    if (last === key) return;
    api.put('/api/me/airing', { items }).then(() => {
      try { sessionStorage.setItem(UPLOADED, key); } catch { /* storage off */ }
    }).catch(() => undefined);
    // key carries items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

const DAY = 24 * 60 * 60 * 1000;

/** "Ep 8 · today 11:00 AM", "Ep 8 · tomorrow 9:30 PM", "Ep 8 · Sat 11:00 AM" (this week), "Ep 8 · Dec 28". */
export function airingText(n: Pick<NextEp, 'episode' | 'airingAt'>, now = new Date()): string {
  const at = new Date(n.airingAt * 1000);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(at) - startOfDay(now)) / DAY);
  let when: string;
  if (days <= 0) when = `today ${time}`;
  else if (days === 1) when = `tomorrow ${time}`;
  else if (days < 7) when = `${at.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
  else when = at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `Ep ${n.episode} · ${when}`;
}
