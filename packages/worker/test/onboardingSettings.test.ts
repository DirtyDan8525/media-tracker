import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import type { Env } from '../src/env';

const as = (path: string, method = 'GET', body?: unknown) =>
  app.fetch(new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
    { ...env, ENVIRONMENT: 'dev', DEV_EMAIL: 'tour@example.com' } as Env);
type S = { settings: { tourDone: boolean; whatsNewSeen: string }; customized: Record<string, unknown> };

afterEach(async () => { await env.DB.exec('DELETE FROM users'); });

describe('tour and What\'s new settings (Dan, 2026-12-17)', () => {
  it('default to not done / none; save per account; not marked customized', async () => {
    const me = (await (await as('/api/me')).json()) as S;
    expect(me.settings).toMatchObject({ tourDone: false, whatsNewSeen: '' });
    const res = await as('/api/me/settings', 'PUT', { settings: { tourDone: true, whatsNewSeen: 'December update' } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as S;
    expect(body.customized.tourDone).toBeUndefined();
    expect(((await (await as('/api/me')).json()) as S).settings).toMatchObject({ tourDone: true, whatsNewSeen: 'December update' });
  });

  it('refuses the wrong types and an over-long version', async () => {
    expect((await as('/api/me/settings', 'PUT', { settings: { tourDone: 'yes' } })).status).toBe(400);
    expect((await as('/api/me/settings', 'PUT', { settings: { whatsNewSeen: 5 } })).status).toBe(400);
    expect((await as('/api/me/settings', 'PUT', { settings: { whatsNewSeen: 'x'.repeat(61) } })).status).toBe(400);
  });
});
