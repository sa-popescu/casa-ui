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
  it('animates the weather with drops on the glass, and outlines tiles that are on, by default', () => {
    expect(readLookPreferences()).toEqual({ weatherScene: 'animated', weatherGlass: true, activeTiles: 'outline' });
    expect(parseLookPreferences('nonsense')).toEqual(DEFAULT_LOOK_PREFERENCES);
  });

  it('keeps what is valid and falls back for the rest', () => {
    expect(parseLookPreferences({ weatherScene: 'still', weatherGlass: 'yes', activeTiles: 'filled' }))
      .toEqual({ weatherScene: 'still', weatherGlass: true, activeTiles: 'filled' });
    expect(parseLookPreferences({ weatherScene: 'sideways', weatherGlass: false, activeTiles: 'glowing' }))
      .toEqual({ weatherScene: 'animated', weatherGlass: false, activeTiles: 'outline' });
  });

  it('stores a change in this browser and reads it back', () => {
    expect(writeLookPreferences({ weatherScene: 'off' })).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(LOOK_PREFERENCES_STORAGE_KEY) ?? '{}'))
      .toEqual({ weatherScene: 'off', weatherGlass: true, activeTiles: 'outline' });
    expect(readLookPreferences().weatherScene).toBe('off');
  });

  it('reads an unreadable stored value as the defaults', () => {
    window.localStorage.setItem(LOOK_PREFERENCES_STORAGE_KEY, '{not json');
    expect(readLookPreferences()).toEqual(DEFAULT_LOOK_PREFERENCES);
  });
});
