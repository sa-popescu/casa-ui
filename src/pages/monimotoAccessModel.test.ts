import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../types/ha';
import {
  MONIMOTO_LOCATION_STALE_AFTER_MS,
  monimotoLocationFreshness,
  resolveMonimotoAccessTrackers,
} from './monimotoAccessModel';

const registry = [
  { entityId: 'device_tracker.monimoto_9_location', platform: 'monimoto', deviceId: 'm9', name: 'Motorcycle' },
  {
    entityId: 'sensor.monimoto_9_last_known_location_updated',
    platform: 'monimoto',
    deviceId: 'm9',
    name: 'Last known location updated',
  },
  { entityId: 'sensor.monimoto_9_battery_percentage', platform: 'monimoto', deviceId: 'm9' },
  { entityId: 'device_tracker.phone', platform: 'mobile_app', deviceId: 'phone' },
];

describe('Monimoto access model', () => {
  it('selects Monimoto trackers and joins location time and battery by device', () => {
    const states: HaEntityStateMap = {
      'device_tracker.monimoto_9_location': {
        state: 'not_home',
        rawAttributes: { latitude: 44.4268, longitude: 26.1025 },
      },
      'sensor.monimoto_9_last_known_location_updated': { state: '2026-10-02T10:00:00Z' },
      'sensor.monimoto_9_battery_percentage': { state: '82' },
    };

    expect(resolveMonimotoAccessTrackers(states, registry)).toEqual([
      {
        entityId: 'device_tracker.monimoto_9_location',
        name: 'Motorcycle',
        state: 'not_home',
        latitude: 44.4268,
        longitude: 26.1025,
        locationUpdatedAt: Date.parse('2026-10-02T10:00:00Z'),
        batteryPercent: 82,
      },
    ]);
  });

  it('keeps a tracker visible when its location has not arrived yet', () => {
    const trackers = resolveMonimotoAccessTrackers({}, registry);

    expect(trackers).toHaveLength(1);
    expect(trackers[0]).toMatchObject({
      state: 'unavailable',
      latitude: null,
      longitude: null,
      locationUpdatedAt: null,
      batteryPercent: null,
    });
  });

  it('classifies missing, recent and stale location timestamps', () => {
    const now = Date.parse('2026-10-02T10:20:00Z');

    expect(monimotoLocationFreshness(null, now)).toBe('unknown');
    expect(monimotoLocationFreshness(now - MONIMOTO_LOCATION_STALE_AFTER_MS, now)).toBe('recent');
    expect(monimotoLocationFreshness(now - MONIMOTO_LOCATION_STALE_AFTER_MS - 1, now)).toBe('stale');
  });
});