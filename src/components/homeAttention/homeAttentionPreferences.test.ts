import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_HOME_ATTENTION_PREFERENCES,
  HOME_ATTENTION_STORAGE_KEY,
  readHomeAttentionPreferences,
  saveHomeAttentionPreferences,
} from './homeAttentionPreferences';

beforeEach(() => window.localStorage.clear());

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
});
