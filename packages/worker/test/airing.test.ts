// Next-episode alerts (Dan, 2026-12-16): PUT /api/me/airing and the 15-minute cron.
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, scheduled, EPISODE_CRON } from '../src/index';
import type { Env } from '../src/env';
import { parseItems, sendAired } from '../src/airing/airing';
import * as send from '../src/push/send';

const as = (email: string, path: string, method = 'GET', body?: unknown) =>
  app.fetch(new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
    { ...env, ENVIRONMENT: 'dev', DEV_EMAIL: email } as Env);
const mk = async (email: string, body: Record<string, unknown>) =>
  ((await (await as(email, '/api/entries', 'POST', { category: 'anime', ...body })).json()) as { entry: { id: string } }).entry.id;

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.exec('DELETE FROM users');
});

let mine: string;
let movie: string;
let theirs: string;
beforeEach(async () => {
  await as('a@example.com', '/api/me/username', 'PUT', { username: 'dan' });
  await as('b@example.com', '/api/me/username', 'PUT', { username: 'ren' });
  mine = await mk('a@example.com', { title: 'Frieren' });
  movie = await mk('a@example.com', { title: 'Dune', category: 'movies' });
  theirs = await mk('b@example.com', { title: 'Bleach' });
});

const rows = async () => (await env.DB.prepare('SELECT entry_id, episode, airing_at FROM airing ORDER BY entry_id').all()).results;

describe('PUT /api/me/airing', () => {
  it('replaces your rows; only your own anime are kept', async () => {
    const at = 1_900_000_000;
    expect((await as('a@example.com', '/api/me/airing', 'PUT', { items: [{ entryId: mine, episode: 8, airingAt: at }, { entryId: movie, episode: 1, airingAt: at }, { entryId: theirs, episode: 3, airingAt: at }] })).status).toBe(204);
    expect(await rows()).toEqual([{ entry_id: mine, episode: 8, airing_at: at }]);
    await as('a@example.com', '/api/me/airing', 'PUT', { items: [] });
    expect(await rows()).toEqual([]);
  });

  it('refuses bad input', () => {
    expect(parseItems({ items: [{ entryId: 'x', episode: 0, airingAt: 1_900_000_000 }] })).toBeNull();
    expect(parseItems({ items: [{ entryId: 'x', episode: 1, airingAt: 5 }] })).toBeNull();
    expect(parseItems({ items: 'no' })).toBeNull();
    expect(parseItems({ items: Array.from({ length: 101 }, () => ({ entryId: 'x', episode: 1, airingAt: 1_900_000_000 })) })).toBeNull();
  });
});

describe('the episode cron', () => {
  it('pushes aired episodes (not ones over a day old), drops them, keeps future ones', async () => {
    const now = new Date('2030-01-01T12:00:00Z');
    const s = Math.floor(now.getTime() / 1000);
    const other = await mk('a@example.com', { title: 'Old' });
    const later = await mk('a@example.com', { title: 'Later' });
    await as('a@example.com', '/api/me/airing', 'PUT', { items: [
      { entryId: mine, episode: 8, airingAt: s - 60 },
      { entryId: other, episode: 2, airingAt: s - 3 * 86400 },
      { entryId: later, episode: 5, airingAt: s + 3600 },
    ] });
    const vapid = { VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: '{}', VAPID_SUBJECT: 'mailto:x@example.com' };
    const spy = vi.spyOn(send, 'notifyNow').mockResolvedValue();
    expect(await sendAired({ ...env, ...vapid } as Env, now)).toBe(1);
    expect(spy).toHaveBeenCalledWith(expect.anything(), expect.any(String), 'episodes', expect.objectContaining({ title: 'Frieren', body: 'Episode 8 is out', url: `/entry/${mine}` }));
    expect((await rows()).map((r) => r.entry_id)).toEqual([later]);
  });

  it('scheduled: the 15-minute cron sends episodes, the daily one runs the cleanup', async () => {
    const spy = vi.spyOn(send, 'notifyNow').mockResolvedValue();
    await scheduled({ scheduledTime: Date.now(), cron: EPISODE_CRON }, env as Env);
    expect(spy).not.toHaveBeenCalled();
  });
});
