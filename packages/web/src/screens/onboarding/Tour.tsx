// First-run tour (Dan, 2026-12-17): 5 short steps you do, not read. A card at the bottom and a spotlight on the thing to tap.
// Skip at any point; it never comes back unless started again from More or Help.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '../../design/components/Button';
import { endTour, setTourStep, TOUR_STEPS, useTourStep } from './tourStore';
import '../../design/tour.css';

interface Step {
  title: string;
  text: (path: string) => string;
  /** CSS selector for the spotlight; the first one that is on screen wins. */
  target?: (path: string) => string | null;
  /** Moves on by itself when the path matches (the person did the thing). */
  doneWhen?: (path: string) => boolean;
  next?: string;
}

const NAV = (href: string) => `.side-nav a[href="${href}"], .bottom-tabs a[href="${href}"]`;

const STEPS: Step[] = [
  {
    title: 'Find something you love',
    text: (p) => (p.startsWith('/search') ? 'Type a show, movie, game or album you\'ve finished, then open it.' : 'Tap Search and look up something you\'ve finished.'),
    target: (p) => (p.startsWith('/search') ? '.search-screen input[type="search"], input[type="search"]' : NAV('/search')),
    doneWhen: (p) => p.startsWith('/discover/') || p.startsWith('/entry/'),
  },
  {
    title: 'Rate it right here',
    text: (p) => (p.startsWith('/discover/') ? 'Type a number in Rating and press Enter. It goes on your list as Completed.' : 'Open a result from Search to rate it.'),
    target: (p) => (p.startsWith('/discover/') ? '.discover-tiles' : null),
    doneWhen: (p) => p.startsWith('/entry/'),
    next: "I'll do it later",
  },
  {
    title: "That's your title page",
    text: () => 'Change the status, add notes or tags any time. Scroll down for Where to watch and More like this.',
    target: (p) => (p.startsWith('/entry/') ? '.detail > .tiles' : null),
    next: 'Next',
  },
  {
    title: 'Better with friends',
    text: () => 'Add a friend to see their ratings, your taste match and what they\'re watching.',
    target: () => NAV('/friends'),
    next: 'Next',
  },
];

const TRY: { label: string; to: string }[] = [
  { label: '📅 Upcoming releases', to: '/calendar' },
  { label: '🎲 Pick for us', to: '/pick' },
  { label: '🎁 Wrapped', to: '/wrapped' },
  { label: '📥 Import your old list', to: '/import' },
];

function visible(sel: string): Element | null {
  for (const el of Array.from(document.querySelectorAll(sel))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function useSpot(sel: string | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!sel) { setRect(null); return; }
    let live = true;
    const tick = () => {
      if (!live) return;
      const el = visible(sel);
      const r = el?.getBoundingClientRect() ?? null;
      setRect((old) => (old && r && old.x === r.x && old.y === r.y && old.width === r.width && old.height === r.height ? old : r));
    };
    tick();
    const t = setInterval(tick, 400);
    window.addEventListener('scroll', tick, true);
    window.addEventListener('resize', tick);
    return () => { live = false; clearInterval(t); window.removeEventListener('scroll', tick, true); window.removeEventListener('resize', tick); };
  }, [sel]);
  return rect;
}

export function Tour({ onFinish }: { onFinish: () => void }) {
  const step = useTourStep();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const s = step !== null && step < STEPS.length ? STEPS[step] : undefined;
  const sel = s?.target?.(pathname) ?? null;
  const rect = useSpot(sel);

  useEffect(() => {
    if (step !== null && s?.doneWhen?.(pathname)) setTourStep(step + 1);
  }, [pathname, step, s]);

  if (step === null) return null;
  const finish = () => { endTour(); onFinish(); };
  const last = step >= STEPS.length;
  const pad = 6;
  return (
    <>
      {rect && (
        <div className="tour__spot" aria-hidden="true"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      )}
      <section className="tour__card" role="dialog" aria-modal="false" aria-labelledby="tour-title">
        <p className="tour__count">{Math.min(step + 1, TOUR_STEPS)} of {TOUR_STEPS}</p>
        {last ? (
          <>
            <h2 id="tour-title" className="tour__title">Things worth knowing</h2>
            <p className="tour__text">A few things people miss. Tap one to try it.</p>
            <div className="tour__try">
              {TRY.map((t) => <Link key={t.to} to={t.to} className="tour__chip" onClick={finish}>{t.label}</Link>)}
            </div>
            <div className="tour__actions">
              <Button variant="primary" onClick={finish}>Done</Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="tour-title" className="tour__title">{s!.title}</h2>
            <p className="tour__text">{s!.text(pathname)}</p>
            <div className="tour__actions">
              <Button variant="ghost" onClick={finish}>Skip tour</Button>
              {step === 3 && <Button onClick={() => { navigate('/friends'); setTourStep(step + 1); }}>Add a friend</Button>}
              {s!.next && <Button variant={step === 1 ? 'secondary' : 'primary'} onClick={() => setTourStep(step + 1)}>{s!.next}</Button>}
            </div>
          </>
        )}
      </section>
    </>
  );
}
