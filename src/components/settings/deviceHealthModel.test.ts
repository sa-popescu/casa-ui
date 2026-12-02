import { describe, expect, it } from 'vitest';
import { buildDeviceHealthSnapshots, summarizeDeviceHealth } from './deviceHealthModel';
import { at } from '../../test/must';

describe('deviceHealthModel', () => {
  it('groups related entities and resolves health signals without inventing telemetry', () => {
    const devices = buildDeviceHealthSnapshots({
      locale: 'it',
      connected: true,
      states: {
        'lock.front_door': {
          state: 'locked',
          rawAttributes: {
            friendly_name: 'Porta ingresso',
            __last_updated: '2026-07-30T10:00:00Z',
          },
        },
        'sensor.front_door_battery': {
          state: '14',
          numericValue: 14,
          unit: '%',
          rawAttributes: { device_class: 'battery' },
        },
        'binary_sensor.front_door_connectivity': {
          state: 'on',
          rawAttributes: { device_class: 'connectivity' },
        },
        'update.front_door_firmware': {
          state: 'on',
          rawAttributes: { friendly_name: 'Firmware serratura' },
        },
      },
      entityRegistry: [
        { entityId: 'lock.front_door', deviceId: 'front-door' },
        {
          entityId: 'sensor.front_door_battery',
          deviceId: 'front-door',
          deviceClass: 'battery',
          entityCategory: 'diagnostic',
        },
        {
          entityId: 'binary_sensor.front_door_connectivity',
          deviceId: 'front-door',
          deviceClass: 'connectivity',
          entityCategory: 'diagnostic',
        },
        { entityId: 'update.front_door_firmware', deviceId: 'front-door' },
      ],
      deviceRegistry: [
        {
          id: 'front-door',
          nameByUser: 'Porta ingresso',
          manufacturer: 'Nuki',
          model: 'Smart Lock',
          areaId: 'entry',
        },
      ],
      areas: [{ area_id: 'entry', name: 'Ingresso' }],
      widgets: [
        {
          id: 'lock-card',
          kind: 'lock',
          title: 'Porta',
          entityId: 'lock.front_door',
          status: 'Chiusa',
          isOn: false,
          layout: { i: 'lock-card', x: 0, y: 0, w: 1, h: 2 },
        },
      ],
      batteryWarningThreshold: 20,
    });

    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      id: 'front-door',
      name: 'Porta ingresso',
      areaName: 'Ingresso',
      status: 'warning',
      batteryLevel: 14,
      connectionState: 'online',
      updateAvailable: true,
      entityCount: 4,
      dashboardWidgetCount: 1,
    });
    expect(at(devices, 0).issues.map((issue) => issue.code)).toEqual([
      'battery_low',
      'update_available',
    ]);
    expect(at(devices, 0).signalStrength).toBeUndefined();
  });

  it('uses explicit connectivity and availability to identify unavailable devices', () => {
    const devices = buildDeviceHealthSnapshots({
      locale: 'it',
      connected: true,
      states: {
        'light.porch': { state: 'unavailable' },
        'binary_sensor.porch_connectivity': {
          state: 'off',
          rawAttributes: { device_class: 'connectivity' },
        },
      },
      entityRegistry: [
        { entityId: 'light.porch', deviceId: 'porch' },
        {
          entityId: 'binary_sensor.porch_connectivity',
          deviceId: 'porch',
          deviceClass: 'connectivity',
          entityCategory: 'diagnostic',
        },
      ],
      deviceRegistry: [{ id: 'porch', name: 'Luce portico' }],
    });

    expect(at(devices, 0).status).toBe('offline');
    expect(at(devices, 0).issues.map((issue) => issue.code)).toContain('connectivity_off');
  });

  it('names the unavailable entities and sets apart the ones no integration provides any more', () => {
    const devices = buildDeviceHealthSnapshots({
      locale: 'ro',
      connected: true,
      states: {
        'camera.baby_hd': { state: 'idle', rawAttributes: { friendly_name: 'Camera HD' } },
        'switch.baby_privacy': { state: 'off', rawAttributes: { friendly_name: 'Privacy' } },
        // Never pressed: "unknown" is normal for a button.
        'button.baby_alarm_start': { state: 'unknown', rawAttributes: { friendly_name: 'Alarm start' } },
        'binary_sensor.baby_noise': { state: 'unavailable', rawAttributes: { friendly_name: 'Noise' } },
        // Left behind by a rename: restored from the registry only.
        'switch.old_privacy': { state: 'unavailable', rawAttributes: { friendly_name: 'Old privacy', restored: true } },
        'light.old_floodlight': { state: 'unavailable', rawAttributes: { friendly_name: 'Old light', restored: true } },
      },
      entityRegistry: [
        { entityId: 'camera.baby_hd', deviceId: 'cam', configEntryId: 'tapo1' },
        { entityId: 'switch.baby_privacy', deviceId: 'cam', configEntryId: 'tapo1' },
        { entityId: 'button.baby_alarm_start', deviceId: 'cam', configEntryId: 'tapo1' },
        { entityId: 'binary_sensor.baby_noise', deviceId: 'cam', configEntryId: 'tapo1' },
        { entityId: 'switch.old_privacy', deviceId: 'cam', configEntryId: 'tapo1' },
        { entityId: 'light.old_floodlight', deviceId: 'cam', configEntryId: 'tapo1' },
        // Disabled entities never count.
        { entityId: 'sensor.baby_disabled', deviceId: 'cam', configEntryId: 'tapo1', disabledBy: 'user' },
      ],
      deviceRegistry: [{ id: 'cam', name: 'Camera Bebe' }],
    });

    const device = at(devices, 0);
    expect(device.status).toBe('warning');
    expect(device.configEntryId).toBe('tapo1');
    expect(device.unavailableEntityCount).toBe(1);
    expect(device.unavailableEntities).toEqual([{ id: 'binary_sensor.baby_noise', name: 'Noise' }]);
    expect(device.orphanedEntities.map((entity) => entity.id).sort()).toEqual([
      'light.old_floodlight',
      'switch.old_privacy',
    ]);
    expect(device.issues.map((issue) => issue.code)).toEqual(['entity_unavailable', 'entities_orphaned']);
  });

  it('fails closed when Home Assistant is disconnected', () => {
    const devices = buildDeviceHealthSnapshots({
      locale: 'it',
      connected: false,
      states: {
        'light.kitchen': { state: 'on' },
      },
      entityRegistry: [{ entityId: 'light.kitchen', deviceId: 'kitchen-light' }],
      deviceRegistry: [{ id: 'kitchen-light', name: 'Luce cucina' }],
    });

    expect(at(devices, 0).status).toBe('unknown');
    expect(at(devices, 0).issues).toEqual([
      expect.objectContaining({ code: 'connection_unavailable' }),
    ]);
  });

  it('summarizes each status and maintenance signal once', () => {
    const summary = summarizeDeviceHealth([
      {
        id: 'one',
        name: 'One',
        status: 'warning',
        statusLabel: 'Da controllare',
        issues: [{ code: 'battery_low', label: 'Batteria', detail: 'Bassa' }],
        entities: [],
        entityCount: 0,
        unavailableEntityCount: 0,
        unavailableEntities: [],
        orphanedEntities: [],
        batteryLevel: 10,
        updateAvailable: true,
        updateEntityIds: ['update.one'],
        dashboardWidgetCount: 0,
      },
      {
        id: 'two',
        name: 'Two',
        status: 'operational',
        statusLabel: 'Operativo',
        issues: [],
        entities: [],
        entityCount: 0,
        unavailableEntityCount: 0,
        unavailableEntities: [],
        orphanedEntities: [],
        updateAvailable: false,
        updateEntityIds: [],
        dashboardWidgetCount: 0,
      },
    ]);

    expect(summary).toMatchObject({
      total: 2,
      operational: 1,
      warning: 1,
      lowBattery: 1,
      updates: 1,
    });
  });

  it('does not raise attention for a firmware placeholder a user cannot act on', () => {
    // An IKEA TRADFRI bulb reports its firmware entity as unavailable as a
    // matter of course. The bulb itself is fine and there is nothing to do, so
    // flagging it only teaches people to ignore the badge.
    const devices = buildDeviceHealthSnapshots({
      connected: true,
      states: {
        'light.ikea_tradfri_bulb_02': { state: 'off' },
        'update.ikea_tradfri_bulb_02_firmware': { state: 'unavailable' },
      },
      entityRegistry: [
        { entityId: 'light.ikea_tradfri_bulb_02', deviceId: 'bulb' },
        { entityId: 'update.ikea_tradfri_bulb_02_firmware', deviceId: 'bulb' },
      ],
      deviceRegistry: [{ id: 'bulb', nameByUser: 'Ikea tradfri bulb 02' }],
      areas: [],
      widgets: [],
      locale: 'en',
    });

    expect(devices[0]?.status).toBe('operational');
    expect(devices[0]?.issues.map((issue) => issue.code)).not.toContain('entity_unavailable');
  });

  it('counts only the device own entities that are unavailable, in the number and the text', () => {
    const devices = buildDeviceHealthSnapshots({
      connected: true,
      states: {
        'light.hall': { state: 'on' },
        'light.hall_night': { state: 'unavailable' },
        'sensor.hall_signal': { state: 'unavailable' },
        'number.hall_start_level': { state: 'unavailable' },
      },
      entityRegistry: [
        { entityId: 'light.hall', deviceId: 'hall' },
        { entityId: 'light.hall_night', deviceId: 'hall' },
        { entityId: 'sensor.hall_signal', deviceId: 'hall', entityCategory: 'diagnostic' },
        { entityId: 'number.hall_start_level', deviceId: 'hall', entityCategory: 'config' },
      ],
      deviceRegistry: [{ id: 'hall', nameByUser: 'Hall light' }],
      areas: [],
      widgets: [],
      locale: 'en',
    });

    const hall = at(devices, 0);
    expect(hall.unavailableEntityCount).toBe(1);
    expect(hall.status).toBe('warning');
    expect(hall.issues.find((issue) => issue.code === 'entity_unavailable')?.detail).toBe('1 entity is unavailable.');
  });
});
