import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';
import { MUSIC_MESSAGE_TYPES } from './musicProtocol';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeHouseModes.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage, ALLOWED_WS_TYPES };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    ALLOWED_WS_TYPES: Set<string>;
  };
  return factory();
}

const bridge = loadBridge();
const TV = 'media_player.living_room_tv';
const uris = (count: number) => Array.from({ length: count }, (_, index) => `library://track/${index + 1}`);

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['browse albums', { type: 'casaui/music/browse', kind: 'albums', page: 0 }, true],
  ['browse favourite radios, 50 a page', { type: 'casaui/music/browse', kind: 'radios', page: 3, limit: 50, favorite: true }, true],
  ['browse podcasts', { type: 'casaui/music/browse', kind: 'podcasts', page: 0, limit: 50 }, true],
  ['browse what was played last', { type: 'casaui/music/browse', kind: 'recent', page: 0, limit: 25 }, true],
  ['browse audiobooks', { type: 'casaui/music/browse', kind: 'audiobooks', page: 0 }, false],
  ['browse episodes', { type: 'casaui/music/browse', kind: 'podcast_episodes', page: 0 }, false],
  ['browse without a page', { type: 'casaui/music/browse', kind: 'albums' }, false],
  ['browse a negative page', { type: 'casaui/music/browse', kind: 'albums', page: -1 }, false],
  ['browse page 1.5', { type: 'casaui/music/browse', kind: 'albums', page: 1.5 }, false],
  ['browse page 10001', { type: 'casaui/music/browse', kind: 'albums', page: 10_001 }, false],
  ['browse 51 a page', { type: 'casaui/music/browse', kind: 'albums', page: 0, limit: 51 }, false],
  ['browse 0 a page', { type: 'casaui/music/browse', kind: 'albums', page: 0, limit: 0 }, false],
  ['browse with favourite as text', { type: 'casaui/music/browse', kind: 'albums', page: 0, favorite: 'true' }, false],
  ['browse with an offset', { type: 'casaui/music/browse', kind: 'albums', page: 0, offset: 40 }, false],
  ['browse ordered by the client', { type: 'casaui/music/browse', kind: 'albums', page: 0, order_by: 'timestamp_added' }, false],
  ['search', { type: 'casaui/music/search', query: 'queen' }, true],
  ['search 25 a kind', { type: 'casaui/music/search', query: ' queen ', limit: 25 }, true],
  ['search 26 a kind', { type: 'casaui/music/search', query: 'queen', limit: 26 }, false],
  ['search nothing', { type: 'casaui/music/search', query: '   ' }, false],
  ['search 101 characters', { type: 'casaui/music/search', query: 'x'.repeat(101) }, false],
  ['search across lines', { type: 'casaui/music/search', query: 'a\nb' }, false],
  ['search other providers', { type: 'casaui/music/search', query: 'q', library_only: false }, false],
  ['an album', { type: 'casaui/music/item', uri: 'library://album/12' }, true],
  ['a provider playlist, page 2', { type: 'casaui/music/item', uri: 'spotify--Ab12://playlist/37i9dQZF1', page: 2, limit: 20 }, true],
  ['a builtin radio address', { type: 'casaui/music/item', uri: 'builtin://radio/https://stream.example/live?x=1' }, true],
  ['a local file with spaces', { type: 'casaui/music/item', uri: 'filesystem_local--x1://track/Artist/Album/01 Song.flac' }, true],
  ['a path out of the music folder', { type: 'casaui/music/item', uri: 'filesystem_local--x1://track/../../etc/passwd' }, false],
  ['a library item named by text', { type: 'casaui/music/item', uri: 'library://album/abc' }, false],
  ['a library podcast, page 2 of 50 episodes', { type: 'casaui/music/item', uri: 'library://podcast/1', page: 2, limit: 50 }, true],
  ['a provider podcast feed', { type: 'casaui/music/item', uri: 'itunes_podcasts--x9://podcast/https://feeds.example.com/show.rss' }, true],
  ['51 episodes a page', { type: 'casaui/music/item', uri: 'library://podcast/1', limit: 51 }, false],
  ['an episode as a page', { type: 'casaui/music/item', uri: 'spotify--Ab12://podcast_episode/512ojhOuo1ktJprKbVcKyQ' }, false],
  ['a library episode', { type: 'casaui/music/item', uri: 'library://podcast_episode/1' }, false],
  ['a library audiobook', { type: 'casaui/music/item', uri: 'library://audiobook/1' }, false],
  ['a provider audiobook', { type: 'casaui/music/item', uri: 'spotify--Ab12://audiobook/x' }, false],
  ['episodes in plural', { type: 'casaui/music/item', uri: 'spotify--Ab12://podcast_episodes/x' }, false],
  ['a web address', { type: 'casaui/music/item', uri: 'https://example.com/album/1' }, false],
  ['an item page past the list', { type: 'casaui/music/item', uri: 'library://album/12', page: 1001 }, false],
  ['an overlong uri', { type: 'casaui/music/item', uri: `spotify://track/${'x'.repeat(590)}` }, false],
  ['play an album now', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play' }, true],
  ['play 50 tracks next', { type: 'casaui/music/play', uris: uris(50), player: TV, mode: 'next' }, true],
  ['add a provider track', { type: 'casaui/music/play', uris: ['spotify--Ab12://track/x'], player: TV, mode: 'add' }, true],
  ['play 51 tracks', { type: 'casaui/music/play', uris: uris(51), player: TV, mode: 'play' }, false],
  ['play nothing', { type: 'casaui/music/play', uris: [], player: TV, mode: 'play' }, false],
  ['play a track twice', { type: 'casaui/music/play', uris: ['library://track/1', 'library://track/1'], player: TV, mode: 'play' }, false],
  ['play one uri as text', { type: 'casaui/music/play', uris: 'library://track/1', player: TV, mode: 'play' }, false],
  ['play on a light', { type: 'casaui/music/play', uris: ['library://track/1'], player: 'light.kitchen', mode: 'play' }, false],
  ['play replacing the queue', { type: 'casaui/music/play', uris: ['library://track/1'], player: TV, mode: 'replace' }, false],
  ['play in radio mode', { type: 'casaui/music/play', uris: ['library://track/1'], player: TV, mode: 'play', radio_mode: true }, false],
  ['play as another user', { type: 'casaui/music/play', uris: ['library://track/1'], player: TV, mode: 'play', username: 'x' }, false],
  ['play an episode', { type: 'casaui/music/play', uris: ['spotify--Ab12://podcast_episode/512ojhOuo1ktJprKbVcKyQ'], player: TV, mode: 'play' }, true],
  ['add two episodes', { type: 'casaui/music/play', uris: ['spotify--Ab12://podcast_episode/a', 'spotify--Ab12://podcast_episode/b'], player: TV, mode: 'add' }, true],
  ['play an album from a track', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: 'library://track/3' }, true],
  ['play a playlist from a provider track', { type: 'casaui/music/play', uris: ['spotify--Ab12://playlist/37i9dQZF1'], player: TV, mode: 'play', start: 'spotify--Ab12://track/x' }, true],
  ['play next from a track', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'next', start: 'library://track/3' }, false],
  ['add from a track', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'add', start: 'library://track/3' }, false],
  ['two albums from a track', { type: 'casaui/music/play', uris: ['library://album/12', 'library://album/13'], player: TV, mode: 'play', start: 'library://track/3' }, false],
  ['an artist from a track', { type: 'casaui/music/play', uris: ['library://artist/2'], player: TV, mode: 'play', start: 'library://track/3' }, false],
  ['a podcast from an episode', { type: 'casaui/music/play', uris: ['library://podcast/1'], player: TV, mode: 'play', start: 'spotify--Ab12://podcast_episode/x' }, false],
  ['an album from an album', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: 'library://album/13' }, false],
  ['an album from an episode', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: 'spotify--Ab12://podcast_episode/x' }, false],
  ['an album from nowhere', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: '' }, false],
  ['an album from a list of tracks', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: ['library://track/3'] }, false],
  ['an album from a track by index', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: 3 }, false],
  ['start_item by its Music Assistant name', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start_item: 'library://track/3' }, false],
  ['from the beginning', { type: 'casaui/music/play', uris: ['spotify--Ab12://podcast_episode/x'], player: TV, mode: 'play', start_from_beginning: true }, false],
  ['the queue', { type: 'casaui/music/queue', player: TV }, true],
  ['the queue, page 2 of 20', { type: 'casaui/music/queue', player: TV, page: 2, limit: 20 }, true],
  ['the queue of a player in capitals', { type: 'casaui/music/queue', player: 'media_player.TV' }, false],
  ['the queue without a player', { type: 'casaui/music/queue' }, false],
  ['skip', { type: 'casaui/music/queue_command', player: TV, command: 'next' }, true],
  ['back', { type: 'casaui/music/queue_command', player: TV, command: 'previous' }, true],
  ['clear', { type: 'casaui/music/queue_command', player: TV, command: 'clear' }, true],
  ['shuffle', { type: 'casaui/music/queue_command', player: TV, command: 'shuffle' }, false],
  ['remove one item', { type: 'casaui/music/queue_command', player: TV, command: 'clear', item: 'x' }, false],
  ['a favourite', { type: 'casaui/music/favorite', uri: 'library://playlist/2', favorite: true }, true],
  ['a provider favourite', { type: 'casaui/music/favorite', uri: 'spotify--Ab12://track/x', favorite: true }, true],
  ['a provider favourite taken off', { type: 'casaui/music/favorite', uri: 'spotify--Ab12://track/x', favorite: false }, false],
  ['go on with similar tracks', { type: 'casaui/music/queue_command', player: TV, command: 'autoplay_on' }, true],
  ['stop at the end of the queue', { type: 'casaui/music/queue_command', player: TV, command: 'autoplay_off' }, true],
  ['a favourite as a number', { type: 'casaui/music/favorite', uri: 'library://track/1', favorite: 1 }, false],
  ['a favourite podcast', { type: 'casaui/music/favorite', uri: 'library://podcast/3', favorite: true }, true],
  ['a favourite episode', { type: 'casaui/music/favorite', uri: 'spotify--Ab12://podcast_episode/x', favorite: true }, false],
  ['an episode played', { type: 'casaui/music/played', uri: 'spotify--Ab12://podcast_episode/512ojhOuo1ktJprKbVcKyQ', played: true }, true],
  ['an episode not played', { type: 'casaui/music/played', uri: 'podcastfeed--a1://podcast_episode/https://feeds.example.com/x.rss guid-42', played: false }, true],
  ['a whole podcast played', { type: 'casaui/music/played', uri: 'library://podcast/1', played: true }, false],
  ['a track played', { type: 'casaui/music/played', uri: 'library://track/1', played: true }, false],
  ['an episode out of the folder played', { type: 'casaui/music/played', uri: 'podcastfeed--a1://podcast_episode/../x', played: true }, false],
  ['played as text', { type: 'casaui/music/played', uri: 'spotify--Ab12://podcast_episode/x', played: 'true' }, false],
  ['played without saying', { type: 'casaui/music/played', uri: 'spotify--Ab12://podcast_episode/x' }, false],
  ['played for another user', { type: 'casaui/music/played', uri: 'spotify--Ab12://podcast_episode/x', played: true, userid: 'x' }, false],
  ['played at a position', { type: 'casaui/music/played', uri: 'spotify--Ab12://podcast_episode/x', played: false, seconds_played: 60 }, false],
  ['search the catalogue', { type: 'casaui/music/search', query: 'queen', limit: 12, catalog: true }, true],
  ['search the catalogue as text', { type: 'casaui/music/search', query: 'queen', catalog: 'true' }, false],
  ['add a provider album', { type: 'casaui/music/library_add', uri: 'spotify--Ab12://album/4aawyAB9vmqN3uQ7FjRGTy' }, true],
  ['add a provider podcast', { type: 'casaui/music/library_add', uri: 'spotify--Ab12://podcast/x' }, true],
  ['add a library item', { type: 'casaui/music/library_add', uri: 'library://album/3' }, false],
  ['add a single episode', { type: 'casaui/music/library_add', uri: 'spotify--Ab12://podcast_episode/x' }, false],
  ['add out of the folder', { type: 'casaui/music/library_add', uri: 'filesystem--a1://track/../x' }, false],
  ['add and overwrite', { type: 'casaui/music/library_add', uri: 'spotify--Ab12://album/x', overwrite_existing: true }, false],
  ['a radio from a track', { type: 'casaui/music/play', uris: ['spotify--Ab12://track/x'], player: TV, mode: 'play', radio: true }, true],
  ['similar tracks in place of what was to come', { type: 'casaui/music/play', uris: ['library://track/3'], player: TV, mode: 'replace_next', radio: true }, true],
  ['radio turned off', { type: 'casaui/music/play', uris: ['library://track/3'], player: TV, mode: 'play', radio: false }, false],
  ['a radio from a start track', { type: 'casaui/music/play', uris: ['library://album/12'], player: TV, mode: 'play', start: 'library://track/3', radio: true }, false],
  ['an unknown music command', { type: 'casaui/music/delete', uri: 'library://track/1' }, false],
];

describe('panel bridge music library', () => {
  it('allows the nine commands on both sides', () => {
    expect(MUSIC_MESSAGE_TYPES).toHaveLength(9);
    for (const type of MUSIC_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
    }
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/music/delete')).toBe(false);
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });

  it('leaves the library to every signed-in user', () => {
    for (const type of MUSIC_MESSAGE_TYPES) {
      expect(isDashboardAdministrativeApiMessage({ type })).toBe(false);
    }
  });
});
