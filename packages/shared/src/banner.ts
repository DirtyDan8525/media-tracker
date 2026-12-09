/**
 * The profile banner (Dan, 2026-12-08): your #1's cover (the default), any of your titles' covers, a colour, or the theme
 * colour, with how blurry it is. Friends and your public link see it too. Stored as JSON in users.banner_json.
 */
export type BannerKind = 'top' | 'entry' | 'color' | 'theme';

export interface ProfileBanner {
  kind: BannerKind;
  /** kind 'entry': one of your titles (its cover; a private title shows the default to others). */
  entryId?: string;
  /** kind 'color': #rrggbb. */
  color?: string;
  /** 0 (sharp) to 100 (very soft). Covers only. */
  blur: number;
  /** Which part of a cover shows: 0 = its top, 100 = its bottom (default 50, the middle). Covers only. */
  pos?: number;
}

export const BANNER_BLUR_DEFAULT = 60;
export const DEFAULT_BANNER: ProfileBanner = { kind: 'top', blur: BANNER_BLUR_DEFAULT };
/** The swatches offered for a colour banner. */
export const BANNER_COLORS = ['#3a6fd8', '#7b4fd6', '#c2417a', '#d0503c', '#e08a2c', '#3e9b6a', '#2a8f9b', '#5a6270'] as const;

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The banner as sent or stored, or null when it isn't one. */
export function validateBanner(raw: unknown): ProfileBanner | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const blur = typeof r.blur === 'number' && Number.isFinite(r.blur) ? Math.round(Math.min(100, Math.max(0, r.blur))) : BANNER_BLUR_DEFAULT;
  const pos = typeof r.pos === 'number' && Number.isFinite(r.pos) ? Math.round(Math.min(100, Math.max(0, r.pos))) : undefined;
  const at = pos === undefined || pos === 50 ? {} : { pos };
  switch (r.kind) {
    case 'top': return { kind: 'top', blur, ...at };
    case 'theme': return { kind: 'theme', blur };
    case 'entry': return typeof r.entryId === 'string' && ID.test(r.entryId) ? { kind: 'entry', entryId: r.entryId, blur, ...at } : null;
    case 'color': return typeof r.color === 'string' && HEX.test(r.color) ? { kind: 'color', color: r.color.toLowerCase(), blur } : null;
    default: return null;
  }
}

/** A stored banner_json (null, bad JSON or an unknown shape = the default). */
export function parseBanner(json: string | null | undefined): ProfileBanner {
  if (!json) return DEFAULT_BANNER;
  try {
    return validateBanner(JSON.parse(json)) ?? DEFAULT_BANNER;
  } catch {
    return DEFAULT_BANNER;
  }
}

/** Blur 0-100 as CSS px (100 = 60 px). */
export const bannerBlurPx = (blur: number): number => Math.round((Math.min(100, Math.max(0, blur)) / 100) * 60);
