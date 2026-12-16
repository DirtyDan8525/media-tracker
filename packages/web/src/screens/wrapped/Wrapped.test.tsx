// Wrapped / Year in review (Dan, 2026-12-16).
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { renderApp } from '../../test/renderApp';
import { computeWrapped, finishedOn, sharedWith, wrappedYears } from './wrapped';

beforeEach(() => localStorage.clear());

const rows = () => [
  makeEntry({ id: 'a', title: 'Frieren', rating: 9.5, status: 'Completed', finishedAt: '2026-03-02', genres: 'Adventure, Fantasy', createdAt: '2025-01-01T00:00:00Z' }),
  makeEntry({ id: 'b', title: 'Bleach', rating: 7, status: 'Completed', finishedAt: '2026-03-20', genres: 'Action', createdAt: '2026-01-01T00:00:00Z' }),
  makeEntry({ id: 'c', category: 'movies', title: 'Dune', rating: 8, status: 'Completed', finishedAt: null, genres: 'Science Fiction', createdAt: '2026-06-01T00:00:00Z' }),
  makeEntry({ id: 'd', title: 'Old', rating: 10, status: 'Completed', finishedAt: '2025-05-01', createdAt: '2025-01-01T00:00:00Z' }),
  makeEntry({ id: 'e', title: 'Watching', rating: null, status: 'Watching / In Progress', createdAt: '2026-02-01T00:00:00Z' }),
];

describe('computeWrapped', () => {
  it('counts finishes in the year (a finished date, else Completed in the year it was added)', () => {
    const w = computeWrapped(rows(), 2026);
    expect(w.finished).toBe(3);
    expect(w.added).toBe(3);
    expect(w.top.map((e) => e.title)).toEqual(['Frieren', 'Dune', 'Bleach']);
    expect(w.byList).toEqual([{ category: 'anime', count: 2 }, { category: 'movies', count: 1 }]);
    expect(w.busiestMonth).toEqual({ month: 2, count: 2 });
    expect(w.average).toBe(8.17);
    expect(w.first!.title).toBe('Frieren');
    expect(w.last!.title).toBe('Bleach');
    expect(w.genres[0]).toEqual({ name: 'Action', count: 1 });
  });

  it('finishedOn and the year list', () => {
    expect(finishedOn(rows()[2]!)).toBe('2026-06-01');
    expect(finishedOn(rows()[4]!)).toBe('');
    expect(wrappedYears(rows(), new Date(2026, 11, 16))).toEqual([2026, 2025]);
  });

  it('shared titles with a friend and the ones you both loved', () => {
    const mine = computeWrapped(rows(), 2026);
    const theirs = computeWrapped([makeEntry({ id: 'x', title: 'Frieren', rating: 9, status: 'Completed', finishedAt: '2026-04-01' }), makeEntry({ id: 'y', title: 'Bleach', rating: 5, status: 'Completed', finishedAt: '2026-04-01' })], 2026);
    const s = sharedWith(mine, theirs);
    expect(s.both).toBe(2);
    expect(s.favorites.map((p) => p.mine.title)).toEqual(['Frieren']);
  });
});

describe('Wrapped screen', () => {
  it('shows the year, the top rated and the lists; another year from the chips', async () => {
    fakeBackend({ entries: rows() });
    renderApp('/wrapped?year=2026');
    const hero = await screen.findByRole('region', { name: '2026 in numbers' });
    expect(within(hero).getByText('titles finished')).toBeInTheDocument();
    // Every list loads on its own: wait for Movies too.
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Top rated' })).getAllByRole('link').map((a) => a.textContent))
      .toEqual([expect.stringContaining('Frieren'), expect.stringContaining('Dune'), expect.stringContaining('Bleach')]));
    await userEvent.click(screen.getByRole('button', { name: '2025' }));
    expect(within(await screen.findByRole('region', { name: 'Top rated' })).getAllByRole('link')).toHaveLength(1);
  });

  it('a year with nothing finished says so', async () => {
    fakeBackend({ entries: [makeEntry({ title: 'Watching', status: 'Watching / In Progress', createdAt: `${new Date().getFullYear()}-01-02T00:00:00Z` })] });
    renderApp('/wrapped');
    expect(await screen.findByText(`Nothing finished in ${new Date().getFullYear()} yet`)).toBeInTheDocument();
  });

  it('Stats links to it', async () => {
    fakeBackend({ entries: rows() });
    renderApp('/stats');
    expect(await screen.findByRole('link', { name: /Wrapped/ })).toHaveAttribute('href', '/wrapped');
  });
});
