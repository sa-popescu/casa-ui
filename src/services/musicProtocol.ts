/**
 * The Casa UI integration's music library commands (custom_components/casaui/
 * music.py) and the exact message shapes the panel bridge lets through. The
 * parent checks the same shapes (docs/home-assistant-panel-bridge.md) and the
 * integration checks them again. Any signed-in user may send them.
 */

export const MUSIC_BROWSE_TYPE = 'casaui/music/browse';
export const MUSIC_SEARCH_TYPE = 'casaui/music/search';
export const MUSIC_ITEM_TYPE = 'casaui/music/item';
export const MUSIC_PLAY_TYPE = 'casaui/music/play';
export const MUSIC_QUEUE_TYPE = 'casaui/music/queue';
export const MUSIC_QUEUE_COMMAND_TYPE = 'casaui/music/queue_command';
export const MUSIC_FAVORITE_TYPE = 'casaui/music/favorite';

export const MUSIC_MESSAGE_TYPES = [
  MUSIC_BROWSE_TYPE,
  MUSIC_SEARCH_TYPE,
  MUSIC_ITEM_TYPE,
  MUSIC_PLAY_TYPE,
  MUSIC_QUEUE_TYPE,
  MUSIC_QUEUE_COMMAND_TYPE,
  MUSIC_FAVORITE_TYPE,
] as const;

export const MUSIC_BROWSE_KINDS = ['artists', 'albums', 'playlists', 'tracks', 'radios'] as const;
export type MusicBrowseKind = (typeof MUSIC_BROWSE_KINDS)[number];
export const MUSIC_PLAY_MODES = ['play', 'next', 'add'] as const;
export type MusicPlayMode = (typeof MUSIC_PLAY_MODES)[number];
export const MUSIC_QUEUE_COMMANDS = ['next', 'previous', 'clear'] as const;
export type MusicQueueCommand = (typeof MUSIC_QUEUE_COMMANDS)[number];

export const MUSIC_MAX_PAGE_SIZE = 50;
export const MUSIC_MAX_PAGE = 10_000;
export const MUSIC_MAX_ITEM_PAGE = 1_000;
export const MUSIC_MAX_SEARCH_LIMIT = 25;
export const MUSIC_MAX_QUERY_LENGTH = 100;
export const MUSIC_MAX_PLAY_URIS = 50;
const MUSIC_MAX_URI_LENGTH = 600;

// Mirrors LIBRARY_URI, PROVIDER_URI and PLAYER_ENTITY in the bridge doc.
const LIBRARY_URI = /^library:\/\/(?:artist|album|track|playlist|radio)\/\d{1,12}$/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const PROVIDER_URI = /^([a-z0-9_]{1,40}(?:--[A-Za-z0-9]{1,40})?):\/\/(?:artist|album|track|playlist|radio)\/([^\u0000-\u001f\u007f]{1,512})$/;
const PARENT_SEGMENT = /(?:^|\/)\.\.(?:\/|$)/;
const PLAYER_ENTITY = /^media_player\.[a-z0-9_]{1,200}$/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function isMusicUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MUSIC_MAX_URI_LENGTH) return false;
  if (LIBRARY_URI.test(value)) return true;
  const match = PROVIDER_URI.exec(value);
  const provider = match?.[1];
  const path = match?.[2];
  return provider !== undefined && path !== undefined && provider !== 'library' && !PARENT_SEGMENT.test(path);
}

export function isMusicLibraryUri(value: unknown): value is string {
  return typeof value === 'string' && LIBRARY_URI.test(value);
}

export function isMusicPlayerEntity(value: unknown): value is string {
  return typeof value === 'string' && PLAYER_ENTITY.test(value);
}

export function isMusicQuery(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const query = value.trim();
  return query.length > 0 && query.length <= MUSIC_MAX_QUERY_LENGTH && !CONTROL_CHARACTERS.test(query);
}

function hasOnlyKeys(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  const keys = Object.keys(message);
  return required.every((key) => key in message) && keys.every((key) => required.includes(key) || optional.includes(key));
}

function isWhole(value: unknown, minimum: number, maximum: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function optionalWhole(message: Record<string, unknown>, key: string, minimum: number, maximum: number) {
  return message[key] === undefined || isWhole(message[key], minimum, maximum);
}

export function isMusicMessageType(type: unknown): boolean {
  return typeof type === 'string' && (MUSIC_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of one music command, nothing more. */
export function isValidMusicMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case MUSIC_BROWSE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'kind', 'page'], ['limit', 'favorite']) &&
        (MUSIC_BROWSE_KINDS as readonly unknown[]).includes(message.kind) &&
        isWhole(message.page, 0, MUSIC_MAX_PAGE) &&
        optionalWhole(message, 'limit', 1, MUSIC_MAX_PAGE_SIZE) &&
        (message.favorite === undefined || typeof message.favorite === 'boolean')
      );
    case MUSIC_SEARCH_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'query'], ['limit']) &&
        isMusicQuery(message.query) &&
        optionalWhole(message, 'limit', 1, MUSIC_MAX_SEARCH_LIMIT)
      );
    case MUSIC_ITEM_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'uri'], ['page', 'limit']) &&
        isMusicUri(message.uri) &&
        optionalWhole(message, 'page', 0, MUSIC_MAX_ITEM_PAGE) &&
        optionalWhole(message, 'limit', 1, MUSIC_MAX_PAGE_SIZE)
      );
    case MUSIC_PLAY_TYPE: {
      const uris = message.uris;
      return (
        hasOnlyKeys(message, ['type', 'uris', 'player', 'mode']) &&
        Array.isArray(uris) &&
        uris.length >= 1 &&
        uris.length <= MUSIC_MAX_PLAY_URIS &&
        uris.every(isMusicUri) &&
        new Set(uris).size === uris.length &&
        isMusicPlayerEntity(message.player) &&
        (MUSIC_PLAY_MODES as readonly unknown[]).includes(message.mode)
      );
    }
    case MUSIC_QUEUE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'player'], ['page', 'limit']) &&
        isMusicPlayerEntity(message.player) &&
        optionalWhole(message, 'page', 0, MUSIC_MAX_PAGE) &&
        optionalWhole(message, 'limit', 1, MUSIC_MAX_PAGE_SIZE)
      );
    case MUSIC_QUEUE_COMMAND_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'player', 'command']) &&
        isMusicPlayerEntity(message.player) &&
        (MUSIC_QUEUE_COMMANDS as readonly unknown[]).includes(message.command)
      );
    case MUSIC_FAVORITE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'uri', 'favorite']) &&
        isMusicLibraryUri(message.uri) &&
        typeof message.favorite === 'boolean'
      );
    default:
      return false;
  }
}
