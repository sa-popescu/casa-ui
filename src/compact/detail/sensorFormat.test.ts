import { describe, expect, it } from 'vitest';
import { binarySensorLabel, describeSensorReading, joinReading, sensorFractionDigits } from './sensorFormat';

const t = (key: string) => key;
const formatNumber = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat('en', options).format(value);
const formatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(value);
const context = { t, formatNumber, formatDate, now: Date.parse('2026-09-29T12:00:00Z') };

describe('describeSensorReading', () => {
  it('splits a number from its unit with the digits its class deserves', () => {
    const temperature = describeSensorReading('sensor.t', { state: '23.456', rawAttributes: { device_class: 'temperature', unit_of_measurement: '°C' } }, context);
    expect(temperature).toEqual({ value: '23.5', unit: '°C', numeric: 23.456 });
    expect(joinReading(temperature)).toBe('23.5 °C');
    const humidity = describeSensorReading('sensor.h', { state: '41.7', unit: '%', rawAttributes: { device_class: 'humidity' } }, context);
    expect(joinReading(humidity)).toBe('42%');
  });

  it('writes a timestamp as a time today and with the day otherwise', () => {
    const today = describeSensorReading('sensor.sunrise', { state: '2026-09-29T08:40:00Z', rawAttributes: { device_class: 'timestamp' } }, context);
    expect(today.value).toMatch(/08:40/);
    const earlier = describeSensorReading('sensor.backup', { state: '2026-09-20T08:40:00Z', rawAttributes: { device_class: 'timestamp' } }, context);
    expect(earlier.value).toMatch(/Sep/);
    expect(earlier.value).toMatch(/08:40/);
  });

  it('shows a contract or meter number as written, never grouped', () => {
    expect(describeSensorReading('sensor.contract', { state: '8001316650', rawAttributes: {} }, context)).toEqual({ value: '8001316650' });
    expect(describeSensorReading('sensor.code', { state: '0042', rawAttributes: {} }, context)).toEqual({ value: '0042' });
    // A quantity keeps its grouping: it has a unit, or it is short.
    expect(describeSensorReading('sensor.index', { state: '6528', rawAttributes: { unit_of_measurement: 'kWh' } }, context).value).toBe('6,528');
    expect(describeSensorReading('sensor.total', { state: '2128', rawAttributes: {} }, context).value).toBe('2,128');
    expect(describeSensorReading('sensor.energy', { state: '12345678', rawAttributes: { state_class: 'total_increasing' } }, context).value).toBe('12,345,678');
  });

  it('turns an enum into words and never shows the raw key', () => {
    expect(describeSensorReading('sensor.washer', { state: 'rinse_cycle', rawAttributes: { device_class: 'enum' } }, context).value).toBe('Rinse cycle');
  });

  it('says what a binary sensor means', () => {
    expect(describeSensorReading('binary_sensor.window', { state: 'on', rawAttributes: { device_class: 'window' } }, context).value).toBe('compact.state.open');
    expect(binarySensorLabel('battery', true, t)).toBe('detailDevices.binary.batteryLow');
    expect(binarySensorLabel(undefined, false, t)).toBe('compact.state.off');
  });

  it('keeps a small energy reading precise and a large power reading whole', () => {
    expect(sensorFractionDigits('energy', 'kWh', 3.456)).toBe(2);
    expect(sensorFractionDigits('power', 'W', 1450)).toBe(0);
    expect(sensorFractionDigits(undefined, 'ppm', 4.25)).toBe(2);
  });
});
