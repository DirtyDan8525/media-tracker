import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import type { Env } from '../src/env';

const A = 'a@example.com';
const B = 'b@example.com';

const as = (email: string, path: string, method = 'GET', body?: unknown) =>
  app.fetch(
    new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
    { ...env, ENVIRONMENT: 'dev', DEV_EMAIL: email } as Env,
  );
const json = async <T = any>(res: Response) => (await res.json()) as T;
const put = (email: string, banner: unknown) => as(email, '/api/me/banner', 'PUT', { banner });

beforeEach(async () => {
  for (const [e, u] of [[A, 'dan'], [B, 'ren']] as const) expect((await as(e, '/api/me/username', 'PUT', { username: u })).status).toBe(200);
});
afterEach(async () => {
  await env.DB.exec('DELETE FROM entries; DELETE FROM friendships; DELETE FROM users');
});

async function addTitle(email: string, title: string, isPrivate = false) {
  const res = await as(email, '/api/entries', 'POST', { category: 'anime', title, coverUrl: `https://img.test/${title}.jpg`, rating: 9, isPrivate });
  expect(res.status).toBeLessThan(300);
  return (await json(res)).entry.id as string;
}

describe('profile banner (Dan, 2026-12-08)', () => {
  it('defaults to your #1 with the default blur; saves a colour, the theme colour or one of your titles, with a blur 0-100', async () => {
    expect((await json(await as(A, '/api/me'))).banner).toEqual({ kind: 'top', blur: 60 });
    let res = await put(A, { kind: 'color', color: '#C2417A', blur: 10 });
    expect(res.status).toBe(200);
    expect((await json(res)).banner).toEqual({ kind: 'color', color: '#c2417a', blur: 10 });
    expect((await json(await as(A, '/api/me'))).banner).toEqual({ kind: 'color', color: '#c2417a', blur: 10 });
    expect((await json(await put(A, { kind: 'theme', blur: 500 }))).banner).toEqual({ kind: 'theme', blur: 100 });
    const id = await addTitle(A, 'Frieren');
    expect((await json(await put(A, { kind: 'entry', entryId: id, blur: 0 }))).banner).toEqual({ kind: 'entry', entryId: id, blur: 0 });
    // Position: which part of the cover shows (0 top, 100 bottom; the middle is the default and isn't stored).
    expect((await json(await put(A, { kind: 'entry', entryId: id, blur: 0, pos: 12 }))).banner).toEqual({ kind: 'entry', entryId: id, blur: 0, pos: 12 });
    expect((await json(await put(A, { kind: 'top', blur: 40, pos: 150 }))).banner).toEqual({ kind: 'top', blur: 40, pos: 100 });
    expect((await json(await put(A, { kind: 'top', blur: 40, pos: 50 }))).banner).toEqual({ kind: 'top', blur: 40 });
  });

  it("refuses bad shapes and someone else's title", async () => {
    for (const bad of [null, {}, { kind: 'color', color: 'red' }, { kind: 'entry' }, { kind: 'nope' }]) expect((await put(A, bad)).status).toBe(400);
    const theirs = await addTitle(B, 'Pluto');
    expect((await put(A, { kind: 'entry', entryId: theirs, blur: 50 })).status).toBe(400);
  });

  it("friends see your banner and its cover; a private title's cover is never sent (they get the default)", async () => {
    await as(B, '/api/friends/requests', 'POST', { username: 'dan' });
    expect((await as(A, `/api/friends/${(await json(await as(B, '/api/me'))).id}/accept`, 'POST')).status).toBe(204);
    const pub = await addTitle(A, 'Frieren');
    await put(A, { kind: 'entry', entryId: pub, blur: 20 });
    let seen = await json(await as(B, '/api/users/dan'));
    expect(seen.banner).toEqual({ kind: 'entry', entryId: pub, blur: 20 });
    expect(seen.bannerCover).toBe('https://img.test/Frieren.jpg');
    const secret = await addTitle(A, 'Secret', true);
    await put(A, { kind: 'entry', entryId: secret, blur: 20 });
    seen = await json(await as(B, '/api/users/dan'));
    expect(seen.banner).toEqual({ kind: 'top', blur: 20 });
    expect(seen.bannerCover).toBeNull();
    expect(JSON.stringify(seen)).not.toContain('Secret');
  });
});
