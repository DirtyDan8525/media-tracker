// Search → Discover (Dan, 2026-12-16): GET /api/discover/search and /trending, the sources' browse functions, and AniList's browse/trending.
import { env } from 'cloudflare:workers';
import { anilist } from '@media-tracker/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import type { Env } from '../src/env';
import { sha256Hex } from '../src/auth/session';
import { resetPacing } from '../src/lookup/http';

const TOKEN = 'tokentokentokentokentokentokentokentokentok';
const get = (path: string, extra: Partial<Env> = {}) =>
  app.fetch(new Request(`https://app.test/api/${path}`, { headers: { cookie: `mt_session=${TOKEN}` } }), { ...env, ENVIRONMENT: 'prod', DEV_EMAIL: undefined, TMDB_KEY: 'k'.repeat(32), ...extra } as Env);

beforeEach(async () => {
  resetPacing();
  const now = new Date().toISOString();
  await env.DB.exec('DELETE FROM lookup_cache');
  await env.DB.exec('DELETE FROM sessions');
  await env.DB.exec('DELETE FROM users');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, username, settings_json, is_admin, created_at) VALUES ('u1', 'dan@example.com', 'dan', '{}', 0, ?)").bind(now),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_used_at) VALUES (?, 'u1', ?, ?, ?)")
      .bind(await sha256Hex(TOKEN), now, new Date(Date.now() + 86_400_000).toISOString(), now),
  ]);
});
afterEach(() => vi.restoreAllMocks());

function mock(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    for (const [prefix, f] of Object.entries(routes)) if (url.startsWith(prefix)) return f();
    return new Response('{}', { status: 500 });
  });
  return calls;
}

const movie = (id: number, title: string, year = '2021') => ({ id, title, original_title: title, release_date: `${year}-10-22`, popularity: 100 - id, poster_path: `/p${id}.jpg` });

describe('GET /api/discover/search', () => {
  it('movies: TMDB matches, best first, no detail calls, and a second search is served from the cache', async () => {
    const calls = mock({ 'https://api.themoviedb.org/3/search/movie': () => Response.json({ results: [movie(2, 'Dune: Part Two', '2024'), movie(1, 'Dune')] }) });
    const res = await get('discover/search?category=movies&q=dune');
    expect(res.status).toBe(200);
    const { results } = await res.json() as { results: { title: string; source: string; sourceId: string; cover: string }[] };
    expect(results.map((r) => r.title)).toEqual(['Dune', 'Dune: Part Two']);
    expect(results[0]).toMatchObject({ source: 'tmdb', sourceId: '1', cover: 'https://image.tmdb.org/t/p/w500/p1.jpg' });
    expect(calls).toHaveLength(1);
    await get('discover/search?category=movies&q=Dune');
    expect(calls).toHaveLength(1);
  });

  it('tv: TVmaze; books: Open Library; albums and songs: Deezer', async () => {
    mock({
      'https://api.tvmaze.com/search/shows': () => Response.json([{ score: 1, show: { id: 5, name: 'Severance', premiered: '2022-02-18', genres: ['Drama'], image: { medium: 'm.jpg' } } }]),
      'https://openlibrary.org/search.json': () => Response.json({ docs: [{ key: '/works/OL1W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 9 }] }),
      'https://api.deezer.com/search/album': () => Response.json({ data: [{ id: 3, title: 'Random Access Memories', artist: { name: 'Daft Punk' }, record_type: 'album', cover_xl: 'c.jpg' }] }),
      'https://api.deezer.com/search/track': () => Response.json({ data: [{ id: 4, title: 'Get Lucky', artist: { name: 'Daft Punk' }, rank: 9, album: { id: 3, title: 'RAM' } }] }),
    });
    const titles = async (path: string) => ((await (await get(path)).json()) as { results: { title: string; sourceId: string }[] }).results;
    expect((await titles('discover/search?category=tv&q=severance'))[0]).toMatchObject({ title: 'Severance', sourceId: '5' });
    expect((await titles('discover/search?category=books&q=dune'))[0]).toMatchObject({ title: 'Dune', sourceId: 'OL1W' });
    expect((await titles('discover/search?category=albums&q=random access'))[0]).toMatchObject({ title: 'Random Access Memories', sourceId: 'album:3' });
    expect((await titles('discover/search?category=songs&q=get lucky'))[0]).toMatchObject({ title: 'Get Lucky', sourceId: 'track:4' });
  });

  it('a failing source answers an empty list and caches nothing', async () => {
    const calls = mock({});
    expect(await (await get('discover/search?category=tv&q=severance')).json()).toEqual({ results: [] });
    await get('discover/search?category=tv&q=severance');
    expect(calls.length).toBe(2);
  });

  it('movies without a TMDB key: empty, no call', async () => {
    const calls = mock({});
    expect(await (await get('discover/search?category=movies&q=dune', { TMDB_KEY: undefined })).json()).toEqual({ results: [] });
    expect(calls).toEqual([]);
  });

  it('refuses bad input: unknown list, YouTube, a custom list, one character, an over-long search', async () => {
    mock({});
    for (const qs of ['category=nope&q=dune', 'category=youtube&q=dune', 'category=c_abcdef&q=dune', 'category=movies&q=d', `category=movies&q=${'x'.repeat(121)}`]) {
      expect((await get(`discover/search?${qs}`)).status).toBe(400);
    }
  });

  it('needs a session', async () => {
    const res = await app.fetch(new Request('https://app.test/api/discover/search?category=movies&q=dune'), { ...env, ENVIRONMENT: 'prod', DEV_EMAIL: undefined } as Env);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/discover/trending', () => {
  it("movies: TMDB's trending week", async () => {
    const calls = mock({ 'https://api.themoviedb.org/3/trending/movie/week': () => Response.json({ results: [movie(7, 'Wicked'), { id: 8 }] }) });
    const { results } = await (await get('discover/trending?category=movies')).json() as { results: { title: string }[] };
    expect(results.map((r) => r.title)).toEqual(['Wicked']);
    await get('discover/trending?category=movies');
    expect(calls).toHaveLength(1);
  });

  it('only movies', async () => {
    mock({});
    expect((await get('discover/trending?category=tv')).status).toBe(400);
  });
});

describe('anilist.browse / anilist.trending (run on the device)', () => {
  const media = (id: number, title: string) => ({ id, format: 'TV', episodes: 12, seasonYear: 2023, title: { romaji: title, english: null }, coverImage: { large: `c${id}.jpg` }, genres: ['Action'], studios: { nodes: [{ name: 'MAPPA' }] } });
  const deps = (reply: () => Response) => {
    const bodies: string[] = [];
    return {
      bodies,
      d: { fetch: (async (_u: RequestInfo | URL, init?: RequestInit) => { bodies.push(String(init?.body)); return reply(); }) as typeof fetch },
    };
  };

  it('browse: one query, no adult titles, AniList order, with the sub line', async () => {
    const { d, bodies } = deps(() => Response.json({ data: { Page: { media: [media(1, 'Frieren'), media(2, 'Frieren 2')] } } }));
    const out = await anilist.browse('frieren', d);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain('isAdult: false');
    expect(out.map((r) => r.title)).toEqual(['Frieren', 'Frieren 2']);
    expect(out[0]).toMatchObject({ source: 'anilist', sourceId: '1', creator: 'MAPPA', sub: 'TV series · 2023 · 12 ep' });
  });

  it('trending: sorted by TRENDING_DESC; a failure throws so the caller can fall back', async () => {
    const ok = deps(() => Response.json({ data: { Page: { media: [media(3, 'Dandadan')] } } }));
    expect((await anilist.trending(ok.d)).map((r) => r.title)).toEqual(['Dandadan']);
    expect(ok.bodies[0]).toContain('TRENDING_DESC');
    const down = deps(() => new Response('', { status: 503 }));
    await expect(anilist.trending(down.d)).rejects.toThrow();
  });
});
