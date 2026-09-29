import { beforeEach, describe, expect, it } from 'vitest';
import {
  EMPTY_SECURITY_PRESENTATION,
  SECURITY_BROWSER_STORAGE_KEYS,
  applyHiddenEntitiesByRoomPatch,
  applySecurityPresentationPatch,
  decideSharedSetting,
  diffHiddenEntitiesByRoom,
  diffSecurityPresentation,
  isHiddenEntitiesByRoomEmpty,
  isSecurityPresentationEmpty,
  readBrowserSecurityPresentation,
  toSharedSettingPublishResult,
  writeBrowserSecurityPresentation,
} from './sharedPresentationSettings';

const isListEmpty = (value: string[]) => value.length === 0;

describe('decideSharedSetting', () => {
  it('keeps the browser copy while the house configuration is out of reach', () => {
    expect(decideSharedSetting({ shared: null, browser: ['a'], isEmpty: isListEmpty, adopted: false, canPublish: true }))
      .toEqual({ kind: 'browser' });
  });

  it('migrates the browser copy once when the house has none and the user may write', () => {
    expect(decideSharedSetting({ shared: [], browser: ['a'], isEmpty: isListEmpty, adopted: false, canPublish: true }))
      .toEqual({ kind: 'migrate', value: ['a'] });
  });

  it('shows the empty house value without adopting it when the user may not write', () => {
    expect(decideSharedSetting({ shared: [], browser: ['a'], isEmpty: isListEmpty, adopted: false, canPublish: false }))
      .toEqual({ kind: 'shared', value: [], adopt: false });
  });

  it('lets the house win once this browser has adopted it, even when it is empty', () => {
    expect(decideSharedSetting({ shared: [], browser: ['stale'], isEmpty: isListEmpty, adopted: true, canPublish: true }))
      .toEqual({ kind: 'shared', value: [], adopt: true });
  });

  it('takes a house value that already exists over the browser copy', () => {
    expect(decideSharedSetting({ shared: ['house'], browser: ['local'], isEmpty: isListEmpty, adopted: false, canPublish: true }))
      .toEqual({ kind: 'shared', value: ['house'], adopt: true });
  });
});

describe('security browser copy', () => {
  beforeEach(() => window.localStorage.clear());

  it('reads the legacy formats the page wrote over time', () => {
    window.localStorage.setItem(SECURITY_BROWSER_STORAGE_KEYS.alarmEntityId, ' alarm_control_panel.home ');
    window.localStorage.setItem(SECURITY_BROWSER_STORAGE_KEYS.visibleSensorEntityIds, '[]');
    window.localStorage.setItem(
      SECURITY_BROWSER_STORAGE_KEYS.visibleCameraEntityIds,
      JSON.stringify({ version: 2, mode: 'custom', ids: [] }),
    );
    expect(readBrowserSecurityPresentation(window.localStorage)).toEqual({
      alarmEntityId: 'alarm_control_panel.home',
      // A bare empty array could be written while HA was loading: automatic.
      visibleSensorEntityIds: null,
      // A v2 empty list is a deliberate choice.
      visibleCameraEntityIds: [],
    });
  });

  it('treats a corrupt entry as automatic discovery', () => {
    window.localStorage.setItem(SECURITY_BROWSER_STORAGE_KEYS.visibleSensorEntityIds, '{not json');
    expect(readBrowserSecurityPresentation(window.localStorage).visibleSensorEntityIds).toBeNull();
  });

  it('round-trips a mirrored house value and clears keys that went back to automatic', () => {
    writeBrowserSecurityPresentation(window.localStorage, {
      alarmEntityId: 'alarm_control_panel.home',
      visibleSensorEntityIds: ['binary_sensor.door', 'binary_sensor.door'],
      visibleCameraEntityIds: null,
    });
    expect(readBrowserSecurityPresentation(window.localStorage)).toEqual({
      alarmEntityId: 'alarm_control_panel.home',
      visibleSensorEntityIds: ['binary_sensor.door'],
      visibleCameraEntityIds: null,
    });

    writeBrowserSecurityPresentation(window.localStorage, EMPTY_SECURITY_PRESENTATION);
    expect(window.localStorage.getItem(SECURITY_BROWSER_STORAGE_KEYS.alarmEntityId)).toBeNull();
    expect(window.localStorage.getItem(SECURITY_BROWSER_STORAGE_KEYS.visibleSensorEntityIds)).toBeNull();
  });

  it('recognises a house with no security choices at all', () => {
    expect(isSecurityPresentationEmpty(EMPTY_SECURITY_PRESENTATION)).toBe(true);
    expect(isSecurityPresentationEmpty({ ...EMPTY_SECURITY_PRESENTATION, visibleCameraEntityIds: [] })).toBe(false);
  });
});

describe('security diff and patch', () => {
  it('sends only the fields this device changed, so another device keeps its change', () => {
    const base = { alarmEntityId: 'alarm_control_panel.home', visibleSensorEntityIds: null, visibleCameraEntityIds: null };
    const next = { ...base, visibleSensorEntityIds: ['binary_sensor.door'] };
    const patch = diffSecurityPresentation(base, next);
    expect(patch).toEqual({ visibleSensorEntityIds: ['binary_sensor.door'] });

    const newerHouse = { ...base, visibleCameraEntityIds: ['camera.garden'] };
    expect(applySecurityPresentationPatch(newerHouse, patch)).toEqual({
      alarmEntityId: 'alarm_control_panel.home',
      visibleSensorEntityIds: ['binary_sensor.door'],
      visibleCameraEntityIds: ['camera.garden'],
    });
  });

  it('migrates every field the browser had when the house was empty', () => {
    const browser = { alarmEntityId: 'alarm_control_panel.home', visibleSensorEntityIds: [], visibleCameraEntityIds: null };
    expect(diffSecurityPresentation(EMPTY_SECURITY_PRESENTATION, browser)).toEqual({
      alarmEntityId: 'alarm_control_panel.home',
      visibleSensorEntityIds: [],
    });
  });
});

describe('hidden devices per room', () => {
  it('diffs and patches per room, removing rooms that no longer hide anything', () => {
    const base = { kitchen: ['light.a'], office: ['light.b'] };
    const next = { kitchen: ['light.a', 'light.c'] };
    const patch = diffHiddenEntitiesByRoom(base, next);
    expect(patch).toEqual({ kitchen: ['light.a', 'light.c'], office: null });

    // Another device hid something in the bedroom meanwhile: it survives.
    const newerHouse = { ...base, bedroom: ['switch.fan'] };
    expect(applyHiddenEntitiesByRoomPatch(newerHouse, patch)).toEqual({
      kitchen: ['light.a', 'light.c'],
      bedroom: ['switch.fan'],
    });
  });

  it('treats rooms with empty lists as nothing hidden', () => {
    expect(isHiddenEntitiesByRoomEmpty({})).toBe(true);
    expect(isHiddenEntitiesByRoomEmpty({ kitchen: [] })).toBe(true);
    expect(isHiddenEntitiesByRoomEmpty({ kitchen: ['light.a'] })).toBe(false);
  });
});

describe('toSharedSettingPublishResult', () => {
  it('maps the persistence result without trusting its shape', () => {
    expect(toSharedSettingPublishResult({ ok: true, savedAt: 1 })).toEqual({ ok: true });
    expect(toSharedSettingPublishResult({ ok: false, code: 'server_conflict' })).toEqual({ ok: false, code: 'server_conflict' });
    expect(toSharedSettingPublishResult(undefined)).toEqual({ ok: false, code: undefined });
  });
});
