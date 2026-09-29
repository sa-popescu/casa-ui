import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../types/ha';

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

// The path the browser plays through the Casa UI relay; it is signed before use.
export function radioStreamPath(uri: string) {
  return `/api/casaui/radio/stream?uri=${encodeURIComponent(uri)}`;
}

// Music Assistant's players that answer now. Hidden ones count: the living
// room TV's Music Assistant player is hidden behind the single TV entity, and
// it is still the one that can play radio.
export function listRadioPlayers(
  states: MockEntityStateMap,
  entityRegistry: HaEntityRegistryEntry[],
  deviceRegistry: HaDeviceRegistryEntry[],
  areaNames: Map<string, string>,
  locale: string,
): RadioPlayer[] {
  const devices = new Map(deviceRegistry.map((device) => [device.id, device]));
  return entityRegistry
    .filter(
      (entry) =>
        entry.platform === 'music_assistant' &&
        entry.entityId.startsWith('media_player.') &&
        !entry.disabledBy &&
        states[entry.entityId] &&
        states[entry.entityId].state !== 'unavailable',
    )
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
