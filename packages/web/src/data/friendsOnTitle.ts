// Friends on a title (Dan, 2026-12-16): GET /api/friends/on-title. Cached for 5 minutes per title.
import type { Category, PublicUser, SourceId, Status } from '@media-tracker/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export interface FriendOnTitle { user: PublicUser; entryId: string; rating: number | null; status: Status | null }

export interface TitleRef { category: Category; title: string; creator: string; source: SourceId | null; sourceId: string | null }

export function useFriendsOnTitle(t: TitleRef, enabled = true) {
  const qs = new URLSearchParams({ category: t.category, title: t.title, creator: t.creator ?? '', source: t.source ?? '', sourceId: t.sourceId ?? '' });
  return useQuery({
    queryKey: ['social', 'on-title', t.category, t.source ?? '', t.sourceId ?? '', t.title.toLowerCase(), (t.creator ?? '').toLowerCase()],
    queryFn: async () => (await api.get<{ friends: FriendOnTitle[] }>(`/api/friends/on-title?${qs}`)).friends,
    enabled: enabled && t.title.trim() !== '',
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
