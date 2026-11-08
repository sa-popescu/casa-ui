import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultDeviceName } from '../compact/devices/deviceIdentity';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';
import {
  DEVICE_BASE_STATE_KEYS,
  DEVICE_MESSAGE_TYPES,
  parseCameraAnswer,
  parseCameraStreams,
  parseDeviceCommands,
  parseDeviceInfo,
  parseDeviceList,
} from './deviceProtocol';

// Evaluates the bridge that actually ships, like panelBridgeMusic.test.ts.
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
const ID = '0123456789abcdef0123456789abcdef';
const STATE = {
  playback: 'playing', volume: 0.6, muted: false, position: 12.5, duration: null, audio: true, visible: true, page: '/media',
  battery: 81, charging: false, screen: 'black', app: 'installed', version: '1.6.0', camera: 'live', dim: 40, locked: true,
  recovery: true,
};
// What a device says under a parent page that was not reloaded since an update.
const BASE_STATE = Object.fromEntries(DEVICE_BASE_STATE_KEYS.map((key) => [key, STATE[key]]));
const SDP = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', ''].join(String.fromCharCode(13, 10));

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['register', { type: 'casaui/device/register', device_id: ID, name: 'Edge Windows' }, true],
  ['register a long name', { type: 'casaui/device/register', device_id: ID, name: 'x'.repeat(61) }, false],
  ['register without a name', { type: 'casaui/device/register', device_id: ID, name: '  ' }, false],
  ['register a name across lines', { type: 'casaui/device/register', device_id: ID, name: 'a\nb' }, false],
  ['register a short id', { type: 'casaui/device/register', device_id: 'abc', name: 'Tablet' }, false],
  ['register an id in capitals', { type: 'casaui/device/register', device_id: ID.toUpperCase(), name: 'Tablet' }, false],
  ['register with an entity', { type: 'casaui/device/register', device_id: ID, name: 'Tablet', entity_id: 'media_player.x' }, false],
  ['poll', { type: 'casaui/device/poll', device_id: ID, state: STATE }, true],
  ['poll with the base state', { type: 'casaui/device/poll', device_id: ID, state: BASE_STATE }, true],
  ['poll with an empty state', { type: 'casaui/device/poll', device_id: ID, state: {} }, true],
  ['poll without a state', { type: 'casaui/device/poll', device_id: ID }, false],
  ['poll with an unknown field', { type: 'casaui/device/poll', device_id: ID, state: { ...STATE, url: 'x' } }, false],
  ['poll with a nested state', { type: 'casaui/device/poll', device_id: ID, state: { page: { a: 1 } } }, false],
  ['poll with a long page', { type: 'casaui/device/poll', device_id: ID, state: { page: 'x'.repeat(201) } }, false],
  ['poll with a wait', { type: 'casaui/device/poll', device_id: ID, state: STATE, wait: 60 }, false],
  ['report a state', { type: 'casaui/device/state', device_id: ID, state: STATE }, true],
  ['report the base state', { type: 'casaui/device/state', device_id: ID, state: BASE_STATE }, true],
  ['report a list as state', { type: 'casaui/device/state', device_id: ID, state: [] }, false],
  ['list', { type: 'casaui/device/list' }, true],
  ['list one device', { type: 'casaui/device/list', device_id: ID }, false],
  ['reload', { type: 'casaui/device/command', device_id: ID, command: 'reload' }, true],
  ['reload with a route', { type: 'casaui/device/command', device_id: ID, command: 'reload', route: '/home' }, false],
  ['sleep', { type: 'casaui/device/command', device_id: ID, command: 'sleep' }, true],
  ['wake', { type: 'casaui/device/command', device_id: ID, command: 'wake' }, true],
  ['sleep with a text', { type: 'casaui/device/command', device_id: ID, command: 'sleep', text: 'now' }, false],
  ['a black screen', { type: 'casaui/device/command', device_id: ID, command: 'black' }, true],
  ['a black screen with a level', { type: 'casaui/device/command', device_id: ID, command: 'black', level: 50 }, false],
  ['dim', { type: 'casaui/device/command', device_id: ID, command: 'dim', level: 60 }, true],
  ['dim off', { type: 'casaui/device/command', device_id: ID, command: 'dim', level: 0 }, true],
  ['dim to full darkness', { type: 'casaui/device/command', device_id: ID, command: 'dim', level: 100 }, false],
  ['dim by a fraction', { type: 'casaui/device/command', device_id: ID, command: 'dim', level: 12.5 }, false],
  ['dim without a level', { type: 'casaui/device/command', device_id: ID, command: 'dim' }, false],
  ['lock the touches', { type: 'casaui/device/command', device_id: ID, command: 'lock', seconds: 60 }, true],
  ['lock for an hour', { type: 'casaui/device/command', device_id: ID, command: 'lock', seconds: 3600 }, false],
  ['lock for good', { type: 'casaui/device/command', device_id: ID, command: 'lock' }, false],
  ['unlock', { type: 'casaui/device/command', device_id: ID, command: 'unlock' }, true],
  ['rename', { type: 'casaui/device/command', device_id: ID, command: 'rename', name: 'Tableta din hol' }, true],
  ['rename to nothing', { type: 'casaui/device/command', device_id: ID, command: 'rename', name: ' ' }, false],
  ['rename to a long name', { type: 'casaui/device/command', device_id: ID, command: 'rename', name: 'x'.repeat(61) }, false],
  ['camera on', { type: 'casaui/device/command', device_id: ID, command: 'camera_on' }, true],
  ['camera off', { type: 'casaui/device/command', device_id: ID, command: 'camera_off' }, true],
  ['camera streams', { type: 'casaui/device/camera_streams' }, true],
  ['camera streams of a device', { type: 'casaui/device/camera_streams', device_id: ID }, false],
  ['camera set', { type: 'casaui/device/camera_set', device_id: ID, stream: 'tableta_windows' }, true],
  ['camera cleared', { type: 'casaui/device/camera_set', device_id: ID, stream: null }, true],
  ['camera set to an address', { type: 'casaui/device/camera_set', device_id: ID, stream: 'rtsp://camera/1' }, false],
  ['camera set without a stream', { type: 'casaui/device/camera_set', device_id: ID }, false],
  ['camera offer', { type: 'casaui/device/camera_offer', device_id: ID, sdp: SDP }, true],
  ['camera offer that is no session description', { type: 'casaui/device/camera_offer', device_id: ID, sdp: 'hello' }, false],
  ['camera offer too long', { type: 'casaui/device/camera_offer', device_id: ID, sdp: `v=0${'x'.repeat(30000)}` }, false],
  ['camera offer naming a stream', { type: 'casaui/device/camera_offer', device_id: ID, sdp: SDP, stream: 'bebe' }, false],
  ['a state with a key of its own', { type: 'casaui/device/state', device_id: ID, state: { ...STATE, location: 'x' } }, false],
  ['open a page', { type: 'casaui/device/command', device_id: ID, command: 'navigate', route: '/media?tab=radio' }, true],
  ['open nothing', { type: 'casaui/device/command', device_id: ID, command: 'navigate' }, false],
  ['open another site', { type: 'casaui/device/command', device_id: ID, command: 'navigate', route: 'https://example.com' }, false],
  ['open a protocol-relative address', { type: 'casaui/device/command', device_id: ID, command: 'navigate', route: '//example.com' }, false],
  ['open a parent folder', { type: 'casaui/device/command', device_id: ID, command: 'navigate', route: '/../x' }, false],
  ['a message', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata' }, true],
  ['a message that stays', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata', keep: true }, true],
  ['a message with keep off', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata', keep: false }, false],
  ['a message with a chime', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata', chime: true }, true],
  ['a message that stays, with a chime', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata', keep: true, chime: true }, true],
  ['a message with the chime off', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata', chime: false }, false],
  ['a message with a sound of its own', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'Masa e gata', sound: 'bell' }, false],
  ['recovery off', { type: 'casaui/device/command', device_id: ID, command: 'recovery', enabled: false }, true],
  ['recovery on', { type: 'casaui/device/command', device_id: ID, command: 'recovery', enabled: true }, true],
  ['recovery as a word', { type: 'casaui/device/command', device_id: ID, command: 'recovery', enabled: 'yes' }, false],
  ['recovery without saying which', { type: 'casaui/device/command', device_id: ID, command: 'recovery' }, false],
  ['seen', { type: 'casaui/device/seen', device_id: ID, message_id: '0123456789abcdef' }, true],
  ['seen with an id in capitals', { type: 'casaui/device/seen', device_id: ID, message_id: '0123456789ABCDEF' }, false],
  ['seen with a short id', { type: 'casaui/device/seen', device_id: ID, message_id: '0123' }, false],
  ['seen without an id', { type: 'casaui/device/seen', device_id: ID }, false],
  ['seen with a text', { type: 'casaui/device/seen', device_id: ID, message_id: '0123456789abcdef', text: 'ok' }, false],
  ['a note of recovery', { type: 'casaui/device/note', device_id: ID, event: 'recovered', offline_seconds: 640 }, true],
  ['a note of another event', { type: 'casaui/device/note', device_id: ID, event: 'crashed', offline_seconds: 640 }, false],
  ['a note of 31 days', { type: 'casaui/device/note', device_id: ID, event: 'recovered', offline_seconds: 2_678_400 }, false],
  ['a note of a fraction', { type: 'casaui/device/note', device_id: ID, event: 'recovered', offline_seconds: 1.5 }, false],
  ['the log', { type: 'casaui/device/log', device_id: ID }, true],
  ['the log of every device', { type: 'casaui/device/log' }, false],
  ['the log since a date', { type: 'casaui/device/log', device_id: ID, since: 0 }, false],
  ['an empty message', { type: 'casaui/device/command', device_id: ID, command: 'message', text: ' ' }, false],
  ['a message of 301 characters', { type: 'casaui/device/command', device_id: ID, command: 'message', text: 'x'.repeat(301) }, false],
  ['play from another user', { type: 'casaui/device/command', device_id: ID, command: 'play', url: '/api/x' }, false],
  ['an unknown command', { type: 'casaui/device/command', device_id: ID, command: 'shutdown' }, false],
  ['link to Music Assistant', { type: 'casaui/device/link_music', device_id: ID }, true],
  ['link another entity', { type: 'casaui/device/link_music', device_id: ID, entity_id: 'media_player.tv' }, false],
  ['forget', { type: 'casaui/device/forget', device_id: ID }, true],
  ['forget everything', { type: 'casaui/device/forget' }, false],
  ['an unknown device command', { type: 'casaui/device/exec', device_id: ID }, false],
];

describe('panel bridge devices', () => {
  it('allows the thirteen commands on both sides', () => {
    expect(DEVICE_MESSAGE_TYPES).toHaveLength(13);
    for (const type of DEVICE_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
    }
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/device/exec')).toBe(false);
  });

  // The parent page of release 1.7.1 knows these fourteen and refuses a state
  // with any other. That page is out there, so the list is never added to.
  it('keeps the base state keys as release 1.7.1 has them', () => {
    expect(DEVICE_BASE_STATE_KEYS).toEqual([
      'playback', 'volume', 'muted', 'position', 'duration', 'audio', 'visible', 'page',
      'battery', 'charging', 'screen', 'app', 'version', 'camera',
    ]);
    expect(Object.keys(BASE_STATE)).toEqual([...DEVICE_BASE_STATE_KEYS]);
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});

describe('device answers', () => {
  it('reads a device and drops what is not one', () => {
    const device = {
      device_id: ID,
      name: ' Tableta ',
      entity_id: 'media_player.casa_ui_tableta',
      music_player: null,
      online: true,
      camera_stream: 'tableta_windows',
      seen_at: 1791230000,
      state: {
        playback: 'playing', volume: 0.4, muted: true, battery: 81, charging: true, screen: 'black', app: 'installed', version: '1.6.0',
        camera: 'live', dim: 40, locked: true,
      },
      title: 'Song',
    };
    expect(parseDeviceInfo(device)).toEqual({
      deviceId: ID,
      name: 'Tableta',
      entityId: 'media_player.casa_ui_tableta',
      musicPlayer: null,
      online: true,
      playback: 'playing',
      title: 'Song',
      battery: 81,
      charging: true,
      screen: 'black',
      app: 'installed',
      version: '1.6.0',
      volume: 0.4,
      muted: true,
      dim: 40,
      locked: true,
      page: null,
      cameraStream: 'tableta_windows',
      camera: 'live',
      seenAt: 1791230000000,
      recovery: null,
      lastMessage: null,
    });
    expect(parseDeviceInfo({ ...device, camera_stream: 'rtsp://x' })?.cameraStream).toBeNull();
    expect(parseCameraStreams({ streams: ['tableta_windows', 'RTSP://x', 4] })).toEqual(['tableta_windows']);
    expect(parseCameraAnswer({ sdp: SDP })).toBe(SDP);
    expect(parseCameraAnswer({ sdp: 'no' })).toBeNull();
    // What it does not know, or says wrongly, is unknown rather than guessed.
    expect(parseDeviceInfo({ ...device, state: { battery: 140, screen: 'off', charging: 'yes', dim: 100, locked: 'yes' } })).toMatchObject({
      battery: null,
      screen: null,
      charging: null,
      dim: 0,
      locked: false,
    });
    expect(parseDeviceInfo({ ...device, entity_id: 'light.x' })?.entityId).toBeNull();
    expect(parseDeviceList({ devices: [device, { device_id: 'x' }, null] })).toHaveLength(1);
    expect(parseDeviceList({})).toBeNull();
  });

  it('takes only commands it knows, and plays only from this origin', () => {
    const commands = parseDeviceCommands({
      commands: [
        { command: 'play', url: '/api/casaui/device/stream/abc', title: 'Song', artist: null },
        { command: 'play', url: 'https://example.com/a.mp3' },
        { command: 'play', url: '//example.com/a.mp3' },
        { command: 'volume', level: 0.4 },
        { command: 'volume', level: 4 },
        { command: 'mute', muted: 'yes' },
        { command: 'navigate', route: '/media' },
        { command: 'navigate', route: 'javascript:alert(1)' },
        { command: 'message', text: ' Hello ', from: 'Andrei' },
        { command: 'message', text: 'Stay', from: null, keep: true },
        { command: 'message', text: 'Ring', from: 'Andrei', chime: true, id: '0123456789abcdef' },
        { command: 'message', text: 'Odd id', from: null, id: 'not-an-id' },
        { command: 'recovery', enabled: false },
        { command: 'recovery', enabled: 'no' },
        { command: 'exec', text: 'x' },
        { command: 'black' },
        { command: 'dim', level: 30 },
        { command: 'dim', level: 95 },
        { command: 'lock', seconds: 30 },
        { command: 'lock', seconds: 1 },
        { command: 'unlock' },
        { command: 'rename', name: ' Tableta ' },
        { command: 'rename', name: '' },
        { command: 'sleep' },
        { command: 'wake' },
        { command: 'camera_on' },
        { command: 'camera_off' },
        'stop',
      ],
    });
    expect(commands).toEqual([
      { command: 'play', url: '/api/casaui/device/stream/abc', title: 'Song', artist: null },
      { command: 'volume', level: 0.4 },
      { command: 'navigate', route: '/media' },
      { command: 'message', text: 'Hello', from: 'Andrei', keep: false, chime: false, id: null },
      { command: 'message', text: 'Stay', from: null, keep: true, chime: false, id: null },
      { command: 'message', text: 'Ring', from: 'Andrei', keep: false, chime: true, id: '0123456789abcdef' },
      { command: 'message', text: 'Odd id', from: null, keep: false, chime: false, id: null },
      { command: 'recovery', enabled: false },
      { command: 'black' },
      { command: 'dim', level: 30 },
      { command: 'lock', seconds: 30 },
      { command: 'unlock' },
      { command: 'rename', name: 'Tableta' },
      { command: 'sleep' },
      { command: 'wake' },
      { command: 'camera_on' },
      { command: 'camera_off' },
    ]);
    expect(parseDeviceCommands(null)).toEqual([]);
  });

  it('names a device after its browser and system', () => {
    expect(defaultDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('Edge Windows');
    expect(defaultDeviceName('Mozilla/5.0 (Linux; Android 14; Lenovo TB) AppleWebKit/537.36 Chrome/140.0 Safari/537.36')).toBe('Chrome Android');
    expect(defaultDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari iPhone');
    expect(defaultDeviceName('')).toBe('Browser');
  });
});
