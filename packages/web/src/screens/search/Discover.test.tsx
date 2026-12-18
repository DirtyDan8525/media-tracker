// Search → Discover (Dan, 2026-12-16).
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { renderApp } from '../../test/renderApp';
import { setViewportWidth } from '../../test/viewport';
import { cleanResults } from '../../data/discover';

const GRAPHQL = 'POST https://graphql.anilist.co/';
const dune = { title: 'Dune', trusted: false, cover: 'd.jpg', genres: 'Science Fiction', creator: 'Denis Villeneuve', sub: '2021', source: 'tmdb', sourceId: '438631' };
const frieren = { id: 154587, format: 'TV', episodes: 28, seasonYear: 2023, title: { english: 'Frieren: Beyond Journey’s End', romaji: 'Sousou no Frieren' }, coverImage: { large: 'f.jpg' }, genres: ['Adventure'], studios: { nodes: [{ name: 'Madhouse' }] } };

function backend(over: Parameters<typeof fakeBackend>[0] = {}) {
  const searches: string[] = [];
  const { calls } = fakeBackend({
    details: () => ({ body: { details: { releaseDate: '2021-10-22', synopsis: 'Paul Atreides goes to Arrakis.', lengthLabel: '2h 35m', origin: 'Legendary' } } }),
    ...over,
    extra: {
      'GET /api/discover/search': (_b, url) => {
        searches.push(`${url.searchParams.get('category')}:${url.searchParams.get('q')}`);
        return { body: { results: url.searchParams.get('category') === 'movies' ? [dune, { ...dune }] : [] } };
      },
      'GET /api/discover/trending': { body: { results: [dune] } },
      [GRAPHQL]: (b) => {
        const query = (b as { query: string }).query;
        return { body: { data: { Page: { media: query.includes('TRENDING_DESC') ? [frieren] : [frieren] } } } };
      },
      ...over.extra,
    },
  });
  return { calls, searches };
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('Discover in Search', () => {
  it('before typing: trending anime (AniList) and trending movies (TMDB)', async () => {
    backend();
    renderApp('/search');
    const anime = await screen.findByRole('region', { name: 'Trending anime' });
    expect(await within(anime).findByRole('link', { name: /Frieren/ })).toBeInTheDocument();
    const movies = await screen.findByRole('region', { name: 'Trending movies' });
    expect(await within(movies).findByRole('link', { name: /Dune/ })).toBeInTheDocument();
  });

  it('typing searches the databases (anime on the device) and shows them under your own matches', async () => {
    const { searches } = backend({ entries: [makeEntry({ title: 'Dune Messiah', category: 'books' })] });
    renderApp('/search');
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search people and your lists' }), 'dune');
    const discover = await screen.findByRole('region', { name: 'Discover' });
    expect(await within(discover).findByRole('link', { name: /Frieren/ })).toBeInTheDocument();
    // The same TMDB id twice shows once.
    expect(await within(discover).findAllByRole('link', { name: /^Dune/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Dune Messiah/ })).toBeInTheDocument();
    await waitFor(() => expect(new Set(searches)).toEqual(new Set(['movies:dune', 'tv:dune', 'games:dune', 'books:dune', 'albums:dune'])));
  });

  it('a filter chip searches just that list', async () => {
    const { searches } = backend();
    renderApp('/search?q=dune');
    const discover = await screen.findByRole('region', { name: 'Discover' });
    await userEvent.click(within(discover).getByRole('button', { name: 'Music' }));
    await waitFor(() => expect(searches).toContain('songs:dune'));
    expect(within(discover).getByRole('button', { name: 'Music' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('nothing on your lists: a short note, and Discover still shows', async () => {
    backend();
    renderApp('/search?q=dune');
    expect(await screen.findByText('No matches for “dune”.')).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Discover' })).toBeInTheDocument();
  });
});

describe('adding from Search (Dan, 2026-12-17)', () => {
  it('+ adds a result straight to Plan to watch', async () => {
    const { calls } = backend();
    renderApp('/search?q=dune');
    const discover = await screen.findByRole('region', { name: 'Discover' });
    await userEvent.click(await within(discover).findByRole('button', { name: 'Add Dune to Plan to watch' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/api/entries')?.body).toMatchObject({ category: 'movies', title: 'Dune', status: 'Plan to watch', source: 'tmdb', sourceId: '438631' }));
    expect(await within(discover).findByRole('link', { name: 'Dune is on your list. Open it' })).toBeInTheDocument();
  });

  it('a title you have shows "On your list" instead of +', async () => {
    backend({ entries: [makeEntry({ id: 'm1', category: 'movies', title: 'Dune', source: 'tmdb', sourceId: '438631' })] });
    renderApp('/search?q=dune');
    const discover = await screen.findByRole('region', { name: 'Discover' });
    expect(await within(discover).findByRole('link', { name: 'Dune is on your list. Open it' })).toHaveAttribute('href', '/entry/m1');
    expect(within(discover).queryByRole('button', { name: /Add Dune to/ })).not.toBeInTheDocument();
  });

  it('"Add it yourself" opens the Add form with the title typed in', async () => {
    backend();
    renderApp('/search?q=some%20indie%20thing');
    await userEvent.click(await screen.findByRole('button', { name: /Add “some indie thing” yourself/ }));
    expect(await screen.findByDisplayValue('some indie thing')).toBeInTheDocument();
  });
});

describe('Discover preview', () => {
  async function openDune() {
    renderApp('/search?q=dune');
    const discover = await screen.findByRole('region', { name: 'Discover' });
    await userEvent.click(await within(discover).findByRole('link', { name: /^Dune/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dune' })).toBeInTheDocument();
  }

  it('shows the facts and synopsis and saves nothing until a button is tapped', async () => {
    const { calls } = backend();
    await openDune();
    expect(await screen.findByText('Paul Atreides goes to Arrakis.')).toBeInTheDocument();
    expect(screen.getByText('2021 · 2h 35m')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Dune on TMDB/ })).toHaveAttribute('href', 'https://www.themoviedb.org/movie/438631');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(false);
  });

  it('Add to Plan to watch saves it with the plan status and the details', async () => {
    const { calls } = backend();
    await openDune();
    await screen.findByText('Paul Atreides goes to Arrakis.');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Plan to watch');
    await userEvent.click(screen.getByRole('button', { name: 'Add to Plan to watch' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/api/entries')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ category: 'movies', title: 'Dune', status: 'Plan to watch', source: 'tmdb', sourceId: '438631', synopsis: 'Paul Atreides goes to Arrakis.', detailsState: 'filled' });
  });

  it('Add to my list saves it as Completed', async () => {
    const { calls } = backend();
    await openDune();
    await userEvent.click(screen.getByRole('button', { name: 'Add to my list' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/api/entries')!.body as Record<string, unknown>;
    expect(body.status).toBe('Completed');
  });

  it('rate while you add (Dan, 2026-12-17): a number + Enter adds it as Completed and saves the rating, no prompt', async () => {
    const { calls } = backend();
    await openDune();
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Rating' }), '8.5{Enter}');
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && /^\/api\/entries\//.test(c.path))).toBe(true));
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/entries')).toHaveLength(1);
    expect((calls.find((c) => c.method === 'POST' && c.path === '/api/entries')!.body as Record<string, unknown>).status).toBe('Completed');
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ rating: 8.5 });
  });

  it('rate while you add: In progress picked first, then the number; changing the status does not add early', async () => {
    const { calls } = backend();
    await openDune();
    const box = screen.getByRole('spinbutton', { name: 'Rating' });
    await userEvent.type(box, '7');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Watching / In Progress');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Rate & add' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect((calls.find((c) => c.method === 'POST' && c.path === '/api/entries')!.body as Record<string, unknown>).status).toBe('Watching / In Progress');
  });

  it('rate while you add: a bad number shows the error and adds nothing', async () => {
    const { calls } = backend();
    await openDune();
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Rating' }), '99{Enter}');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(false);
  });

  it('Add to another list (Dan, 2026-12-17): that list\'s own match when there is one, else the title without a source', async () => {
    const book = { title: 'Dune', trusted: true, cover: 'b.jpg', genres: 'Science Fiction', creator: 'Frank Herbert', source: 'openlibrary', sourceId: 'OL1W' };
    const { calls } = backend({ extra: { 'POST /api/lookup': { body: { info: book } } } });
    await openDune();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'List' }), 'books');
    await userEvent.click(screen.getByRole('button', { name: 'Add to Books' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/api/entries')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ category: 'books', title: 'Dune', creator: 'Frank Herbert', source: 'openlibrary', sourceId: 'OL1W', coverUrl: 'b.jpg' });
  });

  it('Add to another list with no match there: the title without a source', async () => {
    const again = backend({ extra: { 'POST /api/lookup': { body: { info: null } } } });
    await openDune();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'List' }), 'books');
    await userEvent.click(screen.getByRole('button', { name: 'Add to Books' }));
    await waitFor(() => expect(again.calls.some((c) => c.method === 'POST' && c.path === '/api/entries')).toBe(true));
    expect(again.calls.find((c) => c.method === 'POST' && c.path === '/api/entries')!.body).toMatchObject({ category: 'books', source: null, sourceId: null });
  });

  it('already on your list: says so and links to it', async () => {
    backend({ entries: [makeEntry({ id: 'e9', category: 'movies', title: 'Dune', creator: 'Denis Villeneuve' })] });
    renderApp('/search?q=dune');
    const discover = await screen.findByRole('region', { name: 'Discover' });
    await userEvent.click(await within(discover).findByRole('link', { name: /^Dune/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add to my list' }));
    expect(await screen.findByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/entry/e9');
  });

  it('a stale link says it has expired', async () => {
    backend();
    renderApp('/discover/movies/tmdb/1');
    expect(await screen.findByText('This preview has expired')).toBeInTheDocument();
  });
});

describe('Upcoming releases on Search (Dan, 2026-12-17)', () => {
  it('PC: a button to the calendar in the header, no row of covers', async () => {
    setViewportWidth(1280);
    backend();
    renderApp('/search');
    expect(await screen.findByRole('link', { name: 'Upcoming releases' })).toHaveAttribute('href', '/calendar');
    await screen.findByRole('region', { name: 'Trending anime' });
    expect(screen.queryByRole('region', { name: 'Coming up for you' })).not.toBeInTheDocument();
  });

  it('phone: the same button (short label), and no Coming up row either', async () => {
    setViewportWidth(390);
    backend();
    renderApp('/search');
    const btn = await screen.findByRole('link', { name: 'Upcoming releases' });
    expect(btn).toHaveTextContent('Upcoming');
    expect(btn).toHaveAttribute('href', '/calendar');
    await screen.findByRole('region', { name: 'Trending anime' });
    expect(screen.queryByRole('region', { name: 'Coming up for you' })).not.toBeInTheDocument();
  });
});

describe('Trending TV', () => {
  it('a TMDB show opens as its TVmaze show', async () => {
    const got = { title: 'Game of Thrones', trusted: false, cover: '', genres: 'Drama', creator: '', source: 'tvmaze', sourceId: '82' };
    const gotTmdb = { title: 'Game of Thrones', trusted: false, cover: 'g.jpg', genres: '', creator: '', sub: '2011', source: 'tmdb', sourceId: 'tv:1399' };
    backend({ extra: {
      'GET /api/discover/trending': (_b, url) => ({ body: { results: url.searchParams.get('category') === 'tv' ? [gotTmdb] : [] } }),
      'GET /api/discover/tv': { body: { info: got } },
    } });
    renderApp('/search');
    const row = await screen.findByRole('region', { name: 'Trending TV' });
    await userEvent.click(await within(row).findByRole('link', { name: /Game of Thrones/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Game of Thrones' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Open Game of Thrones on TVmaze/ })).toHaveAttribute('href', 'https://www.tvmaze.com/shows/82');
  });
});

describe('cleanResults', () => {
  it('drops results without an id and repeats', () => {
    const a = { ...dune, source: 'tmdb' as const };
    expect(cleanResults([a, { ...a }, { ...a, sourceId: undefined }, { ...a, sourceId: '2' }]).map((r) => r.sourceId)).toEqual(['438631', '2']);
  });
});
