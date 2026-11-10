import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HaEntityState } from '../../../types/ha';
import type { SystemSensorKind, SystemSensorMatch } from '../systemSensors/systemSensorKinds';
import {
  derivedUsagePercent,
  metricTone,
  pickSystemReadings,
  readSystemVitals,
  resolveBootTimeMs,
  resolveHistoryForEntity,
} from './systemReadingsModel';

function sensor(
  kind: SystemSensorKind,
  state: string,
  options: { unit?: string; deviceClass?: string; entityId?: string } = {},
): SystemSensorMatch {
  const entity: HaEntityState = {
    state,
    unit: options.unit,
    rawAttributes: options.deviceClass ? { device_class: options.deviceClass } : {},
  };
  return { entityId: options.entityId ?? `sensor.${kind}`, entity, kind, score: 1 };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('metricTone', () => {
  it('turns warn and danger at their thresholds, and stays ok without a value', () => {
    expect(metricTone(null, 60, 80)).toBe('ok');
    expect(metricTone(59.9, 60, 80)).toBe('ok');
    expect(metricTone(60, 60, 80)).toBe('warn');
    expect(metricTone(80, 60, 80)).toBe('danger');
  });
});

describe('derivedUsagePercent', () => {
  it('divides by the total, or by used plus free, in the same unit only', () => {
    const used = sensor('diskUse', '30', { unit: 'GiB' });
    expect(derivedUsagePercent(used, sensor('diskFree', '70', { unit: 'GiB' }), null)).toBe(30);
    expect(derivedUsagePercent(used, null, sensor('diskTotal', '60', { unit: 'GiB' }))).toBe(50);
    expect(derivedUsagePercent(used, sensor('diskFree', '70', { unit: 'GB' }), null)).toBeNull();
    expect(derivedUsagePercent(null, sensor('diskFree', '70', { unit: 'GiB' }), null)).toBeNull();
  });
});

describe('readSystemVitals', () => {
  it('counts a low power supply towards the worst tone, and a stale backup as a warning', () => {
    const readings = pickSystemReadings([
      sensor('processorUse', '12', { unit: '%' }),
      sensor('powerSupply', 'on', { entityId: 'binary_sensor.rpi_power_status', deviceClass: 'problem' }),
    ]);
    const vitals = readSystemVitals(readings);
    expect(vitals.cpuValue).toBe(12);
    expect(vitals.cpuTone).toBe('ok');
    expect(vitals.powerHealth).toBe('problem');
    expect(vitals.worstTone).toBe('danger');
    expect(vitals.hasSystemTelemetry).toBe(true);

    const stale = readSystemVitals(
      pickSystemReadings([sensor('backupsStale', 'on', { entityId: 'binary_sensor.backups_stale', deviceClass: 'problem' })]),
    );
    expect(stale.worstTone).toBe('warn');
    expect(stale.hasSystemTelemetry).toBe(false);
  });

  it('keeps only the load averages that have a number, in window order', () => {
    const readings = pickSystemReadings([sensor('load15m', '0.5'), sensor('load1m', '1.25'), sensor('load5m', 'unknown')]);
    expect(readings.loadAverages).toEqual([
      { minutes: 1, value: 1.25 },
      { minutes: 15, value: 0.5 },
    ]);
  });
});

describe('resolveBootTimeMs', () => {
  it('reads a boot timestamp as it is and a duration back from now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-09T12:00:00Z'));
    expect(resolveBootTimeMs(sensor('uptime', '2026-11-08T12:00:00+00:00', { deviceClass: 'timestamp' }))).toBe(
      Date.parse('2026-11-08T12:00:00Z'),
    );
    expect(resolveBootTimeMs(sensor('uptime', '2', { unit: 'h' }))).toBe(Date.parse('2026-11-09T10:00:00Z'));
    expect(resolveBootTimeMs(sensor('uptime', 'unknown'))).toBeNull();
    expect(resolveBootTimeMs(null)).toBeNull();
  });
});

describe('resolveHistoryForEntity', () => {
  it('finds the samples under the id or its lower case, without non-finite values', () => {
    const history = { 'sensor.cpu': [1, Number.NaN, 3] };
    expect(resolveHistoryForEntity(history, ' sensor.cpu ')).toEqual([1, 3]);
    expect(resolveHistoryForEntity(history, 'sensor.CPU')).toEqual([1, 3]);
    expect(resolveHistoryForEntity(history, undefined)).toEqual([]);
  });
});
