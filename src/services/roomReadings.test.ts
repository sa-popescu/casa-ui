import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import {
  disambiguateEntityLabels,
  hasRecordedHistory,
  resolveEntityReading,
  resolveEntityUnit,
} from './roomReadings';
import type { HaEntityState } from '../types/ha';

function state(partial: Partial<HaEntityState> & { state: string }): HaEntityState {
  return partial as HaEntityState;
}

describe('resolveEntityReading', () => {
  it('tells the four situations behind an empty tile apart', () => {
    expect(resolveEntityReading('sensor.a', undefined).status).toBe('loading');
    expect(resolveEntityReading('sensor.a', state({ state: 'unavailable' })).status).toBe('unavailable');
    expect(resolveEntityReading('sensor.a', state({ state: 'unknown' })).status).toBe('unavailable');
    expect(resolveEntityReading('sensor.a', state({ state: '' })).status).toBe('noValue');
    expect(resolveEntityReading('sensor.a', state({ state: 'none' })).status).toBe('noValue');
    expect(resolveEntityReading('sensor.a', state({ state: '21.5' })).status).toBe('measured');
  });

  it('keeps the unit when the reading is missing, because it says what is missing', () => {
    const reading = resolveEntityReading(
      'sensor.a',
      state({ state: 'unavailable', unit: '°C' }),
    );
    expect(reading.status).toBe('unavailable');
    expect(reading.value).toBeNull();
    expect(reading.unit).toBe('°C');
  });

  it('reads the unit the entity publishes, whichever field carries it', () => {
    expect(resolveEntityUnit(state({ state: '2', unit: 'W' }))).toBe('W');
    expect(
      resolveEntityUnit(state({ state: '2', rawAttributes: { unit_of_measurement: 'A' } })),
    ).toBe('A');
    expect(
      resolveEntityUnit(state({ state: '2', rawAttributes: { native_unit_of_measurement: 'V' } })),
    ).toBe('V');
    expect(resolveEntityUnit(state({ state: '2' }))).toBeNull();
  });

  it('prefers the mapped numeric value but still parses a plain numeric state', () => {
    expect(resolveEntityReading('sensor.a', state({ state: '3', numericValue: 3 })).value).toBe(3);
    expect(resolveEntityReading('sensor.a', state({ state: ' -4.5 ' })).value).toBe(-4.5);
  });

  it('treats a non-numeric state as a real reading rather than as an absence', () => {
    const reading = resolveEntityReading('sensor.a', state({ state: 'home' }));
    expect(reading.status).toBe('measured');
    expect(reading.value).toBeNull();
    expect(reading.text).toBe('home');
  });

  it('never invents a value', () => {
    const reading = resolveEntityReading('sensor.a', state({ state: 'unavailable' }));
    expect(reading.value).toBeNull();
    expect(reading.text).toBeNull();
  });
});

describe('hasRecordedHistory', () => {
  it('only claims a history when the entity declares a state class', () => {
    expect(hasRecordedHistory(state({ state: '1', rawAttributes: { state_class: 'measurement' } }))).toBe(true);
    expect(hasRecordedHistory(state({ state: '1' }))).toBe(false);
    expect(hasRecordedHistory(undefined)).toBe(false);
  });
});

describe('disambiguateEntityLabels', () => {
  it('keeps the half that differs when a shared prefix eats the column', () => {
    const labels = disambiguateEntityLabels([
      { entityId: 'sensor.socket_ozone_power', name: 'Socket - OzonePurifier Power' },
      { entityId: 'sensor.socket_ozone_current', name: 'Socket - OzonePurifier Current' },
      { entityId: 'sensor.socket_ozone_voltage', name: 'Socket - OzonePurifier Voltage' },
    ]);
    expect(labels.map((entry) => entry.label)).toEqual(['Power', 'Current', 'Voltage']);
    expect(at(labels, 0).fullName).toBe('Socket - OzonePurifier Power');
  });

  it('leaves a shared prefix alone when the difference is only an ordinal', () => {
    const labels = disambiguateEntityLabels([
      { entityId: 'light.hol_1', name: 'Hol Lumina 1' },
      { entityId: 'light.hol_2', name: 'Hol Lumina 2' },
    ]);
    expect(labels.map((entry) => entry.label)).toEqual(['Hol Lumina 1', 'Hol Lumina 2']);
  });

  it('does not touch names that never collided', () => {
    const labels = disambiguateEntityLabels([
      { entityId: 'sensor.temp', name: 'Temperature' },
      { entityId: 'sensor.hum', name: 'Humidity' },
    ]);
    expect(labels.map((entry) => entry.label)).toEqual(['Temperature', 'Humidity']);
  });

  it('falls back to the entity id when two entities share one name exactly', () => {
    const labels = disambiguateEntityLabels([
      { entityId: 'sensor.plug_a_power', name: 'Power' },
      { entityId: 'sensor.plug_b_energy', name: 'Power' },
    ]);
    expect(at(labels, 0).label).toBe('Power · Power');
    expect(at(labels, 1).label).toBe('Power · Energy');
  });
});
