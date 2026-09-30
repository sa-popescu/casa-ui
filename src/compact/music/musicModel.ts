import {
  isMusicLibraryUri,
  isMusicUri,
  MUSIC_BROWSE_KINDS,
  type MusicBrowseKind,
} from '../../services/musicProtocol';
import { isRecord } from '../../utils/values';

/**
 * The music library as the Casa UI integration answers it (casaui/music/*,
 * custom_components/casaui/music.py), read strictly: anything of another
 * shape is dropped rather than drawn.
 */

export type MusicKind = 'artist' | 'album' | 'track' | 'playlist' | 'radio';

export type MusicItem = {
  uri: string;
  kind: MusicKind;
  name: string;
  version: string | null;
  artists: string[];
  album: string | null;
  year: number | null;
  // Seconds, for a track.
  duration: number | null;
  favorite: boolean;
  // A path on Home Assistant (/api/casaui/music/image/...); the page's CSP
  // lets no other image source through.
  image: string | null;
};

export type MusicPage = { items: MusicItem[]; page: number; limit: number; hasMore: boolean };
export type MusicBrowseAnswer = MusicPage & { kind: MusicBrowseKind; favorite: boolean };
export type MusicSearchAnswer = {
  query: string;
  artists: MusicItem[];
  albums: MusicItem[];
  playlists: MusicItem[];
  tracks: MusicItem[];
  radios: MusicItem[];
};
export type MusicTrackPage = MusicPage & { total: number };
export type MusicItemAnswer = { item: MusicItem; tracks: MusicTrackPage | null; albums: MusicItem[] | null };

export type MusicQueueEntry = {
  id: string;
  name: string;
  uri: string | null;
  artists: string[];
  album: string | null;
  duration: number | null;
  image: string | null;
};

export type MusicQueueAnswer = {
  player: string;
  available: boolean;
  state: string;
  total: number;
  current: MusicQueueEntry | null;
  items: MusicQueueEntry[];
  page: number;
  hasMore: boolean;
};

export const MUSIC_KINDS: readonly MusicKind[] = ['artist', 'album', 'track', 'playlist', 'radio'];
// Which browse list holds each kind, and the other way round.
export const BROWSE_KIND_OF: Record<MusicKind, MusicBrowseKind> = {
  artist: 'artists',
  album: 'albums',
  track: 'tracks',
  playlist: 'playlists',
  radio: 'radios',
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

export function parseMusicItem(value: unknown): MusicItem | null {
  if (!isRecord(value)) return null;
  const kind = MUSIC_KINDS.find((candidate) => candidate === value.kind);
  const name = text(value.name);
  if (!kind || !name || !isMusicUri(value.uri)) return null;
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
  };
}

function parseItems(value: unknown): MusicItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const items: MusicItem[] = [];
  for (const candidate of value) {
    const item = parseMusicItem(candidate);
    if (item && !seen.has(item.uri)) {
      seen.add(item.uri);
      items.push(item);
    }
  }
  return items;
}

function parsePage(value: Record<string, unknown>): MusicPage | null {
  const page = whole(value.page);
  const limit = whole(value.limit, 1);
  if (page === null || limit === null || !Array.isArray(value.items)) return null;
  return { items: parseItems(value.items), page, limit, hasMore: value.has_more === true };
}

export function parseMusicBrowse(payload: unknown): MusicBrowseAnswer | null {
  if (!isRecord(payload)) return null;
  const kind = MUSIC_BROWSE_KINDS.find((candidate) => candidate === payload.kind);
  const page = parsePage(payload);
  if (!kind || !page) return null;
  return { ...page, kind, favorite: payload.favorite === true };
}

export function parseMusicSearch(payload: unknown): MusicSearchAnswer | null {
  if (!isRecord(payload) || typeof payload.query !== 'string') return null;
  return {
    query: payload.query,
    artists: parseItems(payload.artists),
    albums: parseItems(payload.albums),
    playlists: parseItems(payload.playlists),
    tracks: parseItems(payload.tracks),
    radios: parseItems(payload.radios),
  };
}

export function parseMusicItemAnswer(payload: unknown): MusicItemAnswer | null {
  if (!isRecord(payload)) return null;
  const item = parseMusicItem(payload.item);
  if (!item) return null;
  let tracks: MusicTrackPage | null = null;
  if (isRecord(payload.tracks)) {
    const page = parsePage(payload.tracks);
    const total = whole(payload.tracks.total);
    if (page && total !== null) tracks = { ...page, total };
  }
  return { item, tracks, albums: Array.isArray(payload.albums) ? parseItems(payload.albums) : null };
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

/** The line under a name: artists and album for a track, artists and year for an album. */
export function musicSubtitle(item: Pick<MusicItem, 'kind' | 'artists' | 'album' | 'year'>): string | null {
  const parts: string[] = [];
  if (item.artists.length > 0) parts.push(item.artists.join(', '));
  if (item.kind === 'track' && item.album) parts.push(item.album);
  if (item.kind === 'album' && item.year) parts.push(String(item.year));
  return parts.length > 0 ? parts.join(' · ') : null;
}

// Items with a page of their own: the sheet lists their tracks.
export function musicItemOpens(kind: MusicKind) {
  return kind === 'artist' || kind === 'album' || kind === 'playlist';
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
export function classifyMusicError(error: unknown): MusicProblem {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/unknown command|not allowed/i.test(message)) return 'outdated';
  if (/music assistant is not set up or not running/i.test(message)) return 'unavailable';
  return 'failed';
}

// ── Player choice ─────────────────────────────────────────────────────────

const PLAYER_STORAGE_KEY = 'casaui.music.player.v1';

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
