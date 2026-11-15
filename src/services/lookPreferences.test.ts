import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLookPreferences,
  DEFAULT_LOOK_PREFERENCES,
  LOOK_PREFERENCES_STORAGE_KEY,
  parseLookPreferences,
  readLookPreferences,
  writeLookPreferences,
} from './lookPreferences';

afterEach(() => {
  clearLookPreferences();
  window.localStorage.clear();
});

describe('lookPreferences', () => {
  it('animates the weather with drops on the glass by default', () => {
    expect(readLookPreferences()).toEqual({ weatherScene: 'animated', weatherGlass: true });
    expect(parseLookPreferences('nonsense')).toEqual(DEFAULT_LOOK_PREFERENCES);
  });

  it('keeps what is valid and falls back for the rest', () => {
    expect(parseLookPreferences({ weatherScene: 'still', weatherGlass: 'yes' })).toEqual({ weatherScene: 'still', weatherGlass: true });
    expect(parseLookPreferences({ weatherScene: 'sideways', weatherGlass: false })).toEqual({ weatherScene: 'animated', weatherGlass: false });
  });

  it('stores a change in this browser and reads it back', () => {
    expect(writeLookPreferences({ weatherScene: 'off' })).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(LOOK_PREFERENCES_STORAGE_KEY) ?? '{}')).toEqual({ weatherScene: 'off', weatherGlass: true });
    expect(readLookPreferences().weatherScene).toBe('off');
  });

  it('reads an unreadable stored value as the defaults', () => {
    window.localStorage.setItem(LOOK_PREFERENCES_STORAGE_KEY, '{not json');
    expect(readLookPreferences()).toEqual(DEFAULT_LOOK_PREFERENCES);
  });
});
