import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../types/ha';

// A station of the owner's Music Assistant radio library, as the Casa UI
// integration lists it (casaui/radio/stations).
export type RadioStation = {
  uri: string;
  name: string;
  // A data: URI Home Assistant made from the station's logo; the page's CSP
  // lets no other image source through.
  logo: string | null;
  favorite: boolean;
};

export type RadioGroup = { id: 'local' | 'somafm'; stations: RadioStation[] };

// A Music Assistant player that can be sent a station.
export type RadioPlayer = { entityId: string; name: string; areaName?: string };

export type RadioTarget = { kind: 'device' } | { kind: 'player'; entityId: string };

const LIBRARY_RADIO_URI = /^library:\/\/radio\/\d{1,9}$/;
const SOMAFM_PREFIX = /^soma\s?fm\s*:\s*/i;

export function parseRadioStations(payload: unknown): RadioStation[] {
  const list = payload && typeof payload === 'object' ? (payload as { stations?: unknown }).stations : undefined;
  if (!Array.isArray(list)) return [];
  const stations: RadioStation[] = [];
  for (const candidate of list) {
    if (!candidate || typeof candidate !== 'object') continue;
    const entry = candidate as Record<string, unknown>;
    if (typeof entry.uri !== 'string' || !LIBRARY_RADIO_URI.test(entry.uri)) continue;
    if (typeof entry.name !== 'string' || !entry.name.trim()) continue;
    stations.push({
      uri: entry.uri,
      name: entry.name.trim(),
      logo: typeof entry.logo === 'string' && entry.logo.startsWith('data:image/') ? entry.logo : null,
      favorite: entry.favorite === true,
    });
  }
  return stations;
}

// Logos Home Assistant is still fetching; the list is asked for again.
export function parseLogosPending(payload: unknown): number {
  const value = payload && typeof payload === 'object' ? (payload as { logos_pending?: unknown }).logos_pending : 0;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

// Words that say nothing about which station it is.
const GENERIC_WORDS = new Set(['radio', 'fm', 'am', 'romania', 'românia', 'bucharest', 'bucurești', 'somafm:', 'somafm', 'the']);

// One or two letters for a station without a logo: "Pro FM" P, "Radio
// Guerilla" G, "Dance FM 89.5 Bucharest" D, "Radio România Cultural" C.
export function stationMonogram(station: RadioStation) {
  const words = stationLabel(station).split(/\s+/).filter(Boolean);
  const telling = words.filter((word) => !GENERIC_WORDS.has(word.toLocaleLowerCase()) && /\p{L}/u.test(word));
  const source = telling.length > 0 ? telling : words;
  const letters = source.slice(0, 2).map((word) => (word.match(/\p{L}|\d/u)?.[0] ?? '').toLocaleUpperCase());
  return letters.join('') || '?';
}

// The same tile tone for the same station every time.
const MONOGRAM_TONES = ['media', 'cool', 'heat', 'power', 'light'] as const;
export function stationTone(station: RadioStation) {
  let hash = 0;
  for (const character of station.name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length];
}

// SomaFM's channels come as "SomaFM: Groove Salad"; on their own shelf the
// prefix only repeats.
export function stationLabel(station: RadioStation) {
  return station.name.replace(SOMAFM_PREFIX, '') || station.name;
}

// The owner's own stations first (favourites leading), SomaFM's long list after.
export function groupRadioStations(stations: RadioStation[], locale: string): RadioGroup[] {
  const byName = (first: RadioStation, second: RadioStation) =>
    Number(second.favorite) - Number(first.favorite) || stationLabel(first).localeCompare(stationLabel(second), locale);
  const somafm = stations.filter((station) => SOMAFM_PREFIX.test(station.name)).sort(byName);
  const local = stations.filter((station) => !SOMAFM_PREFIX.test(station.name)).sort(byName);
  return [
    ...(local.length > 0 ? [{ id: 'local' as const, stations: local }] : []),
    ...(somafm.length > 0 ? [{ id: 'somafm' as const, stations: somafm }] : []),
  ];
}

export type RadioArrangement = { favorites: RadioStation[]; local: RadioStation[]; somafm: RadioStation[] };

// The Radio page: favourites first, then the owner's other stations, then
// SomaFM's long list; each station in one place only.
export function arrangeRadioStations(stations: RadioStation[], locale: string): RadioArrangement {
  const byName = (first: RadioStation, second: RadioStation) => stationLabel(first).localeCompare(stationLabel(second), locale);
  const favorites = stations.filter((station) => station.favorite).sort(byName);
  const others = stations.filter((station) => !station.favorite);
  return {
    favorites,
    local: others.filter((station) => !SOMAFM_PREFIX.test(station.name)).sort(byName),
    somafm: others.filter((station) => SOMAFM_PREFIX.test(station.name)).sort(byName),
  };
}

// Letters only, without accents or case: "romania" finds "România".
function searchable(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

// The stations whose name holds every word of the query, in name order.
export function filterRadioStations(stations: RadioStation[], query: string, locale: string): RadioStation[] {
  const words = searchable(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return stations
    .filter((station) => {
      const name = searchable(station.name);
      return words.every((word) => name.includes(word));
    })
    .sort((first, second) => stationLabel(first).localeCompare(stationLabel(second), locale));
}

// The Media page's short shelf: the stations played last, then favourites,
// then the owner's own stations, at most `limit`.
export function radioShelfStations(
  stations: RadioStation[],
  recent: RadioStation[],
  locale: string,
  limit = 6,
): RadioStation[] {
  const { favorites, local } = arrangeRadioStations(stations, locale);
  const picked: RadioStation[] = [];
  for (const station of [...recent, ...favorites, ...local]) {
    if (!picked.some((entry) => entry.uri === station.uri)) picked.push(station);
    if (picked.length >= limit) break;
  }
  return picked;
}

// The path the browser plays through the Casa UI relay; it is signed before use.
export function radioStreamPath(uri: string) {
  return `/api/casaui/radio/stream?uri=${encodeURIComponent(uri)}`;
}

// Music Assistant's players that answer now. Hidden ones count: the living
// room TV's Music Assistant player is hidden behind the single TV entity, and
// it is still the one that can play radio.
export function listRadioPlayers(
  states: HaEntityStateMap,
  entityRegistry: HaEntityRegistryEntry[],
  deviceRegistry: HaDeviceRegistryEntry[],
  areaNames: Map<string, string>,
  locale: string,
): RadioPlayer[] {
  const devices = new Map(deviceRegistry.map((device) => [device.id, device]));
  return entityRegistry
    .filter((entry) => {
      const entity = states[entry.entityId];
      return (
        entry.platform === 'music_assistant' &&
        entry.entityId.startsWith('media_player.') &&
        !entry.disabledBy &&
        entity !== undefined &&
        entity.state !== 'unavailable'
      );
    })
    .map((entry) => {
      const friendly = states[entry.entityId]?.rawAttributes?.friendly_name;
      const areaId = entry.areaId ?? (entry.deviceId ? devices.get(entry.deviceId)?.areaId : undefined);
      return {
        entityId: entry.entityId,
        name: typeof friendly === 'string' && friendly.trim() ? friendly.trim() : entry.entityId,
        ...(areaId && areaNames.get(areaId) ? { areaName: areaNames.get(areaId) } : {}),
      };
    })
    .sort((first, second) => first.name.localeCompare(second.name, locale));
}

// The favourite changed on one station, the rest untouched.
export function withFavorite(stations: RadioStation[], uri: string, favorite: boolean): RadioStation[] {
  return stations.map((station) => (station.uri === uri && station.favorite !== favorite ? { ...station, favorite } : station));
}

// ── Volume ────────────────────────────────────────────────────────────────

export function clampVolume(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

// This device's remembered volume, or null when nothing (usable) is stored.
export function parseStoredVolume(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

// Home Assistant's MediaPlayerEntityFeature.VOLUME_SET.
const VOLUME_SET_FEATURE = 4;

// A player's volume (0..1) when it can be set from here, otherwise null: no
// slider for a player that would ignore it or does not say how loud it is.
export function playerVolume(attributes: Record<string, unknown> | undefined): number | null {
  if (!attributes) return null;
  const features = attributes.supported_features;
  if (typeof features !== 'number' || (features & VOLUME_SET_FEATURE) === 0) return null;
  const level = attributes.volume_level;
  return typeof level === 'number' && Number.isFinite(level) ? clampVolume(level) : null;
}

// Two decimals are all media_player.volume_set needs, and they keep a fading
// player from being sent the same level twice.
export function roundVolume(value: number) {
  return Math.round(clampVolume(value) * 100) / 100;
}

// ── Sleep timer ───────────────────────────────────────────────────────────

export const SLEEP_TIMER_MINUTES = [15, 30, 60, 90] as const;
// The last half minute the radio gets quieter, then it stops.
export const SLEEP_FADE_MS = 30_000;

// How loud the radio still is while the timer runs out: full until the fade
// starts, then down to nothing.
export function sleepFadeLevel(remainingMs: number, fadeMs = SLEEP_FADE_MS) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  if (fadeMs <= 0 || remainingMs >= fadeMs) return 1;
  return remainingMs / fadeMs;
}

// Whole minutes left, rounded up: "1 min" until the very end.
export function sleepMinutesLeft(endsAt: number, now: number) {
  return Math.max(0, Math.ceil((endsAt - now) / 60_000));
}

// ── Recently played ───────────────────────────────────────────────────────

export const RECENT_STATIONS_LIMIT = 5;

export function parseRecentStations(raw: string | null): string[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const uris: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && LIBRARY_RADIO_URI.test(entry) && !uris.includes(entry)) uris.push(entry);
    if (uris.length >= RECENT_STATIONS_LIMIT) break;
  }
  return uris;
}

// The station just played goes first; each station appears once.
export function pushRecentStation(recent: readonly string[], uri: string, limit = RECENT_STATIONS_LIMIT): string[] {
  return [uri, ...recent.filter((entry) => entry !== uri)].slice(0, limit);
}

// The recent stations still in the library, most recent first.
export function recentStationsFrom(uris: readonly string[], stations: RadioStation[]): RadioStation[] {
  const byUri = new Map(stations.map((station) => [station.uri, station]));
  return uris.flatMap((uri) => {
    const station = byUri.get(uri);
    return station ? [station] : [];
  });
}

// Waits before the next reconnect attempt: quick at first, then every 30 s.
const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];

export function reconnectDelay(attempt: number) {
  return RECONNECT_DELAYS_MS[Math.min(Math.max(attempt, 0), RECONNECT_DELAYS_MS.length - 1)];
}

// A tenth of a second of silence (8-bit PCM WAV), played inside the tap that
// starts the radio: iOS only lets an <audio> element play later, after the
// signed address arrives, once it has played something within a user gesture.
// Bytes, not a data: URI, because the page's CSP allows blob: media only.
export function silentWavBytes() {
  const sampleRate = 8000;
  const samples = 800;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) bytes[offset + index] = value.charCodeAt(index);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit silence is the midpoint
  return bytes;
}
