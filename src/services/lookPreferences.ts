import { useCallback, useSyncExternalStore } from 'react';
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

/**
 * How this device draws Home (Settings › Appearance): the weather scene
 * behind the hero, its drops on the glass, and how a tile that is on looks.
 * Kept in this browser and with the account (accountPreferences.ts), so it
 * is the same on every device the user signs in to.
 */

export const LOOK_PREFERENCES_STORAGE_KEY = 'casaui.look.v1';

export const WEATHER_SCENE_CHOICES = ['animated', 'still', 'off'] as const;
export type WeatherSceneChoice = (typeof WEATHER_SCENE_CHOICES)[number];

/** How a tile that is on looks: outlined in its colour with a soft light, or filled with it. */
export const ACTIVE_TILE_STYLES = ['outline', 'filled'] as const;
export type ActiveTileStyle = (typeof ACTIVE_TILE_STYLES)[number];

export type LookPreferences = {
  /** The live weather behind Home's hero; off keeps the plain band. */
  weatherScene: WeatherSceneChoice;
  /** Drops on the glass when it rains. */
  weatherGlass: boolean;
  activeTiles: ActiveTileStyle;
};

export const DEFAULT_LOOK_PREFERENCES: Readonly<LookPreferences> = {
  weatherScene: 'animated',
  weatherGlass: true,
  activeTiles: 'outline',
};

/** Preferences from whatever was stored; each field falls back on its own. */
export function parseLookPreferences(raw: unknown): LookPreferences {
  const defaults = DEFAULT_LOOK_PREFERENCES;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...defaults };
  const source = raw as Record<string, unknown>;
  return {
    weatherScene: (WEATHER_SCENE_CHOICES as readonly unknown[]).includes(source.weatherScene)
      ? (source.weatherScene as WeatherSceneChoice)
      : defaults.weatherScene,
    weatherGlass: typeof source.weatherGlass === 'boolean' ? source.weatherGlass : defaults.weatherGlass,
    activeTiles: (ACTIVE_TILE_STYLES as readonly unknown[]).includes(source.activeTiles)
      ? (source.activeTiles as ActiveTileStyle)
      : defaults.activeTiles,
  };
}

// The last value read, kept while the stored text is the same, so that
// useSyncExternalStore gets the same object back between changes.
let cachedRaw: string | null | undefined;
let cachedPreferences: LookPreferences = parseLookPreferences(null);
const listeners = new Set<() => void>();

function parseStoredText(text: string | null): LookPreferences {
  if (!text) return parseLookPreferences(null);
  try {
    return parseLookPreferences(JSON.parse(text));
  } catch {
    // Unreadable: the defaults, and the next change writes a clean value.
    return parseLookPreferences(null);
  }
}

export function readLookPreferences(storage: Storage | null = getSafeStorage()): LookPreferences {
  const text = safeGetItem(storage, LOOK_PREFERENCES_STORAGE_KEY);
  if (text !== cachedRaw) {
    cachedRaw = text;
    cachedPreferences = parseStoredText(text);
  }
  return cachedPreferences;
}

/** Saves a change; false when the browser refused to keep it (it still applies until a reload). */
export function writeLookPreferences(patch: Partial<LookPreferences>, storage: Storage | null = getSafeStorage()): boolean {
  const next = parseLookPreferences({ ...readLookPreferences(storage), ...patch });
  const text = JSON.stringify(next);
  const saved = safeSetItem(storage, LOOK_PREFERENCES_STORAGE_KEY, text);
  cachedRaw = saved ? text : safeGetItem(storage, LOOK_PREFERENCES_STORAGE_KEY);
  cachedPreferences = next;
  listeners.forEach((listener) => listener());
  return saved;
}

/** Forgets this device's choice (tests, a reset). */
export function clearLookPreferences(storage: Storage | null = getSafeStorage()) {
  safeRemoveItem(storage, LOOK_PREFERENCES_STORAGE_KEY);
  cachedRaw = undefined;
  cachedPreferences = parseLookPreferences(null);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab of the same browser changed it.
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === LOOK_PREFERENCES_STORAGE_KEY) listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', handleStorage);
  };
}

function readSnapshot() {
  return readLookPreferences();
}

export function useLookPreferences(): [LookPreferences, (patch: Partial<LookPreferences>) => void] {
  const preferences = useSyncExternalStore(subscribe, readSnapshot, readSnapshot);
  const update = useCallback((patch: Partial<LookPreferences>) => {
    writeLookPreferences(patch);
  }, []);
  return [preferences, update];
}
