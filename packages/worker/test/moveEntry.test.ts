import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import type { Env } from '../src/env';
import type { Entry } from '@media-tracker/shared';

const A = 'a@example.com';
const B = 'b@example.com';
const as = (email: string, path: string, method = 'GET', body?: unknown) =>
  app.fetch(new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
    { ...env, ENVIRONMENT: 'dev', DEV_EMAIL: email } as Env);
const mk = async (email: string, body: Record<string, unknown>) => {
  const res = await as(email, '/api/entries', 'POST', body);
  expect(res.status).toBe(201);
  return ((await res.json()) as { entry: Entry }).entry;
};
const rate = async (id: string, rating: number) => expect((await as(A, `/api/entries/${id}`, 'PATCH', { rating })).status).toBe(200);
const list = async (category: string) => (await (await as(A, `/api/entries?category=${category}`)).json()) as Entry[];

afterEach(async () => { await env.DB.exec('DELETE FROM users'); });

describe('POST /api/entries/:id/move (Dan, 2026-12-17)', () => {
  it('moves the title, keeps its notes and status, and rates it again on the new list', async () => {
    const e = await mk(A, { category: 'tv', title: 'Steel Ball Run', notes: 'n', status: 'Completed' });
    await rate(e.id, 8.5);
    const res = await as(A, `/api/entries/${e.id}/move`, 'POST', { category: 'anime' });
    expect(res.status).toBe(200);
    const moved = (await res.json()) as Entry;
    expect(moved).toMatchObject({ id: e.id, category: 'anime', notes: 'n', status: 'Completed', rating: 8.5 });
    expect(await list('tv')).toHaveLength(0);
    expect((await list('anime')).map((x) => x.id)).toEqual([e.id]);
  });

  it('refuses a duplicate on the target list', async () => {
    const e = await mk(A, { category: 'tv', title: 'Dune' });
    const other = await mk(A, { category: 'anime', title: 'Dune' });
    const res = await as(A, `/api/entries/${e.id}/move`, 'POST', { category: 'anime' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'duplicate', duplicateOf: other.id });
  });

  it('a title with seasons cannot leave its season tab', async () => {
    const e = await mk(A, { category: 'anime', title: 'JoJo' });
    expect((await as(A, `/api/entries/${e.id}/seasons`, 'POST', { label: 'S1' })).status).toBe(201);
    expect((await as(A, `/api/entries/${e.id}/move`, 'POST', { category: 'movies' })).status).toBe(409);
  });

  it("someone else's title or a bad list: 404 / 400", async () => {
    const e = await mk(B, { category: 'tv', title: 'X' });
    expect((await as(A, `/api/entries/${e.id}/move`, 'POST', { category: 'anime' })).status).toBe(404);
    const mine = await mk(A, { category: 'tv', title: 'Y' });
    expect((await as(A, `/api/entries/${mine.id}/move`, 'POST', { category: 'nope' })).status).toBe(400);
  });
});
