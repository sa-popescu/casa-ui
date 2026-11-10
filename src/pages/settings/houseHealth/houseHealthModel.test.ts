import { describe, expect, it } from 'vitest';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { buildBatteryRows } from './model/batteryRows';
import { buildHouseHealthReport, buildHouseHealthSummary } from './model/houseHealthReport';
import { buildUnavailableReport } from './model/unavailableReport';
import { buildZigbeeRecovery } from './model/zigbeeRecovery';
import { buildZigbeeReport, classifyLqi, sortZigbeeRows } from './model/zigbeeReport';
import { collectAvailableUpdates } from './model/availableUpdates';
import { failingIntegrations } from './model/failingIntegrations';
import { integrationLabel } from './model/integrationLabel';
import { QUIET_AFTER_MS } from './model/healthTypes';
import type { HaConfigEntry, ZhaDevice } from './houseHealthPayloads';
import { at } from '../../../test/must';

const NOW = Date.parse('2026-09-30T12:00:00Z');
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const HOUR = 3_600_000;

function entity(state: string, attributes: Record<string, unknown> = {}, extra: Partial<HaEntityState> = {}): HaEntityState {
  return {
    state,
    rawAttributes: { __last_changed: iso(HOUR), __last_updated: iso(HOUR), ...attributes },
    ...extra,
  };
}

const areas = [
  { area_id: 'kitchen', name: 'Bucătărie' },
  { area_id: 'bedroom', name: 'Dormitor' },
];

describe('batteries', () => {
  const deviceRegistry: HaDeviceRegistryEntry[] = [
    { id: 'motion', name: 'Motion sensor', areaId: 'kitchen' },
    { id: 'phone', name: 'Phone', nameByUser: 'Sam’s phone' },
    { id: 'remote', name: 'Remote', areaId: 'bedroom' },
    { id: 'off', name: 'Disabled device', disabledBy: 'user' },
  ];
  const entityRegistry: HaEntityRegistryEntry[] = [
    { entityId: 'sensor.motion_battery', deviceId: 'motion', entityCategory: 'diagnostic', deviceClass: 'battery' },
    { entityId: 'sensor.phone_battery', deviceId: 'phone', deviceClass: 'battery' },
    { entityId: 'device_tracker.phone', deviceId: 'phone' },
    { entityId: 'binary_sensor.remote_battery_low', deviceId: 'remote', deviceClass: 'battery' },
    { entityId: 'sensor.hidden_battery', hiddenBy: 'user', deviceClass: 'battery' },
    { entityId: 'sensor.off_battery', deviceId: 'off', deviceClass: 'battery' },
  ];
  const states: HaEntityStateMap = {
    'sensor.motion_battery': entity('8', { device_class: 'battery', unit_of_measurement: '%' }, { unit: '%' }),
    'sensor.phone_battery': entity('64', { device_class: 'battery' }),
    // The tracker repeats the phone's battery: the sensor wins.
    'device_tracker.phone': entity('home', { battery_level: 64 }),
    'binary_sensor.remote_battery_low': entity('on', { device_class: 'battery' }),
    'sensor.hidden_battery': entity('3', { device_class: 'battery' }),
    'sensor.off_battery': entity('2', { device_class: 'battery' }),
    'vacuum.robot': entity('docked', { battery_level: 17.6, friendly_name: 'Robot' }),
    'sensor.dead_battery': entity('unavailable', { device_class: 'battery', friendly_name: 'Dead sensor' }),
    'sensor.voltage_battery': entity('2.9', { device_class: 'battery', unit_of_measurement: 'V' }, { unit: 'V' }),
  };

  it('lists every battery reading once, lowest first, with its device and room', () => {
    const rows = buildBatteryRows({ states, entityRegistry, deviceRegistry, areas, now: NOW });
    expect(rows.map((row) => [row.entityId, row.status, row.level])).toEqual([
      ['sensor.motion_battery', 'critical', 8],
      ['vacuum.robot', 'low', 18],
      ['binary_sensor.remote_battery_low', 'low', null],
      ['sensor.dead_battery', 'unavailable', null],
      ['sensor.phone_battery', 'ok', 64],
    ]);
    expect(rows[0]).toMatchObject({ title: 'Motion sensor', areaName: 'Bucătărie', source: 'level' });
    expect(at(rows, 4).title).toBe('Sam’s phone');
    expect(at(rows, 1).source).toBe('attribute');
  });

  it('marks 20 % as fine and 19 % as low, 10 % as low and 9 % as critical', () => {
    const levels = { 'sensor.a': '20', 'sensor.b': '19', 'sensor.c': '10', 'sensor.d': '9' };
    const rows = buildBatteryRows({
      states: Object.fromEntries(
        Object.entries(levels).map(([id, level]) => [id, entity(level, { device_class: 'battery' })]),
      ),
      now: NOW,
    });
    expect(Object.fromEntries(rows.map((row) => [row.entityId, row.status]))).toEqual({
      'sensor.a': 'ok',
      'sensor.b': 'low',
      'sensor.c': 'low',
      'sensor.d': 'critical',
    });
  });

  it('flags a device that has not said anything for two days, from its latest entity or ZHA', () => {
    const quietStates: HaEntityStateMap = {
      'sensor.remote_battery': entity('80', {
        device_class: 'battery',
        __last_changed: iso(QUIET_AFTER_MS + HOUR),
        __last_updated: iso(QUIET_AFTER_MS + HOUR),
      }),
    };
    const registry: HaEntityRegistryEntry[] = [{ entityId: 'sensor.remote_battery', deviceId: 'remote', deviceClass: 'battery' }];
    const quiet = buildBatteryRows({ states: quietStates, entityRegistry: registry, now: NOW });
    expect(at(quiet, 0).quiet).toBe(true);

    const zha: ZhaDevice[] = [
      { ieee: '00:11', name: 'Remote', role: 'end_device', power: 'battery', lqi: 120, rssi: -70, available: true, deviceId: 'remote', lastSeenMs: NOW - HOUR },
    ];
    const heard = buildBatteryRows({ states: quietStates, entityRegistry: registry, zhaDevices: zha, now: NOW });
    expect(heard[0]).toMatchObject({ quiet: false, lastActivityMs: NOW - HOUR });
  });

  it('says when the last change is only Home Assistant starting', () => {
    const startedAt = NOW - 2 * HOUR;
    const rows = buildBatteryRows({
      states: { 'sensor.x': entity('50', { device_class: 'battery', __last_changed: new Date(startedAt).toISOString() }) },
      now: NOW,
      startup: { startedAtMs: startedAt - 1000, settledAtMs: startedAt + 60_000, entityCount: 100, share: 0.9, source: 'state-cluster' },
    });
    expect(at(rows, 0).lastChangedAtStartup).toBe(true);
  });
});

describe('integrations and devices that do not answer', () => {
  const entries: HaConfigEntry[] = [
    { entryId: 'tapo', domain: 'tapo_control', title: '192.168.1.213', state: 'setup_retry', reason: 'Host is unreachable' },
    { entryId: 'tapo2', domain: 'tapo_control', title: 'Hallway', state: 'loaded' },
    { entryId: 'tv', domain: 'androidtv_remote', title: 'TV', state: 'not_loaded', disabledBy: 'user' },
    { entryId: 'upnp', domain: 'upnp', title: 'Router', state: 'not_loaded', source: 'ignore' },
    { entryId: 'broken', domain: 'broken_thing', title: 'Broken', state: 'setup_error' },
    { entryId: 'idle', domain: 'idle_thing', title: 'Idle', state: 'not_loaded' },
    { entryId: 'ma', domain: 'music_assistant', title: 'Music Assistant', state: 'loaded' },
  ];
  const deviceRegistry: HaDeviceRegistryEntry[] = [
    { id: 'camera', name: 'Baby camera', areaId: 'bedroom', configEntries: ['tapo'] },
    { id: 'hall-camera', name: 'Hall camera', configEntries: ['tapo2'] },
    { id: 'speaker', name: 'Kitchen speaker', areaId: 'kitchen', configEntries: ['ma'] },
    { id: 'phone', name: 'Phone', configEntries: ['mobile'] },
    { id: 'gone', name: 'Disabled', disabledBy: 'user' },
  ];
  const entityRegistry: HaEntityRegistryEntry[] = [
    { entityId: 'camera.baby', deviceId: 'camera', platform: 'tapo_control', configEntryId: 'tapo' },
    { entityId: 'switch.baby_privacy', deviceId: 'camera', platform: 'tapo_control', configEntryId: 'tapo', entityCategory: 'config' },
    { entityId: 'camera.hall', deviceId: 'hall-camera', platform: 'tapo_control', configEntryId: 'tapo2' },
    { entityId: 'siren.hall', deviceId: 'hall-camera', platform: 'tapo_control', configEntryId: 'tapo2' },
    { entityId: 'media_player.speaker', deviceId: 'speaker', platform: 'music_assistant', configEntryId: 'ma' },
    { entityId: 'button.speaker_favorite', deviceId: 'speaker', platform: 'music_assistant', configEntryId: 'ma' },
    { entityId: 'sensor.phone_kiosk', deviceId: 'phone', platform: 'mobile_app' },
    { entityId: 'sensor.phone_steps', deviceId: 'phone', platform: 'mobile_app' },
    { entityId: 'sensor.phone_diag', deviceId: 'phone', platform: 'mobile_app', entityCategory: 'diagnostic' },
    { entityId: 'automation.broken_one', platform: 'automation' },
    { entityId: 'automation.broken_two', platform: 'automation' },
    { entityId: 'light.hidden', platform: 'hue', hiddenBy: 'user' },
    { entityId: 'light.gone', deviceId: 'gone', platform: 'hue' },
  ];
  const states: HaEntityStateMap = {
    'camera.baby': entity('unavailable', { friendly_name: 'Baby camera' }),
    'switch.baby_privacy': entity('unavailable'),
    'camera.hall': entity('idle'),
    'siren.hall': entity('unavailable', { friendly_name: 'Hall siren', __last_changed: iso(5 * HOUR) }),
    'media_player.speaker': entity('unavailable', { friendly_name: 'Speaker', __last_changed: iso(3 * HOUR) }),
    'button.speaker_favorite': entity('unavailable', { friendly_name: 'Favourite', __last_changed: iso(2 * HOUR) }),
    'sensor.phone_kiosk': entity('unavailable', { friendly_name: 'Kiosk' }),
    'sensor.phone_steps': entity('1200'),
    'sensor.phone_diag': entity('unavailable'),
    'automation.broken_one': entity('unavailable', { friendly_name: 'Broken one' }),
    'automation.broken_two': entity('unavailable', { friendly_name: 'Broken two' }),
    'light.hidden': entity('unavailable'),
    'light.gone': entity('unavailable'),
    'sensor.unknown_is_fine': entity('unknown'),
  };

  it('lists the entries that are neither disabled nor ignored and do not run', () => {
    const failing = failingIntegrations(entries);
    expect(failing.map((entry) => [entry.entryId, entry.severity])).toEqual([
      ['tapo', 'critical'],
      ['broken', 'critical'],
      ['idle', 'warning'],
    ]);
    expect(failing[0]).toMatchObject({ label: 'Tapo Control', reason: 'Host is unreachable' });
  });

  it('groups what does not answer by integration and device, leaving out settings, diagnostics and hidden rows', () => {
    const report = buildUnavailableReport({ states, entityRegistry, deviceRegistry, areas, configEntries: entries, now: NOW });
    const tapo = report.integrations.find((integration) => integration.entryId === 'tapo');
    // The baby camera is under its failing integration, and its settings switch is not counted.
    expect(tapo).toMatchObject({ unavailableEntityCount: 1, deviceNames: ['Baby camera'] });

    const summary = report.groups.map((group) => ({
      domain: group.domain,
      devices: group.devices.map((device) => [device.name ?? 'standalone', device.whole, device.unavailable.length, device.total]),
    }));
    expect(summary).toEqual([
      { domain: 'automation', devices: [['standalone', true, 2, 2]] },
      { domain: 'mobile_app', devices: [['Phone', false, 1, 2]] },
      { domain: 'music_assistant', devices: [['Kitchen speaker', true, 2, 2]] },
      { domain: 'tapo_control', devices: [['Hall camera', false, 1, 2]] },
    ]);
    expect(at(at(report.groups, 0).devices, 0).severity).toBe('warning');
    expect(at(at(report.groups, 1).devices, 0).severity).toBe('info');
    // A player that is off (with its favourite button) is listed, not counted.
    const speaker = at(at(report.groups, 2).devices, 0);
    expect(speaker).toMatchObject({
      deviceId: 'speaker',
      areaName: 'Bucătărie',
      mediaOnly: true,
      severity: 'info',
      sinceMs: NOW - 3 * HOUR,
    });
  });

  it('counts a device as a player that is off only when nothing but its player and buttons fails', () => {
    const entityRegistry: HaEntityRegistryEntry[] = [
      { entityId: 'button.tv_favorite', deviceId: 'tv', platform: 'music_assistant' },
      { entityId: 'media_player.tv', deviceId: 'tv', platform: 'music_assistant', hiddenBy: 'integration' },
      { entityId: 'media_player.soundbar', deviceId: 'soundbar', platform: 'cast' },
      { entityId: 'switch.soundbar_night_mode', deviceId: 'soundbar', platform: 'cast' },
      { entityId: 'button.doorbell_ring', deviceId: 'doorbell', platform: 'ring' },
    ];
    const deviceRegistry: HaDeviceRegistryEntry[] = [
      { id: 'tv', name: 'TV' },
      { id: 'soundbar', name: 'Soundbar' },
      { id: 'doorbell', name: 'Doorbell' },
    ];
    const report = buildUnavailableReport({
      states: {
        'button.tv_favorite': entity('unavailable'),
        'media_player.tv': entity('unavailable'),
        'media_player.soundbar': entity('unavailable'),
        'switch.soundbar_night_mode': entity('unavailable'),
        'button.doorbell_ring': entity('unavailable'),
      },
      entityRegistry,
      deviceRegistry,
    });
    const byName = Object.fromEntries(
      report.groups.flatMap((group) => group.devices).map((device) => [device.name, [device.mediaOnly, device.severity]]),
    );
    expect(byName).toEqual({
      // Only its button answers nothing; the player itself is hidden.
      TV: [true, 'info'],
      // A switch fails too: that is more than a player being off.
      Soundbar: [false, 'warning'],
      // Buttons without a player are not a player.
      Doorbell: [false, 'warning'],
    });
  });

  it('humanises integration domains, with the acronyms people know', () => {
    expect(integrationLabel('music_assistant')).toBe('Music Assistant');
    expect(integrationLabel('zha')).toBe('Zigbee (ZHA)');
    expect(integrationLabel('mqtt')).toBe('MQTT');
  });
});

describe('Zigbee', () => {
  const devices: ZhaDevice[] = [
    { ieee: 'c', name: 'Coordinator', role: 'coordinator', power: 'mains', lqi: 255, rssi: 0, available: true, lastSeenMs: NOW },
    { ieee: 'b1', name: 'Bulb hallway', role: 'router', power: 'mains', lqi: 124, rssi: -69, available: true, lastSeenMs: NOW - 60_000, areaId: 'kitchen' },
    { ieee: 'm1', name: 'Motion kitchen', role: 'end_device', power: 'battery', lqi: 88, rssi: -82, available: true, lastSeenMs: NOW - 5 * HOUR },
    { ieee: 'r1', name: 'Remote', role: 'end_device', power: 'battery', lqi: null, rssi: null, available: true },
    { ieee: 'b2', name: 'Bulb living', role: 'router', power: 'mains', lqi: 232, rssi: -42, available: false, lastSeenMs: NOW - 30 * HOUR },
  ];

  it('keeps the coordinator apart and lists the weakest links first', () => {
    const report = buildZigbeeReport(devices, areas);
    expect(report.coordinator?.name).toBe('Coordinator');
    expect(report.devices.map((row) => row.ieee)).toEqual(['b2', 'm1', 'b1', 'r1']);
    expect(report.devices.find((row) => row.ieee === 'b1')?.areaName).toBe('Bucătărie');
  });

  it('sorts by RSSI or silence with a device that does not answer first, or plainly by name', () => {
    const rows = buildZigbeeReport(devices).devices;
    expect(sortZigbeeRows(rows, 'rssi').map((row) => row.ieee)).toEqual(['b2', 'm1', 'b1', 'r1']);
    expect(sortZigbeeRows(rows, 'lastSeen').map((row) => row.ieee)).toEqual(['b2', 'r1', 'm1', 'b1']);
    expect(sortZigbeeRows(rows, 'name').map((row) => row.ieee)).toEqual(['b1', 'b2', 'm1', 'r1']);
  });

  it('calls an LQI under 100 weak and under 150 fair', () => {
    expect([classifyLqi(99), classifyLqi(100), classifyLqi(149), classifyLqi(150), classifyLqi(null)]).toEqual([
      'weak',
      'fair',
      'fair',
      'good',
      'unknown',
    ]);
  });
});

describe('the recovery helpers', () => {
  it('finds them by what they are called, and only when they exist', () => {
    const states: HaEntityStateMap = {
      'binary_sensor.zigbee_coordinator_down': entity('off', { friendly_name: 'Zigbee coordonator oprit' }),
      'input_datetime.zigbee_last_radio_reset': entity('2026-09-30 11:53:46', {
        friendly_name: 'Zigbee ultima resetare radio',
        timestamp: 1_790_000_000,
      }),
    };
    expect(buildZigbeeRecovery(states)).toMatchObject({
      coordinatorEntityId: 'binary_sensor.zigbee_coordinator_down',
      coordinatorHealth: 'ok',
      lastResetEntityId: 'input_datetime.zigbee_last_radio_reset',
      lastResetMs: 1_790_000_000_000,
    });
    expect(buildZigbeeRecovery({ 'light.kitchen': entity('on') })).toBeNull();
  });
});

describe('updates', () => {
  it('lists the update entities that have one, by title', () => {
    const updates = collectAvailableUpdates({
      states: {
        'update.core': entity('on', { title: 'Home Assistant Core', installed_version: '2026.9.4', latest_version: '2026.10.0' }),
        'update.zha_firmware': entity('off'),
        'update.hidden': entity('on'),
      },
      entityRegistry: [{ entityId: 'update.hidden', hiddenBy: 'user' }],
    });
    expect(updates).toEqual([
      { entityId: 'update.core', title: 'Home Assistant Core', installed: '2026.9.4', latest: '2026.10.0', inProgress: false },
    ]);
  });
});

describe('the count', () => {
  const states: HaEntityStateMap = {
    'sensor.feeder_battery': entity('0', { device_class: 'battery' }),
    'sensor.remote_battery': entity('15', { device_class: 'battery' }),
    'light.hall': entity('unavailable'),
    'media_player.tv': entity('unavailable'),
    'update.core': entity('on'),
    'binary_sensor.zigbee_coordinator_down': entity('on', { friendly_name: 'Zigbee coordonator oprit' }),
  };
  const entityRegistry: HaEntityRegistryEntry[] = [
    { entityId: 'light.hall', deviceId: 'hall', platform: 'hue' },
    { entityId: 'media_player.tv', deviceId: 'tv', platform: 'cast' },
  ];
  const deviceRegistry: HaDeviceRegistryEntry[] = [
    { id: 'hall', name: 'Hall light' },
    { id: 'tv', name: 'TV' },
  ];

  it('counts what is critical or a warning, never a hint, an update or a player that is off', () => {
    const summary = buildHouseHealthSummary({ states, entityRegistry, deviceRegistry, configEntries: [], now: NOW });
    expect(summary).toMatchObject({ attentionCount: 4, criticalCount: 2, warningCount: 2 });
    expect(summary.criticalIds).toEqual(['battery:sensor.feeder_battery', 'zigbee:coordinator']);
    expect(summary.sections.updates).toEqual({ critical: 0, warning: 0, info: 1 });
    // The hall light counts; the TV is listed but not counted.
    expect(summary.sections.devices).toEqual({ critical: 0, warning: 1, info: 1 });
  });

  it('counts a stopped coordinator once when the ZHA entry itself is failing', () => {
    const summary = buildHouseHealthSummary({
      states,
      entityRegistry,
      deviceRegistry,
      configEntries: [{ entryId: 'zha', domain: 'zha', title: 'Dongle', state: 'setup_retry' }],
      now: NOW,
    });
    expect(summary.criticalIds).toEqual(['battery:sensor.feeder_battery', 'integration:zha']);
  });

  it('is the same with or without the Zigbee list', () => {
    const zhaDevices: ZhaDevice[] = [
      { ieee: 'w', name: 'Weak', role: 'router', power: 'mains', lqi: 40, rssi: -90, available: true },
      { ieee: 'o', name: 'Off', role: 'router', power: 'mains', lqi: 200, rssi: -50, available: false },
    ];
    const withZigbee = buildHouseHealthReport({ states, entityRegistry, deviceRegistry, zhaDevices, now: NOW });
    const without = buildHouseHealthSummary({ states, entityRegistry, deviceRegistry, now: NOW });
    expect(withZigbee.summary.attentionCount).toBe(without.attentionCount);
    expect(withZigbee.summary.sections.zigbee.info).toBe(2);
  });

  it('says all is well for a healthy house', () => {
    const summary = buildHouseHealthSummary({ states: { 'sensor.ok_battery': entity('90', { device_class: 'battery' }) }, now: NOW });
    expect(summary).toMatchObject({ attentionCount: 0, criticalCount: 0, criticalIds: [] });
  });
});
