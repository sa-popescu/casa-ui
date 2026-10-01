import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

/**
 * Browser storage keys used by releases before 1.0, and the keys their values
 * live under now. Releases before 1.0 kept names inherited from the project
 * Casa UI started from (see NOTICE.md); 1.0 gives every key a Casa UI name.
 *
 * The LEGACY_* names below are only ever read, once per device, by
 * migrateLegacyBrowserStorage(). Nothing else may use them.
 */
export const LEGACY_LANGUAGE_STORAGE_KEY = 'domusui.language.v1';
export const LEGACY_LANGUAGE_HINT_STORAGE_KEY = 'domusui.language.homeAssistantHint.v1';
export const LEGACY_DASHBOARD_CLIENT_ID_SESSION_KEY = 'premium-home.dashboard.client-id.v1';
export const LEGACY_DASHBOARD_EDIT_DRAFT_SESSION_KEY = 'premium-home.dashboard-edit-draft.real.v1';

type StorageKind = 'local' | 'session';

type LegacyKeyMove = {
  storage: StorageKind;
  legacyKey: string;
  key: string;
};

// The current keys are spelled out here rather than imported, so this module
// has no dependency on the features it serves; legacyStorageMigration.test.ts checks
// that they match the constants the features use.
export const LEGACY_BROWSER_STORAGE_MOVES: readonly LegacyKeyMove[] = [
  { storage: 'local', legacyKey: LEGACY_LANGUAGE_STORAGE_KEY, key: 'casaui.language.v1' },
  { storage: 'local', legacyKey: LEGACY_LANGUAGE_HINT_STORAGE_KEY, key: 'casaui.language.homeAssistantHint.v1' },
  { storage: 'session', legacyKey: LEGACY_DASHBOARD_CLIENT_ID_SESSION_KEY, key: 'casaui.dashboard.client-id.v1' },
  { storage: 'session', legacyKey: LEGACY_DASHBOARD_EDIT_DRAFT_SESSION_KEY, key: 'casaui.dashboard-edit-draft.v1' },
];

/**
 * Moves one value from the key an earlier release used to its current key:
 * when the current key holds nothing and the legacy key does, the value is
 * copied over and the legacy key removed. If the copy cannot be written the
 * legacy key stays, so nothing is lost and the next start tries again. A
 * current value always wins; the legacy one is then simply removed.
 */
export function adoptLegacyItem(storage: Storage | null, legacyKey: string, key: string): void {
  if (!storage) return;
  const legacyValue = safeGetItem(storage, legacyKey);
  if (legacyValue === null) return;
  if (safeGetItem(storage, key) === null && !safeSetItem(storage, key, legacyValue)) return;
  safeRemoveItem(storage, legacyKey);
}

/** Runs every move above once, before the app reads any of these keys. */
export function migrateLegacyBrowserStorage(): void {
  for (const move of LEGACY_BROWSER_STORAGE_MOVES) {
    adoptLegacyItem(getSafeStorage(move.storage), move.legacyKey, move.key);
  }
}
