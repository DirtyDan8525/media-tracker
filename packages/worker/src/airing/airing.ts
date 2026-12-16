// Next-episode alerts (Dan, 2026-12-16; migration 0029). The device reads each watched anime's next episode from AniList
// and PUTs them here; the 15-minute cron pushes once an episode has aired and drops the row.
import { Hono } from 'hono';
import type { AppEnv } from '../auth/user';
import type { Env } from '../env';
import { notifyNow, pushConfigured } from '../push/send';

export const airing = new Hono<AppEnv>();

const MAX_ITEMS = 100;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** An episode that aired more than a day ago is old news: dropped without a push (the phone was off, the cron missed it). */
const STALE_S = 24 * 60 * 60;

interface Item { entryId: string; episode: number; airingAt: number }

export function parseItems(body: unknown): Item[] | null {
  const list = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(list) || list.length > MAX_ITEMS) return null;
  const out: Item[] = [];
  for (const raw of list) {
    const i = raw as Partial<Item> | null;
    if (!i || typeof i.entryId !== 'string' || !ID_RE.test(i.entryId)) return null;
    if (!Number.isInteger(i.episode) || i.episode! < 1 || i.episode! > 100_000) return null;
    if (!Number.isInteger(i.airingAt) || i.airingAt! < 1_000_000_000 || i.airingAt! > 9_999_999_999) return null;
    out.push({ entryId: i.entryId, episode: i.episode!, airingAt: i.airingAt! });
  }
  return out;
}

// PUT /api/me/airing { items: [{ entryId, episode, airingAt (Unix s) }] }: replaces your rows. Only your own anime count.
airing.put('/', async (c) => {
  let body: unknown = null;
  try { body = await c.req.json(); } catch { /* invalid below */ }
  const items = parseItems(body);
  if (!items) return c.json({ error: 'invalid' }, 400);
  const me = c.var.user.id;
  const stmts = [c.env.DB.prepare('DELETE FROM airing WHERE user_id = ?').bind(me)];
  for (const i of items) {
    stmts.push(c.env.DB.prepare(
      `INSERT INTO airing (user_id, entry_id, episode, airing_at) SELECT ?1, id, ?2, ?3 FROM entries WHERE id = ?4 AND user_id = ?1 AND category = 'anime'
       ON CONFLICT (user_id, entry_id) DO UPDATE SET episode = excluded.episode, airing_at = excluded.airing_at`,
    ).bind(me, i.episode, i.airingAt, i.entryId));
  }
  await c.env.DB.batch(stmts);
  return c.body(null, 204);
});

/** The cron's job: push every episode that has aired (within the last day), then drop those rows. Returns how many were pushed. */
export async function sendAired(env: Env, now: Date): Promise<number> {
  const nowS = Math.floor(now.getTime() / 1000);
  const { results } = await env.DB.prepare(
    `SELECT a.user_id, a.entry_id, a.episode, a.airing_at, e.title FROM airing a JOIN entries e ON e.id = a.entry_id
     WHERE a.airing_at <= ?1 ORDER BY a.airing_at LIMIT 200`,
  ).bind(nowS).all<{ user_id: string; entry_id: string; episode: number; airing_at: number; title: string }>();
  if (results.length === 0) return 0;
  let sent = 0;
  if (pushConfigured(env)) {
    for (const r of results) {
      if (nowS - r.airing_at > STALE_S) continue;
      await notifyNow(env, r.user_id, 'episodes', { title: r.title, body: `Episode ${r.episode} is out`, tag: `episode-${r.entry_id}`, url: `/entry/${r.entry_id}` });
      sent += 1;
    }
  }
  await env.DB.batch(results.map((r) => env.DB.prepare('DELETE FROM airing WHERE user_id = ? AND entry_id = ? AND airing_at = ?').bind(r.user_id, r.entry_id, r.airing_at)));
  return sent;
}
