import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useAppSettings } from '../../data/appSettings';
import { useSaveSettings } from '../../data/useMe';
import { useSessionMe } from '../../shell/SessionGate';
import { WHATS_NEW } from '../../whatsNew';
import { InstallSteps } from './InstallSteps';
import { isInstalled } from './install';
import { markWalkthroughSeen, walkthroughSeen } from './storage';
import { NotificationPrompt } from './NotificationPrompt';
import { Tour } from './Tour';
import { endTour, startTour, useTourStep } from './tourStore';
import { WhatsNewCard } from './WhatsNewCard';

/** Accounts newer than this get the tour on their first open; older ones get the "What's new" card instead. */
export const NEW_ACCOUNT_MS = 14 * 86_400_000;

/**
 * First run and updates (Dan, 2026-12-17). A new account: the interactive tour, then the install steps (unless installed).
 * Everyone else: the "What's new" card once per release. Both are remembered on the account, so a second device doesn't
 * show them again. Then the one-time notifications popup on phones. Mount once inside the signed-in app frame.
 */
export function OnboardingHost() {
  const me = useSessionMe();
  const app = useAppSettings();
  const { features } = app;
  const save = useSaveSettings();
  const step = useTourStep();
  const { pathname } = useLocation();
  const latest = (app.whatsNew ?? WHATS_NEW)[0];
  const created = me.createdAt ? Date.parse(me.createdAt) : NaN;
  const newAccount = Number.isFinite(created) && Date.now() - created < NEW_ACCOUNT_MS;
  const wantsTour = features.walkthrough && newAccount && !me.settings.tourDone && !walkthroughSeen(me.id);
  const [install, setInstall] = useState(false);
  const [newsClosed, setNewsClosed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (wantsTour && !started.current) { started.current = true; startTour(); }
  }, [wantsTour]);
  // The admin's switch can arrive after the tour started (it counts as on while unknown): stop it then.
  useEffect(() => {
    if (started.current && !features.walkthrough && step !== null) endTour();
  }, [features.walkthrough, step]);

  const finishTour = () => {
    // A tour started again from More, Help or Admin changes nothing on the account.
    if (!wantsTour) return;
    markWalkthroughSeen(me.id);
    // A new person has nothing to catch up on: the newest release counts as seen.
    save.mutate({ tourDone: true, ...(latest ? { whatsNewSeen: latest.version } : {}) });
    // The install steps follow only the first-run tour, not one started again from More or Help.
    if (!isInstalled() && features.installBanner) setInstall(true);
  };

  const tour = <Tour onFinish={finishTour} />;
  if (step !== null) return tour;
  if (install) return <InstallSteps open onClose={() => setInstall(false)} />;
  if (wantsTour) return tour;
  // Not on the What's new page itself.
  if (latest && !newsClosed && me.settings.whatsNewSeen !== latest.version && pathname !== '/whats-new') {
    return <WhatsNewCard release={latest} onClose={() => { setNewsClosed(true); save.mutate({ whatsNewSeen: latest.version }); }} />;
  }
  // The notifications popup comes last: only once the tour, install steps and news are out of the way.
  return <>{tour}<NotificationPrompt /></>;
}
