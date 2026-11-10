import { afterEach, describe, expect, it } from 'vitest';
import { DASHBOARD_CLIENT_ID_SESSION_KEY } from '../hooks/dashboardLayoutPersistence/dashboardClientId';
import { HOME_ASSISTANT_LANGUAGE_HINT_KEY, LANGUAGE_STORAGE_KEY } from '../i18n/I18nProvider';
import {
  LEGACY_SHARED_HOUSE_CONFIGURATION_SCHEMA,
  SHARED_HOUSE_CONFIGURATION_SCHEMA,
  parseSharedHouseConfiguration,
} from './dashboardConfigurationRepository';
import { DASHBOARD_EDIT_DRAFT_STORAGE_KEY, readDashboardEditDraft } from './dashboardEditDraft';
import {
  DASHBOARD_REVISION_HISTORY_SCHEMA,
  LEGACY_DASHBOARD_REVISION_HISTORY_SCHEMA,
  parseDashboardRevisionHistory,
} from './dashboardRevisionHistory';
import {
  LEGACY_BROWSER_STORAGE_MOVES,
  LEGACY_DASHBOARD_EDIT_DRAFT_SESSION_KEY,
  LEGACY_LANGUAGE_STORAGE_KEY,
  adoptLegacyItem,
  migrateLegacyBrowserStorage,
} from './legacyStorageMigration';

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('migrateLegacyBrowserStorage', () => {
  it('moves each key to the one its feature reads now', () => {
    expect(LEGACY_BROWSER_STORAGE_MOVES.map((move) => move.key)).toEqual([
      LANGUAGE_STORAGE_KEY,
      HOME_ASSISTANT_LANGUAGE_HINT_KEY,
      DASHBOARD_CLIENT_ID_SESSION_KEY,
      DASHBOARD_EDIT_DRAFT_STORAGE_KEY,
    ]);
    for (const move of LEGACY_BROWSER_STORAGE_MOVES) {
      expect(move.legacyKey).not.toBe(move.key);
    }
  });

  it('keeps a language chosen before the update', () => {
    window.localStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, 'ro');
    migrateLegacyBrowserStorage();
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('ro');
    expect(window.localStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY)).toBeNull();
  });

  it('keeps an edit in progress, schema name and all', () => {
    window.sessionStorage.setItem(LEGACY_DASHBOARD_EDIT_DRAFT_SESSION_KEY, JSON.stringify({
      schema: 'premium-home-dashboard-edit-draft',
      version: 1,
      createdAt: 1,
      updatedAt: 2,
      baseRevision: 3,
      dashboard: { storageVersion: 14, sections: [], widgets: [] },
    }));
    migrateLegacyBrowserStorage();
    expect(window.sessionStorage.getItem(LEGACY_DASHBOARD_EDIT_DRAFT_SESSION_KEY)).toBeNull();
    expect(readDashboardEditDraft(window.sessionStorage)).toMatchObject({ baseRevision: 3, createdAt: 1 });
  });

  it('never overwrites a value already under the current key', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');
    window.localStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, 'it');
    adoptLegacyItem(window.localStorage, LEGACY_LANGUAGE_STORAGE_KEY, LANGUAGE_STORAGE_KEY);
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('fr');
    expect(window.localStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY)).toBeNull();
  });

  it('leaves the old key in place when the new one cannot be written', () => {
    const values = new Map<string, string>([[LEGACY_LANGUAGE_STORAGE_KEY, 'it']]);
    const fullStorage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: (key: string) => values.delete(key),
    } as unknown as Storage;
    adoptLegacyItem(fullStorage, LEGACY_LANGUAGE_STORAGE_KEY, LANGUAGE_STORAGE_KEY);
    expect(values.get(LEGACY_LANGUAGE_STORAGE_KEY)).toBe('it');
  });

  it('does nothing without storage or without an old value', () => {
    expect(() => adoptLegacyItem(null, LEGACY_LANGUAGE_STORAGE_KEY, LANGUAGE_STORAGE_KEY)).not.toThrow();
    migrateLegacyBrowserStorage();
    expect(window.localStorage.length).toBe(0);
  });
});

describe('documents saved before 1.0', () => {
  it('reads a layout under the old schema name and returns it under the current one', () => {
    const parsed = parseSharedHouseConfiguration({
      schema: LEGACY_SHARED_HOUSE_CONFIGURATION_SCHEMA,
      version: 1,
      revision: 4,
      updatedAt: '2026-09-30T08:00:00.000Z',
      updatedByUserId: 'owner-1',
      dashboard: { storageVersion: 14, sections: [], widgets: [] },
      security: {},
      rooms: {},
    });
    expect(parsed?.schema).toBe(SHARED_HOUSE_CONFIGURATION_SCHEMA);
    expect(parsed?.revision).toBe(4);
  });

  it('reads an archive under the old schema name and returns it under the current one', () => {
    const parsed = parseDashboardRevisionHistory({
      schema: LEGACY_DASHBOARD_REVISION_HISTORY_SCHEMA,
      version: 1,
      updatedAt: '2026-09-30T08:00:00.000Z',
      entries: [],
    });
    expect(parsed?.schema).toBe(DASHBOARD_REVISION_HISTORY_SCHEMA);
  });

  it('still refuses a schema it never wrote', () => {
    expect(parseDashboardRevisionHistory({
      schema: 'another-history',
      version: 1,
      updatedAt: '2026-09-30T08:00:00.000Z',
      entries: [],
    })).toBeNull();
  });
});
