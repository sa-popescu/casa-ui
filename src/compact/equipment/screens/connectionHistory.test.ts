import { describe, expect, it } from 'vitest';
import { MIN_OUTAGE_MS, parseStateRows, summarizeConnection } from './connectionHistory';
import { formatSpan, isStaleScreen, pageKeyOf, splitScreens } from './screenModel';
import type { DeviceInfo } from '../../../services/deviceProtocol';

const HOUR = 3_600_000;

describe('parseStateRows', () => {
  it('reads the compact websocket rows, in seconds, oldest first', () => {
    const rows = parseStateRows({ 'binary_sensor.x': [{ s: 'off', lu: 200 }, { s: 'on', lu: 100 }, { s: 'unavailable', lu: 300 }] }, 'binary_sensor.x');
    expect(rows).toEqual([
      { at: 100_000, online: true },
      { at: 200_000, online: false },
      { at: 300_000, online: null },
    ]);
  });
});

describe('summarizeConnection', () => {
  const now = new Date(2026, 10, 8, 12, 0, 0).getTime();
  const start = now - 7 * 24 * HOUR;

  it('counts the time connected and lists the outages, newest first', () => {
    const drop = new Date(2026, 10, 8, 5, 0, 0).getTime();
    const rows = [
      { at: start - HOUR, online: true },
      { at: drop, online: false },
      { at: drop + 3 * 60_000, online: true },
      // A reload: too short to list.
      { at: drop + HOUR, online: false },
      { at: drop + HOUR + MIN_OUTAGE_MS - 1, online: true },
    ];
    const history = summarizeConnection(rows, start, now);
    expect(history.outages).toEqual([{ from: drop, to: drop + 3 * 60_000 }]);
    expect(history.uptime).toBeGreaterThan(0.999);
    expect(history.uptime).toBeLessThan(1);
    expect(history.days).toHaveLength(7);
    expect(history.days[0]!.segments.some((segment) => segment.online === false)).toBe(true);
  });

  it('keeps an outage still going on open', () => {
    const history = summarizeConnection([{ at: start, online: true }, { at: now - HOUR, online: false }], start, now);
    expect(history.outages).toEqual([{ from: now - HOUR, to: null }]);
  });

  it('has no share without data', () => {
    expect(summarizeConnection([], start, now).uptime).toBeNull();
  });
});

function screen(patch: Partial<DeviceInfo>): DeviceInfo {
  return {
    deviceId: 'id',
    name: 'Screen',
    entityId: null,
    musicPlayer: null,
    online: true,
    playback: null,
    title: null,
    battery: null,
    charging: null,
    screen: null,
    app: null,
    version: null,
    volume: null,
    muted: false,
    dim: 0,
    locked: false,
    page: null,
    cameraStream: null,
    camera: null,
    seenAt: null,
    recovery: null,
    lastMessage: null,
    ...patch,
  };
}

describe('the screens', () => {
  it('lists this device first among the connected, the most recently seen first among the others', () => {
    const { online, offline } = splitScreens(
      [
        screen({ deviceId: 'a', name: 'Lenovo' }),
        screen({ deviceId: 'b', name: 'Surface' }),
        screen({ deviceId: 'c', name: 'iPhone', online: false, seenAt: 1000 }),
        screen({ deviceId: 'd', name: 'Edge', online: false, seenAt: 5000 }),
      ],
      'b',
    );
    expect(online.map((device) => device.deviceId)).toEqual(['b', 'a']);
    expect(offline.map((device) => device.deviceId)).toEqual(['d', 'c']);
  });

  it('never forgets in bulk a screen whose last visit Home Assistant does not know', () => {
    const now = 30 * 24 * HOUR;
    expect(isStaleScreen(screen({ online: false, seenAt: now - 8 * 24 * HOUR }), now)).toBe(true);
    expect(isStaleScreen(screen({ online: false, seenAt: null }), now)).toBe(false);
    expect(isStaleScreen(screen({ online: true, seenAt: 1 }), now)).toBe(false);
  });

  it('names the page a screen shows', () => {
    expect(pageKeyOf('/media?tab=radio')).toBe('compact.radio.title');
    expect(pageKeyOf('/bebe')).toBe('compact.nav.babyLive');
    expect(pageKeyOf('/equipment?tab=appliances')).toBe('navigation.equipment');
    expect(pageKeyOf(null)).toBeNull();
  });

  it('writes a span the short way', () => {
    const t = (key: string, parameters?: Record<string, string | number>) => `${key}:${JSON.stringify(parameters ?? {})}`;
    expect(formatSpan(30_000, t as never)).toBe('equipment.span.lessThanMinute:{}');
    expect(formatSpan(3 * 60_000, t as never)).toBe('equipment.span.minutes:{"count":3}');
    expect(formatSpan(6 * HOUR + 41 * 60_000, t as never)).toBe('equipment.span.hoursMinutes:{"hours":6,"minutes":41}');
    expect(formatSpan(50 * HOUR, t as never)).toBe('equipment.span.days:{"count":2}');
  });
});
