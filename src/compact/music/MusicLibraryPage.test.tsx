import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { at } from '../../test/must';
import type { RadioPlayer } from '../radio/radioModel';
import MusicLibraryPage from './MusicLibraryPage';

type Message = Record<string, unknown>;

let players: RadioPlayer[];
vi.mock('../radio/RadioPlayerContext', () => ({ useRadioPlayer: () => ({ players }) }));
vi.mock('../shell/ShellActivity', () => ({ PageActivityButton: () => null }));

const TV = 'media_player.living_room_tv';
const KITCHEN = 'media_player.kitchen';
const cover = (n: number) => `/api/casaui/music/image/${'S'.repeat(43)}/${n.toString(16).padStart(64, '0')}`;
const item = (kind: string, n: number, extra: Record<string, unknown> = {}) => ({
  uri: `library://${kind}/${n}`,
  kind,
  name: `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${n}`,
  version: null,
  artists: kind === 'album' || kind === 'track' ? ['Ana Blandiana'] : [],
  album: kind === 'track' ? 'Album 1' : null,
  year: kind === 'album' ? 1999 : null,
  duration: kind === 'track' ? 185 : null,
  favorite: false,
  image: n % 2 ? cover(n) : null,
  ...extra,
});
const LIBRARY: Record<'albums' | 'artists' | 'playlists' | 'tracks' | 'podcasts', ReturnType<typeof item>[]> = {
  albums: Array.from({ length: 45 }, (_, index) => item('album', index + 1)),
  artists: [item('artist', 1), item('artist', 2)],
  playlists: [item('playlist', 1)],
  tracks: [item('track', 1), item('track', 2, { favorite: true })],
  podcasts: [item('podcast', 1, { publisher: 'Studio 1' }), item('podcast', 2, { publisher: null })],
};
// A podcast's episodes as the integration answers them: newest first; the
// second was half heard, the third played.
const episode = (n: number, extra: Record<string, unknown> = {}) => ({
  ...item('podcast_episode', n, { name: `Episode ${n}`, duration: 1800, image: null }),
  uri: `spotify--Ab12://podcast_episode/ep${n}`,
  date: `2026-09-${String((n % 28) + 1).padStart(2, '0')}`,
  played: false,
  resume: null,
  ...extra,
});
const EPISODES = Array.from({ length: 60 }, (_, index) => {
  const n = 60 - index;
  return episode(n, n === 59 ? { resume: 600 } : n === 58 ? { played: true } : {});
});

let failures: Record<string, string>;
// The providers a catalogue search reaches, as the library's answers name them.
let sources: string[];

function fakeApi() {
  return vi.fn(async (message: Message) => {
    const type = String(message.type);
    if (failures[type]) throw new Error(failures[type]);
    if (type === 'casaui/music/browse') {
      const all = new Map(Object.entries(LIBRARY)).get(String(message.kind)) ?? [];
      const limit = Number(message.limit);
      const page = Number(message.page);
      const pool = message.favorite ? all.filter((entry) => entry.favorite) : all;
      return { kind: message.kind, favorite: message.favorite === true, sources, page, limit, items: pool.slice(page * limit, page * limit + limit), has_more: pool.length > (page + 1) * limit };
    }
    if (type === 'casaui/music/search' && message.catalog === true) {
      const album = { ...item('album', 900, { name: 'Catalogue Album', artists: ['Queen'] }), uri: 'spotify--Ab12://album/cat900' };
      return { query: message.query, catalog: true, artists: [], albums: [album], playlists: [], tracks: [], radios: [], podcasts: [] };
    }
    if (type === 'casaui/music/library_add') {
      return { uri: message.uri, item: item('album', 901, { name: 'Catalogue Album', artists: ['Queen'] }) };
    }
    if (type === 'casaui/music/search') {
      return { query: message.query, artists: [], albums: [LIBRARY.albums[0]], playlists: [], tracks: [LIBRARY.tracks[0]], radios: [item('radio', 51, { name: 'Radio ZU' })], podcasts: [LIBRARY.podcasts[0]] };
    }
    if (type === 'casaui/music/item') {
      if (String(message.uri).startsWith('library://podcast/')) {
        const page = Number(message.page ?? 0);
        const limit = Number(message.limit);
        const items = message.uri === 'library://podcast/1' ? EPISODES : [];
        return {
          item: LIBRARY.podcasts.find((entry) => entry.uri === message.uri),
          tracks: null,
          albums: null,
          episodes: { items: items.slice(page * limit, page * limit + limit), page, limit, has_more: items.length > (page + 1) * limit, total: items.length },
        };
      }
      if (message.uri === 'library://artist/1') {
        return { item: LIBRARY.artists[0], albums: [LIBRARY.albums[2]], tracks: { items: [LIBRARY.tracks[0]], page: 0, limit: 50, has_more: false, total: 1 } };
      }
      return { item: LIBRARY.albums.find((entry) => entry.uri === message.uri), albums: null, tracks: { items: LIBRARY.tracks, page: 0, limit: 50, has_more: false, total: 2 } };
    }
    if (type === 'casaui/music/queue') {
      return {
        player: message.player,
        available: true,
        state: 'playing',
        total: 3,
        current: { id: 'q1', name: 'Track 1', uri: 'library://track/1', artists: ['Ana Blandiana'], album: 'Album 1', duration: 185, image: cover(1) },
        items: [{ id: 'q2', name: 'Track 2', uri: 'library://track/2', artists: [], album: null, duration: 90, image: null }],
        page: 0,
        limit: 25,
        has_more: false,
      };
    }
    return { ok: true };
  });
}

function renderPage({
  connected = true,
  onNavigate = vi.fn(),
  view,
}: { connected?: boolean; onNavigate?: (route: string) => void; view?: 'library' | 'podcasts' } = {}) {
  const callApi = fakeApi();
  render(
    <I18nProvider>
      <MusicLibraryPage connected={connected} callApi={callApi} onNavigate={onNavigate} view={view} />
    </I18nProvider>,
  );
  return { callApi, onNavigate };
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
const sent = (callApi: ReturnType<typeof fakeApi>, type: string) =>
  callApi.mock.calls.map(([message]) => message).filter((message) => message.type === type);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  sources = [];
  players = [
    { entityId: TV, name: 'Living Room TV' },
    { entityId: KITCHEN, name: 'Kitchen', areaName: 'Kitchen' },
  ];
  failures = {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

// Each case clicks through several sheets; under a full parallel run the
// default 5 s per test is not always enough.
describe('Music library', { timeout: 20_000 }, () => {
  it('pages through albums with their covers', async () => {
    const { callApi } = renderPage();
    await flush();
    expect(sent(callApi, 'casaui/music/browse')[0]).toEqual({ type: 'casaui/music/browse', kind: 'albums', page: 0, limit: 40 });
    const list = screen.getByRole('region', { name: 'Albums' });
    const first = within(list).getByRole('button', { name: 'Open Album 1, Ana Blandiana · 1999' });
    expect(first.querySelector('img')?.getAttribute('src')).toBe(cover(1));
    // No cover: a monogram instead.
    expect(within(list).getByRole('button', { name: /^Open Album 2,/ }).textContent).toContain('A2');
    expect(within(list).getAllByRole('listitem')).toHaveLength(40);

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await flush();
    expect(sent(callApi, 'casaui/music/browse')[1]).toMatchObject({ kind: 'albums', page: 1 });
    expect(within(list).getAllByRole('listitem')).toHaveLength(45);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('plays a song on the chosen player and says so', async () => {
    const { callApi } = renderPage();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Kitchen · Kitchen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Songs' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Play Track 1, Ana Blandiana · Album 1' }));
    await flush();
    expect(sent(callApi, 'casaui/music/play')).toEqual([
      { type: 'casaui/music/play', uris: ['library://track/1'], player: KITCHEN, mode: 'play' },
    ]);
    expect(screen.getByText('Playing on Kitchen')).toBeTruthy();
    expect(window.localStorage.getItem('casaui.music.player.v1')).toBe(KITCHEN);
    // The favourite is marked in its name.
    expect(screen.getByRole('button', { name: 'Play Track 2, Ana Blandiana · Album 1, Favourite' })).toBeTruthy();
  });

  it('plays next, adds to the queue and marks a favourite from the menu', async () => {
    const { callApi } = renderPage();
    await flush();
    const menu = () => screen.getByRole('button', { name: 'More for Album 3' });
    fireEvent.click(menu());
    expect(document.activeElement?.textContent).toBe('Play now');
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Album 3' }), { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Play next');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Play next' }));
    await flush();
    expect(document.activeElement).toBe(menu());
    fireEvent.click(menu());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to queue' }));
    await flush();
    expect(sent(callApi, 'casaui/music/play').map((message) => message.mode)).toEqual(['next', 'add']);
    expect(screen.getByText('Added to the queue on Living Room TV')).toBeTruthy();

    fireEvent.click(menu());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to favourites' }));
    await flush();
    expect(sent(callApi, 'casaui/music/favorite')).toEqual([{ type: 'casaui/music/favorite', uri: 'library://album/3', favorite: true }]);
    expect(screen.getByRole('button', { name: 'Open Album 3, Ana Blandiana · 1999, Favourite' })).toBeTruthy();

    failures['casaui/music/favorite'] = 'boom';
    fireEvent.click(menu());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from favourites' }));
    await flush();
    expect(screen.getByRole('button', { name: 'Open Album 3, Ana Blandiana · 1999, Favourite' })).toBeTruthy();
    expect(screen.getByText('Music Assistant did not save the favourite.')).toBeTruthy();
  });

  it('opens an album with its songs, and an artist’s album inside the artist', async () => {
    const { callApi } = renderPage();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /^Open Album 5,/ }));
    await flush();
    const sheet = screen.getByRole('dialog', { name: 'Album 5' });
    expect(within(sheet).getByText('Ana Blandiana · 1999 · 2 songs')).toBeTruthy();
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Play now' }));
    await flush();
    expect(sent(callApi, 'casaui/music/play')[0]).toMatchObject({ uris: ['library://album/5'], mode: 'play' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));

    fireEvent.click(screen.getByRole('button', { name: 'Artists' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Open Artist 1' }));
    await flush();
    const artist = screen.getByRole('dialog', { name: 'Artist 1' });
    fireEvent.click(within(within(artist).getByRole('region', { name: 'Albums' })).getByRole('button', { name: /^Open Album 3,/ }));
    await flush();
    const album = screen.getByRole('dialog', { name: 'Album 3' });
    fireEvent.click(within(album).getByRole('button', { name: 'Back to Artist 1' }));
    await flush();
    expect(screen.getByRole('dialog', { name: 'Artist 1' })).toBeTruthy();
    expect(sent(callApi, 'casaui/music/item').map((message) => message.uri)).toEqual([
      'library://album/5',
      'library://artist/1',
      'library://album/3',
      'library://artist/1',
    ]);
  });

  it('searches the providers by default when there is one, the library alone on request, and adds a find to the library', async () => {
    sources = ['Spotify', 'Radio Browser'];
    const { callApi } = renderPage();
    await flush();
    // In view before anything is typed, and named after the providers.
    const scope = screen.getByRole('group', { name: 'Search in' });
    expect(within(scope).getByRole('button', { name: 'Spotify, Radio Browser and library' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByPlaceholderText('Search Spotify and the library…')).toBeTruthy();
    fireEvent.click(within(scope).getByRole('button', { name: 'Library only' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the library' }), { target: { value: 'queen' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(sent(callApi, 'casaui/music/search').at(-1)).toEqual({ type: 'casaui/music/search', query: 'queen', limit: 12 });
    fireEvent.click(within(scope).getByRole('button', { name: 'Spotify, Radio Browser and library' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(sent(callApi, 'casaui/music/search').at(-1)).toEqual({ type: 'casaui/music/search', query: 'queen', limit: 12, catalog: true });
    fireEvent.click(screen.getByRole('button', { name: /^More for Catalogue Album/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to library' }));
    await flush();
    expect(sent(callApi, 'casaui/music/library_add')).toEqual([{ type: 'casaui/music/library_add', uri: 'spotify--Ab12://album/cat900' }]);
    expect(screen.getByText(/“Catalogue Album.*” is in the library\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^More for Catalogue Album/ }));
    expect(screen.queryByRole('menuitem', { name: 'Add to library' })).toBeNull();
  });

  it('says when the player did not answer in time', async () => {
    renderPage();
    await flush();
    failures['casaui/music/play'] = 'Music Assistant could not do this: Timed out launching app on Living Room TV';
    fireEvent.click(screen.getByRole('button', { name: 'More for Album 3' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Play next' }));
    await flush();
    expect(screen.getByText('“Living Room TV” did not answer in time. If it was off, try again in a few seconds.')).toBeTruthy();
  });

  it('searches once the typing settles', async () => {
    const { callApi } = renderPage();
    await flush();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the library' }), { target: { value: 'z' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(sent(callApi, 'casaui/music/search')).toHaveLength(0);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the library' }), { target: { value: 'zu ' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(sent(callApi, 'casaui/music/search')).toEqual([{ type: 'casaui/music/search', query: 'zu', limit: 12 }]);
    expect(screen.getByRole('region', { name: 'Radio' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Podcasts' })).getByRole('button', { name: 'Open Podcast 1, Studio 1' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'What to show' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play Radio ZU' }));
    await flush();
    expect(sent(callApi, 'casaui/music/play')[0]).toMatchObject({ uris: ['library://radio/51'] });
  });

  it('shows the queue, skips and clears after a second tap', async () => {
    const { callApi } = renderPage();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Queue' }));
    await flush();
    const sheet = screen.getByRole('dialog', { name: 'Play queue' });
    expect(within(within(sheet).getByRole('region', { name: 'Now' })).getByText('Track 1')).toBeTruthy();
    expect(within(within(sheet).getByRole('region', { name: 'Up next' })).getByText('Track 2')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Next' }));
    await flush();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Clear the queue' }));
    expect(sent(callApi, 'casaui/music/queue_command')).toHaveLength(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Tap again to clear it' }));
    await flush();
    expect(sent(callApi, 'casaui/music/queue_command')).toEqual([
      { type: 'casaui/music/queue_command', player: TV, command: 'next' },
      { type: 'casaui/music/queue_command', player: TV, command: 'clear' },
    ]);
    expect(sent(callApi, 'casaui/music/queue').length).toBeGreaterThanOrEqual(3);
  });

  it('says plainly why the library is not there', async () => {
    failures['casaui/music/browse'] = 'Unknown command.';
    renderPage();
    await flush();
    expect(screen.getByText('Update the Casa UI integration to browse the music library.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    cleanup();

    failures['casaui/music/browse'] = 'Music Assistant is not set up or not running.';
    renderPage();
    await flush();
    expect(screen.getByText('Music Assistant is not running or not set up in Home Assistant.')).toBeTruthy();
    delete failures['casaui/music/browse'];
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await flush();
    expect(screen.getByRole('region', { name: 'Albums' })).toBeTruthy();
    cleanup();

    renderPage({ connected: false });
    await flush();
    expect(screen.getByText('Connect to Home Assistant to see the library.')).toBeTruthy();
  });

  it('needs a player to play, and leads to Radio and back to Now playing', async () => {
    players = [];
    const { callApi, onNavigate } = renderPage();
    await flush();
    expect(screen.getByText('No Music Assistant player is available right now.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Queue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Open Album 1,/ }));
    await flush();
    const sheet = screen.getByRole('dialog', { name: 'Album 1' });
    expect((within(sheet).getByRole('button', { name: 'Play now' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Songs' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /^Play Track 1,/ }));
    await flush();
    expect(sent(callApi, 'casaui/music/play')).toHaveLength(0);
    expect(screen.getByText('Choose a player first.')).toBeTruthy();

    const views = screen.getByRole('navigation', { name: 'Media views' });
    fireEvent.click(within(views).getByRole('button', { name: 'Radio' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/media?tab=radio');
    expect(within(screen.getByRole('group', { name: 'What to show' })).queryByRole('button', { name: 'Radio' })).toBeNull();
    expect(within(views).getByRole('button', { name: 'Library' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(views).getByRole('button', { name: 'Now playing' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/media');
  });

  it('plays an album from a tapped song on, and one song alone from its menu', async () => {
    const { callApi } = renderPage();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /^Open Album 5,/ }));
    await flush();
    const sheet = screen.getByRole('dialog', { name: 'Album 5' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Play from Track 2, Ana Blandiana · Album 1, Favourite' }));
    await flush();
    expect(sent(callApi, 'casaui/music/play')).toEqual([
      { type: 'casaui/music/play', uris: ['library://album/5'], player: TV, mode: 'play', start: 'library://track/2' },
    ]);
    expect(screen.getByText('Playing on Living Room TV')).toBeTruthy();

    fireEvent.click(within(sheet).getByRole('button', { name: 'More for Track 1' }));
    const menu = screen.getByRole('menu', { name: 'Track 1' });
    expect(within(menu).getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Play from here',
      'Play only this song',
      'Play next',
      'Add to queue',
      'Play similar tracks',
      'Add to favourites',
    ]);
    expect(document.activeElement?.textContent).toBe('Play from here');
    // Escape closes the menu, not the sheet around it.
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Album 5' })).toBeTruthy();
    expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: 'More for Track 1' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'More for Track 1' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'Track 1' })).getByRole('menuitem', { name: 'Play only this song' }));
    await flush();
    fireEvent.click(within(sheet).getByRole('button', { name: 'More for Track 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Play from here' }));
    await flush();
    expect(sent(callApi, 'casaui/music/play').slice(1)).toEqual([
      { type: 'casaui/music/play', uris: ['library://track/1'], player: TV, mode: 'play' },
      { type: 'casaui/music/play', uris: ['library://album/5'], player: TV, mode: 'play', start: 'library://track/1' },
    ]);

    // The songs of an artist play one at a time: Music Assistant starts albums and playlists only.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Artists' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Open Artist 1' }));
    await flush();
    const artist = screen.getByRole('dialog', { name: 'Artist 1' });
    fireEvent.click(within(within(artist).getByRole('region', { name: 'Songs' })).getByRole('button', { name: /^Play Track 1,/ }));
    await flush();
    expect(sent(callApi, 'casaui/music/play').at(-1)).toEqual({ type: 'casaui/music/play', uris: ['library://track/1'], player: TV, mode: 'play' });
  });

  it('says an older integration cannot play from a song', async () => {
    failures['casaui/music/play'] = 'call-api message not allowed.';
    renderPage();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /^Open Album 5,/ }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /^Play from Track 1,/ }));
    await flush();
    expect(screen.getByText('Update the Casa UI integration to browse the music library.')).toBeTruthy();
  });

  it('leads from the library to the Podcasts tab, which has no kinds to pick', async () => {
    const onNavigate = vi.fn();
    renderPage({ onNavigate });
    await flush();
    // In the library, Podcasts is a view of Media, not one more kind.
    fireEvent.click(screen.getByRole('button', { name: 'Podcasts' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/media?tab=podcasts');
    cleanup();

    renderPage({ view: 'podcasts' });
    await flush();
    const views = screen.getByRole('navigation', { name: 'Media views' });
    expect(within(views).getByRole('button', { name: 'Podcasts' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('button', { name: 'Albums' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Favourites' })).toBeTruthy();
  });

  it('lists podcasts and opens one on its newest episodes', async () => {
    const { callApi } = renderPage({ view: 'podcasts' });
    await flush();
    expect(sent(callApi, 'casaui/music/browse').at(-1)).toEqual({ type: 'casaui/music/browse', kind: 'podcasts', page: 0, limit: 40 });
    const list = screen.getByRole('region', { name: 'Podcasts' });
    expect(within(list).getByRole('button', { name: 'Open Podcast 2' })).toBeTruthy();
    // The menu of a podcast has the favourite only: its episodes are what plays.
    fireEvent.click(within(list).getByRole('button', { name: 'More for Podcast 1' }));
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual(['Add to favourites']);
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Podcast 1' }), { key: 'Escape' });

    fireEvent.click(within(list).getByRole('button', { name: 'Open Podcast 1, Studio 1' }));
    await flush();
    const sheet = screen.getByRole('dialog', { name: 'Podcast 1' });
    expect(within(sheet).getByText('Studio 1 · 60 episodes')).toBeTruthy();
    expect(within(sheet).queryByRole('button', { name: 'Play now' })).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'Add to favourites' })).toBeTruthy();
    const episodes = within(sheet).getByRole('region', { name: 'Episodes' });
    const rows = within(episodes).getAllByRole('listitem');
    expect(rows).toHaveLength(50);
    const labels = rows.slice(0, 3).map((row) => at(within(row).getAllByRole('button'), 0).getAttribute('aria-label'));
    expect(at(labels, 0)).toMatch(/^Play Episode 60, .+ · 30:00$/);
    expect(at(labels, 1)).toMatch(/^Continue Episode 59, .+ · 30:00 · 20 min left$/);
    expect(at(labels, 2)).toMatch(/^Play Episode 58, .+ · 30:00 · Played$/);
    expect(at(rows, 2).getAttribute('data-state')).toBe('played');

    fireEvent.click(within(episodes).getByRole('button', { name: /^Continue Episode 59,/ }));
    await flush();
    expect(sent(callApi, 'casaui/music/play').at(-1)).toEqual({ type: 'casaui/music/play', uris: ['spotify--Ab12://podcast_episode/ep59'], player: TV, mode: 'play' });

    fireEvent.click(within(episodes).getByRole('button', { name: 'More for Episode 59' }));
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual(['Continue', 'Play next', 'Add to queue', 'Mark as played']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as played' }));
    await flush();
    expect(sent(callApi, 'casaui/music/played')).toEqual([{ type: 'casaui/music/played', uri: 'spotify--Ab12://podcast_episode/ep59', played: true }]);
    expect(within(episodes).getByRole('button', { name: /^Play Episode 59, .+ · Played$/ })).toBeTruthy();

    failures['casaui/music/played'] = 'boom';
    fireEvent.click(within(episodes).getByRole('button', { name: 'More for Episode 58' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as not played' }));
    await flush();
    expect(screen.getByText('Music Assistant did not save the change.')).toBeTruthy();
    expect(within(episodes).getByRole('button', { name: /^Play Episode 58, .+ · Played$/ })).toBeTruthy();

    fireEvent.click(within(episodes).getByRole('button', { name: 'Show more' }));
    await flush();
    expect(sent(callApi, 'casaui/music/item').at(-1)).toEqual({ type: 'casaui/music/item', uri: 'library://podcast/1', page: 1, limit: 50 });
    expect(within(episodes).getAllByRole('listitem')).toHaveLength(60);
    expect(within(episodes).queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('says when Music Assistant lists no episodes', async () => {
    renderPage({ view: 'podcasts' });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Open Podcast 2' }));
    await flush();
    const sheet = screen.getByRole('dialog', { name: 'Podcast 2' });
    expect(within(sheet).getByText('Music Assistant lists no episodes for this podcast right now.')).toBeTruthy();
    expect(within(sheet).getByText('0 episodes')).toBeTruthy();
  });
});
