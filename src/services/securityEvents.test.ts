import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import { LOGBOOK_MAX_ENTITY_IDS, parseActivityEvents } from './haLogbook';
import { buildSecurityEventRows, selectSecurityEventEntityIds } from './securityEvents';

const states = {
  'alarm_control_panel.casa': { state: 'disarmed', rawAttributes: { friendly_name: 'Alarmă casă' } },
  'lock.usa': { state: 'locked', rawAttributes: { friendly_name: 'Ușa de la intrare' } },
  'binary_sensor.usa_balcon': { state: 'off', rawAttributes: { friendly_name: 'Ușa balcon', device_class: 'door' } },
  'binary_sensor.fum': { state: 'off', rawAttributes: { friendly_name: 'Fum bucătărie', device_class: 'smoke' } },
  'binary_sensor.hol': { state: 'off', rawAttributes: { friendly_name: 'Mișcare hol', device_class: 'motion' } },
  'person.andrei': { state: 'home', rawAttributes: { friendly_name: 'Andrei', user_id: 'user-1' } },
};

describe('selectSecurityEventEntityIds', () => {
  it('asks for the alarm first, then locks, then sensors, once each', () => {
    expect(selectSecurityEventEntityIds({
      alarmEntityId: 'alarm_control_panel.casa',
      lockEntityIds: ['lock.usa'],
      sensorEntityIds: ['binary_sensor.hol', 'binary_sensor.hol', ' '],
    })).toEqual(['alarm_control_panel.casa', 'lock.usa', 'binary_sensor.hol']);
  });

  it('keeps within the logbook cap by dropping sensors, never the alarm', () => {
    const sensors = Array.from({ length: 60 }, (_, index) => `binary_sensor.s${index}`);
    const ids = selectSecurityEventEntityIds({ alarmEntityId: 'alarm_control_panel.casa', lockEntityIds: [], sensorEntityIds: sensors });
    expect(ids).toHaveLength(LOGBOOK_MAX_ENTITY_IDS);
    expect(ids[0]).toBe('alarm_control_panel.casa');
  });
});

describe('buildSecurityEventRows', () => {
  const entityIds = Object.keys(states).filter((id) => !id.startsWith('person.'));

  it('labels each change the way the page labels the entity', () => {
    const events = parseActivityEvents([
      { when: 1_000, entity_id: 'binary_sensor.usa_balcon', state: 'on' },
      { when: 900, entity_id: 'binary_sensor.fum', state: 'off' },
      { when: 800, entity_id: 'binary_sensor.hol', state: 'on' },
      { when: 700, entity_id: 'lock.usa', state: 'unlocked' },
      { when: 600, entity_id: 'alarm_control_panel.casa', state: 'armed_away', context_user_id: 'user-1' },
      { when: 500, entity_id: 'alarm_control_panel.casa', state: 'triggered' },
    ]);
    const rows = buildSecurityEventRows(events, { entityIds, states });
    expect(rows.map(({ name, labelKey, tone }) => [name, labelKey, tone])).toEqual([
      ['Ușa balcon', 'security.sensors.open', 'danger'],
      ['Fum bucătărie', 'security.sensors.clear', 'success'],
      ['Mișcare hol', 'security.sensors.motion', 'danger'],
      ['Ușa de la intrare', 'security.lockState.unlocked', 'warning'],
      ['Alarmă casă', 'alarm.state.armedAway', 'success'],
      ['Alarmă casă', 'alarm.state.triggered', 'danger'],
    ]);
    expect(at(rows, 4).actorName).toBe('Andrei');
    expect(at(rows, 0).timestampMs).toBe(1_000_000);
  });

  it('shows an unreachable entity as unavailable, never as closed', () => {
    const rows = buildSecurityEventRows(
      parseActivityEvents([{ when: 1, entity_id: 'binary_sensor.usa_balcon', state: 'unavailable' }]),
      { entityIds, states },
    );
    expect(rows[0]).toMatchObject({ labelKey: 'security.sensors.unavailable', tone: 'neutral' });
  });

  it('leaves out rows for other entities and rows without a state', () => {
    const rows = buildSecurityEventRows(parseActivityEvents([
      { when: 3, entity_id: 'light.kitchen', state: 'on' },
      { when: 2, entity_id: 'binary_sensor.hol', message: 'triggered by automation' },
      { when: 1, domain: 'homeassistant', message: 'started' },
    ]), { entityIds, states });
    expect(rows).toEqual([]);
  });

  it('stops at the row limit', () => {
    const events = parseActivityEvents(
      Array.from({ length: 30 }, (_, index) => ({ when: index + 1, entity_id: 'binary_sensor.hol', state: index % 2 ? 'on' : 'off' })),
    );
    expect(buildSecurityEventRows(events, { entityIds, states, maxRows: 5 })).toHaveLength(5);
  });
});
