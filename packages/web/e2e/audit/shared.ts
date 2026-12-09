/**
 * Shared bits of the screen audit (npm run audit:screens): where things are written, the seeded data's
 * shape, the viewports and themes, and the finding types. See docs/SETUP.md "Checking every screen".
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
export const REPORT_DIR = resolve(ROOT, 'audit-report');
export const SHOTS_DIR = resolve(REPORT_DIR, 'shots');
export const DATA_DIR = resolve(REPORT_DIR, 'data');
export const SEED_FILE = resolve(DATA_DIR, 'seed.json');
/** The covers the seed step draws (served at FIXTURE_ORIGIN/covers/<name>.png). */
export const COVERS_DIR = resolve(DATA_DIR, 'covers');

export const AUDIT_PORT = 8790;
export const BASE_URL = `http://127.0.0.1:${AUDIT_PORT}`;
/** Covers and other "remote" files are served by page.route from here (never the network). */
export const FIXTURE_ORIGIN = 'https://audit.local';
export const PASSWORD = 'audit-password-123';

export type UserKey = 'dan' | 'ren' | 'alberto' | 'mika';

export interface SeedUser { id: string; username: string; cookie: string }

/** What the seed step leaves for the screen visits: sessions, and the ids the routes need. */
export interface Seed {
  users: Record<UserKey, SeedUser>;
  ids: {
    entryFrieren: string;
    entryLongTitle: string;
    entrySong: string;
    entryCustom: string;
    entryNoCover: string;
    friendEntry: string;
    customList: string;
    customListKey: string;
    directChat: string;
    groupChat: string;
    publicToken: string;
    joinToken: string;
    resetToken: string;
    inviteCode: string;
  };
}

export function readSeed(): Seed {
  if (!existsSync(SEED_FILE)) throw new Error(`No seed at ${SEED_FILE}: the seed project runs first.`);
  return JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed;
}

export type Severity = 'critical' | 'serious' | 'moderate' | 'minor';
export const SEVERITIES: Severity[] = ['critical', 'serious', 'moderate', 'minor'];

export type FindingType =
  | 'overflow-x' // the page scrolls sideways, or something sticks out past the screen edge
  | 'cut-off' // text that does not fit its box (clipped, or spilling out) without an ellipsis
  | 'covered' // an interactive element under the bottom bar / floating bubbles / a header, at the scroll end
  | 'tap-target' // a phone tap target under 44 px
  | 'a11y' // axe: serious/critical violations, and every colour-contrast one
  | 'console' // console errors and uncaught exceptions
  | 'request' // failed requests (the blocked outside lookups excluded)
  | 'error'; // the audit could not open or check the screen

export interface Finding {
  type: FindingType;
  severity: Severity;
  selector: string;
  text: string;
  detail: string;
  /** How many elements on the screen shared this finding (same type, selector shape and detail). */
  count?: number;
  /** Set when the finding is a known, accepted one (see ACCEPTED in screens.audit.ts): kept in the report, greyed out. */
  accepted?: string;
}

export interface Variant {
  id: string;
  label: string;
  viewport: { width: number; height: number };
  phone: boolean;
  theme: string;
  textScale?: 'largest';
  /** Only the main screens (see MAIN in screens.audit.ts). */
  mainOnly: boolean;
}

const PHONE = { width: 390, height: 844 };
const PC = { width: 1440, height: 900 };
const PC_WIDE = { width: 2300, height: 1200 };
/** The default theme (shared DEFAULT_USER_SETTINGS) and one light one. */
export const THEMES_AUDITED: readonly string[] = process.env.AUDIT_THEMES ? process.env.AUDIT_THEMES.split(',') : ['Midnight', 'Light'];

export const VARIANTS: Variant[] = THEMES_AUDITED.flatMap((theme) => {
  const t = theme.toLowerCase();
  return [
    { id: `phone-${t}`, label: `Phone 390×844 · ${theme}`, viewport: PHONE, phone: true, theme, mainOnly: false },
    { id: `pc-${t}`, label: `PC 1440×900 · ${theme}`, viewport: PC, phone: false, theme, mainOnly: false },
    { id: `pcwide-${t}`, label: `PC 2300×1200 · ${theme}`, viewport: PC_WIDE, phone: false, theme, mainOnly: true },
    { id: `phonebig-${t}`, label: `Phone · Largest text · ${theme}`, viewport: PHONE, phone: true, theme, textScale: 'largest' as const, mainOnly: true },
  ];
});

/** One visited screen in one variant. */
export interface ScreenResult {
  route: string;
  name: string;
  group: string;
  variant: string;
  shot: string | null;
  url: string;
  findings: Finding[];
  ms: number;
  /** The screen's state does not exist in this variant (e.g. the phone-only Filters sheet on PC). */
  skipped?: boolean;
}
