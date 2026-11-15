import { useCallback, useSyncExternalStore } from 'react';
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

/**
 * Wall tablet mode: how this one device behaves when it hangs on a wall and
 * stays on all day (idle screensaver, night dimming, a wake sensor, bigger
 * tiles). Stored in this browser only, like the language choice: it is never
 * shared with Home Assistant, other devices or a backup, since a phone and the
 * hallway tablet of the same account want different things.
 */

export const WALL_TABLET_STORAGE_KEY = 'casaui.wallTablet.v1';

export const WALL_TABLET_IDLE_MINUTES = [1, 2, 5, 10] as const;
export type WallTabletIdleMinutes = (typeof WALL_TABLET_IDLE_MINUTES)[number];

/** off: never dim; window: between two clock times; sun: while sun.sun is below the horizon. */
export type WallTabletNightMode = 'off' | 'window' | 'sun';

/** Scenes, scripts, lights and switches can sit on the screensaver as quick buttons. */
export const WALL_TABLET_QUICK_DOMAINS = ['scene', 'script', 'light', 'switch'] as const;
export const WALL_TABLET_MAX_QUICK_BUTTONS = 4;

/** How the screensaver is laid out: the time beside the home, or everything centred in one column. */
export const WALL_TABLET_LAYOUTS = ['side', 'stacked'] as const;
export type WallTabletLayout = (typeof WALL_TABLET_LAYOUTS)[number];

/** The size of the screensaver's clock and of its weather, read from across the room. */
export const WALL_TABLET_SIZES = ['medium', 'large', 'huge'] as const;
export type WallTabletSize = (typeof WALL_TABLET_SIZES)[number];

/**
 * What the screensaver lies on: Bing's photo of the day (where the
 * integration serves it), a live picture of the weather now, or nothing.
 */
export const WALL_TABLET_BACKDROPS = ['photo', 'weather', 'plain'] as const;
export type WallTabletBackdrop = (typeof WALL_TABLET_BACKDROPS)[number];

/** How much the picture is darkened behind the screensaver's clock. */
export const WALL_TABLET_CLOCK_SHADES = ['off', 'soft', 'strong'] as const;
export type WallTabletClockShade = (typeof WALL_TABLET_CLOCK_SHADES)[number];

/**
 * Whose music the screensaver shows while it plays. off: none. device: only
 * what this device plays. house: this device first, then any music player.
 */
export const WALL_TABLET_PLAYER_SCOPES = ['off', 'device', 'house'] as const;
export type WallTabletPlayerScope = (typeof WALL_TABLET_PLAYER_SCOPES)[number];

export type WallTabletSettings = {
  enabled: boolean;
  idleMinutes: WallTabletIdleMinutes;
  nightMode: WallTabletNightMode;
  /** "HH:MM", 24 hours. The window may cross midnight (23:00 to 07:00). */
  nightStart: string;
  nightEnd: string;
  /** A binary_sensor whose "on" wakes the screen and restarts the idle timer. */
  motionEntityId: string | null;
  layout: WallTabletLayout;
  clockSize: WallTabletSize;
  weatherSize: WallTabletSize;
  backdrop: WallTabletBackdrop;
  /** The darker corner the picture fades into behind the clock. */
  clockShade: WallTabletClockShade;
  /**
   * The slow walk of the content and the drift of the photo, for screens that
   * keep a still image. Off: nothing on the screensaver moves.
   */
  movement: boolean;
  /** The player that takes the home's place on the screensaver while music plays. */
  screensaverPlayer: WallTabletPlayerScope;
  /**
   * The same player in one row under the baby monitor. It follows this device
   * whether or not wall tablet mode is on.
   */
  babyMonitorPlayer: boolean;
  showDate: boolean;
  showWeather: boolean;
  showIndoor: boolean;
  /** Today's birthday, name day or anniversary in the family, else the next one. */
  showFamily: boolean;
  showAttention: boolean;
  showBabyButton: boolean;
  quickEntityIds: string[];
  largeTiles: boolean;
};

export const DEFAULT_WALL_TABLET_SETTINGS: Readonly<WallTabletSettings> = {
  enabled: false,
  idleMinutes: 2,
  nightMode: 'window',
  nightStart: '23:00',
  nightEnd: '07:00',
  motionEntityId: null,
  layout: 'side',
  clockSize: 'large',
  weatherSize: 'large',
  backdrop: 'photo',
  clockShade: 'soft',
  movement: false,
  screensaverPlayer: 'house',
  babyMonitorPlayer: true,
  showDate: true,
  showWeather: true,
  showIndoor: true,
  showFamily: true,
  showAttention: true,
  showBabyButton: false,
  quickEntityIds: [],
  largeTiles: true,
};

const CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

export function isClockTime(value: unknown): value is string {
  return typeof value === 'string' && CLOCK_TIME.test(value);
}

export function isQuickButtonEntityId(value: unknown): value is string {
  if (typeof value !== 'string' || !ENTITY_ID.test(value)) return false;
  const domain = value.slice(0, value.indexOf('.'));
  return (WALL_TABLET_QUICK_DOMAINS as readonly string[]).includes(domain);
}

function isMotionEntityId(value: unknown): value is string {
  return typeof value === 'string' && ENTITY_ID.test(value) && value.startsWith('binary_sensor.');
}

function booleanOr(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return (options as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

// Before the weather could be chosen (1.9.0) the screensaver had a switch for
// the photo, showPhoto; a device that saved one keeps what it chose.
function parseBackdrop(source: Record<string, unknown>): WallTabletBackdrop {
  if ((WALL_TABLET_BACKDROPS as readonly unknown[]).includes(source.backdrop)) return source.backdrop as WallTabletBackdrop;
  if (typeof source.showPhoto === 'boolean') return source.showPhoto ? 'photo' : 'plain';
  return DEFAULT_WALL_TABLET_SETTINGS.backdrop;
}

/**
 * Settings from whatever was stored: every field is checked on its own, so an
 * older or hand-edited value keeps what is valid and falls back for the rest.
 */
export function parseWallTabletSettings(raw: unknown): WallTabletSettings {
  const defaults = DEFAULT_WALL_TABLET_SETTINGS;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...defaults, quickEntityIds: [] };
  const source = raw as Record<string, unknown>;
  const idleMinutes = (WALL_TABLET_IDLE_MINUTES as readonly unknown[]).includes(source.idleMinutes)
    ? (source.idleMinutes as WallTabletIdleMinutes)
    : defaults.idleMinutes;
  const nightMode =
    source.nightMode === 'off' || source.nightMode === 'window' || source.nightMode === 'sun'
      ? source.nightMode
      : defaults.nightMode;
  const quickEntityIds = Array.isArray(source.quickEntityIds)
    ? [...new Set(source.quickEntityIds.filter(isQuickButtonEntityId))].slice(0, WALL_TABLET_MAX_QUICK_BUTTONS)
    : [];
  return {
    enabled: booleanOr(source.enabled, defaults.enabled),
    idleMinutes,
    nightMode,
    nightStart: isClockTime(source.nightStart) ? source.nightStart : defaults.nightStart,
    nightEnd: isClockTime(source.nightEnd) ? source.nightEnd : defaults.nightEnd,
    motionEntityId: isMotionEntityId(source.motionEntityId) ? source.motionEntityId : null,
    layout: oneOf(WALL_TABLET_LAYOUTS, source.layout, defaults.layout),
    clockSize: oneOf(WALL_TABLET_SIZES, source.clockSize, defaults.clockSize),
    weatherSize: oneOf(WALL_TABLET_SIZES, source.weatherSize, defaults.weatherSize),
    backdrop: parseBackdrop(source),
    clockShade: oneOf(WALL_TABLET_CLOCK_SHADES, source.clockShade, defaults.clockShade),
    movement: booleanOr(source.movement, defaults.movement),
    screensaverPlayer: oneOf(WALL_TABLET_PLAYER_SCOPES, source.screensaverPlayer, defaults.screensaverPlayer),
    babyMonitorPlayer: booleanOr(source.babyMonitorPlayer, defaults.babyMonitorPlayer),
    showDate: booleanOr(source.showDate, defaults.showDate),
    showWeather: booleanOr(source.showWeather, defaults.showWeather),
    showIndoor: booleanOr(source.showIndoor, defaults.showIndoor),
    showFamily: booleanOr(source.showFamily, defaults.showFamily),
    showAttention: booleanOr(source.showAttention, defaults.showAttention),
    showBabyButton: booleanOr(source.showBabyButton, defaults.showBabyButton),
    quickEntityIds,
    largeTiles: booleanOr(source.largeTiles, defaults.largeTiles),
  };
}

// The last value read, kept while the stored text is the same, so that
// useSyncExternalStore gets the same object back between changes.
let cachedRaw: string | null | undefined;
let cachedSettings: WallTabletSettings = parseWallTabletSettings(null);
const listeners = new Set<() => void>();

function parseStoredText(text: string | null): WallTabletSettings {
  if (!text) return parseWallTabletSettings(null);
  try {
    return parseWallTabletSettings(JSON.parse(text));
  } catch {
    // Unreadable: the defaults, and the next change writes a clean value.
    return parseWallTabletSettings(null);
  }
}

/** This device's settings. Storage blocked or empty: the defaults (tablet mode off). */
export function readWallTabletSettings(storage: Storage | null = getSafeStorage()): WallTabletSettings {
  const text = safeGetItem(storage, WALL_TABLET_STORAGE_KEY);
  if (text !== cachedRaw) {
    cachedRaw = text;
    cachedSettings = parseStoredText(text);
  }
  return cachedSettings;
}

function notify() {
  listeners.forEach((listener) => listener());
}

/**
 * Saves a change. Returns false when the browser refused to store it; the
 * change still applies until the page is reloaded.
 */
export function writeWallTabletSettings(
  patch: Partial<WallTabletSettings>,
  storage: Storage | null = getSafeStorage(),
): boolean {
  const next = parseWallTabletSettings({ ...readWallTabletSettings(storage), ...patch });
  const text = JSON.stringify(next);
  const saved = safeSetItem(storage, WALL_TABLET_STORAGE_KEY, text);
  // Kept in memory either way, so the switch does not snap back.
  cachedRaw = saved ? text : safeGetItem(storage, WALL_TABLET_STORAGE_KEY);
  cachedSettings = next;
  notify();
  return saved;
}

/** Forgets this device's choice (tests, a reset). */
export function clearWallTabletSettings(storage: Storage | null = getSafeStorage()) {
  safeRemoveItem(storage, WALL_TABLET_STORAGE_KEY);
  cachedRaw = undefined;
  cachedSettings = parseWallTabletSettings(null);
  notify();
}

export function subscribeWallTabletSettings(listener: () => void) {
  listeners.add(listener);
  // Another tab of the same browser changed it.
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === WALL_TABLET_STORAGE_KEY) listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', handleStorage);
  };
}

function readSnapshot() {
  return readWallTabletSettings();
}

/** The settings and a way to change some of them. */
export function useWallTabletSettings(): [WallTabletSettings, (patch: Partial<WallTabletSettings>) => void] {
  const settings = useSyncExternalStore(subscribeWallTabletSettings, readSnapshot, readSnapshot);
  const update = useCallback((patch: Partial<WallTabletSettings>) => {
    writeWallTabletSettings(patch);
  }, []);
  return [settings, update];
}
