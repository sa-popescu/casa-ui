import { describe, expect, it } from 'vitest';
import { movedOutOfSettingsTarget, resolveSettingsPagePath, settingsDeviceId } from './settingsRoutes';

describe('resolveSettingsPagePath', () => {
  it('keeps the addresses the page draws, without query, hash or trailing slash', () => {
    expect(resolveSettingsPagePath('/settings/system')).toBe('/settings/system');
    expect(resolveSettingsPagePath('/settings/system/?tab=1')).toBe('/settings/system');
    expect(resolveSettingsPagePath('/settings/data/history#top')).toBe('/settings/data/history');
    expect(resolveSettingsPagePath('/support')).toBe('/support');
    expect(resolveSettingsPagePath('/settings/devices/abc%20123')).toBe('/settings/devices/abc%20123');
  });

  it('opens the hub for no address, a retired page or an unknown one', () => {
    expect(resolveSettingsPagePath(undefined)).toBe('/settings');
    expect(resolveSettingsPagePath('')).toBe('/settings');
    expect(resolveSettingsPagePath('/settings/home')).toBe('/settings');
    expect(resolveSettingsPagePath('/settings/security')).toBe('/settings');
    expect(resolveSettingsPagePath('/settings/whatever')).toBe('/settings');
  });
});

describe('movedOutOfSettingsTarget', () => {
  it('sends the old screens and wall tablet addresses to the Dispozitive page', () => {
    expect(movedOutOfSettingsTarget('/settings/tablet')).toBe('/equipment/this-device');
    expect(movedOutOfSettingsTarget('/settings/casa-devices')).toBe('/equipment');
    expect(movedOutOfSettingsTarget('/settings/casa-devices/tablet 1')).toBe('/equipment/screen/tablet%201');
  });

  it('leaves every other address alone', () => {
    expect(movedOutOfSettingsTarget('/settings')).toBeNull();
    expect(movedOutOfSettingsTarget('/settings/devices')).toBeNull();
  });
});

describe('settingsDeviceId', () => {
  it('decodes the id, and keeps it as written when it is not valid encoding', () => {
    expect(settingsDeviceId('/settings/devices/abc%20123')).toBe('abc 123');
    expect(settingsDeviceId('/settings/devices/50%')).toBe('50%');
  });
});
