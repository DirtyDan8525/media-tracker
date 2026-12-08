/**
 * Screen audit, step 1: seeds realistic data through the app's own API on the audit server (no DEV_EMAIL there,
 * so each person signs up and keeps a session cookie). Dan signs up first (the admin), makes sign-up links for
 * Ren, Alberto and Mika; they become friends through invite codes, add 15-30 titles each across every list
 * (long titles, long notes, tags, seasons, progress, plans, a custom Restaurants list), comment and react, chat
 * (a direct chat and a group, with replies, reactions and a recommendation card). Covers are PNGs drawn here and
 * served from https://audit.local by page.route in the screen step.
 */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE_URL, DATA_DIR, FIXTURE_ORIGIN, PASSWORD, SEED_FILE, type Seed, type SeedUser, type UserKey } from './shared';

test.setTimeout(240_000);

type Json = Record<string, unknown>;

/** A person's API client: the session cookie rides on every call, plus the same-origin Origin the Worker wants (A4). */
class Client {
  constructor(readonly ctx: APIRequestContext, readonly user: SeedUser) {}
  private async call(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, data?: unknown, ok: number[] = []) {
    const res = await this.ctx[method](path, { data: data as Json | undefined, headers: { Cookie: this.user.cookie, Origin: BASE_URL } });
    if (!res.ok() && !ok.includes(res.status())) throw new Error(`${this.user.username}: ${method.toUpperCase()} ${path} -> ${res.status()} ${await res.text()}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as Json;
  }
  get = (p: string) => this.call('get', p);
  post = (p: string, d?: unknown, ok?: number[]) => this.call('post', p, d ?? {}, ok);
  put = (p: string, d?: unknown) => this.call('put', p, d ?? {});
  patch = (p: string, d?: unknown) => this.call('patch', p, d ?? {});
}

async function signUp(ctx: APIRequestContext, username: string, displayName: string | null, joinToken?: string): Promise<SeedUser> {
  const res = await ctx.post('/api/auth/signup', {
    data: { username, password: PASSWORD, ...(displayName ? { displayName } : {}), ...(joinToken ? { joinToken } : {}) },
    headers: { Origin: BASE_URL },
  });
  expect(res.status(), await res.text()).toBe(201);
  const setCookie = res.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie')?.value ?? '';
  const cookie = /mt_session=[^;]+/.exec(setCookie)?.[0];
  if (!cookie) throw new Error(`no session cookie for ${username}`);
  const me = (await res.json()) as { id: string; status: string };
  expect(me.status).toBe('active');
  return { id: me.id, username, cookie };
}

/** Covers drawn in the browser: a very light one, a very dark one, a few colourful ones, squares and a 16:9. */
async function drawCovers(page: Page): Promise<Record<string, string>> {
  const specs = [
    ['light', 300, 450, '#fbfaf6', '#efece2', '#d9d4c5'],
    ['dark', 300, 450, '#060608', '#0d0d12', '#17171f'],
    ['red', 300, 450, '#7a1020', '#d8344a', '#ffd0d6'],
    ['blue', 300, 450, '#0d2c5c', '#2f6fd6', '#cfe2ff'],
    ['green', 300, 450, '#133d22', '#3c9a5b', '#dff5e5'],
    ['amber', 300, 450, '#5a3200', '#f0a020', '#fff1cc'],
    ['tall', 200, 640, '#2a1a4a', '#7a4fd0', '#e8dcff'],
    ['sq-light', 400, 400, '#ffffff', '#f3f3f3', '#dddddd'],
    ['sq-dark', 400, 400, '#000000', '#111111', '#262626'],
    ['sq-purple', 400, 400, '#2b0f4a', '#9b3fe0', '#f2e1ff'],
    ['sq-teal', 400, 400, '#003b3b', '#14a3a3', '#d6ffff'],
    ['wide', 640, 360, '#1a1a1a', '#e03030', '#ffffff'],
  ] as const;
  return page.evaluate(async (list) => {
    const out: Record<string, string> = {};
    for (const [name, w, h, bg, mid, fg] of list) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, bg); grad.addColorStop(1, mid);
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; g.globalAlpha = 0.5;
      g.beginPath(); g.arc(w * 0.7, h * 0.3, Math.min(w, h) * 0.25, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.font = `bold ${Math.round(Math.min(w, h) / 6)}px sans-serif`; g.fillText(name.toUpperCase(), w * 0.08, h * 0.88);
      out[name] = c.toDataURL('image/png').split(',')[1]!;
    }
    // A JPEG profile photo for Dan.
    const a = document.createElement('canvas');
    a.width = 256; a.height = 256;
    const g = a.getContext('2d')!;
    g.fillStyle = '#3366cc'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ffcc00'; g.beginPath(); g.arc(128, 110, 60, 0, Math.PI * 2); g.fill();
    g.fillRect(48, 180, 160, 76);
    out.avatar = a.toDataURL('image/jpeg', 0.8).split(',')[1]!;
    return out;
  }, specs as unknown as [string, number, number, string, string, string][]);
}

const cover = (name: string) => `${FIXTURE_ORIGIN}/covers/${name}.png`;

const LONG_NOTE = 'Rewatched this with Ren over two weekends. The pacing in the middle arc is slower than I remembered, '
  + 'but the payoff in the last four episodes is unreal — the soundtrack alone deserves its own rating. '
  + 'Things I want to remember: the flashback in episode 10, the quiet scene at the lake, and that one line about '
  + 'how "a thousand years is just a short while". Would recommend to literally anyone, even people who say they do not like anime.\n\n'
  + 'Second paragraph so the notes field has to wrap and grow: watched the dub the second time and it holds up.';

const SUPER_LONG_WORD = 'Supercalifragilisticexpialidocious-Pneumonoultramicroscopicsilicovolcanoconiosis';

type E = Json & { category: string; title: string; seasons?: { label: string; rating: number | null; notes?: string }[]; tags?: string[] };

function dansTitles(customKey: string): E[] {
  return [
    { category: 'anime', title: "Frieren: Beyond Journey's End", creator: 'Madhouse', rating: 9.7, status: 'Completed', coverUrl: cover('dark'), notes: LONG_NOTE,
      genres: 'Adventure, Drama, Fantasy', releaseDate: '2023-09-29', progress: 28, progressTotal: 28,
      synopsis: 'After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and the elven mage Frieren comes face to face with humanity’s mortality.',
      tags: ['comfy', 'fantasy', 'rewatch', 'top tier'], seasons: [{ label: 'Season 1', rating: 9.6, notes: 'Perfect.' }, { label: 'Season 2', rating: 9.8 }] },
    { category: 'anime', title: "That Time I Got Reincarnated as a Slime the Movie: Scarlet Bond (Extended Director's Cut Special Edition)", creator: 'Eight Bit',
      rating: 7.1, status: 'Completed', coverUrl: cover('light'), tags: ['isekai'], notes: 'Long title on purpose.' },
    { category: 'anime', title: 'Mobile Suit Gundam: The Witch from Mercury', creator: 'Sunrise', rating: 8.4, status: 'Completed', coverUrl: cover('blue') },
    { category: 'anime', title: 'Kaguya-sama: Love Is War -Ultra Romantic-', creator: 'A-1 Pictures', rating: 8.9, status: 'Completed', coverUrl: cover('red'), tags: ['comedy'] },
    { category: 'anime', title: 'Delicious in Dungeon', creator: 'Trigger', status: 'Watching / In Progress', progress: 14, progressTotal: 24, coverUrl: cover('amber'), tags: ['comfy'] },
    { category: 'anime', title: 'Chainsaw Man', creator: 'MAPPA', rating: 8.0, status: 'Completed', coverUrl: cover('tall') },
    { category: 'anime', title: 'Bocchi the Rock!', creator: 'CloverWorks', rating: 8.1, status: 'Completed', coverUrl: cover('sq-purple') },
    { category: 'anime', title: 'Oshi no Ko', status: 'Plan to watch', coverUrl: cover('green') },
    { category: 'anime', title: 'Pluto', status: 'Plan to watch', lookupState: 'not_found' },
    { category: 'anime', title: 'Spy x Family', creator: 'Wit Studio, CloverWorks', status: 'On Hold', progress: 5, progressTotal: 12, rating: 7.4, coverUrl: cover('light') },
    { category: 'anime', title: 'Ergo Proxy', status: 'Dropped', rating: 5.5, coverUrl: cover('dark'), notes: 'Dropped at episode 9. Might go back.' },
    { category: 'anime', title: SUPER_LONG_WORD, status: 'Plan to watch', notes: 'One unbreakable word, to test wrapping.' },
    { category: 'movies', title: 'Everything Everywhere All at Once', creator: 'Daniel Kwan, Daniel Scheinert', rating: 9.2, status: 'Completed', coverUrl: cover('amber'), releaseDate: '2022' },
    { category: 'movies', title: 'Dune: Part Two', creator: 'Denis Villeneuve', rating: 8.7, status: 'Completed', coverUrl: cover('amber') },
    { category: 'movies', title: 'The Lord of the Rings: The Return of the King (Extended Edition)', creator: 'Peter Jackson', rating: 9.5, status: 'Completed', coverUrl: cover('light') },
    { category: 'movies', title: 'Perfect Days', status: 'Plan to watch', coverUrl: cover('green') },
    { category: 'tv', title: 'Severance', rating: 9.0, status: 'Watching / In Progress', progress: 6, progressTotal: 10, coverUrl: cover('blue'),
      seasons: [{ label: 'Season 1', rating: 9.1 }, { label: 'Season 2', rating: null }] },
    { category: 'tv', title: 'The Bear', rating: 8.3, status: 'Completed', coverUrl: cover('red') },
    { category: 'songs', title: 'Idol', creator: 'YOASOBI', rating: 8.8, coverUrl: cover('sq-light'), source: 'deezer', sourceId: 'track:2207379327', album: 'THE BOOK 3' },
    { category: 'songs', title: 'Bling-Bang-Bang-Born', creator: 'Creepy Nuts', rating: 8.2, coverUrl: cover('sq-dark') },
    { category: 'songs', title: 'A Very Long Song Title That Keeps Going (feat. Somebody, Somebody Else & The Orchestra of Somewhere) [2024 Remaster]',
      creator: 'An Artist With An Extremely Long Name And A Featured Guest', rating: 6.5, coverUrl: cover('sq-teal') },
    { category: 'albums', title: 'Blonde', creator: 'Frank Ocean', rating: 9.1, coverUrl: cover('sq-light') },
    { category: 'albums', title: 'In Rainbows', creator: 'Radiohead', rating: 9.4, coverUrl: cover('sq-purple') },
    { category: 'games', title: 'The Legend of Zelda: Tears of the Kingdom', creator: 'Nintendo EPD', rating: 9.6, status: 'Completed', coverUrl: cover('green') },
    { category: 'games', title: 'Hades II', creator: 'Supergiant Games', status: 'Watching / In Progress', coverUrl: cover('dark') },
    { category: 'books', title: 'Project Hail Mary', creator: 'Andy Weir', rating: 8.9, status: 'Completed', coverUrl: cover('blue') },
    { category: 'books', title: 'The Name of the Wind', creator: 'Patrick Rothfuss', status: 'Plan to watch' },
    { category: 'manga', title: 'Vagabond', creator: 'Takehiko Inoue', rating: 9.3, status: 'On Hold', coverUrl: cover('light'), progress: 327, progressTotal: null },
    { category: 'youtube', title: 'How Animators Draw Fire — a 47-minute deep dive into effects animation', creator: 'Animation Obsessive', rating: 7.5, coverUrl: cover('wide') },
    { category: customKey, title: 'Ramen Nagi', creator: 'Shinjuku', rating: 8.6, tags: ['ramen', 'late night'], link: `${FIXTURE_ORIGIN}/ramen-nagi` },
    { category: customKey, title: 'Tacos El Gordo', creator: 'Las Vegas Strip', rating: 9.0, notes: 'Adobada every time. Cash only, the line moves fast.' },
    { category: customKey, title: 'Le Petit Bistro de la Rue Saint-Honoré (the one with the very long queue on Sundays)', creator: '1st arrondissement, Paris', rating: 7.2,
      link: `${FIXTURE_ORIGIN}/bistro` },
  ];
}

const rensTitles: E[] = [
  { category: 'anime', title: "Frieren: Beyond Journey's End", rating: 9.0, status: 'Completed', coverUrl: cover('dark'), notes: 'Took a while to click, then it really clicked.' },
  { category: 'anime', title: 'Chainsaw Man', rating: 7.5, status: 'Completed', coverUrl: cover('tall') },
  { category: 'anime', title: 'Bocchi the Rock!', rating: 9.4, status: 'Completed', coverUrl: cover('sq-purple'), tags: ['music'] },
  { category: 'anime', title: 'Kaguya-sama: Love Is War -Ultra Romantic-', rating: 9.1, status: 'Completed', coverUrl: cover('red') },
  { category: 'anime', title: 'Mob Psycho 100', rating: 9.2, status: 'Completed', coverUrl: cover('green') },
  { category: 'anime', title: 'Vinland Saga', rating: 8.6, status: 'Watching / In Progress', progress: 30, progressTotal: 48, coverUrl: cover('amber'),
    seasons: [{ label: 'Season 1', rating: 8.8 }, { label: 'Season 2', rating: 8.4 }] },
  { category: 'anime', title: 'Odd Taxi', rating: 8.7, status: 'Completed' },
  { category: 'anime', title: 'Pluto', status: 'Plan to watch' },
  { category: 'movies', title: 'Dune: Part Two', rating: 9.1, status: 'Completed', coverUrl: cover('amber') },
  { category: 'movies', title: 'Past Lives', rating: 8.8, status: 'Completed', coverUrl: cover('light') },
  { category: 'movies', title: 'Everything Everywhere All at Once', rating: 8.0, status: 'Completed', coverUrl: cover('amber') },
  { category: 'movies', title: 'Spider-Man: Across the Spider-Verse', rating: 9.3, status: 'Completed', coverUrl: cover('red') },
  { category: 'tv', title: 'Severance', rating: 9.4, status: 'Completed', coverUrl: cover('blue') },
  { category: 'songs', title: 'Idol', creator: 'YOASOBI', rating: 9.0, coverUrl: cover('sq-light') },
  { category: 'songs', title: 'Kick Back', creator: 'Kenshi Yonezu', rating: 8.9, coverUrl: cover('sq-dark') },
  { category: 'albums', title: 'In Rainbows', creator: 'Radiohead', rating: 8.0, coverUrl: cover('sq-purple') },
  { category: 'games', title: 'Hollow Knight', creator: 'Team Cherry', rating: 9.5, status: 'Completed', coverUrl: cover('dark') },
  { category: 'games', title: 'The Legend of Zelda: Tears of the Kingdom', rating: 9.0, status: 'Completed', coverUrl: cover('green') },
  { category: 'books', title: 'Project Hail Mary', creator: 'Andy Weir', rating: 9.2, status: 'Completed', coverUrl: cover('blue') },
  { category: 'manga', title: 'Blue Period', rating: 8.4, status: 'Watching / In Progress', progress: 52, progressTotal: 70 },
];

const albertosTitles: E[] = [
  { category: 'anime', title: "Frieren: Beyond Journey's End", rating: 9.9, status: 'Completed', coverUrl: cover('dark') },
  { category: 'anime', title: 'Neon Genesis Evangelion', rating: 8.0, status: 'Completed', notes: 'Watched the original, then End of Evangelion, then the Rebuilds. ' + LONG_NOTE },
  { category: 'anime', title: 'Cowboy Bebop', rating: 9.3, status: 'Completed', coverUrl: cover('amber') },
  { category: 'anime', title: 'Chainsaw Man', rating: 8.5, status: 'Completed' },
  { category: 'anime', title: 'Mushishi', rating: 9.0, status: 'Completed', coverUrl: cover('green') },
  { category: 'anime', title: 'Ping Pong the Animation', status: 'Plan to watch' },
  { category: 'movies', title: 'Dune: Part Two', rating: 8.2, status: 'Completed' },
  { category: 'movies', title: 'Spirited Away', rating: 9.6, status: 'Completed', coverUrl: cover('blue') },
  { category: 'movies', title: 'Oppenheimer', rating: 7.8, status: 'Completed', coverUrl: cover('dark') },
  { category: 'tv', title: 'Shōgun', rating: 9.1, status: 'Completed', coverUrl: cover('red') },
  { category: 'tv', title: 'Severance', rating: 8.5, status: 'Watching / In Progress', progress: 3, progressTotal: 10 },
  { category: 'songs', title: 'Idol', creator: 'YOASOBI', rating: 7.0 },
  { category: 'albums', title: 'Blonde', creator: 'Frank Ocean', rating: 9.7, coverUrl: cover('sq-light') },
  { category: 'games', title: 'Elden Ring', creator: 'FromSoftware', rating: 9.8, status: 'Completed', coverUrl: cover('amber') },
  { category: 'books', title: 'The Three-Body Problem', creator: 'Liu Cixin', rating: 8.1, status: 'Completed', coverUrl: cover('light') },
  { category: 'books', title: 'Project Hail Mary', creator: 'Andy Weir', rating: 8.6, status: 'Completed' },
  { category: 'manga', title: 'Vagabond', rating: 9.8, status: 'Completed', coverUrl: cover('light') },
  { category: 'youtube', title: 'The Making of Frieren’s Opening Sequence', creator: 'Sakugabooru Breakdown', rating: 8.0, coverUrl: cover('wide') },
];

const mikasTitles: E[] = [
  { category: 'anime', title: 'Haikyu!!', rating: 9.0, status: 'Completed', coverUrl: cover('amber') },
  { category: 'movies', title: 'Past Lives', rating: 9.2, status: 'Completed' },
];

async function addTitles(c: Client, titles: E[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const { seasons, tags, ...body } of titles) {
    // Looked up already (as titles added through the app's search are), so the backfill leaves them alone during the visits.
    const made = await c.post('/api/entries', { lookupState: 'ok', ...body }) as { entry: { id: string } };
    const id = made.entry.id;
    ids.set(`${body.category}:${body.title}`, id);
    for (const s of seasons ?? []) await c.post(`/api/entries/${id}/seasons`, s);
    for (const t of tags ?? []) await c.post(`/api/entries/${id}/tags`, { name: t });
  }
  return ids;
}

test('seed realistic data for the screen audit', async ({ playwright, page }) => {
  mkdirSync(resolve(DATA_DIR, 'covers'), { recursive: true });
  await page.goto('about:blank');
  const images = await drawCovers(page);
  for (const [name, b64] of Object.entries(images)) {
    if (name !== 'avatar') writeFileSync(resolve(DATA_DIR, 'covers', `${name}.png`), Buffer.from(b64, 'base64'));
  }

  const ctx = await playwright.request.newContext({ baseURL: BASE_URL });
  // Dan: the first account is the active admin.
  const danUser = await signUp(ctx, 'dan', 'Dan');
  const dan = new Client(ctx, danUser);
  const link = async () => {
    const { link: url } = await dan.post('/api/admin/signup-links') as { link: string };
    return url.split('/join/')[1]!;
  };
  const users: Record<UserKey, SeedUser> = {
    dan: danUser,
    ren: await signUp(ctx, 'ren', 'Ren', await link()),
    alberto: await signUp(ctx, 'alberto', 'Alberto Ruiz-Fernández de Castellanos', await link()),
    mika: await signUp(ctx, 'mika_k', null, await link()),
  };
  const ren = new Client(ctx, users.ren);
  const alberto = new Client(ctx, users.alberto);
  const mika = new Client(ctx, users.mika);
  // Someone waiting for approval (Admin), if plain sign-ups are open.
  await ctx.post('/api/auth/signup', { data: { username: 'waiting_wanda', password: PASSWORD }, headers: { Origin: BASE_URL } });

  // Profiles.
  await dan.put('/api/me/bio', { bio: 'Anime first, everything else second.\nRating things since 2014.' });
  await ren.put('/api/me/bio', { bio: 'Mostly here for the Top 5s. Will fight you about Bocchi.' });
  await alberto.put('/api/me/bio', { bio: 'Slow watcher. Long notes. Very long display name, sorry.' });
  await dan.put('/api/me/avatar', { type: 'image/jpeg', data: images.avatar });

  // Friends: Ren and Alberto add Dan's (and each other's) invite codes; Mika only sends Dan a request.
  const code = async (c: Client) => ((await c.get('/api/me/invite')) as { code: string }).code;
  const danCode = await code(dan);
  await ren.post(`/api/friends/add/${danCode}`);
  await alberto.post(`/api/friends/add/${danCode}`);
  await alberto.post(`/api/friends/add/${await code(ren)}`);
  await mika.post('/api/friends/requests', { username: 'dan' });

  // Dan's custom list.
  const made = await dan.post('/api/lists', {
    name: 'Restaurants', noun: 'restaurant', icon: '🍜', creatorLabel: 'Neighbourhood', hasStatus: false, showTags: true, showLink: true,
  }) as { list: { id: string; key: string } };

  // Titles (entries post to Activity as they go).
  const danIds = await addTitles(dan, dansTitles(made.list.key));
  const renIds = await addTitles(ren, rensTitles);
  const albertoIds = await addTitles(alberto, albertosTitles);
  await addTitles(mika, mikasTitles);
  const danFrieren = danIds.get("anime:Frieren: Beyond Journey's End")!;
  const renFrieren = renIds.get("anime:Frieren: Beyond Journey's End")!;

  // Comments and reactions on titles.
  await ren.post('/api/comments', { entryId: danFrieren, body: 'Season 2 at 9.8?? Bold. I respect it.' });
  await alberto.post('/api/comments', { entryId: danFrieren, body: 'Agreed with all of this. The lake scene! Also: ' + 'a slightly longer comment that wraps over a few lines on a phone, to see how the thread copes with it. '.repeat(2) });
  await dan.post('/api/comments', { entryId: danFrieren, body: 'It earned it 😤' });
  await dan.post('/api/comments', { entryId: renFrieren, body: 'Only a 9.0? We need to talk.' });
  for (const [c, emoji] of [[ren, '❤️'], [alberto, '🔥'], [alberto, '❤️'], [mika, '👏']] as const) {
    await c.post('/api/reactions', { entryId: danFrieren, emoji }, [404]);
  }
  await dan.post('/api/reactions', { entryId: renFrieren, emoji: '😂' });
  await dan.post('/api/reactions', { entryId: albertoIds.get('games:Elden Ring')!, emoji: '🔥' });

  // A direct chat (Dan + Ren) and a group (Dan, Ren, Alberto).
  const direct = await dan.post('/api/conversations', { userIds: [users.ren.id] }) as { id: string };
  const say = async (c: Client, conv: string, text: string, replyTo?: string) =>
    ((await c.post(`/api/conversations/${conv}/messages`, { text, ...(replyTo ? { replyTo } : {}) })) as { id: string }).id;
  const m1 = await say(dan, direct.id, 'Did you finish Frieren yet?');
  await say(ren, direct.id, 'Last night!! The ending wrecked me');
  const m3 = await say(ren, direct.id, 'Ok but hear me out: Bocchi is better. Not up for debate. ' + 'I will write an essay about it if I have to, with footnotes and a bibliography and everything. '.repeat(2));
  await say(dan, direct.id, 'Absolutely not 😂', m3);
  await say(dan, direct.id, `${SUPER_LONG_WORD} https://audit.local/a/very/long/link/that/should/wrap/somewhere/in/the/bubble?with=query&params=too`);
  await say(ren, direct.id, 'lol', m1);
  await dan.post(`/api/conversations/${direct.id}/messages`, {
    text: 'You need to watch this next',
    rec: { category: 'anime', title: 'Delicious in Dungeon', creator: 'Trigger', coverUrl: cover('amber'), rating: null, entryId: danIds.get('anime:Delicious in Dungeon') },
  });
  await ren.put(`/api/conversations/${direct.id}/messages/${m3}/reaction`, { emoji: '❤️' });
  await dan.put(`/api/conversations/${direct.id}/messages/${m3}/reaction`, { emoji: '😂' });

  const group = await dan.post('/api/conversations', { userIds: [users.ren.id, users.alberto.id], name: 'Anime night 🍿 (Fridays, bring snacks)' }) as { id: string };
  const g1 = await say(dan, group.id, 'Friday: Frieren rewatch or something new?');
  await say(alberto, group.id, 'Something new. I vote Mushishi, it is the perfect late-night show.');
  await say(ren, group.id, 'Mob Psycho!!!', g1);
  await say(alberto, group.id, 'We did Mob last month 😅');
  await say(dan, group.id, 'Ok: Mushishi first, Mob after if people are awake.');
  await alberto.post(`/api/conversations/${group.id}/messages`, {
    rec: { category: 'anime', title: 'Mushishi', creator: 'Artland', coverUrl: cover('green'), rating: 9.0 },
  });
  // A recommendation to Dan in a fresh chat (Recommended to you).
  const ad = await alberto.post('/api/conversations', { userIds: [users.dan.id] }) as { id: string };
  await alberto.post(`/api/conversations/${ad.id}/messages`, {
    text: 'Trust me on this one',
    rec: { category: 'games', title: 'Elden Ring', creator: 'FromSoftware', coverUrl: cover('amber'), rating: 9.8 },
  });

  // Links: Dan's public profile, an unused sign-up link, and a password reset link for Mika (signed-out screens).
  const { link: publicLink } = await dan.post('/api/me/public-link') as { link: string };
  const joinToken = await link();
  const { link: resetLink } = await dan.post(`/api/admin/users/${users.mika.id}/reset-link`) as { link: string };

  const seed: Seed = {
    users,
    ids: {
      entryFrieren: danFrieren,
      entryLongTitle: danIds.get("anime:That Time I Got Reincarnated as a Slime the Movie: Scarlet Bond (Extended Director's Cut Special Edition)")!,
      entrySong: danIds.get('songs:Idol')!,
      entryCustom: danIds.get(`${made.list.key}:Le Petit Bistro de la Rue Saint-Honoré (the one with the very long queue on Sundays)`)!,
      entryNoCover: danIds.get(`anime:${SUPER_LONG_WORD}`)!,
      friendEntry: renIds.get('anime:Vinland Saga')!,
      customList: made.list.id,
      customListKey: made.list.key,
      directChat: direct.id,
      groupChat: group.id,
      publicToken: publicLink.split('/p/')[1]!,
      joinToken,
      resetToken: resetLink.split('/reset/')[1]!,
      inviteCode: await code(alberto),
    },
  };
  for (const [k, v] of Object.entries(seed.ids)) expect(v, k).toBeTruthy();
  writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));
  await ctx.dispose();
});
