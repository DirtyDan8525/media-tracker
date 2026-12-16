// The way into Pick for us (Dan, 2026-12-16): a card on Friends, a slim bar on a Plan to … list.
import type { Category } from '@media-tracker/shared';
import { Link } from 'react-router';
import { Icon } from '../../design/components/Icon';
import '../../design/pick-promo.css';

export function PickPromo({ list, compact = false }: { list?: Category; compact?: boolean }) {
  return (
    <Link className={`pick-promo${compact ? ' pick-promo--compact' : ''}`} to={list ? `/pick?list=${list}` : '/pick'}>
      <span className="pick-promo__icon" aria-hidden="true"><Icon name="dice" size={compact ? 18 : 22} /></span>
      <span className="pick-promo__text">
        <span className="pick-promo__title">{compact ? "Can't decide? Spin for one" : 'Pick for us'}</span>
        {!compact && <span className="pick-promo__sub">Can't agree on what's next? Spin your Plan to … lists together.</span>}
      </span>
      <span className="pick-promo__chev" aria-hidden="true"><Icon name="chevron" size={18} /></span>
    </Link>
  );
}
