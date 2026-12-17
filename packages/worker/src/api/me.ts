import { Hono } from 'hono';
import {
  AVATAR_MAX_BYTES,
  BUILTIN_CATEGORIES,
  COMPARE_ASK,
  isBuiltinCategory,
  DEFAULT_USER_SETTINGS,
  NAV_SIDES,
  NOTIFY_KEYS,
  decodeAvatar,
  markCustomized,
  mergePatch,
  parseQuietUntil,
  QUIET_MAX_AHEAD_MS,
  validateBio, validateBanner,
  SEARCH_SCOPE,
  THEMES,
  type Category,
  type UserSettings,
} from '@media-tracker/shared';
import { USERNAME_RE, type AppEnv, type AppUser } from '../auth/user';
import { ensureTyped } from '../ratings/store';
import { ensureInviteCode, newInviteCode } from '../social/inviteCode';
import { newPublicToken, publicTokenHash } from '../social/publicLink';

export const me = new Hono<AppEnv>();

const HEX_RE = /^#[0-9a-f]{6}$/i;

const ROLE_KEYS = Object.keys(THEMES.Midnight!);
const TAB_KEYS = Object.keys(DEFAULT_USER_SETTINGS.tabs);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export type SanitizeResult = { ok: true; settings: UserSettings } | { ok: false };

/**
 * Validates a partial settings update and merges it into `current`.
 * Unknown keys are dropped (that includes the removed compareStyle, compareRoom and
 * compareWindow); a known key with a bad value fails the whole update. `tiers` is
 * dropped too: only PUT /api/ratings/tiers/:list writes it, because a change re-fits scores (Q3).
 * `tabs`, `colors`, `notify` and `nav` merge per key; scalars replace. Does not mutate `current`.
 */
export function sanitizeSettings(partial: unknown, current: UserSettings, customKeys: readonly string[] = []): SanitizeResult {
  if (!isPlainObject(partial)) return { ok: false };
  const next: UserSettings = { ...current, tabs: { ...current.tabs }, colors: { ...current.colors }, notify: { ...current.notify }, nav: { ...current.nav } };

  if ('theme' in partial) {
    const t = partial.theme;
    if (typeof t !== 'string' || !(t === 'Custom' || Object.hasOwn(THEMES, t))) return { ok: false };
    next.theme = t;
  }
  if ('colors' in partial) {
    const c = partial.colors;
    if (!isPlainObject(c)) return { ok: false };
    for (const [k, v] of Object.entries(c)) {
      if (!ROLE_KEYS.includes(k)) continue;
      if (typeof v !== 'string' || !HEX_RE.test(v)) return { ok: false };
      next.colors[k] = v;
    }
  }
  if ('tabs' in partial) {
    const t = partial.tabs;
    if (!isPlainObject(t)) return { ok: false };
    for (const [k, v] of Object.entries(t)) {
      if (!TAB_KEYS.includes(k) && !customKeys.includes(k)) continue;
      if (typeof v !== 'boolean') return { ok: false };
      next.tabs[k] = v;
    }
  }
  if ('notify' in partial) {
    const n = partial.notify;
    if (!isPlainObject(n)) return { ok: false };
    for (const [k, v] of Object.entries(n)) {
      if (!(NOTIFY_KEYS as readonly string[]).includes(k)) continue;
      if (typeof v !== 'boolean') return { ok: false };
      next.notify[k as (typeof NOTIFY_KEYS)[number]] = v;
    }
  }
  if ('nav' in partial) {
    const n = partial.nav;
    if (!isPlainObject(n)) return { ok: false };
    if ('side' in n) {
      if (typeof n.side !== 'string' || !(NAV_SIDES as readonly string[]).includes(n.side)) return { ok: false };
      next.nav.side = n.side as (typeof NAV_SIDES)[number];
    }
    if ('collapsed' in n) {
      if (typeof n.collapsed !== 'boolean') return { ok: false };
      next.nav.collapsed = n.collapsed;
    }
  }
  if ('listOrder' in partial) {
    const o = partial.listOrder;
    if (!Array.isArray(o) || o.length > BUILTIN_CATEGORIES.length + customKeys.length) return { ok: false };
    const seen = new Set<string>();
    for (const c of o) {
      // Your own custom lists may be placed too (a deleted one is refused, like any unknown key).
      if (typeof c !== 'string' || !(isBuiltinCategory(c) || customKeys.includes(c)) || seen.has(c)) return { ok: false };
      seen.add(c);
    }
    next.listOrder = o as Category[];
  }
  if ('coverViewer' in partial) {
    if (typeof partial.coverViewer !== 'boolean') return { ok: false };
    next.coverViewer = partial.coverViewer;
  }
  if ('quietUntil' in partial) {
    const q = partial.quietUntil;
    if (q === null) next.quietUntil = null;
    else {
      const iso = parseQuietUntil(q);
      // An ISO time no further ahead than 24 h (plus slack): quiet mode always ends by itself.
      if (iso === null || Date.parse(iso) - Date.now() > QUIET_MAX_AHEAD_MS) return { ok: false };
      next.quietUntil = iso;
    }
  }
  if ('tourDone' in partial) {
    if (typeof partial.tourDone !== 'boolean') return { ok: false };
    next.tourDone = partial.tourDone;
  }
  if ('whatsNewSeen' in partial) {
    const w = partial.whatsNewSeen;
    if (typeof w !== 'string' || w.length > 60) return { ok: false };
    next.whatsNewSeen = w;
  }
  const enums = [
    ['compareAsk', COMPARE_ASK],
    ['searchScope', SEARCH_SCOPE],
  ] as const;
  for (const [key, allowed] of enums) {
    if (!(key in partial)) continue;
    const v = partial[key];
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) return { ok: false };
    next[key] = v;
  }
  return { ok: true, settings: next };
}

const invalid = { error: 'invalid' } as const;

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return isPlainObject(body) ? body : null;
  } catch {
    return null;
  }
}

/** S14: trimmed, 1-40 characters, or null to clear. undefined = invalid. */
export function cleanDisplayName(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  const name = raw.trim();
  return name.length < 1 || [...name].length > 40 ? undefined : name;
}

/** The one shape every /api/me* response returns. */
export function meBody(user: AppUser) {
  const { id, email, username, isAdmin, settings, customized, avatarAt, createdAt, displayName, bio, status, customLists, recentEmoji, banner } = user;
  return { id, email, username, isAdmin, settings, customized, avatarAt, createdAt, displayName, bio, status, customLists, recentEmoji, banner };
}

// 2 queries (≤ 21 when the lazy typed-number backfill finds sets to re-fit; Ruling N2). The
// backfill is optional (every read and rating path derives a missing typed number), so a failure
// is logged and /me, which the app needs to boot, still answers.
me.get('/', async (c) => {
  try {
    await ensureTyped(c.env.DB, c.var.user.id, c.var.user.settings);
  } catch (err) {
    console.error('ensureTyped failed', err);
  }
  return c.json(meBody(c.var.user));
});

me.put('/username', async (c) => {
  const body = await readJson(c.req.raw);
  if (!body || typeof body.username !== 'string') return c.json(invalid, 400);
  const username = body.username.toLowerCase();
  if (!USERNAME_RE.test(username)) return c.json(invalid, 400);

  const user = c.var.user;
  const clash = await c.env.DB.prepare('SELECT id FROM users WHERE username = ? AND id != ?')
    .bind(username, user.id)
    .first();
  if (clash) return c.json({ error: 'taken' }, 409);

  try {
    await c.env.DB.prepare('UPDATE users SET username = ? WHERE id = ?').bind(username, user.id).run();
  } catch (err) {
    // A concurrent claim can slip past the pre-check; the UNIQUE index is the real guard.
    if (/UNIQUE/i.test(String(err instanceof Error ? err.message : err))) return c.json({ error: 'taken' }, 409);
    throw err;
  }
  return c.json(meBody({ ...user, username }));
});

// 1 query (+ sign-in). Item 17: trimmed, line breaks kept, <= 150 characters, <= 4 lines, no links ('no_links'); empty clears it.
me.put('/bio', async (c) => {
  const body = await readJson(c.req.raw);
  if (!body) return c.json(invalid, 400);
  const v = validateBio(body.bio);
  if (!v.ok) return c.json({ error: v.error }, 400);
  await c.env.DB.prepare('UPDATE users SET bio = ? WHERE id = ?').bind(v.bio, c.var.user.id).run();
  return c.json(meBody({ ...c.var.user, bio: v.bio }));
});

// 1-2 queries (+ sign-in). Profile banner (Dan, 2026-12-08): { kind: 'top' | 'entry' | 'color' | 'theme', entryId?, color?, blur 0-100 }.
// An entry banner must be one of your own titles.
me.put('/banner', async (c) => {
  const body = await readJson(c.req.raw);
  const banner = body ? validateBanner(body.banner) : null;
  if (!banner) return c.json(invalid, 400);
  if (banner.kind === 'entry') {
    const own = await c.env.DB.prepare('SELECT 1 FROM entries WHERE id = ? AND user_id = ?').bind(banner.entryId, c.var.user.id).first();
    if (!own) return c.json(invalid, 400);
  }
  await c.env.DB.prepare('UPDATE users SET banner_json = ? WHERE id = ?').bind(JSON.stringify(banner), c.var.user.id).run();
  return c.json(meBody({ ...c.var.user, banner }));
});

/**
 * What a settings update actually sets: only the keys it carried (and that were valid), with their new values. Written as a
 * merge patch, so everything else stays as stored and keeps following the admin defaults.
 */
function settingsDelta(partial: Record<string, unknown>, next: UserSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ['theme', 'compareAsk', 'searchScope', 'coverViewer', 'listOrder'] as const) if (k in partial) out[k] = next[k];
  // Personal: saved, but never marked `customized` (admin Defaults do not touch it). null removes the key.
  if ('quietUntil' in partial) out.quietUntil = next.quietUntil;
  if ('tourDone' in partial) out.tourDone = next.tourDone;
  if ('whatsNewSeen' in partial) out.whatsNewSeen = next.whatsNewSeen;
  for (const g of ['tabs', 'colors', 'notify', 'nav'] as const) {
    const p = partial[g];
    if (!isPlainObject(p)) continue;
    const leaves: Record<string, unknown> = {};
    for (const leaf of Object.keys(p)) if (Object.hasOwn(next[g], leaf)) leaves[leaf] = (next[g] as Record<string, unknown>)[leaf];
    if (Object.keys(leaves).length) out[g] = leaves;
  }
  return out;
}

// 1 query (+ sign-in). Saves what this update sets and marks it as the person's own (`customized`), so every
// setting they never touch keeps following the admin defaults. The answer is the effective settings.
me.put('/settings', async (c) => {
  const body = await readJson(c.req.raw);
  if (!body) return c.json(invalid, 400);
  const user = c.var.user;
  const result = sanitizeSettings(body.settings, user.settings, user.customLists.map((l) => l.key));
  if (!result.ok) return c.json(invalid, 400);
  const delta = settingsDelta(body.settings as Record<string, unknown>, result.settings);
  // Colours are personal (no admin default), so they are not tracked.
  const { colors, ...tracked } = delta;
  const customized = markCustomized(user.customized, tracked);
  void colors;
  // Written whole (as before), so stale keys still drop out; unchanged settings keep their stored value and keep following the defaults.
  const stored = mergePatch(user.storedSettings, delta);
  await c.env.DB.prepare('UPDATE users SET settings_json = ? WHERE id = ?').bind(JSON.stringify({ ...(stored as object), customized }), user.id).run();
  return c.json({ settings: result.settings, customized });
});

// Base64 of a maximum-size photo is about 87.4 KB; allow a little for the JSON around it.
const AVATAR_BODY_MAX = Math.ceil(AVATAR_MAX_BYTES / 3) * 4 + 1024;

/** Reads the request body as JSON, refusing (null) anything over `max` bytes before parsing it. */
async function readJsonCapped(req: Request, max: number): Promise<unknown> {
  const declared = req.headers.get('content-length');
  if (declared !== null && !(Number(declared) <= max)) return null;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const ch of chunks) {
    all.set(ch, at);
    at += ch.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    return null;
  }
}

// 2 queries (+ sign-in). The photo is the caller's own: the row key is the signed-in user id.
me.put('/avatar', async (c) => {
  const decoded = decodeAvatar(await readJsonCapped(c.req.raw, AVATAR_BODY_MAX));
  if (!decoded) return c.json(invalid, 400);

  const user = c.var.user;
  // avatarAt is the cache-busting version in /api/me/avatar?v=; keep it strictly increasing.
  let now = new Date().toISOString();
  if (user.avatarAt !== null && now <= user.avatarAt) now = new Date(Date.parse(user.avatarAt) + 1).toISOString();
  const data = decoded.bytes.buffer.slice(decoded.bytes.byteOffset, decoded.bytes.byteOffset + decoded.bytes.byteLength) as ArrayBuffer;
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO avatars (user_id, mime, data, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
    ).bind(user.id, decoded.type, data, now),
    c.env.DB.prepare('UPDATE users SET avatar_at = ? WHERE id = ?').bind(now, user.id),
  ]);
  return c.json(meBody({ ...user, avatarAt: now }));
});

// 1 query (+ sign-in)
me.get('/avatar', async (c) => {
  const row = await c.env.DB.prepare('SELECT mime, data FROM avatars WHERE user_id = ?')
    .bind(c.var.user.id)
    .first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : Uint8Array.from(row.data);
  return new Response(bytes, {
    headers: {
      'Content-Type': row.mime,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

// 2 queries (+ sign-in)
me.delete('/avatar', async (c) => {
  const user = c.var.user;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM avatars WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('UPDATE users SET avatar_at = NULL WHERE id = ?').bind(user.id),
  ]);
  return c.json(meBody({ ...user, avatarAt: null }));
});

// 1 query when the code exists, 2-4 on first use (read, write, read; once more after a unique clash). (+ sign-in)
me.get('/invite', async (c) => c.json({ code: await ensureInviteCode(c.env.DB, c.var.user.id) }));

// Public profile link (item 34). The hash (public_token_hash) is the lookup key for /api/public/:token; since
// 2026-11-20 (migration 0024) the raw token is kept too (public_token) so the owner can share the link any time.
// Links made before 0024 have no stored token: they are reported as { on: true, link: null, legacy: true } and
// keep working until the owner makes a new one. 1 query (+ sign-in).
me.get('/public-link', async (c) => {
  const row = await c.env.DB.prepare('SELECT public_token_hash IS NOT NULL AS on_, public_token FROM users WHERE id = ?')
    .bind(c.var.user.id).first<{ on_: number; public_token: string | null }>();
  const h = { 'Cache-Control': 'no-store' };
  if (row?.on_ !== 1) return c.json({ on: false }, 200, h);
  if (!row.public_token) return c.json({ on: true, link: null, legacy: true }, 200, h);
  return c.json({ on: true, link: `${new URL(c.req.url).origin}/p/${row.public_token}` }, 200, h);
});

// 1 query (+ sign-in). Creates or replaces the link; the old one stops working at once. A clash of two
// 128-bit random tokens is not a real case, so a unique-index failure is just a 500.
me.post('/public-link', async (c) => {
  const token = newPublicToken();
  await c.env.DB.prepare('UPDATE users SET public_token_hash = ?, public_token = ?, public_link_at = ? WHERE id = ?')
    .bind(await publicTokenHash(token), token, new Date().toISOString(), c.var.user.id)
    .run();
  return c.json({ link: `${new URL(c.req.url).origin}/p/${token}` }, 200, { 'Cache-Control': 'no-store' });
});

// 1 query (+ sign-in). Off: the link stops working and the stored token is cleared.
me.delete('/public-link', async (c) => {
  await c.env.DB.prepare('UPDATE users SET public_token_hash = NULL, public_token = NULL, public_link_at = NULL WHERE id = ?').bind(c.var.user.id).run();
  return c.body(null, 204);
});

// 1 query, 2 after a unique clash (+ sign-in). The old link stops working at once.
me.post('/invite', async (c) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const code = newInviteCode();
    try {
      await c.env.DB.prepare('UPDATE users SET invite_code = ? WHERE id = ?').bind(code, c.var.user.id).run();
      return c.json({ code });
    } catch (err) {
      if (attempt === 0 && /UNIQUE/i.test(String(err instanceof Error ? err.message : err))) continue;
      throw err;
    }
  }
  throw new Error('could not create invite code');
});

// 1 query (+ sign-in)
me.put('/display-name', async (c) => {
  const body = await readJson(c.req.raw);
  if (!body || !('displayName' in body)) return c.json(invalid, 400);
  const displayName = cleanDisplayName(body.displayName);
  if (displayName === undefined) return c.json(invalid, 400);
  await c.env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(displayName, c.var.user.id).run();
  return c.json(meBody({ ...c.var.user, displayName }));
});
