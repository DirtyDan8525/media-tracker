import { bannerBlurPx, DEFAULT_BANNER, type ProfileBanner } from '@media-tracker/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CSSProperties } from 'react';
import { api } from '../api/client';
import type { Me } from '../api/types';
import { ME_KEY, normalizeMe, storeMe } from './useMe';

/** Saves your profile banner (Dan, 2026-12-08). */
export function useSaveBanner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (banner: ProfileBanner) => api.put<Me>('/api/me/banner', { banner }),
    onSuccess: async (me) => {
      const prev = qc.getQueryData<Me>(ME_KEY);
      const next = normalizeMe(prev ? { ...prev, banner: me.banner ?? DEFAULT_BANNER } : me);
      qc.setQueryData(ME_KEY, next);
      await storeMe(next);
    },
  });
}

/**
 * How a banner draws: a cover (src) with its blur, or a colour band (style). `top` is the profile's #1 cover; `entryCover` the
 * chosen title's cover (null when it is not known or not shown).
 */
export function bannerLook(banner: ProfileBanner | undefined, top: string | null, entryCover: string | null): { src: string | null; style: CSSProperties } {
  const b = banner ?? DEFAULT_BANNER;
  const blur = { '--backdrop-blur': `${bannerBlurPx(b.blur)}px`, '--banner-y': `${b.pos ?? 50}%` } as CSSProperties;
  switch (b.kind) {
    case 'color': return { src: null, style: { '--banner-fill': b.color } as CSSProperties };
    case 'theme': return { src: null, style: { '--banner-fill': 'var(--highlight)' } as CSSProperties };
    case 'entry': return { src: entryCover ?? top, style: blur };
    default: return { src: top, style: blur };
  }
}
