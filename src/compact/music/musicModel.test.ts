import { afterEach, describe, expect, it } from 'vitest';
import { canPlayMusicFrom, musicUriKind } from '../../services/musicProtocol';
import { at } from '../../test/must';
import {
  appendMusicPage,
  canFavoriteMusicItem,
  classifyMusicError,
  episodeProgress,
  formatEpisodeDate,
  formatMusicDuration,
  largeMusicCover,
  musicItemOpens,
  musicItemPlays,
  musicMonogram,
  musicSubtitle,
  musicTitle,
  parseMusicBrowse,
  parseMusicItem,
  parseMusicItemAnswer,
  parseMusicQueue,
  parseMusicSearch,
  readStoredMusicPlayer,
  resolveMusicPlayer,
  storeMusicPlayer,
  withMusicFavorite,
  type MusicItem,
} from './musicModel';

const COVER = `/api/casaui/music/image/${'A'.repeat(43)}/${'a'.repeat(64)}`;

function raw(overrides: Record<string, unknown> = {}) {
  return {
    uri: 'library://album/12',
    kind: 'album',
    name: 'Azi sunt fragilă',
    version: null,
    artists: ['Alexandra Badoi'],
    album: null,
    year: 2021,
    duration: null,
    favorite: false,
    image: COVER,
    ...overrides,
  };
}

afterEach(() => window.localStorage.clear());

describe('music items', () => {
  it('reads an item of the documented shape', () => {
    expect(parseMusicItem(raw())).toEqual({
      uri: 'library://album/12',
      kind: 'album',
      name: 'Azi sunt fragilă',
      version: null,
      artists: ['Alexandra Badoi'],
      album: null,
      year: 2021,
      duration: null,
      favorite: false,
      image: COVER,
      publisher: null,
      date: null,
      played: false,
      resume: null,
    });
  });

  it('drops what it cannot trust', () => {
    expect(parseMusicItem(raw({ kind: 'podcast' }))).toBeNull();
    // The kind must be the one the URI names.
    expect(parseMusicItem(raw({ kind: 'track' }))).toBeNull();
    expect(parseMusicItem(raw({ kind: 'audiobook', uri: 'library://audiobook/1' }))).toBeNull();
    expect(parseMusicItem(raw({ uri: 'https://example.com/a.mp3' }))).toBeNull();
    expect(parseMusicItem(raw({ name: '   ' }))).toBeNull();
    expect(parseMusicItem(null)).toBeNull();
    // A cover anywhere else than Home Assistant's own image path is left out.
    expect(parseMusicItem(raw({ image: 'https://cdn.example.com/a.jpg' }))?.image).toBeNull();
    expect(parseMusicItem(raw({ image: `${COVER}?x=1` }))?.image).toBeNull();
    expect(parseMusicItem(raw({ image: 'data:image/png;base64,AAAA' }))?.image).toBeNull();
    expect(parseMusicItem(raw({ year: 0, duration: -3, favorite: 'yes' }))).toMatchObject({ year: null, duration: null, favorite: false });
    expect(parseMusicItem(raw({ artists: ['A', 'A', 7, 'B'] }))?.artists).toEqual(['A', 'B']);
  });

  it('pages through a kind, each item once', () => {
    const answer = parseMusicBrowse({
      kind: 'albums',
      favorite: false,
      page: 1,
      limit: 40,
      has_more: true,
      items: [raw(), raw(), raw({ uri: 'library://album/13', name: 'Other' }), raw({ kind: 'genre' })],
    });
    expect(answer?.items.map((item) => item.uri)).toEqual(['library://album/12', 'library://album/13']);
    expect(answer).toMatchObject({ kind: 'albums', page: 1, limit: 40, hasMore: true, favorite: false });
    expect(parseMusicBrowse({ kind: 'audiobooks', page: 0, limit: 40, items: [] })).toBeNull();
    // A list holds its own kind only.
    expect(parseMusicBrowse({ kind: 'artists', page: 0, limit: 40, items: [raw()] })?.items).toEqual([]);
    expect(parseMusicBrowse({ kind: 'albums', page: -1, limit: 40, items: [] })).toBeNull();
  });

  it('reads search results by kind', () => {
    const answer = parseMusicSearch({
      query: 'zu',
      artists: [],
      albums: [raw()],
      playlists: 'nope',
      tracks: [raw({ uri: 'library://track/4', kind: 'track', album: 'Azi', duration: 185 })],
      radios: [raw({ uri: 'library://radio/51', kind: 'radio', name: 'Radio ZU' })],
    });
    expect(answer?.albums).toHaveLength(1);
    expect(answer?.playlists).toEqual([]);
    expect(answer?.tracks[0]).toMatchObject({ album: 'Azi', duration: 185 });
    expect(at(answer?.radios, 0).name).toBe('Radio ZU');
  });

  it('reads an item with a page of its tracks', () => {
    const answer = parseMusicItemAnswer({
      item: raw({ kind: 'playlist', uri: 'library://playlist/2', name: 'Seara' }),
      tracks: { items: [raw({ uri: 'spotify--Ab12://track/x', kind: 'track' })], page: 0, limit: 50, has_more: true, total: 1000 },
      albums: null,
    });
    expect(answer?.tracks).toMatchObject({ total: 1000, hasMore: true, page: 0 });
    expect(at(answer?.tracks?.items, 0).uri).toBe('spotify--Ab12://track/x');
    expect(answer?.albums).toBeNull();
    expect(parseMusicItemAnswer({ item: raw({ kind: 'genre' }) })).toBeNull();
  });

  it('reads a queue: what plays and what comes next', () => {
    const queue = parseMusicQueue({
      player: 'media_player.living_room_tv',
      available: true,
      state: 'playing',
      total: 60,
      current: { id: 'q4', name: 'Now', uri: 'library://track/4', artists: ['Ana'], album: null, duration: 180, image: null },
      items: [
        { id: 'q5', name: 'Next', uri: 'library://track/5', artists: [], album: 'X', duration: 90, image: COVER },
        { id: 'q5', name: 'Twice', uri: null, artists: [], album: null, duration: null, image: null },
        { id: '', name: 'No id' },
      ],
      page: 0,
      has_more: true,
    });
    expect(queue?.current?.name).toBe('Now');
    expect(queue?.items.map((entry) => entry.id)).toEqual(['q5']);
    expect(queue).toMatchObject({ total: 60, hasMore: true, available: true, state: 'playing' });
    expect(parseMusicQueue({ player: 'media_player.tv', page: 'x', items: [] })).toBeNull();
  });
});

describe('music presentation', () => {
  const item = (overrides: Partial<MusicItem>): MusicItem => ({ ...(parseMusicItem(raw()) as MusicItem), ...overrides });

  it('formats durations and lines', () => {
    expect(formatMusicDuration(185)).toBe('3:05');
    expect(formatMusicDuration(3723)).toBe('1:02:03');
    expect(formatMusicDuration(0)).toBeNull();
    expect(formatMusicDuration(null)).toBeNull();
    expect(musicSubtitle(item({}))).toBe('Alexandra Badoi · 2021');
    expect(musicSubtitle(item({ kind: 'track', album: 'Azi', year: null }))).toBe('Alexandra Badoi · Azi');
    expect(musicSubtitle(item({ kind: 'playlist', artists: [], year: null }))).toBeNull();
    expect(musicTitle(item({ name: 'Song', version: 'Live' }))).toBe('Song (Live)');
    expect(musicTitle(item({ name: 'Song (Live)', version: 'Live' }))).toBe('Song (Live)');
    expect(musicMonogram('Deep Purple')).toBe('DP');
    expect(musicMonogram('...')).toBe('?');
  });

  it('keeps favourites to library items and changes one at a time', () => {
    expect(canFavoriteMusicItem({ uri: 'library://track/4' })).toBe(true);
    expect(canFavoriteMusicItem({ uri: 'spotify--Ab12://track/x' })).toBe(false);
    const items = [item({}), item({ uri: 'library://album/13' })];
    const changed = withMusicFavorite(items, 'library://album/13', true);
    expect(changed[0]).toBe(items[0]);
    expect(at(changed, 1).favorite).toBe(true);
    expect(appendMusicPage(items, [item({}), item({ uri: 'library://album/14' })]).map((entry) => entry.uri)).toEqual([
      'library://album/12',
      'library://album/13',
      'library://album/14',
    ]);
  });

  it('says why the library did not answer', () => {
    expect(classifyMusicError(new Error('Unknown command.'))).toBe('outdated');
    expect(classifyMusicError(new Error('call-api message not allowed.'))).toBe('outdated');
    expect(classifyMusicError(new Error('Music Assistant is not set up or not running.'))).toBe('unavailable');
    expect(classifyMusicError(new Error('Music Assistant did not answer in time.'))).toBe('failed');
    expect(classifyMusicError(null)).toBe('failed');
  });

  it('remembers the player on this device, while it is still there', () => {
    const players = [{ entityId: 'media_player.kitchen' }, { entityId: 'media_player.living_room_tv' }];
    expect(resolveMusicPlayer(players, null)).toBe('media_player.kitchen');
    storeMusicPlayer('media_player.living_room_tv');
    expect(readStoredMusicPlayer()).toBe('media_player.living_room_tv');
    expect(resolveMusicPlayer(players, readStoredMusicPlayer())).toBe('media_player.living_room_tv');
    expect(resolveMusicPlayer(players.slice(0, 1), 'media_player.living_room_tv')).toBe('media_player.kitchen');
    expect(resolveMusicPlayer([], null)).toBeNull();
    window.localStorage.setItem('casaui.music.player.v1', 'light.kitchen');
    expect(readStoredMusicPlayer()).toBeNull();
  });
});

describe('the large cover', () => {
  it('asks the relay for its large size, and leaves any other picture alone', () => {
    const path = `/api/casaui/music/image/${'s'.repeat(43)}/${'a'.repeat(64)}`;
    expect(largeMusicCover(path)).toBe(`${path}?size=512`);
    expect(largeMusicCover('/api/media_player_proxy/media_player.kitchen?token=abc')).toBe('/api/media_player_proxy/media_player.kitchen?token=abc');
    expect(largeMusicCover('data:image/webp;base64,AAAA')).toBe('data:image/webp;base64,AAAA');
    expect(largeMusicCover(null)).toBeNull();
    expect(largeMusicCover(undefined)).toBeNull();
  });
});

describe('podcasts', () => {
  const EPISODE = 'spotify--Ab12://podcast_episode/512ojhOuo1ktJprKbVcKyQ';
  const podcast = (overrides: Record<string, unknown> = {}) =>
    raw({ uri: 'library://podcast/3', kind: 'podcast', name: 'Zi de zi', artists: [], year: null, publisher: 'Studio Unu', ...overrides });
  const episode = (overrides: Record<string, unknown> = {}) =>
    raw({ uri: EPISODE, kind: 'podcast_episode', name: 'Episodul 12', artists: [], year: null, duration: 1800, date: '2026-09-12', played: false, resume: null, ...overrides });

  it('names the kinds by their URIs', () => {
    expect(musicUriKind('library://podcast/3')).toBe('podcast');
    expect(musicUriKind(EPISODE)).toBe('podcast_episode');
    expect(musicUriKind('spotify--Ab12://podcast/x')).toBe('podcast');
    expect(musicUriKind('library://podcast_episode/1')).toBeNull();
    expect(musicUriKind('library://audiobook/1')).toBeNull();
    expect(musicUriKind('podcastfeed--a1://podcast_episode/../x')).toBeNull();
    expect(canPlayMusicFrom('library://album/1')).toBe(true);
    expect(canPlayMusicFrom('spotify--Ab12://playlist/p')).toBe(true);
    expect(canPlayMusicFrom('library://artist/1')).toBe(false);
    expect(canPlayMusicFrom('library://podcast/3')).toBe(false);
  });

  it('reads a podcast with its publisher', () => {
    const item = parseMusicItem(podcast());
    expect(item).toMatchObject({ kind: 'podcast', publisher: 'Studio Unu', date: null, played: false, resume: null });
    expect(musicSubtitle(item as MusicItem)).toBe('Studio Unu');
    expect(musicItemOpens('podcast')).toBe(true);
    expect(musicItemPlays('podcast')).toBe(false);
    expect(musicItemPlays('podcast_episode')).toBe(true);
    expect(canFavoriteMusicItem({ uri: 'library://podcast/3' })).toBe(true);
    expect(canFavoriteMusicItem({ uri: EPISODE })).toBe(false);
    // Only a podcast has a publisher.
    expect(parseMusicItem(raw({ publisher: 'X' }))?.publisher).toBeNull();
  });

  it('reads an episode: day, played and where it stopped', () => {
    expect(parseMusicItem(episode({ resume: 600 }))).toMatchObject({ kind: 'podcast_episode', duration: 1800, date: '2026-09-12', played: false, resume: 600, publisher: null });
    // Played to the end: no resume point.
    expect(parseMusicItem(episode({ played: true, resume: 600 }))).toMatchObject({ played: true, resume: null });
    expect(parseMusicItem(episode({ date: '2026-13-01' }))?.date).toBeNull();
    expect(parseMusicItem(episode({ date: '12/09/2026' }))?.date).toBeNull();
    expect(parseMusicItem(episode({ played: 'yes', resume: -5 }))).toMatchObject({ played: false, resume: null });
    // Fields of an episode mean nothing on a track.
    expect(parseMusicItem(raw({ uri: 'library://track/4', kind: 'track', date: '2026-09-12', played: true, resume: 60 }))).toMatchObject({ date: null, played: false, resume: null });
  });

  it('reads a podcast with a page of its episodes', () => {
    const answer = parseMusicItemAnswer({
      item: podcast(),
      tracks: null,
      albums: null,
      episodes: { items: [episode(), episode(), raw({ uri: 'library://track/4', kind: 'track' }), episode({ uri: 'spotify--Ab12://podcast_episode/b' })], page: 0, limit: 50, has_more: true, total: 2392 },
    });
    expect(answer?.episodes).toMatchObject({ total: 2392, hasMore: true, page: 0 });
    expect(answer?.episodes?.items.map((item) => item.uri)).toEqual([EPISODE, 'spotify--Ab12://podcast_episode/b']);
    expect(answer?.tracks).toBeNull();
    // Only a podcast has episodes; an older integration sends none.
    expect(parseMusicItemAnswer({ item: raw(), tracks: null, albums: null, episodes: { items: [episode()], page: 0, limit: 50, has_more: false, total: 1 } })?.episodes).toBeNull();
    expect(parseMusicItemAnswer({ item: podcast(), tracks: null, albums: null })?.episodes).toBeNull();
  });

  it('finds podcasts, each search group holding its own kind', () => {
    const answer = parseMusicSearch({ query: 'zi', artists: [], albums: [podcast()], playlists: [], tracks: [], radios: [], podcasts: [podcast(), raw()] });
    expect(answer?.albums).toEqual([]);
    expect(answer?.podcasts.map((item) => item.uri)).toEqual(['library://podcast/3']);
    expect(parseMusicSearch({ query: 'zi' })?.podcasts).toEqual([]);
  });

  it('says where an episode stands', () => {
    const item = (overrides: Partial<MusicItem>) => ({ duration: 1800, played: false, resume: null, ...overrides });
    expect(episodeProgress(item({}))).toEqual({ state: 'new', minutesLeft: null, fraction: null });
    expect(episodeProgress(item({ resume: 600 }))).toEqual({ state: 'started', minutesLeft: 20, fraction: 600 / 1800 });
    expect(episodeProgress(item({ resume: 1790 }))).toMatchObject({ minutesLeft: 1 });
    expect(episodeProgress(item({ resume: 600, duration: null }))).toEqual({ state: 'started', minutesLeft: null, fraction: null });
    expect(episodeProgress(item({ played: true }))).toEqual({ state: 'played', minutesLeft: null, fraction: null });
    // A mark changed on the page wins, and forgets where it stopped.
    expect(episodeProgress(item({ resume: 600 }), false)).toEqual({ state: 'new', minutesLeft: null, fraction: null });
    expect(episodeProgress(item({}), true).state).toBe('played');
  });

  it('dates an episode by its calendar day', () => {
    // What the app's formatDate is asked for: the day itself (in UTC, so no
    // time zone moves it) and the year only when it is not this one.
    const formatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      `${new Date(value).toISOString().slice(0, 10)} ${JSON.stringify(options)}`;
    const now = new Date(Date.UTC(2026, 9, 1, 12));
    expect(formatEpisodeDate('2026-09-12', formatDate, now)).toBe('2026-09-12 {"day":"numeric","month":"short","timeZone":"UTC"}');
    expect(formatEpisodeDate('2025-12-31', formatDate, now)).toBe('2025-12-31 {"day":"numeric","month":"short","year":"numeric","timeZone":"UTC"}');
    expect(formatEpisodeDate(null, formatDate, now)).toBeNull();
    expect(formatEpisodeDate('soon', formatDate, now)).toBeNull();
  });
});
