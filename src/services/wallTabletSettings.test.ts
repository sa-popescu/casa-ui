// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearWallTabletSettings,
  DEFAULT_WALL_TABLET_SETTINGS,
  parseWallTabletSettings,
  readWallTabletSettings,
  useWallTabletSettings,
  WALL_TABLET_STORAGE_KEY,
  writeWallTabletSettings,
} from './wallTabletSettings';

afterEach(() => {
  cleanup();
  clearWallTabletSettings();
  window.localStorage.clear();
});

describe('parseWallTabletSettings', () => {
  it('starts with tablet mode off and the documented defaults', () => {
    expect(parseWallTabletSettings(null)).toEqual(DEFAULT_WALL_TABLET_SETTINGS);
    expect(DEFAULT_WALL_TABLET_SETTINGS).toMatchObject({
      enabled: false,
      idleMinutes: 2,
      nightMode: 'window',
      nightStart: '23:00',
      nightEnd: '07:00',
      motionEntityId: null,
      quickEntityIds: [],
      // Nothing on the screensaver moves, and the clock gets its darker corner.
      movement: false,
      clockShade: 'soft',
      // The music that plays shows on the screensaver and under the baby camera.
      screensaverPlayer: 'house',
      babyMonitorPlayer: true,
      // The family's day shows on the screensaver until it is switched off.
      showFamily: true,
    });
  });

  it('reads the movement and the shade behind the clock, and refuses a shade it does not know', () => {
    expect(parseWallTabletSettings({ movement: true, clockShade: 'strong' })).toMatchObject({ movement: true, clockShade: 'strong' });
    expect(parseWallTabletSettings({ movement: 'yes', clockShade: 'black' })).toMatchObject({ movement: false, clockShade: 'soft' });
    expect(parseWallTabletSettings({ screensaverPlayer: 'device', babyMonitorPlayer: false })).toMatchObject({
      screensaverPlayer: 'device',
      babyMonitorPlayer: false,
    });
    expect(parseWallTabletSettings({ screensaverPlayer: 'street' }).screensaverPlayer).toBe('house');
    expect(parseWallTabletSettings({ showFamily: 'no' }).showFamily).toBe(true);
  });

  it('reads the background, and a device that saved the old photo switch keeps its choice', () => {
    expect(parseWallTabletSettings(null).backdrop).toBe('photo');
    expect(parseWallTabletSettings({ backdrop: 'weather' }).backdrop).toBe('weather');
    expect(parseWallTabletSettings({ backdrop: 'aquarium' }).backdrop).toBe('photo');
    expect(parseWallTabletSettings({ showPhoto: false }).backdrop).toBe('plain');
    expect(parseWallTabletSettings({ showPhoto: true }).backdrop).toBe('photo');
    // A choice made since wins over the old switch, which is no longer written.
    expect(parseWallTabletSettings({ showPhoto: false, backdrop: 'weather' })).not.toHaveProperty('showPhoto');
    expect(parseWallTabletSettings({ showPhoto: false, backdrop: 'weather' }).backdrop).toBe('weather');
  });

  it('keeps each valid field and falls back for the others', () => {
    const parsed = parseWallTabletSettings({
      enabled: true,
      idleMinutes: 3,
      nightMode: 'moon',
      nightStart: '22:30',
      nightEnd: '7:00',
      motionEntityId: 'sensor.hall_motion',
      showWeather: 'yes',
      largeTiles: false,
      layout: 'stacked',
      clockSize: 'giant',
      weatherSize: 'huge',
      showDate: false,
      showFamily: false,
    });
    expect(parsed).toMatchObject({ layout: 'stacked', clockSize: 'large', weatherSize: 'huge', showDate: false, showFamily: false });
    expect(parsed.enabled).toBe(true);
    // 3 is not one of 1, 2, 5, 10.
    expect(parsed.idleMinutes).toBe(2);
    expect(parsed.nightMode).toBe('window');
    expect(parsed.nightStart).toBe('22:30');
    expect(parsed.nightEnd).toBe('07:00');
    // Only a binary sensor can wake the screen.
    expect(parsed.motionEntityId).toBeNull();
    expect(parsed.showWeather).toBe(true);
    expect(parsed.largeTiles).toBe(false);
  });

  it('keeps at most four distinct scenes, scripts, lights or switches as quick buttons', () => {
    const parsed = parseWallTabletSettings({
      quickEntityIds: [
        'scene.evening',
        'scene.evening',
        'lock.front_door',
        'light.hall',
        'script.good_night',
        'switch.kettle',
        'light.kitchen',
        42,
      ],
    });
    expect(parsed.quickEntityIds).toEqual(['scene.evening', 'light.hall', 'script.good_night', 'switch.kettle']);
  });
});

describe('device storage', () => {
  it('is stored on this device only, under its own key', () => {
    expect(readWallTabletSettings().enabled).toBe(false);
    expect(writeWallTabletSettings({ enabled: true, idleMinutes: 5 })).toBe(true);
    const stored = JSON.parse(window.localStorage.getItem(WALL_TABLET_STORAGE_KEY) ?? '{}');
    expect(stored).toMatchObject({ enabled: true, idleMinutes: 5 });
    expect(readWallTabletSettings()).toMatchObject({ enabled: true, idleMinutes: 5 });
  });

  it('reads an unreadable value as the defaults', () => {
    window.localStorage.setItem(WALL_TABLET_STORAGE_KEY, '{not json');
    expect(readWallTabletSettings()).toEqual(DEFAULT_WALL_TABLET_SETTINGS);
  });

  it('keeps a change for the session when the browser refuses to store it', () => {
    const refusing = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
      removeItem: () => undefined,
    } as unknown as Storage;
    expect(writeWallTabletSettings({ enabled: true }, refusing)).toBe(false);
    expect(readWallTabletSettings(refusing).enabled).toBe(true);
  });

  it('gives the hook the same object until something changes, then the new one', () => {
    const { result } = renderHook(() => useWallTabletSettings());
    const first = result.current[0];
    expect(first.enabled).toBe(false);
    act(() => result.current[1]({ enabled: true, largeTiles: false }));
    expect(result.current[0]).not.toBe(first);
    expect(result.current[0]).toMatchObject({ enabled: true, largeTiles: false });
  });
});
