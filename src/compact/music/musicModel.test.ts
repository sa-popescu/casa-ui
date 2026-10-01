import { afterEach, describe, expect, it } from 'vitest';
import { at } from '../../test/must';
import {
  appendMusicPage,
  canFavoriteMusicItem,
  classifyMusicError,
  formatMusicDuration,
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
    });
  });

  it('drops what it cannot trust', () => {
    expect(parseMusicItem(raw({ kind: 'podcast' }))).toBeNull();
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
    expect(parseMusicBrowse({ kind: 'podcasts', page: 0, limit: 40, items: [] })).toBeNull();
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
