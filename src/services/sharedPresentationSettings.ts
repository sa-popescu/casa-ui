import type {
  SecurityPresentationConfiguration,
} from './dashboardConfigurationRepository';
import { createCanonicalJsonFingerprint } from './dashboardPersistenceProjection';
import { safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

/**
 * Settings that belong to the house, not to one browser.
 *
 * The security page's alarm and visible sensors/cameras, and the devices hidden
 * in each room, used to live only in localStorage, so every tablet and phone of
 * the household showed something different. Home Assistant's shared house
 * configuration is now the authority. The browser keeps a mirror of it, which
 * is what the page shows while that configuration is out of reach, and its old
 * copy is published once when the house has none yet.
 */

export type HiddenEntitiesByRoom = Record<string, string[]>;

/** `code` explains a failure, using the persistence layer's error codes. */
export type SharedSettingPublishResult = { ok: boolean; code?: string };

/** What a page should do with one setting, given the house and browser copies. */
export type SharedSettingDecision<T> =
  /** No house configuration is reachable: the browser copy stands in. */
  | { kind: 'browser' }
  /** Show the house value; `adopt` also mirrors it and ends the migration. */
  | { kind: 'shared'; value: T; adopt: boolean }
  /** The house has nothing yet and this browser has something: publish it. */
  | { kind: 'migrate'; value: T };

export const SECURITY_BROWSER_STORAGE_KEYS = Object.freeze({
  alarmEntityId: 'ha.dashboard.security.alarmEntityId',
  visibleSensorEntityIds: 'ha.dashboard.security.visibleSensorEntityIds',
  visibleCameraEntityIds: 'ha.dashboard.security.visibleCameraEntityIds',
});

/**
 * Set once a browser has either published its copy or taken the house value.
 * From then on the house wins, even when it is empty: an empty list may be a
 * deliberate choice made on another device, and a stale browser copy must not
 * bring back what someone removed.
 */
export const SECURITY_SHARED_ADOPTION_MARKER_KEY = 'ha.dashboard.security.sharedConfigurationAdopted.v1';
export const ROOMS_HIDDEN_ENTITIES_ADOPTION_MARKER_KEY = 'ha.dashboard.rooms.hiddenEntitiesByRoom.sharedAdopted.v1';

export const EMPTY_SECURITY_PRESENTATION: SecurityPresentationConfiguration = Object.freeze({
  alarmEntityId: null,
  visibleSensorEntityIds: null,
  visibleCameraEntityIds: null,
});

export function decideSharedSetting<T>({
  shared,
  browser,
  isEmpty,
  adopted,
  canPublish,
}: {
  shared: T | null;
  browser: T;
  isEmpty: (value: T) => boolean;
  adopted: boolean;
  canPublish: boolean;
}): SharedSettingDecision<T> {
  if (shared === null) return { kind: 'browser' };
  if (adopted || !isEmpty(shared) || isEmpty(browser)) {
    return { kind: 'shared', value: shared, adopt: true };
  }
  // The house is empty and this browser is not. Only someone allowed to write
  // the house configuration can migrate; anyone else sees the house value and
  // keeps the browser copy for a later session that can publish it.
  return canPublish ? { kind: 'migrate', value: browser } : { kind: 'shared', value: shared, adopt: false };
}

export function readAdoptionMarker(storage: Storage | null, key: string): boolean {
  return safeGetItem(storage, key) === '1';
}

export function writeAdoptionMarker(storage: Storage | null, key: string): void {
  safeSetItem(storage, key, '1');
}

/** Maps the persistence hook's save result onto the page-level contract. */
export function toSharedSettingPublishResult(result: unknown): SharedSettingPublishResult {
  if (result && typeof result === 'object' && (result as { ok?: unknown }).ok === true) return { ok: true };
  const code = result && typeof result === 'object' ? (result as { code?: unknown }).code : undefined;
  return { ok: false, code: typeof code === 'string' ? code : undefined };
}

// ---------------------------------------------------------------------------
// Security

export function normalizeEntityIdList(values: readonly unknown[]): string[] {
  return [...new Set(values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean))];
}

function normalizeOptionalEntityIdList(values: readonly unknown[] | null): string[] | null {
  return values === null ? null : normalizeEntityIdList(values);
}

function normalizeAlarmEntityId(value: string | null): string | null {
  return typeof value === 'string' ? value.trim() || null : null;
}

export function normalizeSecurityPresentation(
  value: SecurityPresentationConfiguration,
): SecurityPresentationConfiguration {
  return {
    alarmEntityId: normalizeAlarmEntityId(value.alarmEntityId),
    visibleSensorEntityIds: normalizeOptionalEntityIdList(value.visibleSensorEntityIds),
    visibleCameraEntityIds: normalizeOptionalEntityIdList(value.visibleCameraEntityIds),
  };
}

/** Nothing chosen at all: automatic alarm, automatic sensors and cameras. */
export function isSecurityPresentationEmpty(value: SecurityPresentationConfiguration): boolean {
  return value.alarmEntityId === null &&
    value.visibleSensorEntityIds === null &&
    value.visibleCameraEntityIds === null;
}

export function isSameSecurityPresentation(
  left: SecurityPresentationConfiguration,
  right: SecurityPresentationConfiguration,
): boolean {
  return createCanonicalJsonFingerprint(normalizeSecurityPresentation(left)) ===
    createCanonicalJsonFingerprint(normalizeSecurityPresentation(right));
}

/**
 * Reads the list format this page has written over time. A bare array is the
 * old format, where an empty list could be written while Home Assistant was
 * still loading, so it means automatic discovery; v2 records a real choice.
 */
function parseBrowserEntitySelection(raw: string | null): string[] | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const legacyIds = normalizeEntityIdList(parsed);
      return legacyIds.length > 0 ? legacyIds : null;
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as { version?: unknown }).version === 2 &&
      (parsed as { mode?: unknown }).mode === 'custom'
    ) {
      const ids = (parsed as { ids?: unknown }).ids;
      return normalizeEntityIdList(Array.isArray(ids) ? ids : []);
    }
    return null;
  } catch {
    // A corrupt entry is the same as no choice: fall back to discovery.
    return null;
  }
}

export function readBrowserSecurityPresentation(storage: Storage | null): SecurityPresentationConfiguration {
  return {
    alarmEntityId: normalizeAlarmEntityId(safeGetItem(storage, SECURITY_BROWSER_STORAGE_KEYS.alarmEntityId)),
    visibleSensorEntityIds: parseBrowserEntitySelection(
      safeGetItem(storage, SECURITY_BROWSER_STORAGE_KEYS.visibleSensorEntityIds),
    ),
    visibleCameraEntityIds: parseBrowserEntitySelection(
      safeGetItem(storage, SECURITY_BROWSER_STORAGE_KEYS.visibleCameraEntityIds),
    ),
  };
}

function writeBrowserEntitySelection(storage: Storage | null, key: string, ids: string[] | null) {
  if (ids === null) {
    safeRemoveItem(storage, key);
    return;
  }
  safeSetItem(storage, key, JSON.stringify({ version: 2, mode: 'custom', ids: normalizeEntityIdList(ids) }));
}

export function writeBrowserSecurityPresentation(
  storage: Storage | null,
  value: SecurityPresentationConfiguration,
): void {
  const alarmEntityId = normalizeAlarmEntityId(value.alarmEntityId);
  if (alarmEntityId) safeSetItem(storage, SECURITY_BROWSER_STORAGE_KEYS.alarmEntityId, alarmEntityId);
  else safeRemoveItem(storage, SECURITY_BROWSER_STORAGE_KEYS.alarmEntityId);
  writeBrowserEntitySelection(storage, SECURITY_BROWSER_STORAGE_KEYS.visibleSensorEntityIds, value.visibleSensorEntityIds);
  writeBrowserEntitySelection(storage, SECURITY_BROWSER_STORAGE_KEYS.visibleCameraEntityIds, value.visibleCameraEntityIds);
}

/**
 * Only the fields this device changed. Applying them onto the newest house copy
 * keeps a change another device made to a different field in the meantime.
 */
export function diffSecurityPresentation(
  base: SecurityPresentationConfiguration,
  next: SecurityPresentationConfiguration,
): Partial<SecurityPresentationConfiguration> {
  const normalizedBase = normalizeSecurityPresentation(base);
  const normalizedNext = normalizeSecurityPresentation(next);
  const patch: Partial<SecurityPresentationConfiguration> = {};
  if (normalizedBase.alarmEntityId !== normalizedNext.alarmEntityId) {
    patch.alarmEntityId = normalizedNext.alarmEntityId;
  }
  for (const field of ['visibleSensorEntityIds', 'visibleCameraEntityIds'] as const) {
    if (createCanonicalJsonFingerprint(normalizedBase[field]) !== createCanonicalJsonFingerprint(normalizedNext[field])) {
      patch[field] = normalizedNext[field];
    }
  }
  return patch;
}

export function applySecurityPresentationPatch(
  current: SecurityPresentationConfiguration,
  patch: Partial<SecurityPresentationConfiguration>,
): SecurityPresentationConfiguration {
  return normalizeSecurityPresentation({ ...current, ...patch });
}

// ---------------------------------------------------------------------------
// Rooms

/** Trimmed room ids, unique entity ids, and no room left with an empty list. */
export function normalizeHiddenEntitiesByRoom(value: HiddenEntitiesByRoom): HiddenEntitiesByRoom {
  const normalized: HiddenEntitiesByRoom = {};
  for (const [roomId, entityIds] of Object.entries(value)) {
    const normalizedRoomId = roomId.trim();
    const normalizedIds = Array.isArray(entityIds) ? normalizeEntityIdList(entityIds) : [];
    if (normalizedRoomId && normalizedIds.length > 0) normalized[normalizedRoomId] = normalizedIds;
  }
  return normalized;
}

export function isHiddenEntitiesByRoomEmpty(value: HiddenEntitiesByRoom): boolean {
  return Object.keys(normalizeHiddenEntitiesByRoom(value)).length === 0;
}

export function isSameHiddenEntitiesByRoom(left: HiddenEntitiesByRoom, right: HiddenEntitiesByRoom): boolean {
  return createCanonicalJsonFingerprint(normalizeHiddenEntitiesByRoom(left)) ===
    createCanonicalJsonFingerprint(normalizeHiddenEntitiesByRoom(right));
}

/** Per room: the new hidden list, or null when the room no longer hides anything. */
export function diffHiddenEntitiesByRoom(
  base: HiddenEntitiesByRoom,
  next: HiddenEntitiesByRoom,
): Record<string, string[] | null> {
  const normalizedBase = normalizeHiddenEntitiesByRoom(base);
  const normalizedNext = normalizeHiddenEntitiesByRoom(next);
  const patch: Record<string, string[] | null> = {};
  for (const roomId of new Set([...Object.keys(normalizedBase), ...Object.keys(normalizedNext)])) {
    const before = normalizedBase[roomId] ?? null;
    const after = normalizedNext[roomId] ?? null;
    if (createCanonicalJsonFingerprint(before) !== createCanonicalJsonFingerprint(after)) patch[roomId] = after;
  }
  return patch;
}

export function applyHiddenEntitiesByRoomPatch(
  current: HiddenEntitiesByRoom,
  patch: Record<string, string[] | null>,
): HiddenEntitiesByRoom {
  const next: HiddenEntitiesByRoom = { ...normalizeHiddenEntitiesByRoom(current) };
  for (const [roomId, entityIds] of Object.entries(patch)) {
    if (entityIds === null || entityIds.length === 0) delete next[roomId];
    else next[roomId] = entityIds;
  }
  return normalizeHiddenEntitiesByRoom(next);
}
