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
  ['browse podcasts', { type: 'casaui/music/browse', kind: 'podcasts', page: 0 }, false],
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
  ['a library podcast', { type: 'casaui/music/item', uri: 'library://podcast/1' }, false],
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
  ['a provider favourite', { type: 'casaui/music/favorite', uri: 'spotify--Ab12://track/x', favorite: true }, false],
  ['a favourite as a number', { type: 'casaui/music/favorite', uri: 'library://track/1', favorite: 1 }, false],
  ['an unknown music command', { type: 'casaui/music/delete', uri: 'library://track/1' }, false],
];

describe('panel bridge music library', () => {
  it('allows the seven commands on both sides', () => {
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
