// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { alarmModes, describeAlarm } from './alarmModel';
import { liveStreamUrl, pickCameraControls } from './cameraModel';
import { CompactDeviceSheet, compactKindForEntity, hasCompactDetail, type CompactDeviceCommands } from './CompactDeviceSheet';
import { describeLock, findLockSensors } from './lockModel';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

function widget(kind: Widget['kind'], entityId: string, extra: Partial<Widget> = {}): Widget {
  return { id: entityId, kind, title: entityId, entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 }, ...extra };
}

function commands(): CompactDeviceCommands {
  return {
    climate: { onSetpoint: vi.fn(), onPower: vi.fn(), onMode: vi.fn(), onFanMode: vi.fn(), onPreset: vi.fn(), onSwing: vi.fn() },
    light: { onPower: vi.fn(), onBrightness: vi.fn(), onColorTemp: vi.fn(), onColor: vi.fn() },
    fan: { onPower: vi.fn(), onSpeed: vi.fn(), onPreset: vi.fn(), onDirection: vi.fn(), onOscillate: vi.fn() },
    cover: { onOpen: vi.fn(), onStop: vi.fn(), onClose: vi.fn(), onPosition: vi.fn() },
    media: { onPlayPause: vi.fn(), onPrevious: vi.fn(), onNext: vi.fn(), onVolume: vi.fn(), onPower: vi.fn(), onSource: vi.fn() },
    toggleSwitch: vi.fn(),
    toggleRelated: vi.fn(),
    lock: { onLock: vi.fn(), onUnlock: vi.fn(), onOpen: vi.fn() },
    alarm: { onArm: vi.fn(), onDisarm: vi.fn() },
  };
}

function openSheet(target: Widget, states: MockEntityStateMap, entityRegistry: HaEntityRegistryEntry[] = [], handlers = commands()) {
  renderLocalized(
    <CompactDeviceSheet
      widget={target}
      states={states}
      entityRegistry={entityRegistry}
      deviceRegistry={[{ id: 'device-1', name: 'Front door' }]}
      commands={handlers}
      onClose={vi.fn()}
      onShowAllControls={vi.fn()}
    />,
  );
  return { sheet: screen.getByRole('dialog'), handlers };
}

describe('lock model', () => {
  it('offers Unlock on a locked door and Lock on anything else', () => {
    expect(describeLock({ state: 'locked' }).primary).toBe('unlock');
    expect(describeLock({ state: 'unlocked' }).primary).toBe('lock');
    expect(describeLock({ state: 'open' }).primary).toBe('lock');
  });

  it('waits while a command is on its way, whatever state MainBoard wrote', () => {
    const pending = describeLock({ state: 'unlocked', rawAttributes: { __dashboard_pending_lock: 'unlock' } });
    expect(pending.state).toBe('unlocking');
    expect(pending.isBusy).toBe(true);
    expect(pending.primary).toBeNull();
    expect(describeLock({ state: 'locking' }).primary).toBeNull();
  });

  it('offers both directions on a jammed lock, and the latch only when it has one', () => {
    const jammed = describeLock({ state: 'jammed', supportedFeatures: 1 });
    expect(jammed.primary).toBe('lock');
    expect(jammed.secondaryUnlock).toBe(true);
    expect(jammed.canOpen).toBe(false);
    expect(describeLock({ state: 'locked', rawAttributes: { supported_features: 1 } }).canOpen).toBe(true);
    expect(describeLock({ state: 'locked' }).supportsOpen).toBe(false);
  });

  it('finds the battery (diagnostic sensors included) and the door sensor on the lock’s device', () => {
    const states: MockEntityStateMap = {
      'lock.front': { state: 'locked' },
      'sensor.front_battery': { state: '15', numericValue: 15, rawAttributes: { device_class: 'battery' } },
      'binary_sensor.front_door': { state: 'on', rawAttributes: { device_class: 'door' } },
    };
    const registry: HaEntityRegistryEntry[] = [
      { entityId: 'lock.front', deviceId: 'device-1' },
      { entityId: 'sensor.front_battery', deviceId: 'device-1', entityCategory: 'diagnostic', deviceClass: 'battery' },
      { entityId: 'binary_sensor.front_door', deviceId: 'device-1' },
    ];
    expect(findLockSensors({ entityId: 'lock.front', states, entityRegistry: registry })).toEqual({
      battery: { entityId: 'sensor.front_battery', level: 15, low: true },
      door: { entityId: 'binary_sensor.front_door', open: true },
    });
    expect(findLockSensors({ entityId: 'lock.front', states: { 'lock.front': { state: 'locked', rawAttributes: { battery_level: 80 } } }, entityRegistry: [] }))
      .toEqual({ battery: { entityId: undefined, level: 80, low: false }, door: undefined });
  });
});

describe('lock detail', () => {
  const lock = widget('lock', 'lock.front');
  const registry: HaEntityRegistryEntry[] = [
    { entityId: 'lock.front', deviceId: 'device-1' },
    { entityId: 'binary_sensor.front_door', deviceId: 'device-1', name: 'Door contact' },
    { entityId: 'sensor.front_battery', deviceId: 'device-1', name: 'Battery' },
  ];

  it('unlocks through the unlock command only, and never offers the full panel', () => {
    const { sheet, handlers } = openSheet(lock, { 'lock.front': { state: 'locked', supportedFeatures: 1 } }, registry);
    expect(within(sheet).getByText('Locked', { selector: '.cx-sec-state__label' })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Unlock' }));
    expect(handlers.lock?.onUnlock).toHaveBeenCalledTimes(1);
    expect(handlers.lock?.onLock).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open the door' }));
    expect(handlers.lock?.onOpen).toHaveBeenCalledTimes(1);
    expect(within(sheet).queryByRole('button', { name: 'All controls' })).toBeNull();
  });

  it('shows the door and battery once, in its own list', () => {
    const { sheet } = openSheet(
      lock,
      {
        'lock.front': { state: 'unlocked' },
        'binary_sensor.front_door': { state: 'off', rawAttributes: { device_class: 'door' } },
        'sensor.front_battery': { state: '64', numericValue: 64, unit: '%', rawAttributes: { device_class: 'battery' } },
      },
      registry,
    );
    const status = within(sheet).getByRole('heading', { name: 'Status' }).closest('section') as HTMLElement;
    expect(status.textContent).toContain('Door');
    expect(status.textContent).toContain('Closed');
    expect(status.textContent).toContain('64%');
    expect(within(sheet).queryByRole('heading', { name: 'Readings' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Lock' }));
  });

  it('says a jammed lock out loud and offers both directions', () => {
    const { sheet, handlers } = openSheet(lock, { 'lock.front': { state: 'jammed' } });
    expect(within(sheet).getByRole('alert').textContent).toContain('The lock is jammed');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Lock' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Unlock' }));
    expect(handlers.lock?.onLock).toHaveBeenCalledTimes(1);
    expect(handlers.lock?.onUnlock).toHaveBeenCalledTimes(1);
  });

  it('keeps the button busy while a command is on its way', () => {
    const { sheet } = openSheet(lock, { 'lock.front': { state: 'locked', rawAttributes: { __dashboard_pending_lock: 'lock' } } });
    const busy = within(sheet).getByRole('button', { name: 'Locking…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(within(sheet).queryByRole('button', { name: 'Unlock' })).toBeNull();
  });
});

describe('alarm model', () => {
  it('offers the arm modes the panel supports, or the usual three when it does not say', () => {
    expect(alarmModes({ state: 'disarmed', supportedFeatures: 1 | 2 | 32 })).toEqual(['home', 'away', 'vacation']);
    expect(alarmModes({ state: 'disarmed' })).toEqual(['home', 'away', 'night']);
  });

  it('keeps disarm available through the delays and arming closed during them', () => {
    expect(describeAlarm({ state: 'pending' })).toMatchObject({ canDisarm: true, canArm: false, isTransitioning: true, hintKey: 'detail.alarm.pendingHint' });
    expect(describeAlarm({ state: 'arming' })).toMatchObject({ canDisarm: true, canArm: false });
    expect(describeAlarm({ state: 'disarmed' })).toMatchObject({ canDisarm: false, canArm: true });
    expect(describeAlarm({ state: 'armed_night', supportedFeatures: 4 })).toMatchObject({ armedMode: 'night', canDisarm: true });
    expect(describeAlarm({ state: 'triggered' })).toMatchObject({ isTriggered: true, canArm: false, canDisarm: true });
  });
});

describe('alarm detail', () => {
  const alarm = widget('alarm', 'alarm_control_panel.home');

  it('arms in a supported mode and marks the one in use', () => {
    const { sheet, handlers } = openSheet(alarm, { 'alarm_control_panel.home': { state: 'armed_away', supportedFeatures: 1 | 2 | 4 } });
    const modes = within(sheet).getByRole('group', { name: 'Arm' });
    expect(within(modes).getAllByRole('button')).toHaveLength(3);
    expect(within(modes).getByRole('button', { name: 'Arm: Away' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(modes).getByRole('button', { name: 'Arm: Night' }));
    expect(handlers.alarm?.onArm).toHaveBeenCalledWith('night');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Disarm' }));
    expect(handlers.alarm?.onDisarm).toHaveBeenCalledTimes(1);
    expect(within(sheet).queryByRole('button', { name: 'All controls' })).toBeNull();
  });

  it('puts a triggered alarm first, as an alert, with Disarm right under it', () => {
    const { sheet } = openSheet(alarm, { 'alarm_control_panel.home': { state: 'triggered', supportedFeatures: 3 } });
    expect(within(sheet).getByRole('alert').textContent).toContain('The alarm is going off');
    const disarm = within(sheet).getByRole('button', { name: 'Disarm' });
    expect(disarm.getAttribute('data-tone')).toBe('danger');
    for (const mode of within(within(sheet).getByRole('group', { name: 'Arm' })).getAllByRole('button')) {
      expect((mode as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('offers no Disarm while already disarmed', () => {
    const { sheet } = openSheet(alarm, { 'alarm_control_panel.home': { state: 'disarmed', supportedFeatures: 3 } });
    expect(within(sheet).queryByRole('button', { name: 'Disarm' })).toBeNull();
  });
});

describe('camera', () => {
  it('opens the live proxy with the token of the published snapshot', () => {
    expect(liveStreamUrl('/api/camera_proxy/camera.door?token=abc', '/api/camera_proxy_stream/camera.door')).toBe(
      '/api/camera_proxy_stream/camera.door?token=abc',
    );
    expect(liveStreamUrl('https://example.org/still.jpg', '/api/camera_proxy_stream/camera.door')).toBe('/api/camera_proxy_stream/camera.door');
  });

  it('keeps privacy, detection and recording among a camera’s many controls', () => {
    const picked = pickCameraControls([
      { entityId: 'switch.cam_record_to_sd_card', label: 'Record to SD card' },
      { entityId: 'switch.cam_trigger_alarm_on_motion_detection', label: 'Trigger alarm on motion detection' },
      { entityId: 'switch.cam_indicator_led', label: 'Indicator LED' },
      { entityId: 'switch.cam_record_audio', label: 'Record audio' },
      { entityId: 'switch.cam_privacy_zones', label: 'Privacy zones' },
      { entityId: 'select.cam_motion_detection', label: 'Motion detection' },
      { entityId: 'switch.cam_privacy', label: 'Privacy' },
    ]);
    expect(picked.map((item) => item.entityId)).toEqual([
      'switch.cam_privacy',
      'select.cam_motion_detection',
      'switch.cam_record_to_sd_card',
    ]);
  });

  const camera = widget('camera', 'camera.door');
  const cameraStates: MockEntityStateMap = {
    'camera.door': { state: 'idle', supportedFeatures: 3, rawAttributes: { entity_picture: '/api/camera_proxy/camera.door?token=abc' } },
    'switch.door_privacy': { state: 'off', rawAttributes: { friendly_name: 'Front door Privacy' } },
    'switch.door_indicator_led': { state: 'on', rawAttributes: { friendly_name: 'Front door Indicator LED' } },
  };
  const cameraRegistry: HaEntityRegistryEntry[] = [
    { entityId: 'camera.door', deviceId: 'device-1' },
    { entityId: 'switch.door_privacy', deviceId: 'device-1' },
    { entityId: 'switch.door_indicator_led', deviceId: 'device-1', entityCategory: 'config' },
  ];

  it('plays live video while open, falls back to the still frame, and pauses on request', () => {
    const { sheet, handlers } = openSheet(camera, cameraStates, cameraRegistry);
    const image = () => within(sheet).getByRole('img', { name: 'Image from camera.door' }) as HTMLImageElement;
    expect(image().getAttribute('src')).toBe('/api/camera_proxy_stream/camera.door?token=abc');
    expect(within(sheet).getByText('Live')).toBeTruthy();

    fireEvent.error(image());
    expect(image().getAttribute('src')).toBe('/api/camera_proxy/camera.door?token=abc');
    expect(within(sheet).getByText('Latest image')).toBeTruthy();

    const liveToggle = within(sheet).getByRole('button', { name: 'Live video' });
    expect(liveToggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(liveToggle);
    expect(liveToggle.getAttribute('aria-pressed')).toBe('false');
    expect(within(sheet).getByText('Live video paused')).toBeTruthy();

    // Only the camera's own privacy switch, not its configuration switches.
    const options = within(sheet).getByRole('heading', { name: 'Options' }).closest('section') as HTMLElement;
    expect(within(options).getAllByRole('switch').map((toggle) => toggle.getAttribute('aria-label'))).toEqual(['Privacy']);
    fireEvent.click(within(options).getByRole('switch', { name: 'Privacy' }));
    expect(handlers.toggleRelated).toHaveBeenCalledWith('switch.door_privacy', true);
  });

  it('says so when the camera is off instead of an empty frame', () => {
    const { sheet } = openSheet(camera, { 'camera.door': { state: 'off', rawAttributes: { entity_picture: '/api/camera_proxy/camera.door?token=abc' } } });
    expect(within(sheet).getByTestId('camera-view').textContent).toContain('The camera is turned off.');
    expect(within(sheet).queryByRole('img')).toBeNull();
  });

  it('streams nothing once the sheet is gone', () => {
    const { sheet } = openSheet(camera, cameraStates, cameraRegistry);
    expect(within(sheet).getByRole('img', { name: 'Image from camera.door' })).toBeTruthy();
    cleanup();
    expect(document.querySelector('img[src*="camera_proxy"]')).toBeNull();
  });
});

describe('wiring', () => {
  it('gives locks, the alarm and cameras a compact detail, from a card or from an entity alone', () => {
    expect(hasCompactDetail(widget('lock', 'lock.front'))).toBe(true);
    expect(hasCompactDetail(widget('alarm', 'alarm_control_panel.home'))).toBe(true);
    expect(hasCompactDetail(widget('camera', 'camera.door'))).toBe(true);
    expect(compactKindForEntity('lock.front')).toBe('lock');
    expect(compactKindForEntity('alarm_control_panel.home')).toBe('alarm');
    expect(compactKindForEntity('camera.door')).toBe('camera');
  });
});
