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

  it('tv (TMDB, tv: ids), games (Steam top sellers, no DLC), albums and songs (Deezer chart), books (Open Library), manga (Kitsu)', async () => {
    mock({
      'https://api.themoviedb.org/3/trending/tv/week': () => Response.json({ results: [{ id: 1399, name: 'Game of Thrones', first_air_date: '2011-04-17', poster_path: '/g.jpg' }] }),
      'https://store.steampowered.com/api/featuredcategories': () => Response.json({ top_sellers: { items: [{ id: 10, name: 'Hades II' }, { id: 11, name: 'Hades II Soundtrack' }, { id: 10, name: 'Hades II' }] } }),
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/10/library_600x900.jpg': () => new Response('', { status: 200 }),
      'https://api.deezer.com/chart/0/albums': () => Response.json({ data: [{ id: 3, title: 'GNX', artist: { name: 'Kendrick Lamar' }, record_type: 'album' }] }),
      'https://api.deezer.com/chart/0/tracks': () => Response.json({ data: [{ id: 4, title: 'luther', artist: { name: 'Kendrick Lamar' }, album: { id: 3 } }] }),
      'https://openlibrary.org/trending/daily.json': () => Response.json({ works: [{ key: '/works/OL5W', title: 'Project Hail Mary', author_name: ['Andy Weir'], cover_i: 1 }] }),
      'https://kitsu.io/api/edge/trending/manga': () => Response.json({ data: [{ id: '7', type: 'manga', attributes: { canonicalTitle: 'Chainsaw Man', posterImage: { large: 'p.jpg' } } }] }),
    });
    const first = async (c: string) => ((await (await get(`discover/trending?category=${c}`)).json()) as { results: Record<string, unknown>[] }).results;
    expect((await first('tv'))[0]).toMatchObject({ title: 'Game of Thrones', source: 'tmdb', sourceId: 'tv:1399', sub: '2011' });
    const games = await first('games');
    expect(games.map((g) => g.title)).toEqual(['Hades II']);
    expect(games[0]).toMatchObject({ source: 'steam', sourceId: '10', cover: expect.stringContaining('library_600x900') });
    expect((await first('albums'))[0]).toMatchObject({ title: 'GNX', sourceId: 'album:3' });
    expect((await first('songs'))[0]).toMatchObject({ title: 'luther', sourceId: 'track:4' });
    expect((await first('books'))[0]).toMatchObject({ title: 'Project Hail Mary', creator: 'Andy Weir', sourceId: 'OL5W' });
    expect((await first('manga'))[0]).toMatchObject({ title: 'Chainsaw Man', source: 'kitsu', sourceId: 'manga:7' });
  });

  it('refuses YouTube and unknown lists', async () => {
    mock({});
    expect((await get('discover/trending?category=youtube')).status).toBe(400);
    expect((await get('discover/trending?category=nope')).status).toBe(400);
  });
});

describe('GET /api/discover/tv', () => {
  it('turns a TMDB show into its TVmaze show by IMDb id, and caches it', async () => {
    const calls = mock({
      'https://api.themoviedb.org/3/tv/1399/external_ids': () => Response.json({ imdb_id: 'tt0944947', tvdb_id: 121361 }),
      'https://api.tvmaze.com/lookup/shows?imdb=tt0944947': () => Response.json({ id: 82, name: 'Game of Thrones', premiered: '2011-04-17' }),
    });
    const { info } = await (await get('discover/tv?tmdb=1399')).json() as { info: Record<string, unknown> };
    expect(info).toMatchObject({ title: 'Game of Thrones', source: 'tvmaze', sourceId: '82' });
    await get('discover/tv?tmdb=1399');
    expect(calls).toHaveLength(2);
  });

  it('falls back to the TheTVDB id; null when TVmaze has neither', async () => {
    mock({
      'https://api.themoviedb.org/3/tv/5/external_ids': () => Response.json({ imdb_id: 'tt1', tvdb_id: 9 }),
      'https://api.tvmaze.com/lookup/shows?thetvdb=9': () => Response.json({ id: 3, name: 'X' }),
      'https://api.tvmaze.com/lookup/shows?imdb=tt1': () => new Response('', { status: 404 }),
    });
    expect(((await (await get('discover/tv?tmdb=5')).json()) as { info: { sourceId: string } }).info.sourceId).toBe('3');
    mock({ 'https://api.themoviedb.org/3/tv/6/external_ids': () => Response.json({ imdb_id: null, tvdb_id: null }) });
    expect(await (await get('discover/tv?tmdb=6')).json()).toEqual({ info: null });
    expect((await get('discover/tv?tmdb=abc')).status).toBe(400);
  });
});

describe('games search without IGDB keys', () => {
  it('uses the Steam store', async () => {
    mock({
      'https://store.steampowered.com/api/storesearch/': () => Response.json({ items: [{ id: 10, name: 'Hades II' }] }),
    });
    const { results } = await (await get('discover/search?category=games&q=hades', { IGDB_ID: undefined, IGDB_SECRET: undefined })).json() as { results: Record<string, unknown>[] };
    expect(results[0]).toMatchObject({ title: 'Hades II', source: 'steam', sourceId: '10', cover: expect.stringContaining('header.jpg') });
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

describe('GET /api/discover/watch and /similar (Dan, 2026-12-16)', () => {
  const region = {
    link: 'https://www.themoviedb.org/movie/1/watch?locale=US',
    flatrate: [{ provider_name: 'Max', logo_path: '/max.jpg', display_priority: 2 }, { provider_name: 'Netflix', logo_path: '/nf.jpg', display_priority: 1 }],
    rent: [{ provider_name: 'Apple TV', logo_path: '/atv.jpg' }],
    ads: [{ provider_name: 'Tubi', logo_path: '/tubi.jpg' }],
  };

  it('movies: by TMDB id, US only, ordered, logos as URLs; cached a day', async () => {
    const calls = mock({ 'https://api.themoviedb.org/3/movie/1/watch/providers': () => Response.json({ results: { US: region, GB: { flatrate: [] } } }) });
    const { watch } = await (await get('discover/watch?category=movies&source=tmdb&sourceId=1&title=Dune&year=2021')).json() as { watch: Record<string, unknown> };
    expect(watch).toEqual({
      link: region.link,
      stream: [{ name: 'Netflix', logo: 'https://image.tmdb.org/t/p/w92/nf.jpg' }, { name: 'Max', logo: 'https://image.tmdb.org/t/p/w92/max.jpg' }],
      free: [{ name: 'Tubi', logo: 'https://image.tmdb.org/t/p/w92/tubi.jpg' }],
      rent: [{ name: 'Apple TV', logo: 'https://image.tmdb.org/t/p/w92/atv.jpg' }],
      buy: [],
    });
    await get('discover/watch?category=movies&source=tmdb&sourceId=1&title=Dune&year=2021');
    expect(calls).toHaveLength(1);
  });

  it('tv: TVmaze show -> IMDb -> TMDB /find -> providers', async () => {
    const calls = mock({
      'https://api.tvmaze.com/shows/82': () => Response.json({ id: 82, externals: { imdb: 'tt0944947' } }),
      'https://api.themoviedb.org/3/find/tt0944947': () => Response.json({ tv_results: [{ id: 1399 }] }),
      'https://api.themoviedb.org/3/tv/1399/watch/providers': () => Response.json({ results: { US: region } }),
    });
    const { watch } = await (await get('discover/watch?category=tv&source=tvmaze&sourceId=82&title=Game+of+Thrones')).json() as { watch: { stream: unknown[] } };
    expect(watch.stream).toHaveLength(2);
    expect(calls.some((u) => u.includes('/find/tt0944947'))).toBe(true);
  });

  it('no exact title match: null; nothing in the US: null', async () => {
    mock({ 'https://api.themoviedb.org/3/search/movie': () => Response.json({ results: [{ id: 5, title: 'Something Else' }] }) });
    expect(await (await get('discover/watch?category=movies&title=Dune')).json()).toEqual({ watch: null });
    mock({ 'https://api.themoviedb.org/3/movie/2/watch/providers': () => Response.json({ results: { GB: region } }) });
    expect(await (await get('discover/watch?category=movies&source=tmdb&sourceId=2&title=X')).json()).toEqual({ watch: null });
  });

  it('only movies and TV; bad input is 400', async () => {
    mock({});
    expect((await get('discover/watch?category=books&title=Dune')).status).toBe(400);
    expect((await get('discover/similar?category=movies')).status).toBe(400);
  });

  it('similar: movies as tmdb infos, shows as tv: ids', async () => {
    mock({
      'https://api.themoviedb.org/3/movie/1/recommendations': () => Response.json({ results: [{ id: 9, title: 'Arrival', release_date: '2016-11-11', poster_path: '/a.jpg' }] }),
      'https://api.themoviedb.org/3/tv/1399/recommendations': () => Response.json({ results: [{ id: 94997, name: 'House of the Dragon', first_air_date: '2022-08-21' }] }),
    });
    const m = await (await get('discover/similar?category=movies&source=tmdb&sourceId=1&title=Dune')).json() as { results: Record<string, unknown>[] };
    expect(m.results[0]).toMatchObject({ title: 'Arrival', source: 'tmdb', sourceId: '9' });
    const t = await (await get('discover/similar?category=tv&source=tmdb&sourceId=tv:1399&title=GoT')).json() as { results: Record<string, unknown>[] };
    expect(t.results[0]).toMatchObject({ title: 'House of the Dragon', source: 'tmdb', sourceId: 'tv:94997', sub: '2022' });
  });
});

describe('anilist.extras', () => {
  it('English or unlabelled streaming links, one per site, and non-adult recommendations', async () => {
    const d = { fetch: (async () => Response.json({ data: { Media: {
      externalLinks: [
        { site: 'Crunchyroll', url: 'https://crunchyroll.com/x', type: 'STREAMING', icon: 'https://s4.anilist.co/c.png', color: '#F88B24', language: null },
        { site: 'Crunchyroll', url: 'https://crunchyroll.com/y', type: 'STREAMING', language: 'English' },
        { site: 'Netflix', url: 'https://netflix.com/z', type: 'STREAMING', language: 'Japanese' },
        { site: 'Twitter', url: 'https://x.com/a', type: 'SOCIAL' },
      ],
      recommendations: { nodes: [{ mediaRecommendation: { id: 5, title: { romaji: 'Mushishi' }, isAdult: false } }, { mediaRecommendation: { id: 6, title: { romaji: 'X' }, isAdult: true } }] },
    } } })) as typeof fetch };
    const out = await anilist.extras('1', d);
    expect(out!.streaming).toEqual([{ site: 'Crunchyroll', url: 'https://crunchyroll.com/x', icon: 'https://s4.anilist.co/c.png', color: '#F88B24' }]);
    expect(out!.similar.map((r) => r.title)).toEqual(['Mushishi']);
  });
});

describe('GET /api/discover/upcoming (Dan, 2026-12-17)', () => {
  it('tv: the next episode from today on, with "Season N starts" for an opener; cached', async () => {
    const calls = mock({
      'https://api.tvmaze.com/shows/5?embed=nextepisode': () => Response.json({ id: 5, _embedded: { nextepisode: { season: 3, number: 1, airdate: '2099-01-17', airstamp: '2099-01-17T02:00:00+00:00' } } }),
      'https://api.tvmaze.com/shows/6?embed=nextepisode': () => Response.json({ id: 6 }),
    });
    const { items } = await (await get('discover/upcoming?category=tv&ids=5,6')).json() as { items: Record<string, unknown>[] };
    expect(items).toEqual([{ fromId: '5', info: null, date: '2099-01-17', at: Date.parse('2099-01-17T02:00:00Z') / 1000, label: 'Season 3 starts' }]);
    await get('discover/upcoming?category=tv&ids=5,6');
    expect(calls).toHaveLength(2);
  });

  it('movies: collection parts not out yet, not the movie itself', async () => {
    mock({
      'https://api.themoviedb.org/3/movie/1': () => Response.json({ id: 1, belongs_to_collection: { id: 77 } }),
      'https://api.themoviedb.org/3/collection/77': () => Response.json({ parts: [
        { id: 1, title: 'Dune', release_date: '2021-10-22' }, { id: 2, title: 'Dune: Part Two', release_date: '2024-03-01' },
        { id: 3, title: 'Dune: Part Three', release_date: '2099-12-18' }, { id: 4, title: 'Dune 4', release_date: '' },
      ] }),
    });
    const { items } = await (await get('discover/upcoming?category=movies&ids=1')).json() as { items: { info: { title: string; sourceId: string }; date: string }[] };
    expect(items.map((i) => [i.info.title, i.info.sourceId, i.date])).toEqual([['Dune: Part Three', '3', '2099-12-18'], ['Dune 4', '4', '']]);
  });

  it('bad input is 400; a failing title leaves the rest', async () => {
    mock({ 'https://api.tvmaze.com/shows/8?embed=nextepisode': () => Response.json({ _embedded: { nextepisode: { season: 1, number: 4, airdate: '2099-02-01' } } }) });
    expect((await get('discover/upcoming?category=books&ids=1')).status).toBe(400);
    expect((await get(`discover/upcoming?category=tv&ids=${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}`)).status).toBe(400);
    const { items } = await (await get('discover/upcoming?category=tv&ids=7,8')).json() as { items: { fromId: string; label: string }[] };
    expect(items).toEqual([expect.objectContaining({ fromId: '8', label: 'S1 E4' })]);
  });
});

describe('anilist.upcomingSequels', () => {
  const reply = (body: unknown, status = 200) => ({ fetch: (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch });
  it('sequels not out yet or airing now; other relations and released ones left out', async () => {
    const node = (id: number, status: string, extra = {}) => ({ id, type: 'ANIME', status, title: { romaji: `T${id}` }, startDate: { year: 2027, month: 4, day: null }, ...extra });
    const out = await anilist.upcomingSequels(['1'], reply({ data: { Page: { media: [{ id: 1, relations: { edges: [
      { relationType: 'SEQUEL', node: node(2, 'NOT_YET_RELEASED') },
      { relationType: 'SEQUEL', node: node(3, 'FINISHED') },
      { relationType: 'PREQUEL', node: node(4, 'NOT_YET_RELEASED') },
      { relationType: 'SEQUEL', node: node(5, 'RELEASING', { nextAiringEpisode: { episode: 3, airingAt: 1_900_000_000 } }) },
    ] } }] } } }));
    expect(out.map((s) => [s.info.sourceId, s.status, s.start, s.nextAiringAt])).toEqual([
      ['2', 'NOT_YET_RELEASED', { year: 2027, month: 4, day: null }, null],
      ['5', 'RELEASING', { year: 2027, month: 4, day: null }, 1_900_000_000],
    ]);
  });
  it('a refused query (no data) throws instead of answering "no sequels"', async () => {
    await expect(anilist.upcomingSequels(['1'], reply({ data: null, errors: [{ message: 'Max query complexity' }] }, 400))).rejects.toThrow();
    await expect(anilist.upcomingSequels(['1'], reply({ data: null, errors: [{ message: 'x' }] }))).rejects.toThrow();
  });
});

describe('POST /api/discover/upcoming by title (Dan, 2026-12-17)', () => {
  const post = (body: unknown) => app.fetch(new Request('https://app.test/api/discover/upcoming', { method: 'POST', headers: { cookie: `mt_session=${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    { ...env, ENVIRONMENT: 'prod', DEV_EMAIL: undefined, TMDB_KEY: 'k'.repeat(32) } as Env);

  it('tv: a show with no source found by exact name; its next season, or "no date yet" when returning', async () => {
    mock({
      'https://api.themoviedb.org/3/search/tv': () => Response.json({ results: [{ id: 95557, name: 'Invincible' }, { id: 2, name: 'Invincible Fight Girl' }] }),
      'https://api.themoviedb.org/3/tv/95557': () => Response.json({ status: 'Returning Series', next_episode_to_air: { air_date: '2099-03-01', season_number: 5, episode_number: 1 } }),
    });
    const { items } = await (await post({ category: 'tv', items: [{ key: 'e1', title: 'Invincible', source: '', sourceId: '', year: '2021' }] })).json() as { items: unknown[] };
    expect(items).toEqual([{ fromId: 'e1', info: null, date: '2099-03-01', at: null, label: 'Season 5 starts' }]);
  });

  it('tv: returning with nothing scheduled; ended shows and no exact match give nothing', async () => {
    mock({
      'https://api.themoviedb.org/3/search/tv': () => Response.json({ results: [{ id: 7, name: 'The Boys' }, { id: 8, name: 'Done Show' }] }),
      'https://api.themoviedb.org/3/tv/7': () => Response.json({ status: 'Returning Series', next_episode_to_air: null }),
      'https://api.themoviedb.org/3/tv/8': () => Response.json({ status: 'Ended', next_episode_to_air: null }),
    });
    const { items } = await (await post({ category: 'tv', items: [
      { key: 'a', title: 'The Boys' }, { key: 'b', title: 'Done Show' }, { key: 'c', title: 'Nope' },
    ] })).json() as { items: { fromId: string; label: string; date: string }[] };
    expect(items).toEqual([{ fromId: 'a', info: null, date: '', at: null, label: 'More coming · no date yet' }]);
  });

  it('movies by name: sequels keyed to your title', async () => {
    mock({
      'https://api.themoviedb.org/3/search/movie': () => Response.json({ results: [{ id: 1, title: 'Dune' }] }),
      'https://api.themoviedb.org/3/movie/1': () => Response.json({ belongs_to_collection: { id: 77 } }),
      'https://api.themoviedb.org/3/collection/77': () => Response.json({ parts: [{ id: 3, title: 'Dune: Part Three', release_date: '2099-12-18' }] }),
    });
    const { items } = await (await post({ category: 'movies', items: [{ key: 'm1', title: 'Dune', year: '2021' }] })).json() as { items: { fromId: string; info: { title: string } }[] };
    expect(items.map((i) => [i.fromId, i.info.title])).toEqual([['m1', 'Dune: Part Three']]);
  });

  it('bad input is 400', async () => {
    mock({});
    for (const b of [{ category: 'books', items: [{ key: 'a', title: 'x' }] }, { category: 'tv', items: [] }, { category: 'tv', items: [{ key: 'a b', title: 'x' }] },
      { category: 'tv', items: Array.from({ length: 11 }, (_, i) => ({ key: `k${i}`, title: 'x' })) }]) {
      expect((await post(b)).status).toBe(400);
    }
  });
});

describe('anilist.findIds', () => {
  it('exact names only (English, romaji or another name), one aliased query', async () => {
    const bodies: string[] = [];
    const d = { fetch: (async (_u: RequestInfo | URL, init?: RequestInit) => { bodies.push(String(init?.body)); return Response.json({ data: {
      q0: { media: [{ id: 1, title: { romaji: 'Sousou no Frieren', english: 'Frieren: Beyond Journey’s End' }, synonyms: ['Frieren'] }] },
      q1: { media: [{ id: 2, title: { romaji: 'Something Else', english: null }, synonyms: [] }] },
    } }); }) as typeof fetch };
    expect(await anilist.findIds(['Frieren', 'Nope'], d)).toEqual(['1', null]);
    expect(bodies).toHaveLength(1);
  });
});

describe('anilist.sequelStep (Dan, 2026-12-17)', () => {
  it('also returns sequels already out, to look past them', async () => {
    const d = { fetch: (async () => Response.json({ data: { Page: { media: [{ id: 1, relations: { edges: [
      { relationType: 'SEQUEL', node: { id: 2, type: 'ANIME', status: 'FINISHED', title: { romaji: 'S2' } } },
      { relationType: 'SEQUEL', node: { id: 3, type: 'ANIME', status: 'NOT_YET_RELEASED', title: { romaji: 'Movie' } } },
    ] } }] } } })) as typeof fetch };
    const r = await anilist.sequelStep(['1'], d);
    expect(r.released).toEqual([{ fromId: '1', id: '2' }]);
    expect(r.upcoming.map((u) => u.info.sourceId)).toEqual(['3']);
  });
  it('findIds takes a near-exact name ("2nd Season" vs "Season 2" style punctuation) but not a different show', async () => {
    const d = { fetch: (async () => Response.json({ data: {
      q0: { media: [{ id: 5, title: { romaji: 'Kaguya-sama wa Kokurasetai', english: 'Kaguya-sama: Love Is War' }, synonyms: [] }] },
      q1: { media: [{ id: 6, title: { romaji: 'Naruto', english: 'Naruto' }, synonyms: [] }] },
    } })) as typeof fetch };
    expect(await anilist.findIds(['Kaguya-sama Love is War', 'Boruto'], d)).toEqual(['5', null]);
  });
});

describe('anilist.englishSequelTitle (Dan, 2026-12-17)', () => {
  it('the earlier season\'s English name plus the season number, when the romaji names match', () => {
    expect(anilist.englishSequelTitle('Sousou no Frieren 3rd Season', 'Sousou no Frieren 2nd Season', "Frieren: Beyond Journey's End Season 2")).toBe("Frieren: Beyond Journey's End Season 3");
    expect(anilist.englishSequelTitle('Sousou no Frieren 2nd Season', 'Sousou no Frieren', "Frieren: Beyond Journey's End")).toBe("Frieren: Beyond Journey's End Season 2");
    expect(anilist.englishSequelTitle('Kono Subarashii Sekai ni Shukufuku wo! 4', 'Kono Subarashii Sekai ni Shukufuku wo! 3', "KONOSUBA -God's blessing on this wonderful world! 3")).toBe("KONOSUBA -God's blessing on this wonderful world! Season 4");
    expect(anilist.englishSequelTitle('One Punch Man Season 3 Part 2', 'One Punch Man Season 3', 'One-Punch Man Season 3')).toBe('One-Punch Man Season 3 Part 2');
    expect(anilist.englishSequelTitle('Something Else Movie', 'Sousou no Frieren', 'Frieren')).toBeNull();
    expect(anilist.englishSequelTitle('Sousou no Frieren 3rd Season', 'Sousou no Frieren', '')).toBeNull();
  });
});
