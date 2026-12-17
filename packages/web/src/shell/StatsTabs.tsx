// Stats, Top 5 and Sharpen as one place (Dan, 2026-12-17: fewer main menu rows): tabs under the page title.
import { NavLink } from 'react-router';
import { useFeature } from '../data/appSettings';
import '../design/stats-tabs.css';

export function StatsTabs() {
  const sharpen = useFeature('closeCalls');
  const tabs = [
    { to: '/stats', label: 'Overview' },
    { to: '/top5', label: 'Top 5' },
    ...(sharpen ? [{ to: '/sharpen', label: 'Sharpen' }] : []),
  ];
  return (
    <nav className="stats-tabs" aria-label="Stats">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end replace className={({ isActive }) => `stats-tabs__tab${isActive ? ' is-active' : ''}`}>{t.label}</NavLink>
      ))}
    </nav>
  );
}
