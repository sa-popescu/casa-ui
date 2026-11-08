/**
 * The Casa UI integration's device commands (custom_components/casaui/
 * devices.py) and the exact message shapes the panel bridge lets through. A
 * device is a browser that opted in to be played on and controlled. The
 * parent checks the same shapes (docs/home-assistant-panel-bridge.md) and the
 * integration checks them again. Any signed-in user may send them; forgetting
 * a device is for administrators, which the integration enforces.
 */

export const DEVICE_REGISTER_TYPE = 'casaui/device/register';
export const DEVICE_POLL_TYPE = 'casaui/device/poll';
export const DEVICE_STATE_TYPE = 'casaui/device/state';
export const DEVICE_LIST_TYPE = 'casaui/device/list';
export const DEVICE_COMMAND_TYPE = 'casaui/device/command';
export const DEVICE_FORGET_TYPE = 'casaui/device/forget';
export const DEVICE_LINK_MUSIC_TYPE = 'casaui/device/link_music';
export const DEVICE_CAMERA_STREAMS_TYPE = 'casaui/device/camera_streams';
export const DEVICE_CAMERA_SET_TYPE = 'casaui/device/camera_set';
export const DEVICE_CAMERA_OFFER_TYPE = 'casaui/device/camera_offer';
// The device says someone tapped "Seen" on a message, that it came back by
// reloading itself, and anyone may read a device's connection log.
export const DEVICE_SEEN_TYPE = 'casaui/device/seen';
export const DEVICE_NOTE_TYPE = 'casaui/device/note';
export const DEVICE_LOG_TYPE = 'casaui/device/log';

export const DEVICE_MESSAGE_TYPES = [
  DEVICE_REGISTER_TYPE,
  DEVICE_POLL_TYPE,
  DEVICE_STATE_TYPE,
  DEVICE_LIST_TYPE,
  DEVICE_COMMAND_TYPE,
  DEVICE_FORGET_TYPE,
  DEVICE_LINK_MUSIC_TYPE,
  DEVICE_CAMERA_STREAMS_TYPE,
  DEVICE_CAMERA_SET_TYPE,
  DEVICE_CAMERA_OFFER_TYPE,
  DEVICE_SEEN_TYPE,
  DEVICE_NOTE_TYPE,
  DEVICE_LOG_TYPE,
] as const;

export const DEVICE_REMOTE_COMMANDS = [
  'reload', 'navigate', 'message', 'sleep', 'wake', 'black', 'dim', 'lock', 'unlock', 'rename', 'camera_on', 'camera_off',
  'recovery',
] as const;
export type DeviceRemoteCommand = (typeof DEVICE_REMOTE_COMMANDS)[number];
export const DEVICE_PLAYBACK_STATES = ['idle', 'playing', 'paused'] as const;
export type DevicePlayback = (typeof DEVICE_PLAYBACK_STATES)[number];
// What the device shows: the app, its screensaver, a black page, or another
// tab or app.
export const DEVICE_SCREEN_STATES = ['on', 'screensaver', 'black', 'hidden'] as const;
export type DeviceScreen = (typeof DEVICE_SCREEN_STATES)[number];
// How Casa UI runs there: in a browser tab, or installed as an app.
export const DEVICE_APP_KINDS = ['browser', 'installed'] as const;
export type DeviceApp = (typeof DEVICE_APP_KINDS)[number];
// The device's own camera: not sending, sending, or refused by its browser.
export const DEVICE_CAMERA_STATES = ['off', 'live', 'blocked'] as const;
export type DeviceCameraState = (typeof DEVICE_CAMERA_STATES)[number];
export const DEVICE_MAX_SDP_LENGTH = 30_000;

export const DEVICE_MAX_NAME_LENGTH = 60;
export const DEVICE_MAX_TEXT_LENGTH = 300;
// The dark layer a device can lay over its page, in percent: a page cannot
// reach the backlight, and it never goes fully dark this way.
export const DEVICE_MAX_DIM = 90;
// How long a device may ignore touches; it always unlocks by itself.
export const DEVICE_MIN_LOCK_SECONDS = 5;
export const DEVICE_MAX_LOCK_SECONDS = 600;
// How long a device may say it was away when it reloaded itself: 30 days.
export const DEVICE_MAX_OFFLINE_SECONDS = 30 * 24 * 60 * 60;

// What a device says about itself with every request.
export type DeviceState = {
  playback: DevicePlayback;
  volume: number;
  muted: boolean;
  position: number | null;
  duration: number | null;
  // Whether the browser lets the page play sound yet (it wants a tap first).
  audio: boolean;
  visible: boolean;
  page: string;
  // 0 to 100; null where the browser cannot read its battery.
  battery: number | null;
  charging: boolean | null;
  screen: DeviceScreen;
  app: DeviceApp;
  version: string;
  camera: DeviceCameraState;
  // The dark layer over the page, 0 (none) to DEVICE_MAX_DIM percent.
  dim: number;
  // Whether it ignores touches for now.
  locked: boolean;
  // Whether it reloads itself once Home Assistant answers again after it lost
  // touch (connectionRecovery.ts).
  recovery: boolean;
};

// The state keys the parent page of release 1.7.1 lets through. They mirror a
// released bridge, so this list never changes: a device whose parent page was
// not reloaded since an update says only these (DeviceAgent). A newer key goes
// in STATE_KEYS below.
export const DEVICE_BASE_STATE_KEYS = [
  'playback', 'volume', 'muted', 'position', 'duration', 'audio', 'visible', 'page',
  'battery', 'charging', 'screen', 'app', 'version', 'camera',
] as const;

const STATE_KEYS: readonly string[] = [...DEVICE_BASE_STATE_KEYS, 'dim', 'locked', 'recovery'];

// Mirrors DEVICE_ID, DEVICE_ROUTE and the control characters in the bridge doc.
const DEVICE_ID = /^[a-f0-9]{32}$/;
const DEVICE_ROUTE = /^\/(?!\/)[A-Za-z0-9/_?=&.-]{0,200}$/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
// A go2rtc stream a device publishes its camera into.
const CAMERA_STREAM = /^[a-z0-9_]{1,40}$/;
// The id the integration gives each message it hands to a device.
const MESSAGE_ID = /^[a-f0-9]{16}$/;

export function isMessageId(value: unknown): value is string {
  return typeof value === 'string' && MESSAGE_ID.test(value);
}

export function isCameraStream(value: unknown): value is string {
  return typeof value === 'string' && CAMERA_STREAM.test(value);
}

function isSessionDescription(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('v=0') && value.length <= DEVICE_MAX_SDP_LENGTH;
}

export function isDeviceId(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ID.test(value);
}

export function isDeviceRoute(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ROUTE.test(value) && !value.includes('..');
}

function isLine(value: unknown, maximum: number): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return text.length > 0 && text.length <= maximum && !CONTROL_CHARACTERS.test(text);
}

export function isDeviceName(value: unknown): value is string {
  return isLine(value, DEVICE_MAX_NAME_LENGTH);
}

function isWhole(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function hasOnlyKeys(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  const keys = Object.keys(message);
  return required.every((key) => key in message) && keys.every((key) => required.includes(key) || optional.includes(key));
}

// A flat record of the known keys with plain values; the integration cleans it.
function isDeviceStateShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([key, entry]) =>
      STATE_KEYS.includes(key) &&
      (entry === null || typeof entry === 'boolean' || typeof entry === 'number' || (typeof entry === 'string' && entry.length <= 200)),
  );
}

export function isDeviceMessageType(type: unknown): boolean {
  return typeof type === 'string' && (DEVICE_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of one device command, nothing more. */
export function isValidDeviceMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case DEVICE_REGISTER_TYPE:
      return hasOnlyKeys(message, ['type', 'device_id', 'name']) && isDeviceId(message.device_id) && isDeviceName(message.name);
    case DEVICE_POLL_TYPE:
    case DEVICE_STATE_TYPE:
      return hasOnlyKeys(message, ['type', 'device_id', 'state']) && isDeviceId(message.device_id) && isDeviceStateShape(message.state);
    case DEVICE_LIST_TYPE:
    case DEVICE_CAMERA_STREAMS_TYPE:
      return hasOnlyKeys(message, ['type']);
    case DEVICE_CAMERA_SET_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'device_id', 'stream']) &&
        isDeviceId(message.device_id) &&
        (message.stream === null || isCameraStream(message.stream))
      );
    case DEVICE_CAMERA_OFFER_TYPE:
      return hasOnlyKeys(message, ['type', 'device_id', 'sdp']) && isDeviceId(message.device_id) && isSessionDescription(message.sdp);
    case DEVICE_COMMAND_TYPE: {
      if (!isDeviceId(message.device_id)) return false;
      if (['reload', 'sleep', 'wake', 'black', 'unlock', 'camera_on', 'camera_off'].includes(message.command as string)) {
        return hasOnlyKeys(message, ['type', 'device_id', 'command']);
      }
      if (message.command === 'navigate') {
        return hasOnlyKeys(message, ['type', 'device_id', 'command', 'route']) && isDeviceRoute(message.route);
      }
      if (message.command === 'dim') {
        return hasOnlyKeys(message, ['type', 'device_id', 'command', 'level']) && isWhole(message.level, 0, DEVICE_MAX_DIM);
      }
      if (message.command === 'lock') {
        return (
          hasOnlyKeys(message, ['type', 'device_id', 'command', 'seconds']) &&
          isWhole(message.seconds, DEVICE_MIN_LOCK_SECONDS, DEVICE_MAX_LOCK_SECONDS)
        );
      }
      if (message.command === 'rename') {
        return hasOnlyKeys(message, ['type', 'device_id', 'command', 'name']) && isDeviceName(message.name);
      }
      if (message.command === 'recovery') {
        return hasOnlyKeys(message, ['type', 'device_id', 'command', 'enabled']) && typeof message.enabled === 'boolean';
      }
      if (message.command === 'message') {
        // `keep` and `chime` are only ever true: left out, the message goes away
        // by itself, and silently.
        return (
          hasOnlyKeys(message, ['type', 'device_id', 'command', 'text'], ['keep', 'chime']) &&
          isLine(message.text, DEVICE_MAX_TEXT_LENGTH) &&
          (!('keep' in message) || message.keep === true) &&
          (!('chime' in message) || message.chime === true)
        );
      }
      return false;
    }
    case DEVICE_SEEN_TYPE:
      return hasOnlyKeys(message, ['type', 'device_id', 'message_id']) && isDeviceId(message.device_id) && isMessageId(message.message_id);
    case DEVICE_NOTE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'device_id', 'event', 'offline_seconds']) &&
        isDeviceId(message.device_id) &&
        message.event === 'recovered' &&
        isWhole(message.offline_seconds, 0, DEVICE_MAX_OFFLINE_SECONDS)
      );
    case DEVICE_LOG_TYPE:
    case DEVICE_FORGET_TYPE:
    case DEVICE_LINK_MUSIC_TYPE:
      return hasOnlyKeys(message, ['type', 'device_id']) && isDeviceId(message.device_id);
    default:
      return false;
  }
}

// ── Answers ────────────────────────────────────────────────────────────────

export type DeviceInfo = {
  deviceId: string;
  name: string;
  // Its media player in Home Assistant, once it exists.
  entityId: string | null;
  // The Music Assistant player that plays on it, once linked.
  musicPlayer: string | null;
  online: boolean;
  playback: DevicePlayback | null;
  title: string | null;
  // What it last said about itself; null while it is offline or does not know.
  battery: number | null;
  charging: boolean | null;
  screen: DeviceScreen | null;
  app: DeviceApp | null;
  version: string | null;
  volume: number | null;
  muted: boolean;
  // The dark layer over its page, in percent, and whether it ignores touches.
  dim: number;
  locked: boolean;
  // The page it shows ("/rooms"), or the view over it ("/bebe").
  page: string | null;
  // The go2rtc stream its camera is published into, once one is chosen.
  cameraStream: string | null;
  camera: DeviceCameraState | null;
  // When it last reported, in milliseconds; null since Home Assistant started.
  seenAt: number | null;
  // Whether it reloads itself after losing Home Assistant; null while it is
  // offline or does not say (an older page, or one under an older parent).
  recovery: boolean | null;
  // The last message sent to it since Home Assistant started, and when
  // someone tapped "Seen" on it.
  lastMessage: DeviceMessageReceipt | null;
};

export type DeviceMessageReceipt = {
  id: string;
  text: string;
  from: string | null;
  // In milliseconds.
  sentAt: number;
  seenAt: number | null;
};

const ENTITY_ID = /^media_player\.[a-z0-9_]{1,200}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function within(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === 'number' && value >= minimum && value <= maximum ? value : null;
}

// Seconds since 1970 from the integration, as milliseconds; null when absent.
const fromSeconds = (value: unknown) => (typeof value === 'number' && value > 0 ? value * 1000 : null);

function parseReceipt(value: unknown): DeviceMessageReceipt | null {
  if (!isRecord(value) || !isMessageId(value.id) || typeof value.text !== 'string' || !value.text.trim()) return null;
  const sentAt = fromSeconds(value.sent_at);
  if (sentAt === null) return null;
  return {
    id: value.id,
    text: value.text.trim().slice(0, DEVICE_MAX_TEXT_LENGTH),
    from: typeof value.from === 'string' && value.from.trim() ? value.from.trim().slice(0, DEVICE_MAX_NAME_LENGTH) : null,
    sentAt,
    seenAt: fromSeconds(value.seen_at),
  };
}

export function parseDeviceInfo(value: unknown): DeviceInfo | null {
  if (!isRecord(value) || !isDeviceId(value.device_id) || typeof value.name !== 'string' || !value.name.trim()) return null;
  const entity = (candidate: unknown) => (typeof candidate === 'string' && ENTITY_ID.test(candidate) ? candidate : null);
  const state = isRecord(value.state) ? value.state : null;
  return {
    deviceId: value.device_id,
    name: value.name.trim().slice(0, DEVICE_MAX_NAME_LENGTH),
    entityId: entity(value.entity_id),
    musicPlayer: entity(value.music_player),
    online: value.online === true,
    playback: DEVICE_PLAYBACK_STATES.find((candidate) => candidate === state?.playback) ?? null,
    title: typeof value.title === 'string' && value.title.trim() ? value.title.trim().slice(0, 200) : null,
    battery: within(state?.battery, 0, 100),
    charging: typeof state?.charging === 'boolean' ? state.charging : null,
    screen: DEVICE_SCREEN_STATES.find((candidate) => candidate === state?.screen) ?? null,
    app: DEVICE_APP_KINDS.find((candidate) => candidate === state?.app) ?? null,
    version: typeof state?.version === 'string' && state.version.trim() ? state.version.trim().slice(0, 40) : null,
    volume: within(state?.volume, 0, 1),
    muted: state?.muted === true,
    dim: within(state?.dim, 0, DEVICE_MAX_DIM) ?? 0,
    locked: state?.locked === true,
    page: isDeviceRoute(state?.page) ? state.page : null,
    cameraStream: isCameraStream(value.camera_stream) ? value.camera_stream : null,
    camera: DEVICE_CAMERA_STATES.find((candidate) => candidate === state?.camera) ?? null,
    seenAt: fromSeconds(value.seen_at),
    recovery: typeof state?.recovery === 'boolean' ? state.recovery : null,
    lastMessage: parseReceipt(value.last_message),
  };
}

/** The id the integration gave a message it just queued, from its answer. */
export function parseSentMessageId(payload: unknown): string | null {
  return isRecord(payload) && isMessageId(payload.message_id) ? payload.message_id : null;
}

// ── The connection log ─────────────────────────────────────────────────────

// Why a device went quiet: Home Assistant stopped, the network went (several
// screens at once), its page was hidden or its screen off, it was reloaded
// from afar, or nothing Home Assistant can tell.
export const CONNECTION_OFFLINE_CAUSES = ['restart', 'network', 'hidden', 'reload', 'unknown'] as const;
export type ConnectionOfflineCause = (typeof CONNECTION_OFFLINE_CAUSES)[number];

export type ConnectionEvent =
  | { kind: 'offline'; at: number; cause: ConnectionOfflineCause | null }
  // `recoveredAfter`: it came back by reloading itself after this many seconds.
  | { kind: 'online'; at: number; recoveredAfter: number | null };

/** A device's connection log (casaui/device/log), oldest first, the times in milliseconds. */
export function parseConnectionLog(payload: unknown): ConnectionEvent[] | null {
  if (!isRecord(payload) || !Array.isArray(payload.events)) return null;
  return payload.events.flatMap((entry): ConnectionEvent[] => {
    if (!isRecord(entry)) return [];
    const at = fromSeconds(entry.at);
    if (at === null) return [];
    if (entry.kind === 'offline') {
      const cause = CONNECTION_OFFLINE_CAUSES.find((candidate) => candidate === entry.cause) ?? null;
      return [{ kind: 'offline', at, cause }];
    }
    if (entry.kind === 'online') {
      const recovered = entry.cause === 'recovered' && isWhole(entry.seconds, 0, DEVICE_MAX_OFFLINE_SECONDS);
      return [{ kind: 'online', at, recoveredAfter: recovered ? (entry.seconds as number) : null }];
    }
    return [];
  });
}

/** The go2rtc streams a device can publish into. */
export function parseCameraStreams(payload: unknown): string[] {
  return isRecord(payload) && Array.isArray(payload.streams) ? payload.streams.filter(isCameraStream) : [];
}

/** go2rtc's answer to a device's offer, or null. */
export function parseCameraAnswer(payload: unknown): string | null {
  return isRecord(payload) && isSessionDescription(payload.sdp) ? payload.sdp : null;
}

export function parseDeviceList(payload: unknown): DeviceInfo[] | null {
  if (!isRecord(payload) || !Array.isArray(payload.devices)) return null;
  return payload.devices.flatMap((entry) => {
    const device = parseDeviceInfo(entry);
    return device ? [device] : [];
  });
}

// A command the page takes: from its media player (play, pause, resume, stop,
// volume, mute) or from another user (reload, navigate, message, sleep, wake,
// black, dim, lock, unlock, rename, camera_on, camera_off, recovery).
export type DeviceCommand =
  | { command: 'play'; url: string; title: string | null; artist: string | null }
  | { command: 'pause' | 'resume' | 'stop' | 'reload' | 'sleep' | 'wake' | 'black' | 'unlock' | 'camera_on' | 'camera_off' }
  | { command: 'volume'; level: number }
  | { command: 'mute'; muted: boolean }
  | { command: 'navigate'; route: string }
  // `id`: what the device says back when someone taps "Seen"; null from an
  // integration older than 1.8.0, which gives none.
  | { command: 'message'; text: string; from: string | null; keep: boolean; chime: boolean; id: string | null }
  | { command: 'recovery'; enabled: boolean }
  | { command: 'dim'; level: number }
  | { command: 'lock'; seconds: number }
  | { command: 'rename'; name: string };

// What plays comes from this origin only: Home Assistant's own signed paths
// and the integration's relay.
const PLAYABLE_PATH = /^\/(?!\/)[^\s\\]{1,2000}$/;

export function parseDeviceCommands(payload: unknown): DeviceCommand[] {
  if (!isRecord(payload) || !Array.isArray(payload.commands)) return [];
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 300) : null);
  return payload.commands.flatMap((entry): DeviceCommand[] => {
    if (!isRecord(entry)) return [];
    switch (entry.command) {
      case 'play':
        return typeof entry.url === 'string' && PLAYABLE_PATH.test(entry.url)
          ? [{ command: 'play', url: entry.url, title: text(entry.title), artist: text(entry.artist) }]
          : [];
      case 'pause':
      case 'resume':
      case 'stop':
      case 'reload':
      case 'sleep':
      case 'wake':
      case 'black':
      case 'unlock':
      case 'camera_on':
      case 'camera_off':
        return [{ command: entry.command }];
      case 'dim':
        return isWhole(entry.level, 0, DEVICE_MAX_DIM) ? [{ command: 'dim', level: entry.level }] : [];
      case 'lock':
        return isWhole(entry.seconds, DEVICE_MIN_LOCK_SECONDS, DEVICE_MAX_LOCK_SECONDS)
          ? [{ command: 'lock', seconds: entry.seconds }]
          : [];
      case 'rename':
        return isDeviceName(entry.name) ? [{ command: 'rename', name: entry.name.trim() }] : [];
      case 'volume':
        return typeof entry.level === 'number' && entry.level >= 0 && entry.level <= 1 ? [{ command: 'volume', level: entry.level }] : [];
      case 'mute':
        return typeof entry.muted === 'boolean' ? [{ command: 'mute', muted: entry.muted }] : [];
      case 'navigate':
        return isDeviceRoute(entry.route) ? [{ command: 'navigate', route: entry.route }] : [];
      case 'recovery':
        return typeof entry.enabled === 'boolean' ? [{ command: 'recovery', enabled: entry.enabled }] : [];
      case 'message': {
        const message = text(entry.text);
        return message
          ? [
              {
                command: 'message',
                text: message,
                from: text(entry.from),
                keep: entry.keep === true,
                chime: entry.chime === true,
                id: isMessageId(entry.id) ? entry.id : null,
              },
            ]
          : [];
      }
      default:
        return [];
    }
  });
}
