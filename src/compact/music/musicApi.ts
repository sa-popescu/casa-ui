import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import {
  MUSIC_BROWSE_TYPE,
  MUSIC_FAVORITE_TYPE,
  MUSIC_ITEM_TYPE,
  MUSIC_LIBRARY_ADD_TYPE,
  MUSIC_PLAY_TYPE,
  MUSIC_PLAYED_TYPE,
  MUSIC_QUEUE_COMMAND_TYPE,
  MUSIC_QUEUE_TYPE,
  MUSIC_SEARCH_TYPE,
  type MusicBrowseKind,
  type MusicPlayMode,
  type MusicQueueCommand,
} from '../../services/musicProtocol';
import {
  parseMusicBrowse,
  parseMusicItem,
  parseMusicItemAnswer,
  parseMusicQueue,
  parseMusicSearch,
  type MusicBrowseAnswer,
  type MusicItem,
  type MusicItemAnswer,
  type MusicQueueAnswer,
  type MusicSearchAnswer,
} from './musicModel';

// Pages of the library: 40 fill a desktop grid a few rows deep.
export const MUSIC_PAGE_SIZE = 40;
export const MUSIC_TRACK_PAGE_SIZE = 50;
export const MUSIC_QUEUE_PAGE_SIZE = 25;
export const MUSIC_SEARCH_LIMIT = 12;

/** An answer that was not of the documented shape. */
export class MusicAnswerError extends Error {
  constructor() {
    super('Unexpected answer from the Casa UI integration.');
    this.name = 'MusicAnswerError';
  }
}

export type MusicApi = ReturnType<typeof createMusicApi>;

/** The casaui/music/* commands; every call throws when it does not work. */
export function createMusicApi(callApi: () => DashboardHaApiCaller) {
  const ask = (message: Record<string, unknown>) => callApi()(message, { reportError: false, throwOnError: true });
  const parsed = async <T,>(message: Record<string, unknown>, parse: (payload: unknown) => T | null): Promise<T> => {
    const answer = parse(await ask(message));
    if (answer === null) throw new MusicAnswerError();
    return answer;
  };

  return {
    browse(kind: MusicBrowseKind, page: number, favorite: boolean): Promise<MusicBrowseAnswer> {
      const message: Record<string, unknown> = { type: MUSIC_BROWSE_TYPE, kind, page, limit: MUSIC_PAGE_SIZE };
      if (favorite) message.favorite = true;
      return parsed(message, parseMusicBrowse);
    },
    /** The library's matches, or with `catalog` the providers' (Spotify and the like) as well. */
    search(query: string, catalog = false): Promise<MusicSearchAnswer> {
      const message: Record<string, unknown> = { type: MUSIC_SEARCH_TYPE, query: query.trim(), limit: MUSIC_SEARCH_LIMIT };
      if (catalog) message.catalog = true;
      return parsed(message, parseMusicSearch);
    },
    /** A provider's item added to the library; answers the library item it became. */
    addToLibrary(uri: string): Promise<MusicItem> {
      return parsed({ type: MUSIC_LIBRARY_ADD_TYPE, uri }, (payload) =>
        typeof payload === 'object' && payload !== null ? parseMusicItem((payload as { item?: unknown }).item) : null,
      );
    },
    item(uri: string, page = 0): Promise<MusicItemAnswer> {
      return parsed({ type: MUSIC_ITEM_TYPE, uri, page, limit: MUSIC_TRACK_PAGE_SIZE }, parseMusicItemAnswer);
    },
    queue(player: string, page = 0): Promise<MusicQueueAnswer> {
      return parsed({ type: MUSIC_QUEUE_TYPE, player, page, limit: MUSIC_QUEUE_PAGE_SIZE }, parseMusicQueue);
    },
    async play(uris: string[], player: string, mode: MusicPlayMode): Promise<void> {
      await ask({ type: MUSIC_PLAY_TYPE, uris, player, mode });
    },
    /** The item, then tracks like it: now, or in place of what was to come. */
    async playRadio(uri: string, player: string, mode: 'play' | 'replace_next'): Promise<void> {
      await ask({ type: MUSIC_PLAY_TYPE, uris: [uri], player, mode, radio: true });
    },
    /** One album or playlist, now, from one of its tracks on. */
    async playFrom(container: string, start: string, player: string): Promise<void> {
      await ask({ type: MUSIC_PLAY_TYPE, uris: [container], player, mode: 'play', start });
    },
    async queueCommand(player: string, command: MusicQueueCommand): Promise<void> {
      await ask({ type: MUSIC_QUEUE_COMMAND_TYPE, player, command });
    },
    async favorite(uri: string, favorite: boolean): Promise<void> {
      await ask({ type: MUSIC_FAVORITE_TYPE, uri, favorite });
    },
    /** A podcast episode marked as played, or as not played. */
    async played(uri: string, played: boolean): Promise<void> {
      await ask({ type: MUSIC_PLAYED_TYPE, uri, played });
    },
  };
}
