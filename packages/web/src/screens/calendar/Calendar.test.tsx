// Next episodes and the release calendar (Dan, 2026-12-16).
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { airingText } from '../../data/airing';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { makeMe } from '../../test/mockApi';
import { renderApp } from '../../test/renderApp';
import { calendarItems } from './CalendarScreen';

const GRAPHQL = 'POST https://graphql.anilist.co/';
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('airingText', () => {
  const now = new Date(2026, 11, 16, 12, 0); // Wed Dec 16, noon local
  const at = (d: Date) => Math.floor(d.getTime() / 1000);
  it('today, tomorrow, a weekday this week, else a date', () => {
    expect(airingText({ episode: 8, airingAt: at(new Date(2026, 11, 16, 23, 30)) }, now)).toMatch(/^Ep 8 · today /);
    expect(airingText({ episode: 8, airingAt: at(new Date(2026, 11, 17, 9, 0)) }, now)).toMatch(/^Ep 8 · tomorrow /);
    expect(airingText({ episode: 8, airingAt: at(new Date(2026, 11, 19, 9, 0)) }, now)).toMatch(/^Ep 8 · Sat /);
    expect(airingText({ episode: 8, airingAt: at(new Date(2027, 0, 5, 9, 0)) }, now)).toBe('Ep 8 · Jan 5');
  });
});

describe('calendarItems', () => {
  const now = new Date(2026, 11, 16, 12, 0);
  it('episodes and future release dates, soonest first; finished or dropped titles and past dates left out', () => {
    const ep = makeEntry({ id: 'a', title: 'Frieren' });
    const soon = makeEntry({ id: 'b', category: 'games', title: 'GTA VI', releaseDate: '2026-12-20', status: 'Plan to watch' });
    const done = makeEntry({ id: 'c', category: 'movies', title: 'Done', releaseDate: '2026-12-18', status: 'Completed' });
    const past = makeEntry({ id: 'd', category: 'movies', title: 'Past', releaseDate: '2026-12-01' });
    const items = calendarItems([soon, done, past, ep], new Map([['a', { episode: 8, airingAt: Math.floor(new Date(2026, 11, 17, 9).getTime() / 1000) }]]), now);
    expect(items.map((i) => [i.entry.title, i.day])).toEqual([['Frieren', '2026-12-17'], ['GTA VI', '2026-12-20']]);
    expect(items[0]!.line).toMatch(/^Episode 8 · /);
  });
});

describe('next episode on screens', () => {
  const soon = () => Math.floor(Date.now() / 1000) + 3600;
  const airing = (airingAt: number) => ({ [GRAPHQL]: { body: { data: { Page: { media: [{ id: 154587, nextAiringEpisode: { episode: 8, airingAt } }] } } } } });

  it('a watched anime shows its next episode on the list and the title page; the calendar lists it', async () => {
    const t = soon();
    fakeBackend({
      entries: [makeEntry({ id: 'e1', title: 'Frieren', source: 'anilist', sourceId: '154587', lookupState: 'ok', status: 'Watching / In Progress' })],
      extra: airing(t),
    });
    renderApp('/entry/e1');
    expect(await screen.findByText(/^Ep 8 · /)).toBeInTheDocument();
  });

  it('the calendar lists it', async () => {
    fakeBackend({
      entries: [makeEntry({ id: 'e1', title: 'Frieren', source: 'anilist', sourceId: '154587', lookupState: 'ok', status: 'Watching / In Progress' })],
      extra: airing(soon()),
    });
    renderApp('/calendar');
    const link = await screen.findByRole('link', { name: /Frieren/ });
    expect(within(link).getByText(/^Episode 8 · /)).toBeInTheDocument();
  });

  it('uploads the air times when episode alerts are on', async () => {
    const me = makeMe();
    me.settings.notify = { ...me.settings.notify, episodes: true };
    const t = soon();
    const { calls } = fakeBackend({
      me,
      entries: [makeEntry({ id: 'e1', title: 'Frieren', source: 'anilist', sourceId: '154587', lookupState: 'ok', status: 'Watching / In Progress' })],
      extra: { ...airing(t), 'PUT /api/me/airing': { status: 204 } },
    });
    renderApp('/');
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT' && c.path === '/api/me/airing')?.body).toEqual({ items: [{ entryId: 'e1', episode: 8, airingAt: t }] }));
  });
});
