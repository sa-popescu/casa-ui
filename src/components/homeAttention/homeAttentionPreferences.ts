import { useCallback, useSyncExternalStore } from 'react';
import type { HomeAttentionCategory } from './homeAttentionEngine';

export type HomeAttentionPreferences = {
  enabled: boolean;
  categories: Record<HomeAttentionCategory, boolean>;
  batteryWarningThreshold: number;
  openingWarningMinutes: number;
};

// The preferences plus the moment someone chose them. The stamp decides which
// copy wins when this browser and Home Assistant disagree (see
// homeAttentionPreferencesSync.ts); it stays out of HomeAttentionPreferences so
// the screens that read and edit the preferences do not have to know about it.
export type HomeAttentionPreferencesRecord = {
  preferences: HomeAttentionPreferences;
  // Milliseconds since the epoch. 0 means nobody chose on this device since
  // stamps exist: the defaults, or a value saved by an older version.
  updatedAt: number;
};

export const HOME_ATTENTION_STORAGE_KEY = 'ha.dashboard.homeAttention.v1';

export const DEFAULT_HOME_ATTENTION_PREFERENCES: HomeAttentionPreferences = {
  enabled: true,
  categories: {
    safety: true,
    security: true,
    opening: true,
    availability: true,
    battery: true,
    configuration: true,
    energy: true,
    maintenance: true,
  },
  batteryWarningThreshold: 20,
  openingWarningMinutes: 10,
};

const BATTERY_THRESHOLDS = new Set([10, 15, 20, 25, 30]);
const OPENING_THRESHOLDS = new Set([5, 10, 15, 30, 60]);
const CATEGORY_KEYS: HomeAttentionCategory[] = [
  'safety',
  'security',
  'opening',
  'availability',
  'battery',
  'configuration',
  'energy',
  'maintenance',
];

// Also used on what Home Assistant returns, which another version of Casa UI
// (or a hand edit) may have written, so nothing in the value is trusted.
export function normalizeHomeAttentionPreferences(value: unknown): HomeAttentionPreferences {
  if (!value || typeof value !== 'object') {
    return {
      ...DEFAULT_HOME_ATTENTION_PREFERENCES,
      categories: { ...DEFAULT_HOME_ATTENTION_PREFERENCES.categories },
    };
  }

  const candidate = value as Partial<HomeAttentionPreferences>;
  const categories: Partial<Record<HomeAttentionCategory, unknown>> =
    candidate.categories && typeof candidate.categories === 'object'
      ? candidate.categories
      : {};
  const batteryWarningThreshold = Number(candidate.batteryWarningThreshold);
  const openingWarningMinutes = Number(candidate.openingWarningMinutes);

  return {
    enabled:
      typeof candidate.enabled === 'boolean'
        ? candidate.enabled
        : DEFAULT_HOME_ATTENTION_PREFERENCES.enabled,
    categories: Object.fromEntries(
      CATEGORY_KEYS.map((category) => [
        category,
        typeof categories[category] === 'boolean'
          ? categories[category]
          : DEFAULT_HOME_ATTENTION_PREFERENCES.categories[category],
      ]),
    ) as Record<HomeAttentionCategory, boolean>,
    batteryWarningThreshold: BATTERY_THRESHOLDS.has(batteryWarningThreshold)
      ? batteryWarningThreshold
      : DEFAULT_HOME_ATTENTION_PREFERENCES.batteryWarningThreshold,
    openingWarningMinutes: OPENING_THRESHOLDS.has(openingWarningMinutes)
      ? openingWarningMinutes
      : DEFAULT_HOME_ATTENTION_PREFERENCES.openingWarningMinutes,
  };
}

export function normalizeHomeAttentionPreferencesStamp(value: unknown) {
  const stamp = Number(value);
  return Number.isFinite(stamp) && stamp > 0 ? Math.floor(stamp) : 0;
}

// Normalized values are built key by key in a fixed order, so their JSON is a
// faithful comparison.
export function sameHomeAttentionPreferences(
  first: HomeAttentionPreferences,
  second: HomeAttentionPreferences,
) {
  return JSON.stringify(first) === JSON.stringify(second);
}

function defaultRecord(): HomeAttentionPreferencesRecord {
  return { preferences: normalizeHomeAttentionPreferences(null), updatedAt: 0 };
}

function browserStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Some browsers throw on the mere access when site data is blocked.
    return null;
  }
}

export function readHomeAttentionPreferencesRecord(
  storage: Pick<Storage, 'getItem'> | null = browserStorage(),
): HomeAttentionPreferencesRecord {
  if (!storage) return defaultRecord();
  try {
    const rawValue = storage.getItem(HOME_ATTENTION_STORAGE_KEY);
    if (!rawValue) return defaultRecord();
    const parsed: unknown = JSON.parse(rawValue);
    return {
      preferences: normalizeHomeAttentionPreferences(parsed),
      updatedAt:
        parsed && typeof parsed === 'object'
          ? normalizeHomeAttentionPreferencesStamp((parsed as { updatedAt?: unknown }).updatedAt)
          : 0,
    };
  } catch (error) {
    console.warn('[CasaUI:attention] could not read the stored attention preferences', error);
    return defaultRecord();
  }
}

export function readHomeAttentionPreferences(
  storage: Pick<Storage, 'getItem'> | null = browserStorage(),
): HomeAttentionPreferences {
  return readHomeAttentionPreferencesRecord(storage).preferences;
}

// The stamp sits next to the preferences in the same stored object, so older
// versions of Casa UI still read the value and simply ignore the stamp.
function writeHomeAttentionPreferencesRecord(
  record: HomeAttentionPreferencesRecord,
  storage: Pick<Storage, 'setItem'> | null,
) {
  try {
    storage?.setItem(
      HOME_ATTENTION_STORAGE_KEY,
      JSON.stringify({
        ...record.preferences,
        ...(record.updatedAt > 0 ? { updatedAt: record.updatedAt } : {}),
      }),
    );
  } catch (error) {
    // A full or blocked storage keeps the preferences for this session only.
    console.warn('[CasaUI:attention] could not store the attention preferences', error);
  }
}

export function saveHomeAttentionPreferences(
  preferences: HomeAttentionPreferences,
  storage: Pick<Storage, 'setItem'> | null = browserStorage(),
  updatedAt = Date.now(),
) {
  const normalized = normalizeHomeAttentionPreferences(preferences);
  writeHomeAttentionPreferencesRecord(
    { preferences: normalized, updatedAt: normalizeHomeAttentionPreferencesStamp(updatedAt) },
    storage,
  );
  return normalized;
}

// One value for the whole page: the Home status line, the Activity inbox, the
// Settings page and the Home Assistant sync read and write the same store, and
// it follows other tabs through the storage event. Before this every hook kept
// its own copy, so a change in Settings reached the inbox only after a reload.
let cachedRecord: HomeAttentionPreferencesRecord | null = null;
const listeners = new Set<() => void>();

function currentRecord() {
  if (cachedRecord === null) cachedRecord = readHomeAttentionPreferencesRecord();
  return cachedRecord;
}

function notify() {
  listeners.forEach((listener) => listener());
}

function commit(record: HomeAttentionPreferencesRecord) {
  const previous = currentRecord();
  cachedRecord = record;
  writeHomeAttentionPreferencesRecord(record, browserStorage());
  // A new stamp on the same preferences changes nothing anyone displays.
  if (record.preferences !== previous.preferences) notify();
}

export function getHomeAttentionPreferencesRecord() {
  return currentRecord();
}

export function getHomeAttentionPreferencesSnapshot() {
  return currentRecord().preferences;
}

// A choice made on this device. It is stamped now, strictly after the value it
// replaces even if the clock stepped back, so it wins over every older copy.
export function setHomeAttentionPreferences(next: HomeAttentionPreferences) {
  const current = currentRecord();
  const normalized = normalizeHomeAttentionPreferences(next);
  if (sameHomeAttentionPreferences(normalized, current.preferences)) return current.preferences;
  commit({ preferences: normalized, updatedAt: Math.max(Date.now(), current.updatedAt + 1) });
  return normalized;
}

// The shared copy arriving from Home Assistant: kept with its own stamp, since
// it was chosen then and not now.
export function replaceHomeAttentionPreferencesRecord(record: HomeAttentionPreferencesRecord) {
  const current = currentRecord();
  const preferences = normalizeHomeAttentionPreferences(record.preferences);
  const updatedAt = normalizeHomeAttentionPreferencesStamp(record.updatedAt);
  const unchanged = sameHomeAttentionPreferences(preferences, current.preferences);
  if (unchanged && updatedAt === current.updatedAt) return;
  // Same preferences keep the same object, so nothing re-renders for a stamp.
  commit({ preferences: unchanged ? current.preferences : preferences, updatedAt });
}

// Reads the stored value again, for a change written by another tab.
export function reloadHomeAttentionPreferences() {
  const previous = cachedRecord;
  const stored = readHomeAttentionPreferencesRecord();
  if (previous && sameHomeAttentionPreferences(previous.preferences, stored.preferences)) {
    // Only the stamp can differ; keeping the object avoids a re-render.
    cachedRecord = { preferences: previous.preferences, updatedAt: stored.updatedAt };
    return;
  }
  cachedRecord = stored;
  notify();
}

function handleStorage(event: StorageEvent) {
  // A null key means another tab cleared the whole storage.
  if (event.key === HOME_ATTENTION_STORAGE_KEY || event.key === null) {
    reloadHomeAttentionPreferences();
  }
}

export function subscribeHomeAttentionPreferences(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    if (typeof window !== 'undefined') window.removeEventListener('storage', handleStorage);
    // Nobody follows the storage event any more, so the copy could go stale;
    // the next reader starts again from storage.
    cachedRecord = null;
  };
}

export function useHomeAttentionPreferences() {
  const preferences = useSyncExternalStore(
    subscribeHomeAttentionPreferences,
    getHomeAttentionPreferencesSnapshot,
    getHomeAttentionPreferencesSnapshot,
  );

  const setPreferences = useCallback(
    (
      next:
        | HomeAttentionPreferences
        | ((current: HomeAttentionPreferences) => HomeAttentionPreferences),
    ) => {
      const resolved =
        typeof next === 'function' ? next(getHomeAttentionPreferencesSnapshot()) : next;
      setHomeAttentionPreferences(resolved);
    },
    [],
  );

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_HOME_ATTENTION_PREFERENCES);
  }, [setPreferences]);

  return { preferences, setPreferences, resetPreferences };
}
