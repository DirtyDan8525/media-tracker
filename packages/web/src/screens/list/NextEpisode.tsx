import type { NextEp } from '../../data/airing';
import { airingText } from '../../data/airing';

/** "Ep 8 · Sat 11:00 AM" for an anime you're watching (Dan, 2026-12-16). */
export function NextEpisode({ next }: { next: Pick<NextEp, 'episode' | 'airingAt'> }) {
  const at = new Date(next.airingAt * 1000);
  return (
    <span className="next-ep" title={`Episode ${next.episode} airs ${at.toLocaleString()}`}>
      <span className="next-ep__dot" aria-hidden="true" />{airingText(next)}
    </span>
  );
}
