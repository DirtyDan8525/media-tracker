import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { makeMe, mockApi, mockFetch } from '../../test/mockApi';
import { MemoryRouter, useNavigate } from 'react-router';
import { ToastProvider } from '../../design/components/Toast';
import { WHATS_NEW } from '../../whatsNew';
import { endTour, startTour } from './tourStore';
import { publicSettings } from '../../test/appSettings';
import { makeQueryClient } from '../../test/queryClient';
import { InstallBanner } from './InstallBanner';
import { InstallSteps } from './InstallSteps';
import { OnboardingHost } from './OnboardingHost';

/** The banner and the host read the admin's switches (GET /api/app), so they need a query client. */
const Q = ({ children }: { children: ReactNode }) => (
  <MemoryRouter><QueryClientProvider client={makeQueryClient()}><ToastProvider>{children}</ToastProvider></QueryClientProvider></MemoryRouter>
);

let me = makeMe();
vi.mock('../../shell/SessionGate', () => ({ useSessionMe: () => me }));

/** Test buttons that move the router like a person would. */
function Nav() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate('/discover/movies/tmdb/1')}>go result</button>
      <button type="button" onClick={() => navigate('/entry/e1')}>go entry</button>
    </>
  );
}

function standalone(on: boolean) {
  const orig = window.matchMedia;
  window.matchMedia = ((q: string) => (q.includes('display-mode') ? { ...orig(q), matches: on } : orig(q))) as typeof window.matchMedia;
  return () => { window.matchMedia = orig; };
}

beforeEach(() => { localStorage.clear(); me = makeMe(); });
afterEach(() => endTour());

describe('OnboardingHost: first-run tour (Dan, 2026-12-17)', () => {
  it('a new account gets the tour; Skip tour, then the install steps, and the account is marked done', async () => {
    me = makeMe({ createdAt: new Date().toISOString() });
    const calls = mockApi(me);
    render(<OnboardingHost />, { wrapper: Q });
    expect(await screen.findByRole('dialog', { name: 'Find something you love' })).toBeInTheDocument();
    expect(screen.getByText('1 of 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(screen.getByRole('dialog', { name: 'Install the app' })).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/me/settings'
      && (c.body as { settings: { tourDone?: boolean } }).settings.tourDone === true)).toBe(true));
  });

  it('skips the install steps when already installed', async () => {
    me = makeMe({ createdAt: new Date().toISOString() });
    mockApi(me);
    const restore = standalone(true);
    render(<OnboardingHost />, { wrapper: Q });
    await userEvent.click(await screen.findByRole('button', { name: 'Skip tour' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    restore();
  });

  it('no tour for an older account, one marked done, or one that saw the old walkthrough here', () => {
    for (const m of [makeMe({ createdAt: '2026-01-01T00:00:00Z' }), makeMe({ createdAt: new Date().toISOString(), settings: { ...makeMe().settings, tourDone: true } })]) {
      me = m;
      const { unmount } = render(<OnboardingHost />, { wrapper: Q });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      unmount();
    }
    me = makeMe({ createdAt: new Date().toISOString() });
    localStorage.setItem('mt-walkthrough-seen:u1', '1');
    render(<OnboardingHost />, { wrapper: Q });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('steps along as you do things: Search → a result → your title, then Next / Next, then the "Try it" card', async () => {
    me = makeMe({ createdAt: new Date().toISOString() });
    mockApi(me);
    render(<><OnboardingHost /><Nav /></>, { wrapper: Q });
    expect(await screen.findByRole('dialog', { name: 'Find something you love' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'go result' }));
    expect(await screen.findByRole('dialog', { name: 'Rate it right here' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'go entry' }));
    expect(await screen.findByRole('dialog', { name: "That's your title page" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog', { name: 'Better with friends' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    const last = screen.getByRole('dialog', { name: 'Things worth knowing' });
    expect(within(last).getByRole('link', { name: /Upcoming releases/ })).toHaveAttribute('href', '/calendar');
    await userEvent.click(within(last).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Things worth knowing' })).not.toBeInTheDocument();
  });

  it('can be started again (More / Help)', async () => {
    mockApi(me);
    render(<OnboardingHost />, { wrapper: Q });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => startTour());
    expect(await screen.findByRole('dialog', { name: 'Find something you love' })).toBeInTheDocument();
  });
});

describe('OnboardingHost: What\'s new card (Dan, 2026-12-17)', () => {
  it('shows once per release for an older account, top 3 items, and saves it as seen', async () => {
    me = makeMe({ createdAt: '2026-01-01T00:00:00Z', settings: { ...makeMe().settings, whatsNewSeen: 'Phase 5' } });
    const calls = mockApi(me);
    render(<OnboardingHost />, { wrapper: Q });
    const card = await screen.findByRole('dialog', { name: "What's new" });
    expect(within(card).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.click(within(card).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog', { name: "What's new" })).not.toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && (c.body as { settings: { whatsNewSeen?: string } }).settings.whatsNewSeen === WHATS_NEW[0]!.version)).toBe(true));
  });

  it('not shown when this release was already seen', () => {
    mockApi(me);
    render(<OnboardingHost />, { wrapper: Q });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Install steps', () => {
  it('shows both platforms with the manual steps when there is no install event', () => {
    render(<InstallSteps open onClose={() => {}} />);
    const d = within(screen.getByRole('dialog', { name: 'Install the app' }));
    expect(d.getAllByText('Add to Home Screen').length).toBeGreaterThan(0);
    expect(d.getByText('Edit Actions')).toBeInTheDocument();
    expect(d.getByText('Install app')).toBeInTheDocument();
    expect(d.queryByRole('button', { name: 'Install' })).not.toBeInTheDocument();
  });

  it('offers an Install button when the browser sent beforeinstallprompt, and calls its prompt', async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const ev = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    render(<InstallSteps open onClose={() => {}} />);
    act(() => { window.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Install' }));
    expect(prompt).toHaveBeenCalledOnce();
  });
});

describe('InstallBanner', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows "Install Media Tracker", opens the steps, and ✕ dismisses it for good', async () => {
    const { unmount } = render(<InstallBanner />, { wrapper: Q });
    expect(screen.getByText('Install Media Tracker')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show me how' }));
    expect(screen.getByRole('dialog', { name: 'Install the app' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Install Media Tracker')).not.toBeInTheDocument();
    unmount();
    render(<InstallBanner />, { wrapper: Q });
    expect(screen.queryByText('Install Media Tracker')).not.toBeInTheDocument();
  });

  it('is hidden when already installed (display-mode: standalone)', () => {
    const restore = standalone(true);
    render(<InstallBanner />, { wrapper: Q });
    expect(screen.queryByText('Install Media Tracker')).not.toBeInTheDocument();
    restore();
  });

  it('is hidden when iOS reports navigator.standalone', () => {
    vi.stubGlobal('navigator', { ...navigator, standalone: true });
    render(<InstallBanner />, { wrapper: Q });
    expect(screen.queryByText('Install Media Tracker')).not.toBeInTheDocument();
  });

  it('still works when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    render(<InstallBanner />, { wrapper: Q });
    expect(screen.getByText('Install Media Tracker')).toBeInTheDocument();
  });
});

describe('switched off by the admin (AD2)', () => {
  it('the install banner is gone when its switch is off', async () => {
    mockFetch({ 'GET /api/app': { body: publicSettings({ features: { installBanner: false } }) } });
    render(<InstallBanner />, { wrapper: Q });
    await waitFor(() => expect(screen.queryByText('Install Media Tracker')).not.toBeInTheDocument());
  });

  it('the first-run tour is skipped when its switch is off', async () => {
    me = makeMe({ createdAt: new Date().toISOString() });
    mockFetch({ 'GET /api/app': { body: publicSettings({ features: { walkthrough: false } }) } });
    render(<OnboardingHost />, { wrapper: Q });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('the install banner shows the admin\'s app name', async () => {
    mockFetch({ 'GET /api/app': { body: publicSettings({ brand: { name: 'Our Shelf' } }) } });
    render(<InstallBanner />, { wrapper: Q });
    expect(await screen.findByText('Install Our Shelf')).toBeInTheDocument();
  });
});
