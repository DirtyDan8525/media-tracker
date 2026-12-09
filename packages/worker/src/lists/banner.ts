import { DEFAULT_BANNER, parseBanner, type ProfileBanner } from '@media-tracker/shared';

/** The cover of a profile's entry banner, when that title is not private (a primary-key lookup in the same query). */
export const BANNER_COVER_SQL = (users: string): string =>
  `(SELECT e.cover_url FROM entries e WHERE e.id = json_extract(${users}.banner_json, '$.entryId') AND e.user_id = ${users}.id AND e.is_private = 0) AS banner_cover`;

/** What another person's profile sends about the banner: an entry banner whose title is private or gone falls back to the default. */
export function bannerOut(json: string | null, cover: string | null): { banner: ProfileBanner; bannerCover: string | null } {
  const banner = parseBanner(json);
  if (banner.kind === 'entry' && !cover) return { banner: { ...DEFAULT_BANNER, blur: banner.blur }, bannerCover: null };
  return { banner, bannerCover: banner.kind === 'entry' ? cover : null };
}
