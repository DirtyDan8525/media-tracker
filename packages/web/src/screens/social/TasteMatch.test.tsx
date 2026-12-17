import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { friendsOf, makeFriendEntry, REN } from '../../test/friends';
import { makeMe } from '../../test/mockApi';
import { renderApp } from '../../test/renderApp';
import { tasteScore } from './TasteMatch';

const PROFILE = { user: REN, memberSince: '2026-10-01T00:00:00Z', relation: 'friend' };
const theirs = [
  makeFriendEntry({ id: 'f1', title: 'Frieren', rating: 9, category: 'anime' }),
  makeFriendEntry({ id: 'f2', title: 'Mob Psycho 100', rating: 8, category: 'anime' }),
  makeFriendEntry({ id: 'f3', title: 'Heat', rating: 7, category: 'movies' }),
  makeFriendEntry({ id: 'f4', title: 'Cats', rating: 2, category: 'movies' }),
];
const backend = (mine: ReturnType<typeof makeEntry>[]) => fakeBackend({
  me: makeMe(), entries: mine,
  extra: {
    'GET /api/users/:username': { body: PROFILE },
    'GET /api/users/:username/entries': { body: theirs },
    'GET /api/friends': { body: friendsOf(REN) },
  } as never,
});

describe('tasteScore (Dan, 2026-12-17)', () => {
  it('100 when equal, 20 off per point apart on average, null under 3 shared', () => {
    expect(tasteScore([{ diff: 0 }, { diff: 0 }, { diff: 0 }])).toBe(100);
    expect(tasteScore([{ diff: 1 }, { diff: 1 }, { diff: 1 }])).toBe(80);
    expect(tasteScore([{ diff: 9 }, { diff: 9 }, { diff: 9 }])).toBe(0);
    expect(tasteScore([{ diff: 0 }, { diff: 0 }])).toBeNull();
  });
});

describe('Taste match on a friend profile', () => {
  it('shows the score and opens to agree / differ', async () => {
    backend([
      makeEntry({ id: 'm1', category: 'anime', title: 'Frieren', rating: 9 }),
      makeEntry({ id: 'm2', category: 'anime', title: 'Mob Psycho 100', rating: 7 }),
      makeEntry({ id: 'm3', category: 'movies', title: 'Heat', rating: 7 }),
      makeEntry({ id: 'm4', category: 'movies', title: 'Cats', rating: 8 }),
    ]);
    renderApp('/u/ren');
    const line = await screen.findByRole('button', { name: /taste match/ });
    // diffs 0, 1, 0, 6 → mean 1.75 → 65%
    expect(line).toHaveTextContent('65%');
    expect(line).toHaveTextContent('4 titles');
    await userEvent.click(line);
    expect(screen.getByRole('heading', { name: 'You agree most on' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'You differ most on' })).toBeInTheDocument();
    expect(screen.getAllByText(/^Cats$/).length).toBeGreaterThan(0);
  });

  it('too few shared titles: a nudge instead', async () => {
    backend([makeEntry({ id: 'm1', category: 'anime', title: 'Frieren', rating: 9 })]);
    renderApp('/u/ren');
    expect(await screen.findByText(/Rate 3 of the same titles/)).toBeInTheDocument();
  });
});
