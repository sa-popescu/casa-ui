import {
  isMusicLibraryUri,
  isMusicUri,
  musicUriKind,
  MUSIC_BROWSE_KINDS,
  MUSIC_URI_KINDS,
  type MusicBrowseKind,
  type MusicUriKind,
} from '../../services/musicProtocol';
import { isRecord } from '../../utils/values';

/**
 * The music library as the Casa UI integration answers it (casaui/music/*,
 * custom_components/casaui/music.py), read strictly: anything of another
 * shape is dropped rather than drawn.
 */

export type MusicKind = MusicUriKind;

export type MusicItem = {
  uri: string;
  kind: MusicKind;
  name: string;
  version: string | null;
  artists: string[];
  album: string | null;
  year: number | null;
  // Seconds, for a track or an episode.
  duration: number | null;
  favorite: boolean;
  // A path on Home Assistant (/api/casaui/music/image/...); the page's CSP
  // lets no other image source through.
  image: string | null;
  // A podcast's publisher.
  publisher: string | null;
  // An episode: the day it came out (YYYY-MM-DD), whether it was played to
  // the end, and the second it continues at.
  date: string | null;
  played: boolean;
  resume: number | null;
};

export type MusicPage = { items: MusicItem[]; page: number; limit: number; hasMore: boolean };
export type MusicBrowseAnswer = MusicPage & {
  kind: MusicBrowseKind;
  favorite: boolean;
  // The music providers a catalogue search reaches beyond the library ("Spotify").
  sources: string[];
};
export type MusicSearchAnswer = {
  query: string;
  artists: MusicItem[];
  albums: MusicItem[];
  playlists: MusicItem[];
  tracks: MusicItem[];
  radios: MusicItem[];
  podcasts: MusicItem[];
};
export type MusicTrackPage = MusicPage & { total: number };
export type MusicItemAnswer = {
  item: MusicItem;
  tracks: MusicTrackPage | null;
  albums: MusicItem[] | null;
  // A podcast's episodes, the newest first.
  episodes: MusicTrackPage | null;
};

export type MusicQueueEntry = {
  id: string;
  name: string;
  uri: string | null;
  artists: string[];
  album: string | null;
  duration: number | null;
  favorite: boolean;
  image: string | null;
};

export type MusicQueueAnswer = {
  player: string;
  available: boolean;
  state: string;
  // The queue goes on with similar tracks when it runs out.
  autoplay: boolean;
  total: number;
  current: MusicQueueEntry | null;
  items: MusicQueueEntry[];
  page: number;
  hasMore: boolean;
};

export const MUSIC_KINDS: readonly MusicKind[] = MUSIC_URI_KINDS;
// Which browse list holds each kind (an episode is in none).
export const BROWSE_KIND_OF: Record<Exclude<MusicKind, 'podcast_episode'>, MusicBrowseKind> = {
  artist: 'artists',
  album: 'albums',
  track: 'tracks',
  playlist: 'playlists',
  radio: 'radios',
  podcast: 'podcasts',
};

const IMAGE_PATH = /^\/api\/casaui\/music\/image\/[A-Za-z0-9_-]{43}\/[0-9a-f]{64}$/;
const MAX_TEXT = 300;

function text(value: unknown, limit = MAX_TEXT): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null;
}

function whole(value: unknown, minimum = 0): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum ? value : null;
}

function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const entry of value) {
    const name = text(entry);
    if (name && !result.includes(name)) result.push(name);
    if (result.length >= 5) break;
  }
  return result;
}

export function musicImagePath(value: unknown): string | null {
  return typeof value === 'string' && IMAGE_PATH.test(value) ? value : null;
}

// The integration's other cover size (LARGE_IMAGE_SIZE in music_images.py).
const LARGE_COVER_SIZE = 512;

/**
 * The same cover at the large size, for the one place a player shows it in
 * large. Only the integration's own cover paths have one; any other picture
 * is handed back as it is. An integration older than the large size ignores
 * the request and answers with the small cover.
 */
export function largeMusicCover(path: string | null | undefined): string | null {
  if (!path) return null;
  return IMAGE_PATH.test(path) ? `${path}?size=${LARGE_COVER_SIZE}` : path;
}

const EPISODE_DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;

export function parseMusicItem(value: unknown): MusicItem | null {
  if (!isRecord(value)) return null;
  const kind = MUSIC_KINDS.find((candidate) => candidate === value.kind);
  const name = text(value.name);
  // The kind must be the one the URI names: playing from a track and marking
  // an episode played rely on it.
  if (!kind || !name || !isMusicUri(value.uri) || musicUriKind(value.uri) !== kind) return null;
  const episode = kind === 'podcast_episode';
  const played = episode && value.played === true;
  return {
    uri: value.uri,
    kind,
    name,
    version: text(value.version, 120),
    artists: names(value.artists),
    album: text(value.album),
    year: whole(value.year, 1),
    duration: whole(value.duration, 1),
    favorite: value.favorite === true,
    image: musicImagePath(value.image),
    publisher: kind === 'podcast' ? text(value.publisher) : null,
    date: episode && typeof value.date === 'string' && EPISODE_DATE.test(value.date) ? value.date : null,
    played,
    resume: episode && !played ? whole(value.resume, 1) : null,
  };
}

function parseItems(value: unknown, kind?: MusicKind): MusicItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const items: MusicItem[] = [];
  for (const candidate of value) {
    const item = parseMusicItem(candidate);
    if (item && (kind === undefined || item.kind === kind) && !seen.has(item.uri)) {
      seen.add(item.uri);
      items.push(item);
    }
  }
  return items;
}

function parsePage(value: Record<string, unknown>, kind?: MusicKind): MusicPage | null {
  const page = whole(value.page);
  const limit = whole(value.limit, 1);
  if (page === null || limit === null || !Array.isArray(value.items)) return null;
  return { items: parseItems(value.items, kind), page, limit, hasMore: value.has_more === true };
}

function parseListPage(value: unknown, kind?: MusicKind): MusicTrackPage | null {
  if (!isRecord(value)) return null;
  const page = parsePage(value, kind);
  const total = whole(value.total);
  return page && total !== null ? { ...page, total } : null;
}

export function parseMusicBrowse(payload: unknown): MusicBrowseAnswer | null {
  if (!isRecord(payload)) return null;
  const kind = MUSIC_BROWSE_KINDS.find((candidate) => candidate === payload.kind);
  const itemKind = MUSIC_KINDS.find((candidate) => candidate !== 'podcast_episode' && BROWSE_KIND_OF[candidate] === kind);
  const page = parsePage(payload, itemKind);
  if (!kind || !page) return null;
  return { ...page, kind, favorite: payload.favorite === true, sources: parseMusicSources(payload.sources) };
}

const MAX_MUSIC_SOURCES = 6;

function parseMusicSources(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = value.flatMap((entry) => {
    const name = text(entry);
    return name ? [name.slice(0, 60)] : [];
  });
  return [...new Set(names)].slice(0, MAX_MUSIC_SOURCES);
}

export function parseMusicSearch(payload: unknown): MusicSearchAnswer | null {
  if (!isRecord(payload) || typeof payload.query !== 'string') return null;
  return {
    query: payload.query,
    artists: parseItems(payload.artists, 'artist'),
    albums: parseItems(payload.albums, 'album'),
    playlists: parseItems(payload.playlists, 'playlist'),
    tracks: parseItems(payload.tracks, 'track'),
    radios: parseItems(payload.radios, 'radio'),
    // An older integration answers no podcasts.
    podcasts: parseItems(payload.podcasts, 'podcast'),
  };
}

export function parseMusicItemAnswer(payload: unknown): MusicItemAnswer | null {
  if (!isRecord(payload)) return null;
  const item = parseMusicItem(payload.item);
  if (!item) return null;
  return {
    item,
    tracks: parseListPage(payload.tracks),
    albums: Array.isArray(payload.albums) ? parseItems(payload.albums, 'album') : null,
    episodes: item.kind === 'podcast' ? parseListPage(payload.episodes, 'podcast_episode') : null,
  };
}

function parseQueueEntry(value: unknown): MusicQueueEntry | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 80);
  const name = text(value.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    uri: isMusicUri(value.uri) ? value.uri : null,
    artists: names(value.artists),
    album: text(value.album),
    duration: whole(value.duration, 1),
    favorite: value.favorite === true,
    image: musicImagePath(value.image),
  };
}

export function parseMusicQueue(payload: unknown): MusicQueueAnswer | null {
  if (!isRecord(payload) || typeof payload.player !== 'string') return null;
  const page = whole(payload.page);
  if (page === null || !Array.isArray(payload.items)) return null;
  const items: MusicQueueEntry[] = [];
  for (const candidate of payload.items) {
    const entry = parseQueueEntry(candidate);
    if (entry && !items.some((existing) => existing.id === entry.id)) items.push(entry);
  }
  return {
    player: payload.player,
    available: payload.available === true,
    state: typeof payload.state === 'string' ? payload.state : 'idle',
    autoplay: payload.autoplay === true,
    total: whole(payload.total) ?? 0,
    current: parseQueueEntry(payload.current),
    items,
    page,
    hasMore: payload.has_more === true,
  };
}

// ── Presentation ─────────────────────────────────────────────────────────

/** `3:05`, or `1:02:03` once an hour is on the clock. */
export function formatMusicDuration(totalSeconds: number | null): string | null {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds <= 0) return null;
  const seconds = Math.round(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** The item's name with its version: "Song (Live)". */
export function musicTitle(item: Pick<MusicItem, 'name' | 'version'>): string {
  return item.version && !item.name.toLowerCase().includes(item.version.toLowerCase())
    ? `${item.name} (${item.version})`
    : item.name;
}

/**
 * The line under a name: artists and album for a track, artists and year for
 * an album, the publisher for a podcast.
 */
export function musicSubtitle(item: Pick<MusicItem, 'kind' | 'artists' | 'album' | 'year' | 'publisher'>): string | null {
  const parts: string[] = [];
  if (item.artists.length > 0) parts.push(item.artists.join(', '));
  if (item.kind === 'track' && item.album) parts.push(item.album);
  if (item.kind === 'album' && item.year) parts.push(String(item.year));
  if (item.kind === 'podcast' && item.publisher) parts.push(item.publisher);
  return parts.length > 0 ? parts.join(' · ') : null;
}

// Items with a page of their own: the sheet lists their tracks or episodes.
export function musicItemOpens(kind: MusicKind) {
  return kind === 'artist' || kind === 'album' || kind === 'playlist' || kind === 'podcast';
}

// What the "…" of an item offers: a podcast plays from its episodes, so it
// only has the favourite.
export function musicItemPlays(kind: MusicKind) {
  return kind !== 'podcast';
}

// ── Podcast episodes ──────────────────────────────────────────────────────

export type EpisodeProgress = {
  state: 'new' | 'started' | 'played';
  // Whole minutes still to hear, for an episode that was started.
  minutesLeft: number | null;
  // How much was heard, 0 to 1, for an episode that was started.
  fraction: number | null;
};

/**
 * Where an episode stands. `playedOverride` is a mark just changed on this
 * page: played, or not played (which also forgets where it stopped).
 */
export function episodeProgress(
  item: Pick<MusicItem, 'duration' | 'played' | 'resume'>,
  playedOverride?: boolean,
): EpisodeProgress {
  if (playedOverride !== undefined) return { state: playedOverride ? 'played' : 'new', minutesLeft: null, fraction: null };
  if (item.played) return { state: 'played', minutesLeft: null, fraction: null };
  if (item.resume === null) return { state: 'new', minutesLeft: null, fraction: null };
  if (item.duration === null || item.resume >= item.duration) return { state: 'started', minutesLeft: null, fraction: null };
  return {
    state: 'started',
    minutesLeft: Math.max(1, Math.ceil((item.duration - item.resume) / 60)),
    fraction: item.resume / item.duration,
  };
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * An episode's day, short: "12 Sep" this year, "12 Sep 2025" before. The day
 * is a calendar date, so it is read and shown in UTC and never shifts.
 */
export function formatEpisodeDate(
  value: string | null,
  formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string,
  now: Date = new Date(),
): string | null {
  const match = value ? DAY.exec(value) : null;
  if (!match) return null;
  const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const sameYear = new Date(day).getUTCFullYear() === now.getUTCFullYear();
  return formatDate(day, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

export function canFavoriteMusicItem(item: Pick<MusicItem, 'uri'>) {
  return isMusicLibraryUri(item.uri);
}

// One or two letters for an item without a cover.
export function musicMonogram(name: string) {
  const words = name.split(/\s+/).filter((word) => /[\p{L}\d]/u.test(word));
  const letters = words.slice(0, 2).map((word) => (word.match(/\p{L}|\d/u)?.[0] ?? '').toLocaleUpperCase());
  return letters.join('') || '?';
}

const MONOGRAM_TONES = ['media', 'cool', 'heat', 'power', 'light'] as const;
export function musicTone(name: string) {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length];
}

/** The favourite changed on one item, the rest untouched. */
export function withMusicFavorite<T extends { uri: string; favorite: boolean }>(items: T[], uri: string, favorite: boolean): T[] {
  return items.map((item) => (item.uri === uri && item.favorite !== favorite ? { ...item, favorite } : item));
}

/** A next page added to what is shown, each item once. */
export function appendMusicPage(current: MusicItem[], next: MusicItem[]): MusicItem[] {
  const seen = new Set(current.map((item) => item.uri));
  return [...current, ...next.filter((item) => !seen.has(item.uri))];
}

// ── Errors ────────────────────────────────────────────────────────────────

export type MusicProblem = 'offline' | 'outdated' | 'unavailable' | 'failed';

/**
 * Why a command did not answer, from Home Assistant's message: an older
 * integration or panel file does not know the command, and Music Assistant
 * itself may be missing or stopped.
 */
/** The player did not answer in time: a TV that was off, a speaker asleep. */
export function isMusicPlayerSilent(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /timed out|did not respond|did not answer in time/i.test(message);
}

export function classifyMusicError(error: unknown): MusicProblem {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/unknown command|not allowed/i.test(message)) return 'outdated';
  if (/music assistant is not set up or not running/i.test(message)) return 'unavailable';
  return 'failed';
}

// ── Player choice ─────────────────────────────────────────────────────────

const PLAYER_STORAGE_KEY = 'casaui.music.player.v1';

// Whether a search also looks in the providers' catalogues, on this device.
const CATALOG_STORAGE_KEY = 'casaui.music.searchCatalog';

/** The choice made on this device, or null when none was made yet. */
export function readStoredMusicCatalogSearch(): boolean | null {
  try {
    const value = window.localStorage.getItem(CATALOG_STORAGE_KEY);
    return value === '1' ? true : value === '0' ? false : null;
  } catch {
    return null;
  }
}

export function storeMusicCatalogSearch(catalog: boolean) {
  try {
    window.localStorage.setItem(CATALOG_STORAGE_KEY, catalog ? '1' : '0');
  } catch {
    // Not remembered; the choice still holds for this visit.
  }
}

export function readStoredMusicPlayer(): string | null {
  try {
    const value = window.localStorage.getItem(PLAYER_STORAGE_KEY);
    return value && /^media_player\.[a-z0-9_]+$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function storeMusicPlayer(entityId: string) {
  try {
    window.localStorage.setItem(PLAYER_STORAGE_KEY, entityId);
  } catch {
    // Remembering the choice is a convenience only.
  }
}

/** The player to use: the one chosen before while it is still there, else the first. */
export function resolveMusicPlayer(players: readonly { entityId: string }[], chosen: string | null): string | null {
  if (chosen && players.some((player) => player.entityId === chosen)) return chosen;
  return players[0]?.entityId ?? null;
}
