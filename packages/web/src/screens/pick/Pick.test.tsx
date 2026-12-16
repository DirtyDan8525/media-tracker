// Pick for us and Friends on a title (Dan, 2026-12-16).
import { PLAN_STATUS } from '@media-tracker/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { renderApp } from '../../test/renderApp';
import { buildPool, type PlanTitle } from './pickPool';
import { friendLine } from '../social/FriendsOnTitle';

const REN = { id: 'u2', username: 'ren', displayName: 'Ren', avatarAt: null };
const plan = (over: Partial<PlanTitle>): PlanTitle => ({ id: 'x', title: 'T', creator: '', coverUrl: '', source: null, sourceId: null, status: PLAN_STATUS, ...over });

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('buildPool', () => {
  const me = { key: 'me', label: 'You', username: null };
  const ren = { key: 'u2', label: 'Ren', username: 'ren' };
  it('everyone: only titles on every list, matched by source id or title; plan titles only', () => {
    const pool = buildPool([
      { owner: me, entries: [plan({ id: 'm1', title: 'Frieren', source: 'anilist', sourceId: '1' }), plan({ id: 'm2', title: 'Bleach' }), plan({ id: 'm3', title: 'Naruto', status: 'Completed' })] },
      { owner: ren, entries: [plan({ id: 'r1', title: 'Sousou no Frieren', source: 'anilist', sourceId: '1' }), plan({ id: 'r2', title: 'bleach' }), plan({ id: 'r3', title: 'Naruto' })] },
    ], 'anime', true);
    expect(pool.map((p) => p.title)).toEqual(['Bleach', 'Frieren']);
    expect(pool[1]!.owners.map((o) => o.entryId)).toEqual(['m1', 'r1']);
  });
  it('anyone: everything, most shared first', () => {
    const pool = buildPool([
      { owner: me, entries: [plan({ id: 'm1', title: 'A' })] },
      { owner: ren, entries: [plan({ id: 'r1', title: 'B' }), plan({ id: 'r2', title: 'A' })] },
    ], 'anime', false);
    expect(pool.map((p) => p.title)).toEqual(['A', 'B']);
  });
});

describe('friendLine', () => {
  it('rating, else status words, else "has it"', () => {
    expect(friendLine({ user: REN, entryId: 'e', rating: 9.2, status: null }, 'anime')).toBe('9.2');
    expect(friendLine({ user: REN, entryId: 'e', rating: null, status: PLAN_STATUS }, 'anime')).toBe('plans to watch');
    expect(friendLine({ user: REN, entryId: 'e', rating: null, status: PLAN_STATUS }, 'books')).toBe('plans to read');
    expect(friendLine({ user: REN, entryId: 'e', rating: null, status: null }, 'anime')).toBe('has it');
  });
});

describe('Pick for us screen', () => {
  it('spins your own plan list, then with a friend only titles you both have', async () => {
    fakeBackend({
      entries: [makeEntry({ id: 'm1', title: 'Frieren', status: PLAN_STATUS }), makeEntry({ id: 'm2', title: 'Bleach', status: PLAN_STATUS })],
      extra: {
        'GET /api/friends': { body: { friends: [{ ...REN, since: '2026-01-01' }], incoming: [], outgoing: [] } },
        'GET /api/users/:username/entries': { body: [{ ...makeEntry({ id: 'r1', title: 'Frieren', status: PLAN_STATUS }), userId: 'u2', notes: null }] },
      },
    });
    renderApp('/pick?list=anime');
    expect(await screen.findByText('2 titles to pick from')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /Ren/ }));
    expect(await screen.findByText('1 title to pick from')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Spin' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Frieren' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Open Ren's" })).toHaveAttribute('href', '/u/ren/entry/r1');
    expect(screen.getByRole('link', { name: 'Open yours' })).toHaveAttribute('href', '/entry/m1');
  });
});

describe('Friends on a title page', () => {
  it('shows friends who have it, linking to their copy', async () => {
    fakeBackend({
      entries: [makeEntry({ id: 'e1', title: 'Frieren', rating: 9 })],
      extra: { 'GET /api/friends/on-title': { body: { friends: [{ user: REN, entryId: 'r1', rating: 9.5, status: null }] } } },
    });
    renderApp('/entry/e1');
    const section = await screen.findByRole('region', { name: 'Friends' });
    await waitFor(() => expect(within(section).getByRole('link', { name: /Ren/ })).toHaveAttribute('href', '/u/ren/entry/r1'));
    expect(within(section).getByText('9.5')).toBeInTheDocument();
  });
});
