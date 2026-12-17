// "What's new" card (Dan, 2026-12-17): once after an update, the newest release's top 3 changes. Seen = saved to the account.
import { Link } from 'react-router';
import { Button } from '../../design/components/Button';
import { Sheet } from '../../design/components/Sheet';
import type { Release } from '../../whatsNew';

export function WhatsNewCard({ release, onClose }: { release: Release; onClose: () => void }) {
  const more = release.items.length > 3;
  return (
    <Sheet open title="What's new" onClose={onClose}
      footer={(
        <div className="detail__actions">
          <Link to="/whats-new" className="btn btn--secondary" onClick={onClose}>{more ? `See all ${release.items.length}` : 'See all'}</Link>
          <Button variant="primary" onClick={onClose}>Got it</Button>
        </div>
      )}>
      <ul className="whatsnew__list">
        {release.items.slice(0, 3).map((i) => <li key={i}>{i}</li>)}
      </ul>
    </Sheet>
  );
}
