/**
 * Screen audit, step 2: every route (packages/web/src/routes.tsx) in every variant (phone and PC, the default theme
 * and a light one; the main screens also on a 2300px PC and on a phone at "Largest" text). Each visit takes a
 * full-page screenshot and runs the layout checks (checks.ts), axe, and watches the console and the network.
 * Results go to audit-report/data; report.ts turns them into audit-report/index.html (global teardown).
 */
import AxeBuilder from '@axe-core/playwright';
import { test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { layoutChecks } from './checks';
import {
  BASE_URL, COVERS_DIR, DATA_DIR, FIXTURE_ORIGIN, SHOTS_DIR, VARIANTS, readSeed,
  type Finding, type ScreenResult, type Seed, type Severity, type Variant,
} from './shared';

interface Route {
  id: string;
  name: string;
  group: string;
  path: (s: Seed) => string;
  /** One of the main screens: also audited at 2300px and at the Largest text size. */
  main?: boolean;
  /** Visited with no session (sign-in, public links). */
  signedOut?: boolean;
  /** localStorage set before the visit. */
  storage?: Record<string, string>;
  /** Puts the screen into the state to audit (opens a sheet, a menu, a tab). Returns 'skip' when it does not apply here. */
  act?: (page: Page, v: Variant) => Promise<void | 'skip'>;
}

const ADMIN_PAGES: [string, string][] = [
  ['numbers', 'Numbers'], ['announcement', 'Announcement'], ['switches', 'Switches'], ['lists', 'Lists'], ['look', 'Look'],
  ['defaults', 'Defaults'], ['content', 'Content'], ['moderation', 'Moderation'], ['lookup', 'Lookup tools'], ['backup', 'Backup'], ['media', 'Media'],
];
const LISTS: [string, string][] = [
  ['movies', 'Movies'], ['tv', 'TV'], ['songs', 'Songs'], ['albums', 'Albums'], ['games', 'Games'], ['books', 'Books'], ['manga', 'Manga'], ['youtube', 'YouTube'],
];

const openDialog = async (page: Page, name: string | RegExp) => {
  await page.getByRole('dialog', { name }).first().waitFor({ state: 'visible', timeout: 5_000 });
};

export const ROUTES: Route[] = [
  // Lists
  { id: 'list-anime', name: 'List · Anime', group: 'Lists', path: () => '/list/anime', main: true },
  ...LISTS.map(([key, name]): Route => ({ id: `list-${key}`, name: `List · ${name}`, group: 'Lists', path: () => `/list/${key}` })),
  { id: 'list-custom', name: 'List · Restaurants (custom)', group: 'Lists', path: (s) => `/list/${s.ids.customListKey}` },
  { id: 'list-anime-plan', name: 'List · Anime, Plan view', group: 'Lists', path: () => '/list/anime', storage: { 'mt:plan-view:anime': '1' } },
  { id: 'add-sheet', name: 'Add sheet', group: 'Lists', path: () => '/list/anime', act: async (page) => {
    await page.getByRole('link', { name: 'Add anime' }).or(page.getByRole('button', { name: 'Add anime' })).first().click();
    await openDialog(page, 'Add');
  } },
  // Entries
  { id: 'entry-own', name: 'Entry · Frieren (own)', group: 'Entries', path: (s) => `/entry/${s.ids.entryFrieren}`, main: true },
  { id: 'entry-long', name: 'Entry · very long title', group: 'Entries', path: (s) => `/entry/${s.ids.entryLongTitle}` },
  { id: 'entry-nocover', name: 'Entry · no cover, one long word', group: 'Entries', path: (s) => `/entry/${s.ids.entryNoCover}` },
  { id: 'entry-song', name: 'Entry · song (preview, Spotify)', group: 'Entries', path: (s) => `/entry/${s.ids.entrySong}` },
  { id: 'entry-custom', name: 'Entry · custom list', group: 'Entries', path: (s) => `/entry/${s.ids.entryCustom}` },
  { id: 'entry-friend', name: "Entry · friend's (Ren)", group: 'Entries', path: (s) => `/u/ren/entry/${s.ids.friendEntry}` },
  // Search and Activity
  { id: 'search', name: 'Search · results', group: 'Search & Activity', path: () => '/search?q=chain', main: true },
  { id: 'activity', name: 'Activity · Everyone', group: 'Search & Activity', path: () => '/activity', main: true },
  { id: 'activity-friends', name: 'Activity · Friends', group: 'Search & Activity', path: () => '/activity?show=friends' },
  { id: 'activity-you', name: 'Activity · You', group: 'Search & Activity', path: () => '/activity?show=you' },
  { id: 'activity-filters', name: 'Activity · Filters sheet', group: 'Search & Activity', path: () => '/activity', act: async (page) => {
    const b = page.getByRole('button', { name: /^Filters/ });
    if (!(await b.isVisible())) return 'skip';
    await b.click();
    await openDialog(page, 'Filters');
  } },
  { id: 'activity-post', name: 'Activity · post details', group: 'Search & Activity', path: () => '/activity', act: async (page, v) => {
    await page.locator('.feed-post .activity-line__time').first().click();
    if (v.phone) await openDialog(page, 'Post details');
    else await page.locator('.activity-panel').waitFor({ state: 'visible', timeout: 5_000 });
  } },
  // Friends
  { id: 'friends', name: 'Friends hub', group: 'Friends', path: () => '/friends', main: true },
  { id: 'friend-lists', name: 'Friend profile · Lists', group: 'Friends', path: () => '/u/ren', main: true },
  { id: 'friend-top5', name: 'Friend profile · Top 5', group: 'Friends', path: () => '/u/ren?tab=top5' },
  { id: 'friend-stats', name: 'Friend profile · Stats', group: 'Friends', path: () => '/u/alberto?tab=stats' },
  { id: 'friend-compare', name: 'Friend profile · Compare', group: 'Friends', path: () => '/u/ren?tab=compare' },
  { id: 'add-by-code', name: 'Add a friend by code', group: 'Friends', path: (s) => `/add/${s.ids.inviteCode}` },
  // Messages
  { id: 'messages', name: 'Messages', group: 'Messages', path: () => '/messages', main: true },
  { id: 'messages-new', name: 'New chat', group: 'Messages', path: () => '/messages/new' },
  { id: 'messages-recommended', name: 'Recommended to you', group: 'Messages', path: () => '/messages/recommended' },
  { id: 'chat-direct', name: 'Chat · direct', group: 'Messages', path: (s) => `/messages/${s.ids.directChat}`, main: true },
  { id: 'chat-menu', name: 'Chat · message menu open', group: 'Messages', path: (s) => `/messages/${s.ids.directChat}`, act: async (page) => {
    const bubble = page.locator('.bubble').nth(2);
    await bubble.focus();
    await page.keyboard.press('Enter');
    await openDialog(page, 'Message options');
  } },
  { id: 'chat-group', name: 'Chat · group', group: 'Messages', path: (s) => `/messages/${s.ids.groupChat}` },
  { id: 'chat-popout', name: 'Chat · pop-out window', group: 'Messages', path: (s) => `/messages/${s.ids.groupChat}?popout=1` },
  // Top 5, Stats, Sharpen
  { id: 'top5', name: 'Top 5 · Mine', group: 'Top 5 & Stats', path: () => '/top5', main: true },
  { id: 'top5-friends', name: 'Top 5 · Friends', group: 'Top 5 & Stats', path: () => '/top5', act: async (page) => {
    await page.getByRole('radiogroup', { name: 'Whose Top 5' }).getByRole('radio', { name: 'Friends' }).check();
  } },
  { id: 'stats', name: 'Stats', group: 'Top 5 & Stats', path: () => '/stats' },
  { id: 'sharpen', name: 'Sharpen my ratings', group: 'Top 5 & Stats', path: () => '/sharpen' },
  // Profile and Settings
  { id: 'profile', name: 'Profile', group: 'Profile & Settings', path: () => '/profile', main: true },
  { id: 'profile-edit', name: 'Edit profile', group: 'Profile & Settings', path: () => '/profile', act: async (page) => {
    await page.getByRole('button', { name: 'Edit profile' }).click();
    await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 5_000 });
  } },
  { id: 'settings', name: 'Settings', group: 'Profile & Settings', path: () => '/settings' },
  { id: 'settings-appearance', name: 'Appearance', group: 'Profile & Settings', path: () => '/settings/appearance' },
  { id: 'settings-tags', name: 'Tags', group: 'Profile & Settings', path: () => '/settings/tags' },
  { id: 'settings-list-new', name: 'New list', group: 'Profile & Settings', path: () => '/settings/lists/new' },
  { id: 'settings-list-edit', name: 'Edit list (Restaurants)', group: 'Profile & Settings', path: (s) => `/settings/lists/${s.ids.customList}` },
  // More and info pages
  { id: 'more', name: 'More', group: 'More & info', path: () => '/more' },
  { id: 'help', name: 'Help', group: 'More & info', path: () => '/help' },
  { id: 'install', name: 'Install', group: 'More & info', path: () => '/install' },
  { id: 'whats-new', name: "What's new", group: 'More & info', path: () => '/whats-new' },
  { id: 'about', name: 'About', group: 'More & info', path: () => '/about' },
  { id: 'import', name: 'Import (with AniList)', group: 'More & info', path: () => '/import' },
  // Admin
  { id: 'admin', name: 'Admin', group: 'Admin', path: () => '/admin' },
  ...ADMIN_PAGES.map(([key, name]): Route => ({ id: `admin-${key}`, name: `Admin · ${name}`, group: 'Admin', path: () => `/admin/${key}` })),
  // Signed out and odd addresses
  { id: 'signin', name: 'Sign in (signed out)', group: 'Signed out', path: () => '/', signedOut: true },
  { id: 'public-profile', name: 'Public profile link', group: 'Signed out', path: (s) => `/p/${s.ids.publicToken}`, signedOut: true },
  { id: 'join', name: 'Sign-up link', group: 'Signed out', path: (s) => `/join/${s.ids.joinToken}`, signedOut: true },
  { id: 'reset', name: 'Password reset link', group: 'Signed out', path: (s) => `/reset/${s.ids.resetToken}`, signedOut: true },
  { id: 'not-found', name: '404 (unknown address)', group: 'Signed out', path: () => '/this-page-does-not-exist' },
];

/**
 * Findings looked at and accepted (they stay in the report, greyed, with the reason). `route` and `variant` are
 * regular expressions on the ids; `selector` / `detail` must appear in the finding's.
 */
const ACCEPTED: { type: Finding['type']; route?: RegExp; variant?: RegExp; selector?: string; text?: string; detail?: string; reason: string }[] = [
  { type: 'request', text: '/api/push/key — HTTP 503',
    reason: 'The audit server has no push keys (VAPID), so the key lookup answers 503 "not set up" by design; production with keys answers 200.' },
  { type: 'request', route: /^public-profile$/, text: '/cover/', detail: 'Request failed',
    reason: 'Public profile covers go through the Worker\'s cover proxy, which (rightly) refuses .local hosts and cannot reach the network here; the page shows its no-cover tile.' },
  { type: 'cut-off', route: /^(settings|profile-edit)$/, text: '/p/',
    reason: 'The public link is a read-only field with Copy and Share beside it; a long address scrolls inside it.' },
  { type: 'tap-target', selector: 'div.bubble',
    reason: 'A chat bubble is message text (hold or right-click opens its menu), not a button; a one-line bubble is 41 px tall.' },
  { type: 'tap-target', selector: 'a.entry-card__title',
    reason: 'A short title (e.g. "Pluto") is a text link as wide as its text; it is 44 px tall and the cover beside it opens the title too.' },
  { type: 'tap-target', selector: 'input#', detail: '×42px',
    reason: 'Text fields draw a 44 px box (.text-field); the input inside is 42 px because of the box\'s 1 px border, and the box is the visible target.' },
];

function acceptedReason(route: string, variant: string, f: Finding): string | undefined {
  return ACCEPTED.find((a) => a.type === f.type && (!a.route || a.route.test(route)) && (!a.variant || a.variant.test(variant))
    && (!a.selector || f.selector.includes(a.selector)) && (!a.text || f.text.includes(a.text)) && (!a.detail || f.detail.includes(a.detail)))?.reason;
}

/**
 * axe rules not run. label-content-name-mismatch (WCAG 2.5.3, an "experimental" axe rule) flags every badge and summary label:
 * "Friends, 4 new" for a tab showing "Friends 4", "Bocchi the Rock!, Completed, rated 9.4" for a title card. Those labels start with
 * the visible name, which is what voice control needs, so the ~700 reports per run were noise (screen audit, 2026-11-23).
 */
export const AXE_RULES_OFF = ['label-content-name-mismatch'];

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, serious: 1, moderate: 2, minor: 3 };

/** Same type, selector and detail on one screen: one row with a count. */
function dedupe(list: Finding[]): Finding[] {
  const by = new Map<string, Finding>();
  for (const f of list) {
    const key = `${f.type}|${f.selector}|${f.detail}`;
    const had = by.get(key);
    if (had) had.count = (had.count ?? 1) + 1;
    else by.set(key, { ...f, count: 1 });
  }
  return [...by.values()].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.type.localeCompare(b.type));
}

const NO_MOTION = `*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important;
  transition-duration: 0s !important; transition-delay: 0s !important; caret-color: transparent !important; scroll-behavior: auto !important; }`;

async function newContext(browser: Browser, v: Variant, seed: Seed, signedOut: boolean): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    baseURL: BASE_URL, viewport: v.viewport, deviceScaleFactor: 1, isMobile: v.phone, hasTouch: v.phone,
    reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'Europe/London',
  });
  if (!signedOut) {
    const [name, value] = seed.users.dan.cookie.split('=');
    await ctx.addCookies([{ name: name!, value: value!, domain: '127.0.0.1', path: '/', httpOnly: true, secure: false, sameSite: 'Lax' }]);
  }
  // First-run prompts off (walkthrough, install steps, notifications), the variant's theme and text size, and eager images
  // so the full-page screenshot has every cover.
  const storage: Record<string, string> = {
    [`mt-walkthrough-seen:${seed.users.dan.id}`]: '1', 'mt-install-dismissed': '1', 'mt-notify-prompt-seen': '1',
    'mt-theme': JSON.stringify({ theme: v.theme, colors: {} }),
    ...(v.textScale ? { 'mt-text-scale': v.textScale } : {}),
  };
  await ctx.addInitScript((s) => {
    try { for (const [k, val] of Object.entries(s)) localStorage.setItem(k, val); } catch { /* ignore */ }
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) {
        if (n instanceof HTMLImageElement) n.loading = 'eager';
        else if (n instanceof Element) n.querySelectorAll('img[loading=lazy]').forEach((i) => { (i as HTMLImageElement).loading = 'eager'; });
      }
    }).observe(document, { childList: true, subtree: true });
  }, storage);
  // Covers come from https://audit.local; every other outside address is blocked (the lookups the app would make).
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === FIXTURE_ORIGIN) {
      const m = /^\/covers\/([\w-]+)\.png$/.exec(url.pathname);
      const file = m ? resolve(COVERS_DIR, `${m[1]}.png`) : null;
      if (file && existsSync(file)) return route.fulfill({ status: 200, contentType: 'image/png', body: readFileSync(file) });
      return route.fulfill({ status: 200, contentType: 'text/plain', body: 'audit fixture' });
    }
    if (url.origin !== BASE_URL) return route.abort('blockedbyclient');
    // Song previews and Spotify links ask the real services: answer as if a clip and a link were found.
    if (url.pathname === '/api/preview') return route.fulfill({ json: { url: `${FIXTURE_ORIGIN}/preview.mp3` } });
    if (url.pathname === '/api/spotify/link') return route.fulfill({ json: { url: 'https://open.spotify.com/track/audit' } });
    if (url.pathname === '/api/trailer') return route.fulfill({ json: { youtubeId: null } });
    return route.continue();
  });
  return ctx;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.locator('[aria-busy="true"]').first().waitFor({ state: 'detached', timeout: 6_000 }).catch(() => undefined);
  await page.addStyleTag({ content: NO_MOTION });
  await page.evaluate(() => Promise.race([
    Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = r; i.onerror = r; }))),
    new Promise((r) => setTimeout(r, 4_000)),
  ]));
  await page.waitForTimeout(250);
}

async function audit(page: Page, v: Variant, r: Route, seed: Seed): Promise<ScreenResult> {
  const started = Date.now();
  const findings: Finding[] = [];
  const consoleErrors: string[] = [];
  const failed: string[] = [];
  const onConsole = (m: { type(): string; text(): string }) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    // A failed load is reported once, by the request check below.
    if (/Failed to load resource|ERR_BLOCKED_BY_CLIENT/.test(t)) return;
    consoleErrors.push(t);
  };
  const onPageError = (e: Error) => consoleErrors.push(`Uncaught: ${e.message}`);
  const onFailed = (req: { url(): string; failure(): { errorText: string } | null }) => {
    const u = new URL(req.url());
    if (u.origin !== BASE_URL) return; // the blocked outside lookups and the fixture host
    if (req.failure()?.errorText === 'net::ERR_ABORTED') return; // cancelled by the app (navigation, aborted fetch)
    failed.push(`${u.pathname}${u.search} — ${req.failure()?.errorText}`);
  };
  const onResponse = (res: { url(): string; status(): number }) => {
    const u = new URL(res.url());
    if (u.origin !== BASE_URL || res.status() < 400) return;
    if (r.signedOut && res.status() === 401) return; // signed out: "who am I" answers 401 by design
    failed.push(`${u.pathname}${u.search} — HTTP ${res.status()}`);
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('requestfailed', onFailed);
  page.on('response', onResponse);
  let shot: string | null = null;
  try {
    if (r.storage) {
      await page.goto('/favicon.svg');
      await page.evaluate((s) => { for (const [k, val] of Object.entries(s)) localStorage.setItem(k, val); }, r.storage);
    }
    await page.goto(r.path(seed), { waitUntil: 'load' });
    await settle(page);
    if (r.act) {
      const res = await r.act(page, v);
      if (res === 'skip') return { route: r.id, name: r.name, group: r.group, variant: v.id, shot: null, url: page.url(), findings: [], ms: 0, skipped: true };
      await settle(page);
    }
    // The prompts that show at most once should all be off; if one still came up, say so (and close it).
    const stray = page.getByRole('dialog', { name: /Your lists|Install|Notifications are here/ });
    if (await stray.count()) findings.push({ type: 'error', severity: 'moderate', selector: 'dialog', text: (await stray.first().getAttribute('aria-label')) ?? '', detail: 'A first-run prompt showed although its flag is set.' });

    // Full page: the viewport grows to the page's height (capped), so fixed bars sit at the real bottom instead of
    // across the middle of a stitched capture; then back to the variant's size for the checks.
    shot = `${r.id}__${v.id}.jpg`;
    // With a sheet or menu open, the screen as it is (a sheet sits at the bottom of the viewport, so a taller one would hide it).
    const dialogOpen = await page.locator('[role="dialog"]:visible, dialog[open]').count() > 0;
    const full = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    const tall = dialogOpen ? v.viewport.height : Math.min(full, 9000);
    if (tall > v.viewport.height + 1) {
      await page.setViewportSize({ width: v.viewport.width, height: tall });
      await page.waitForTimeout(300);
    }
    await page.screenshot({ path: resolve(SHOTS_DIR, shot), type: 'jpeg', quality: 80, animations: 'disabled', caret: 'hide' });
    if (tall > v.viewport.height + 1) {
      await page.setViewportSize(v.viewport);
      await page.waitForTimeout(300);
    }

    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).disableRules(AXE_RULES_OFF).analyze();
    for (const viol of axe.violations) {
      const impact = (viol.impact ?? 'minor') as Severity;
      if (viol.id !== 'color-contrast' && impact !== 'serious' && impact !== 'critical') continue;
      for (const node of viol.nodes.slice(0, 15)) {
        const why = node.any[0]?.message ?? node.failureSummary ?? '';
        findings.push({ type: 'a11y', severity: impact, selector: node.target.join(' '), text: (node.html ?? '').replace(/\s+/g, ' ').slice(0, 120),
          detail: `${viol.id}: ${viol.help}. ${why.split('\n')[0]}` });
      }
    }
    findings.push(...await page.evaluate(layoutChecks, { phone: v.phone, minTap: 44 }));
  } catch (e) {
    findings.push({ type: 'error', severity: 'serious', selector: '', text: '', detail: `The audit could not finish this screen: ${String(e instanceof Error ? e.message : e).split('\n')[0]}` });
  } finally {
    if (r.storage) await page.evaluate((keys) => { for (const k of keys) localStorage.removeItem(k); }, Object.keys(r.storage)).catch(() => undefined);
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('requestfailed', onFailed);
    page.off('response', onResponse);
  }
  for (const t of consoleErrors) findings.push({ type: 'console', severity: 'serious', selector: '', text: t.slice(0, 300), detail: 'Console error' });
  for (const t of failed) findings.push({ type: 'request', severity: 'serious', selector: '', text: t, detail: 'Request failed' });
  const final = dedupe(findings).map((f) => {
    const reason = acceptedReason(r.id, v.id, f);
    return reason ? { ...f, accepted: reason } : f;
  });
  return { route: r.id, name: r.name, group: r.group, variant: v.id, shot, url: page.url().replace(BASE_URL, ''), findings: final, ms: Date.now() - started };
}

test.describe.configure({ mode: 'parallel' });

for (const v of VARIANTS) {
  test(`screens · ${v.label}`, async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    mkdirSync(SHOTS_DIR, { recursive: true });
    const seed = readSeed();
    const only = process.env.AUDIT_ONLY ? new RegExp(process.env.AUDIT_ONLY) : null;
    const routes = ROUTES.filter((r) => (!v.mainOnly || r.main) && (!only || only.test(r.id)));
    const results: ScreenResult[] = [];
    let ctx: BrowserContext | null = null;
    let signedOutCtx: BrowserContext | null = null;
    for (const r of routes) {
      // A fresh page per screen (no state carried over); the contexts (cookies, storage) are shared.
      const c = r.signedOut ? (signedOutCtx ??= await newContext(browser, v, seed, true)) : (ctx ??= await newContext(browser, v, seed, false));
      const page = await c.newPage();
      results.push(await audit(page, v, r, seed));
      await page.close();
      // Written after every screen, so a run that stops early still leaves a report of what it saw.
      writeFileSync(resolve(DATA_DIR, `results-${v.id}.json`), JSON.stringify(results, null, 1));
    }
    await ctx?.close();
    await signedOutCtx?.close();
    writeFileSync(resolve(DATA_DIR, `results-${v.id}.json`), JSON.stringify(results, null, 1));
  });
}
