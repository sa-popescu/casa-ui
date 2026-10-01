import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_HOME_ATTENTION_PREFERENCES,
  HOME_ATTENTION_STORAGE_KEY,
  getHomeAttentionPreferencesRecord,
  readHomeAttentionPreferences,
  readHomeAttentionPreferencesRecord,
  reloadHomeAttentionPreferences,
  replaceHomeAttentionPreferencesRecord,
  saveHomeAttentionPreferences,
  setHomeAttentionPreferences,
  useHomeAttentionPreferences,
} from './homeAttentionPreferences';

beforeEach(() => {
  window.localStorage.clear();
  reloadHomeAttentionPreferences();
});
afterEach(cleanup);

describe('homeAttentionPreferences', () => {
  it('persists and reads back the stored preferences', () => {
    saveHomeAttentionPreferences({
      ...DEFAULT_HOME_ATTENTION_PREFERENCES,
      enabled: false,
    });

    expect(readHomeAttentionPreferences().enabled).toBe(false);
    expect(window.localStorage.getItem(HOME_ATTENTION_STORAGE_KEY)).not.toBeNull();
  });

  it('falls back to the defaults when nothing is stored', () => {
    expect(readHomeAttentionPreferences()).toEqual(DEFAULT_HOME_ATTENTION_PREFERENCES);
  });

  it('repairs unsupported thresholds and incomplete categories', () => {
    window.localStorage.setItem(
      HOME_ATTENTION_STORAGE_KEY,
      JSON.stringify({
        enabled: true,
        categories: { battery: false },
        batteryWarningThreshold: 99,
        openingWarningMinutes: 12,
      }),
    );

    expect(readHomeAttentionPreferences()).toEqual({
      ...DEFAULT_HOME_ATTENTION_PREFERENCES,
      categories: {
        ...DEFAULT_HOME_ATTENTION_PREFERENCES.categories,
        battery: false,
      },
    });
  });

  it('reads a value stored before stamps existed as never chosen here', () => {
    window.localStorage.setItem(
      HOME_ATTENTION_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_HOME_ATTENTION_PREFERENCES, openingWarningMinutes: 30 }),
    );

    expect(readHomeAttentionPreferencesRecord()).toEqual({
      preferences: { ...DEFAULT_HOME_ATTENTION_PREFERENCES, openingWarningMinutes: 30 },
      updatedAt: 0,
    });
  });
});

describe('homeAttentionPreferences store', () => {
  it('gives every reader the same value, so Settings and the inbox cannot disagree', () => {
    const settings = renderHook(() => useHomeAttentionPreferences());
    const inbox = renderHook(() => useHomeAttentionPreferences());

    act(() =>
      settings.result.current.setPreferences((current) => ({
        ...current,
        batteryWarningThreshold: 30,
      })),
    );

    expect(inbox.result.current.preferences.batteryWarningThreshold).toBe(30);
    expect(readHomeAttentionPreferences().batteryWarningThreshold).toBe(30);
  });

  it('stamps a choice made here and leaves the stamp alone when nothing changes', () => {
    const before = Date.now();
    setHomeAttentionPreferences({ ...DEFAULT_HOME_ATTENTION_PREFERENCES, enabled: false });
    const stamped = getHomeAttentionPreferencesRecord().updatedAt;

    expect(stamped).toBeGreaterThanOrEqual(before);
    expect(JSON.parse(window.localStorage.getItem(HOME_ATTENTION_STORAGE_KEY) ?? '{}').updatedAt).toBe(stamped);

    setHomeAttentionPreferences({ ...DEFAULT_HOME_ATTENTION_PREFERENCES, enabled: false });
    expect(getHomeAttentionPreferencesRecord().updatedAt).toBe(stamped);
  });

  it('keeps the stamp of a value that came from Home Assistant', () => {
    replaceHomeAttentionPreferencesRecord({
      preferences: { ...DEFAULT_HOME_ATTENTION_PREFERENCES, openingWarningMinutes: 60 },
      updatedAt: 1_000,
    });

    expect(getHomeAttentionPreferencesRecord()).toEqual({
      preferences: { ...DEFAULT_HOME_ATTENTION_PREFERENCES, openingWarningMinutes: 60 },
      updatedAt: 1_000,
    });
    expect(readHomeAttentionPreferencesRecord().updatedAt).toBe(1_000);
  });

  it('restores the recommended preferences as a new choice', () => {
    setHomeAttentionPreferences({ ...DEFAULT_HOME_ATTENTION_PREFERENCES, enabled: false });
    const { result } = renderHook(() => useHomeAttentionPreferences());

    act(() => result.current.resetPreferences());

    expect(result.current.preferences).toEqual(DEFAULT_HOME_ATTENTION_PREFERENCES);
    expect(getHomeAttentionPreferencesRecord().updatedAt).toBeGreaterThan(0);
  });

  it('follows a change written by another tab', () => {
    const { result } = renderHook(() => useHomeAttentionPreferences());
    window.localStorage.setItem(
      HOME_ATTENTION_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_HOME_ATTENTION_PREFERENCES, enabled: false, updatedAt: 5 }),
    );

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: HOME_ATTENTION_STORAGE_KEY }));
    });

    expect(result.current.preferences.enabled).toBe(false);
    expect(getHomeAttentionPreferencesRecord().updatedAt).toBe(5);
  });
});
