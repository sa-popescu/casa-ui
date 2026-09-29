import { describe, expect, it } from 'vitest';
import {
  resolveSecuritySensorCondition,
  resolveSecuritySensorKind,
  resolveSecuritySensorStatus,
  sortSecuritySensorsUnavailableFirst,
} from './securitySensorStatus';

function sensor(state: string | undefined, deviceClass?: string) {
  return { state, rawAttributes: deviceClass ? { device_class: deviceClass } : {} };
}

describe('resolveSecuritySensorCondition', () => {
  it('never reports an unreachable sensor as closed', () => {
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', 'unavailable')).toBe('unavailable');
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', 'unknown')).toBe('unavailable');
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', undefined)).toBe('unavailable');
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', 'garbage')).toBe('unavailable');
  });

  it('reads the on and off states Home Assistant reports', () => {
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', 'on')).toBe('active');
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', ' ON ')).toBe('active');
    expect(resolveSecuritySensorCondition('binary_sensor.front_door', 'off')).toBe('inactive');
  });
});

describe('resolveSecuritySensorKind', () => {
  it('follows the declared device class', () => {
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'garage_door'))).toBe('door');
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'window'))).toBe('window');
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'occupancy'))).toBe('motion');
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'carbon_monoxide'))).toBe('carbonMonoxide');
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'smoke'))).toBe('smoke');
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'heat'))).toBe('heat');
    expect(resolveSecuritySensorKind('binary_sensor.a', sensor('off', 'moisture'))).toBe('moisture');
  });

  it('does not let the name override a declared class', () => {
    expect(resolveSecuritySensorKind('binary_sensor.door_vibration', sensor('off', 'vibration'))).toBe('generic');
  });

  it('falls back to the entity id only when no class is declared', () => {
    expect(resolveSecuritySensorKind('binary_sensor.porta_ingresso', sensor('off'))).toBe('door');
    expect(resolveSecuritySensorKind('binary_sensor.pir_corridoio', sensor('off'))).toBe('motion');
    expect(resolveSecuritySensorKind('binary_sensor.rilevatore_fumo', sensor('off'))).toBe('smoke');
    expect(resolveSecuritySensorKind('binary_sensor.gas_cucina', sensor('off'))).toBe('gas');
    expect(resolveSecuritySensorKind('binary_sensor.contatto_ausiliario', sensor('off'))).toBe('generic');
  });
});

describe('resolveSecuritySensorStatus', () => {
  it('never labels a detector with the padlock words of a door', () => {
    for (const deviceClass of ['motion', 'smoke', 'gas', 'carbon_monoxide', 'heat', 'moisture']) {
      for (const state of ['on', 'off']) {
        const { labelKey } = resolveSecuritySensorStatus('binary_sensor.a', sensor(state, deviceClass));
        expect(['security.sensors.open', 'security.sensors.closed']).not.toContain(labelKey);
      }
    }
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'window')).labelKey).toBe('security.sensors.open');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'garage_door')).labelKey).toBe('security.sensors.closed');
  });

  it('labels each kind with its own words', () => {
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'door'))).toEqual({
      kind: 'door', condition: 'active', tone: 'danger', labelKey: 'security.sensors.open',
    });
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'door')).labelKey).toBe('security.sensors.closed');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'motion')).labelKey).toBe('security.sensors.motion');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'presence')).labelKey).toBe('security.sensors.still');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'smoke')).labelKey).toBe('security.sensors.smoke');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'smoke')).labelKey).toBe('security.sensors.clear');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'gas')).labelKey).toBe('security.sensors.gas');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'gas')).labelKey).toBe('security.sensors.clear');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'carbon_monoxide')).labelKey).toBe('security.sensors.carbonMonoxide');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'heat')).labelKey).toBe('security.sensors.heat');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'moisture')).labelKey).toBe('security.sensors.wet');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'moisture')).labelKey).toBe('security.sensors.dry');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('on', 'tamper')).labelKey).toBe('security.sensors.active');
    expect(resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'tamper'))).toMatchObject({
      tone: 'success', labelKey: 'security.sensors.inactive',
    });
  });

  it('shows an unreachable door as unavailable in a neutral tone', () => {
    expect(resolveSecuritySensorStatus('binary_sensor.front_door', sensor('unavailable', 'door'))).toEqual({
      kind: 'door', condition: 'unavailable', tone: 'neutral', labelKey: 'security.sensors.unavailable',
    });
    expect(resolveSecuritySensorStatus('binary_sensor.front_door', undefined).condition).toBe('unavailable');
  });
});

describe('sortSecuritySensorsUnavailableFirst', () => {
  it('moves unreachable sensors to the top and keeps the rest in order', () => {
    const rows = [
      { entityId: 'a', status: resolveSecuritySensorStatus('binary_sensor.a', sensor('off', 'door')) },
      { entityId: 'b', status: resolveSecuritySensorStatus('binary_sensor.b', sensor('unavailable', 'door')) },
      { entityId: 'c', status: resolveSecuritySensorStatus('binary_sensor.c', sensor('on', 'window')) },
      { entityId: 'd', status: resolveSecuritySensorStatus('binary_sensor.d', sensor('unknown', 'motion')) },
    ];
    expect(sortSecuritySensorsUnavailableFirst(rows).map((row) => row.entityId)).toEqual(['b', 'd', 'a', 'c']);
  });
});
