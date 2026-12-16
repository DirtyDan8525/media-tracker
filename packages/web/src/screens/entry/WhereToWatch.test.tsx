// Where to watch and More like this (Dan, 2026-12-16).
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { renderApp } from '../../test/renderApp';

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

const watch = { link: 'https://www.themoviedb.org/movie/1/watch', stream: [{ name: 'Netflix', logo: 'https://image.tmdb.org/t/p/w92/nf.jpg' }], free: [], rent: [], buy: [] };

describe('Where to watch', () => {
  it('a movie: provider logos with the JustWatch credit, and More like this opening the preview', async () => {
    fakeBackend({
      entries: [makeEntry({ id: 'e1', category: 'movies', title: 'Dune', source: 'tmdb', sourceId: '1', releaseDate: '2021-10-22' })],
      extra: {
        'GET /api/discover/watch': { body: { watch } },
        'GET /api/discover/similar': { body: { results: [{ title: 'Arrival', trusted: false, cover: '', genres: '', creator: '', source: 'tmdb', sourceId: '9' }] } },
      },
    });
    renderApp('/entry/e1');
    const section = await screen.findByRole('region', { name: 'Where to watch' });
    expect(within(section).getByRole('link', { name: /Stream: Netflix/ })).toHaveAttribute('href', watch.link);
    expect(within(section).getByRole('link', { name: 'JustWatch' })).toBeInTheDocument();
    const more = await screen.findByRole('region', { name: 'More like this' });
    expect(within(more).getByRole('link', { name: /Arrival/ })).toHaveAttribute('href', '/discover/movies/tmdb/9');
  });

  it('anime: AniList streaming links from the device', async () => {
    fakeBackend({
      entries: [makeEntry({ id: 'e2', category: 'anime', title: 'Frieren', source: 'anilist', sourceId: '154587' })],
      extra: {
        'POST https://graphql.anilist.co/': { body: { data: { Media: {
          externalLinks: [{ site: 'Crunchyroll', url: 'https://www.crunchyroll.com/series/x', type: 'STREAMING', language: null }],
          recommendations: { nodes: [] },
        } } } },
      },
    });
    renderApp('/entry/e2');
    const section = await screen.findByRole('region', { name: 'Where to watch' });
    expect(within(section).getByRole('link', { name: /Watch on Crunchyroll/ })).toHaveAttribute('href', 'https://www.crunchyroll.com/series/x');
  });

  it('books: nothing', async () => {
    fakeBackend({ entries: [makeEntry({ id: 'e3', category: 'books', title: 'Dune' })] });
    renderApp('/entry/e3');
    await screen.findByRole('heading', { level: 1, name: 'Dune' });
    expect(screen.queryByRole('region', { name: 'Where to watch' })).not.toBeInTheDocument();
  });
});
