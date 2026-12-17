import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeBackend, makeEntry } from '../../test/fakeBackend';
import { renderApp } from '../../test/renderApp';
import { fixGroups } from './FixMatchesScreen';

const rows = () => [
  makeEntry({ id: 'a', category: 'anime', title: 'Unsure', detailsState: 'needs_review', source: 'kitsu' }),
  makeEntry({ id: 'b', category: 'movies', title: 'Nothing found', lookupState: 'not_found' }),
  makeEntry({ id: 'c', category: 'anime', title: 'Kitsu only', source: 'kitsu', sourceId: '1', lookupState: 'ok' }),
  makeEntry({ id: 'd', category: 'anime', title: 'Fine', source: 'anilist', sourceId: '2', lookupState: 'ok' }),
];

describe('Fix matches (Dan, 2026-12-17)', () => {
  it('groups: pick, none, anime not on AniList; each title once', () => {
    const g = fixGroups(rows());
    expect(g.pick.map((e) => e.id)).toEqual(['a']);
    expect(g.none.map((e) => e.id)).toEqual(['b']);
    expect(g.anime.map((e) => e.id)).toEqual(['c']);
  });

  it('lists them; a no-match row opens the title straight into Re-fetch', async () => {
    fakeBackend({ entries: rows() });
    const { router } = renderApp('/fix-matches');
    expect(await screen.findByRole('heading', { name: /Pick the right match/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Anime not linked to AniList/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: /Nothing found/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/entry/b'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('nothing to fix: says so', async () => {
    fakeBackend({ entries: [rows()[3]!] });
    renderApp('/fix-matches');
    expect(await screen.findByText('Everything is matched')).toBeInTheDocument();
  });
});
