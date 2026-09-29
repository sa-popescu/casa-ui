// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { describeAlarm } from './alarmModel';
import {
  buildCameraEventsRequest,
  findCameraEventSources,
  parseCameraEvents,
  safeMediaUrl,
  type CameraEventSource,
} from './cameraEvents';
import { findCameraPtzButtons, pickCameraControls, ptzButtonPresses } from './cameraModel';
import { CompactDeviceSheet, type CompactDeviceCommands } from './CompactDeviceSheet';
import { findRelatedEntities } from './relatedEntities';
import { activityLook, type DetailActivity } from './securityActivityModel';
import { CompactWeatherSheet } from './WeatherDetail';
import { forecastLimits, toDisplayTemperature, weatherTemperatureUnit } from './weatherModel';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/dashboardGenerator';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

function widget(kind: Widget['kind'], entityId: string): Widget {
  return { id: entityId, kind, title: entityId, entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 } };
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
    related: { onSelect: vi.fn(), onValue: vi.fn(), onPress: vi.fn() },
    lock: { onLock: vi.fn(), onUnlock: vi.fn(), onOpen: vi.fn() },
    alarm: { onArm: vi.fn(), onDisarm: vi.fn(), onTrigger: vi.fn() },
    camera: { supportsPtzService: false, onPtzMove: vi.fn(), onPtzStop: vi.fn() },
  };
}

type SheetOptions = {
  registry?: HaEntityRegistryEntry[];
  handlers?: CompactDeviceCommands;
  activity?: DetailActivity;
  callApi?: (message: Record<string, unknown>) => Promise<unknown>;
};

function openSheet(target: Widget, states: MockEntityStateMap, options: SheetOptions = {}) {
  const handlers = options.handlers ?? commands();
  renderLocalized(
    <CompactDeviceSheet
      widget={target}
      states={states}
      entityRegistry={options.registry ?? []}
      deviceRegistry={[{ id: 'device-1', name: 'Entrance' }]}
      commands={handlers}
      onClose={vi.fn()}
      onShowAllControls={vi.fn()}
      activity={options.activity}
      callApi={options.callApi}
    />,
  );
  return { sheet: screen.getByRole('dialog'), handlers };
}

const format = (value: number) => String(value);

describe('camera settings', () => {
  it('ranks person detection, the floodlight, night vision and presets, and leaves tracking out', () => {
    const picked = pickCameraControls([
      { entityId: 'select.cam_vehicle_detection', label: 'Vehicle detection' },
      { entityId: 'select.cam_move_to_preset', label: 'Move to preset' },
      { entityId: 'select.cam_night_vision_switching', label: 'Night vision switching' },
      { entityId: 'switch.cam_smart_track_people', label: 'Smart track people' },
      { entityId: 'light.cam_floodlight_timed', label: 'Floodlight timed' },
      { entityId: 'select.cam_person_detection', label: 'Person detection' },
      { entityId: 'select.cam_motion_detection', label: 'Motion detection' },
    ]);
    expect(picked.map((item) => item.entityId)).toEqual([
      'select.cam_motion_detection',
      'select.cam_person_detection',
      'light.cam_floodlight_timed',
      'select.cam_night_vision_switching',
      'select.cam_move_to_preset',
      'select.cam_vehicle_detection',
    ]);
  });

  it('picks the camera settings before cutting the list, so motion detection is never cut', () => {
    // A Tapo camera: six configuration numbers come before its selects.
    const numbers = ['microphone_volume', 'speaker_volume', 'siren_volume', 'siren_duration', 'spotlight_intensity', 'movement_angle', 'digital_zoom', 'tilt_speed'];
    const states: MockEntityStateMap = { 'camera.tapo': { state: 'idle' } };
    const registry: HaEntityRegistryEntry[] = [{ entityId: 'camera.tapo', deviceId: 'device-1' }];
    for (const name of numbers) {
      states[`number.tapo_${name}`] = { state: '5', rawAttributes: { min: 0, max: 10, step: 1 } };
      registry.push({ entityId: `number.tapo_${name}`, deviceId: 'device-1', entityCategory: 'config' });
    }
    states['select.tapo_motion_detection'] = { state: 'normal', rawAttributes: { options: ['high', 'normal', 'low', 'off'], friendly_name: 'Tapo Motion detection' } };
    registry.push({ entityId: 'select.tapo_motion_detection', deviceId: 'device-1', entityCategory: 'config' });

    const plain = findRelatedEntities({ entityId: 'camera.tapo', entityRegistry: registry, deviceRegistry: [], states, format });
    expect(plain.settings.some((setting) => setting.entityId === 'select.tapo_motion_detection')).toBe(false);
    const picked = findRelatedEntities({ entityId: 'camera.tapo', entityRegistry: registry, deviceRegistry: [], states, format, pick: pickCameraControls });
    expect(picked.settings.map((setting) => setting.entityId)).toEqual(['select.tapo_motion_detection']);
  });
});

describe('camera pan and tilt', () => {
  const states: MockEntityStateMap = { 'camera.baby': { state: 'idle', rawAttributes: { entity_picture: '/api/camera_proxy/camera.baby?token=abc' } } };
  const registry: HaEntityRegistryEntry[] = [
    { entityId: 'camera.baby', deviceId: 'device-1' },
    { entityId: 'button.baby_move_up', deviceId: 'device-1', originalName: 'Move up' },
    { entityId: 'button.baby_move_left', deviceId: 'device-1', originalName: 'Move left' },
    { entityId: 'button.baby_move_right', deviceId: 'device-1', originalName: 'Move right' },
    { entityId: 'button.baby_move_down', deviceId: 'device-1', originalName: 'Move down' },
    { entityId: 'button.baby_manual_alarm_start', deviceId: 'device-1', originalName: 'Manual alarm start' },
    { entityId: 'button.other_move_up', deviceId: 'device-2', originalName: 'Move up' },
  ];

  it('finds the direction buttons of the camera’s own device and presses both for a diagonal', () => {
    const buttons = findCameraPtzButtons({ entityId: 'camera.baby', entityRegistry: registry, states });
    expect(buttons).toEqual({
      up: 'button.baby_move_up',
      left: 'button.baby_move_left',
      right: 'button.baby_move_right',
      down: 'button.baby_move_down',
    });
    expect(ptzButtonPresses('up_left', buttons)).toEqual(['button.baby_move_up', 'button.baby_move_left']);
    expect(findCameraPtzButtons({ entityId: 'camera.baby', entityRegistry: registry.slice(0, 1), states })).toEqual({});
  });

  it('presses the camera’s buttons from the pad, a step per press', () => {
    const { sheet, handlers } = openSheet(widget('camera', 'camera.baby'), states, { registry });
    within(sheet).getByRole('heading', { name: 'Move the camera' });
    const up = within(sheet).getByRole('button', { name: 'PTZ up' });
    fireEvent.pointerDown(up);
    fireEvent.pointerUp(up);
    expect(handlers.related?.onPress).toHaveBeenCalledWith('button.baby_move_up');
    expect(handlers.camera?.onPtzStop).not.toHaveBeenCalled();
    // The direction buttons stay out of the settings.
    expect(within(sheet).queryByText('Move up')).toBeNull();
  });

  it('moves while held through Home Assistant’s service, and stops on release', () => {
    const handlers = commands();
    handlers.camera = { supportsPtzService: true, onPtzMove: vi.fn(), onPtzStop: vi.fn() };
    const { sheet } = openSheet(widget('camera', 'camera.baby'), states, { registry: registry.slice(0, 1), handlers });
    const right = within(sheet).getByRole('button', { name: 'PTZ right' });
    fireEvent.pointerDown(right);
    expect(handlers.camera.onPtzMove).toHaveBeenCalledWith('right');
    fireEvent.pointerUp(right);
    expect(handlers.camera.onPtzStop).toHaveBeenCalledTimes(1);
  });

  it('offers no pad to a camera that cannot move', () => {
    const { sheet } = openSheet(widget('camera', 'camera.baby'), states, { registry: registry.slice(0, 1) });
    expect(within(sheet).queryByRole('group', { name: /PTZ/ })).toBeNull();
  });
});

describe('camera events', () => {
  const NOW = Date.UTC(2026, 8, 29, 12, 0, 0);
  const sources: CameraEventSource[] = [
    { entityId: 'binary_sensor.cam_motion', label: 'Cell motion detection', kind: 'motion' },
    { entityId: 'binary_sensor.cam_motion_alarm', label: 'Motion alarm', kind: 'motion' },
    { entityId: 'event.cam_doorbell', label: 'Doorbell', kind: 'doorbell' },
  ];

  it('finds the detection sensors and event entities of the camera’s device', () => {
    const states: MockEntityStateMap = {
      'binary_sensor.cam_motion': { state: 'off', rawAttributes: { device_class: 'motion', friendly_name: 'Entrance Motion' } },
      'binary_sensor.cam_noise': { state: 'off', rawAttributes: { device_class: 'sound' } },
      'binary_sensor.cam_sd_card': { state: 'off', rawAttributes: { device_class: 'problem' } },
      'event.cam_ring': { state: 'unknown', rawAttributes: { device_class: 'doorbell' } },
    };
    const registry: HaEntityRegistryEntry[] = [
      { entityId: 'camera.cam', deviceId: 'device-1' },
      { entityId: 'binary_sensor.cam_motion', deviceId: 'device-1' },
      { entityId: 'binary_sensor.cam_noise', deviceId: 'device-1', originalName: 'Noise' },
      { entityId: 'binary_sensor.cam_sd_card', deviceId: 'device-1', originalName: 'SD card' },
      { entityId: 'binary_sensor.cam_person', deviceId: 'device-1', originalName: 'Person', hiddenBy: 'user' },
      { entityId: 'event.cam_ring', deviceId: 'device-1', originalName: 'Ring' },
    ];
    expect(findCameraEventSources({ entityId: 'camera.cam', entityRegistry: registry, states })).toEqual([
      { entityId: 'binary_sensor.cam_motion', label: 'Entrance Motion', kind: 'motion' },
      { entityId: 'binary_sensor.cam_noise', label: 'Noise', kind: 'sound' },
      { entityId: 'event.cam_ring', label: 'Ring', kind: 'doorbell' },
    ]);
  });

  it('asks for 24 hours, with attributes only when an event entity may carry media', () => {
    const request = buildCameraEventsRequest(sources, NOW);
    expect(request).toMatchObject({
      type: 'history/history_during_period',
      start_time: new Date(NOW - 24 * 3_600_000).toISOString(),
      entity_ids: ['binary_sensor.cam_motion', 'binary_sensor.cam_motion_alarm', 'event.cam_doorbell'],
      minimal_response: false,
      no_attributes: false,
    });
    expect(buildCameraEventsRequest(sources.slice(0, 1), NOW)).toMatchObject({ minimal_response: true, no_attributes: true });
  });

  it('turns sensors going on and events firing into one list, newest first, repeats merged', () => {
    const seconds = (ms: number) => ms / 1000;
    const payload = {
      'binary_sensor.cam_motion': [
        { s: 'on', lu: seconds(NOW - 3_600_000) },
        { s: 'off', lu: seconds(NOW - 3_590_000) },
        { s: 'on', lu: seconds(NOW - 26 * 3_600_000) },
      ],
      // The second motion sensor of the same camera fires with the first.
      'binary_sensor.cam_motion_alarm': [{ s: 'on', lu: seconds(NOW - 3_598_000) }],
      'event.cam_doorbell': [
        {
          s: new Date(NOW - 600_000).toISOString(),
          a: { event_type: 'ring', clip_url: '/api/frigate/clip.mp4', entity_picture: 'javascript:alert(1)' },
          lu: seconds(NOW - 600_000),
        },
        { s: 'unavailable', lu: seconds(NOW - 500_000) },
      ],
    };
    const events = parseCameraEvents(payload, sources, { nowMs: NOW });
    expect(events.map((event) => [event.kind, event.timestampMs])).toEqual([
      ['doorbell', NOW - 600_000],
      ['motion', NOW - 3_598_000],
    ]);
    expect(events[0]).toMatchObject({ clipUrl: '/api/frigate/clip.mp4', imageUrl: undefined });
  });

  it('reads the REST form of the answer too', () => {
    const payload = [[{ entity_id: 'binary_sensor.cam_motion', state: 'on', last_changed: new Date(NOW - 60_000).toISOString() }]];
    expect(parseCameraEvents(payload, sources, { nowMs: NOW })).toHaveLength(1);
  });

  it('accepts only same-server paths and web addresses as media', () => {
    expect(safeMediaUrl('/api/image/serve/abc')).toBe('/api/image/serve/abc');
    expect(safeMediaUrl('https://nvr.local/clip.mp4')).toBe('https://nvr.local/clip.mp4');
    expect(safeMediaUrl('//evil.example/clip.mp4')).toBeUndefined();
    expect(safeMediaUrl('javascript:alert(1)')).toBeUndefined();
  });

  it('lists the last 24 hours in the sheet and plays an event’s clip in the frame', async () => {
    const now = Date.now();
    const states: MockEntityStateMap = {
      'camera.cam': { state: 'idle', rawAttributes: { entity_picture: '/api/camera_proxy/camera.cam?token=abc' } },
      'binary_sensor.cam_motion': { state: 'off', rawAttributes: { device_class: 'motion' } },
      'event.cam_doorbell': { state: 'unknown', rawAttributes: { device_class: 'doorbell' } },
    };
    const registry: HaEntityRegistryEntry[] = [
      { entityId: 'camera.cam', deviceId: 'device-1' },
      { entityId: 'binary_sensor.cam_motion', deviceId: 'device-1', originalName: 'Motion' },
      { entityId: 'event.cam_doorbell', deviceId: 'device-1', originalName: 'Doorbell' },
    ];
    const callApi = vi.fn(async () => ({
      'binary_sensor.cam_motion': [{ s: 'on', lu: (now - 120_000) / 1000 }],
      'event.cam_doorbell': [{ s: new Date(now - 60_000).toISOString(), a: { clip_url: '/api/frigate/clip.mp4' }, lu: (now - 60_000) / 1000 }],
    }));
    const { sheet } = openSheet(widget('camera', 'camera.cam'), states, { registry, callApi });
    const list = await within(sheet).findByRole('list', { name: 'Last 24 hours' });
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(within(list).getAllByRole('listitem').map((row) => row.querySelector('.cx-sec-log__title')?.textContent)).toEqual(['Doorbell', 'Motion']);

    fireEvent.click(within(list).getByRole('button', { name: /Play the clip/ }));
    const video = sheet.querySelector('video');
    expect(video?.getAttribute('src')).toBe('/api/frigate/clip.mp4');
    // No live stream while the clip plays.
    expect(sheet.querySelector('img[src*="camera_proxy_stream"]')).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Back to live' }));
    expect(sheet.querySelector('video')).toBeNull();
    expect(sheet.querySelector('img[src*="camera_proxy_stream"]')).not.toBeNull();
  });

  it('says so when nothing was detected, and when the recorder does not answer', async () => {
    const states: MockEntityStateMap = {
      'camera.cam': { state: 'idle' },
      'binary_sensor.cam_motion': { state: 'off', rawAttributes: { device_class: 'motion' } },
    };
    const registry: HaEntityRegistryEntry[] = [
      { entityId: 'camera.cam', deviceId: 'device-1' },
      { entityId: 'binary_sensor.cam_motion', deviceId: 'device-1' },
    ];
    openSheet(widget('camera', 'camera.cam'), states, { registry, callApi: async () => ({}) });
    expect(await screen.findByText('The camera detected nothing in the last 24 hours.')).toBeTruthy();
    cleanup();
    openSheet(widget('camera', 'camera.cam'), states, { registry, callApi: async () => null });
    expect(await screen.findByText('Home Assistant didn’t return the camera’s events.')).toBeTruthy();
  });

  it('refreshes after a new detection, no sooner than the gap allows', async () => {
    vi.useFakeTimers();
    const registry: HaEntityRegistryEntry[] = [
      { entityId: 'camera.cam', deviceId: 'device-1' },
      { entityId: 'binary_sensor.cam_motion', deviceId: 'device-1' },
    ];
    const callApi = vi.fn(async () => ({}));
    const states = (motion: string): MockEntityStateMap => ({
      'camera.cam': { state: 'idle' },
      'binary_sensor.cam_motion': { state: motion, rawAttributes: { device_class: 'motion' } },
    });
    const view = (motion: string) => (
      <CompactDeviceSheet
        widget={widget('camera', 'camera.cam')}
        states={states(motion)}
        entityRegistry={registry}
        deviceRegistry={[]}
        commands={commands()}
        onClose={vi.fn()}
        onShowAllControls={vi.fn()}
        callApi={callApi}
      />
    );
    const { rerender } = renderLocalized(view('off'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(callApi).toHaveBeenCalledTimes(1);
    rerender(view('on'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(callApi).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(callApi).toHaveBeenCalledTimes(2);
  });
});

describe('lock and alarm activity', () => {
  const now = Date.now();
  const activity: DetailActivity = {
    status: 'available',
    hours: 24,
    entries: [
      { id: 'a', timestampMs: now - 5 * 60_000, verbKey: 'surface.logbook.lock.unlocked', actor: 'Andrei' },
      { id: 'b', timestampMs: now - 3 * 3_600_000, verbKey: 'surface.logbook.lock.locked' },
    ],
  };

  it('maps the logbook phrases to short states', () => {
    expect(activityLook('surface.logbook.lock.unlocked').labelKey).toBe('detail.lock.state.unlocked');
    expect(activityLook('surface.logbook.alarm.armedAway').labelKey).toBe('detail.alarm.state.armed_away');
    expect(activityLook('surface.logbook.alarm.updated').labelKey).toBe('detail.activity.changed');
    expect(activityLook(undefined).labelKey).toBe('detail.activity.changed');
  });

  it('shows what happened to a lock, who did it and when', () => {
    const { sheet } = openSheet(widget('lock', 'lock.front'), { 'lock.front': { state: 'locked' } }, { activity });
    const list = within(sheet).getByRole('list', { name: 'Recent activity' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0].textContent).toContain('Unlocked');
    expect(rows[0].textContent).toContain('Andrei');
    expect(rows[0].textContent).toContain('5 minutes ago');
    expect(rows[1].textContent).toContain('Locked');
  });

  it('says why the list is empty, with "de" from 20 hours up in Romanian', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
    openSheet(widget('alarm', 'alarm_control_panel.home'), { 'alarm_control_panel.home': { state: 'disarmed', supportedFeatures: 3 } }, {
      activity: { status: 'empty', hours: 24, entries: [] },
    });
    expect(screen.getByText('Nicio schimbare în ultimele 24 de ore.')).toBeTruthy();
    cleanup();
    openSheet(widget('alarm', 'alarm_control_panel.home'), { 'alarm_control_panel.home': { state: 'disarmed', supportedFeatures: 3 } }, {
      activity: { status: 'empty', hours: 12, entries: [] },
    });
    expect(screen.getByText('Nicio schimbare în ultimele 12 ore.')).toBeTruthy();
  });

  it('reports a logbook that does not answer and a loading one', () => {
    openSheet(widget('lock', 'lock.front'), { 'lock.front': { state: 'locked' } }, { activity: { status: 'unavailable', hours: 24, entries: [] } });
    expect(screen.getByText('Home Assistant’s logbook didn’t answer.')).toBeTruthy();
    cleanup();
    openSheet(widget('lock', 'lock.front'), { 'lock.front': { state: 'locked' } }, { activity: { status: 'loading', hours: 24, entries: [] } });
    expect(screen.getByText('Loading the recent activity…')).toBeTruthy();
  });
});

describe('alarm SOS', () => {
  const alarm = widget('alarm', 'alarm_control_panel.home');

  it('offers SOS only on a panel that supports it', () => {
    expect(describeAlarm({ state: 'disarmed', supportedFeatures: 3 }).supportsTrigger).toBe(false);
    expect(describeAlarm({ state: 'armed_away', supportedFeatures: 3 | 8 })).toMatchObject({ supportsTrigger: true, canTrigger: true });
    expect(describeAlarm({ state: 'triggered', supportedFeatures: 8 }).canTrigger).toBe(false);
    openSheet(alarm, { 'alarm_control_panel.home': { state: 'disarmed', supportedFeatures: 3 } });
    expect(screen.queryByRole('button', { name: /SOS/ })).toBeNull();
  });

  it('sets the alarm off only after the confirmation, which starts on Cancel', () => {
    const { sheet, handlers } = openSheet(alarm, { 'alarm_control_panel.home': { state: 'disarmed', supportedFeatures: 3 | 8 } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'SOS: sound the alarm' }));
    expect(handlers.alarm?.onTrigger).not.toHaveBeenCalled();
    const confirm = within(sheet).getByRole('group', { name: 'Sound the alarm now?' });
    expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(handlers.alarm?.onTrigger).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: 'SOS: sound the alarm' }));

    fireEvent.click(within(sheet).getByRole('button', { name: 'SOS: sound the alarm' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Sound the alarm' }));
    expect(handlers.alarm?.onTrigger).toHaveBeenCalledTimes(1);
    expect(within(sheet).queryByRole('group', { name: 'Sound the alarm now?' })).toBeNull();
  });

  it('keeps SOS closed while the alarm is going off or changing', () => {
    const { sheet } = openSheet(alarm, { 'alarm_control_panel.home': { state: 'arming', supportedFeatures: 3 | 8 } });
    expect((within(sheet).getByRole('button', { name: 'SOS: sound the alarm' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('weather card settings', () => {
  it('converts between the entity’s unit and the card’s', () => {
    expect(weatherTemperatureUnit({ state: 'sunny', rawAttributes: { temperature_unit: '°F' } })).toBe('F');
    expect(weatherTemperatureUnit({ state: 'sunny' })).toBe('C');
    expect(toDisplayTemperature(20, 'C', 'F')).toBe(68);
    expect(toDisplayTemperature(68, 'F', 'C')).toBe(20);
    expect(toDisplayTemperature(20, 'C', undefined)).toBe(20);
    expect(toDisplayTemperature(20, 'C', 'C')).toBe(20);
  });

  it('counts forecast days only while the card shows days', () => {
    expect(forecastLimits(4, 'daily')).toEqual({ hourly: 24, daily: 4, twice_daily: 8 });
    expect(forecastLimits(4, 'hourly')).toEqual({ hourly: 24, daily: 7, twice_daily: 10 });
    expect(forecastLimits(undefined, 'daily')).toEqual({ hourly: 24, daily: 7, twice_daily: 10 });
    expect(forecastLimits(30, 'daily').daily).toBe(7);
  });

  it('shows the detail in °F and as many days as the card asks', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 29, 12, 0, 0));
    const day = (offset: number) => new Date(2026, 8, 29 + offset, 12, 0, 0).toISOString();
    renderLocalized(
      <CompactWeatherSheet
        open
        onClose={vi.fn()}
        entityId="weather.home"
        states={{ 'weather.home': { state: 'sunny', rawAttributes: { temperature: 20, temperature_unit: '°C', supported_features: 1 } } }}
        forecasts={{ daily: [0, 1, 2, 3, 4, 5].map((offset) => ({ datetime: day(offset), condition: 'sunny', temperature: 25, templow: 10 })) }}
        preferredKind="daily"
        unit="F"
        forecastDays={3}
        connected
      />,
    );
    const detail = screen.getByTestId('compact-weather-detail');
    expect(detail.querySelector('.cx-wx-now__temperature')?.textContent).toBe('68°');
    const slots = within(within(detail).getByRole('group', { name: 'Forecast' })).getAllByRole('button');
    expect(slots).toHaveLength(3);
    expect(slots[0].textContent).toContain('77°');
    expect(slots[0].textContent).toContain('50°');
  });
});

async function renderHome(widgets: Widget[], states: MockEntityStateMap, extraSections: unknown[] = []) {
  const { CompactHome } = await import('../home/CompactHome');
  const onToggleTile = vi.fn();
  renderLocalized(
    <CompactHome
      sections={[{ id: LIVING, kind: 'stack-grid', title: 'Living', layout: { i: LIVING, x: 0, y: 0, w: 12, h: 4 } }, ...extraSections] as never}
      widgets={widgets}
      states={states}
      areas={[{ area_id: 'living', name: 'Living' }]}
      isPhone={false}
      attentionItems={[]}
      activityBadge={0}
      user={{ name: 'Ana', onOpen: vi.fn() }}
      editing={{
        canEdit: false,
        isEditing: false,
        isBusy: false,
        hasUnsavedChanges: false,
        onEnter: vi.fn(),
        onDone: vi.fn(),
        onDiscard: vi.fn(),
        onUpdateWidget: vi.fn(),
        onRemoveWidget: vi.fn(),
      }}
      onToggleTile={onToggleTile}
      onOpenTile={vi.fn()}
      onClimateStep={vi.fn()}
      onOpenRoom={vi.fn()}
      onOpenActivity={vi.fn()}
      onOpenWeather={vi.fn()}
    />,
  );
  return { onToggleTile };
}

const LIVING = `${GENERATED_SECTION_ID_PREFIX}living`;

describe('siren tile', () => {
  it('silences a sounding siren from its icon, named after what it does', async () => {
    const siren = { ...widget('siren', 'siren.hall'), title: 'Hall siren', parentSectionId: LIVING };
    const { onToggleTile } = await renderHome([siren], { 'siren.hall': { state: 'on' } });
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Silence Hall siren' }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole('button', { name: 'Silence Hall siren' })[0]);
    expect(onToggleTile).toHaveBeenCalledWith(siren);
  });

  it('gives a quiet siren no icon action', async () => {
    const siren = { ...widget('siren', 'siren.hall'), title: 'Hall siren', parentSectionId: LIVING };
    await renderHome([siren], { 'siren.hall': { state: 'off' } });
    await waitFor(() => expect(screen.getAllByText('Hall siren').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /Hall siren/ , pressed: true })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Silence Hall siren' })).toBeNull();
  });
});

describe('weather chip', () => {
  it('shows the outside temperature in the unit the weather card is set to', async () => {
    const weatherSection = { id: 'weather', kind: 'weather', title: '', weatherEntityId: 'weather.home', weatherUnit: 'F', layout: { i: 'weather', x: 0, y: 0, w: 4, h: 2 } };
    await renderHome([], { 'weather.home': { state: 'sunny', rawAttributes: { temperature: 20, temperature_unit: '°C' } } }, [weatherSection]);
    await waitFor(() => expect(screen.getByText('68°')).toBeTruthy());
  });
});
