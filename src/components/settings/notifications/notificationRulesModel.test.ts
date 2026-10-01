import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../../../types/ha';
import { notificationRuleProblem } from '../../../services/notificationRulesProtocol';
import { sampleRule } from '../../../services/notificationRulesProtocol.fixture';
import {
  RULE_TEMPLATES,
  createRule,
  describeRule,
  entityCandidates,
  filterCandidates,
  minuteChoices,
  newRuleId,
  repeatChoices,
  ruleIssues,
  setRuleEnabled,
  switchLeftOnMode,
  upsertRule,
} from './notificationRulesModel';
import { at } from '../../../test/must';

const recipients = {
  people: [
    { id: 'person.andrei', name: 'Andrei', services: ['mobile_app_iphone_andrei'] },
    { id: 'person.homeassistant', name: 'HomeAssistant', services: [] },
  ],
  devices: [{ id: 'mobile_app_lenovotablet', name: 'LenovoTablet', person: null }],
};

function state(attributes: Record<string, unknown>, value = 'off') {
  return { state: value, rawAttributes: attributes };
}

const states: HaEntityStateMap = {
  'binary_sensor.refrigerator_door': state({ friendly_name: 'Ușa frigiderului', device_class: 'door' }),
  'binary_sensor.motion_hall': state({ friendly_name: 'Mișcare hol', device_class: 'motion' }),
  'binary_sensor.leak_bath': state({ friendly_name: 'Scurgere baie', device_class: 'moisture' }),
  'cover.garage': state({ friendly_name: 'Garaj' }, 'closed'),
  'sensor.motion_battery': state({ friendly_name: 'Baterie senzor', device_class: 'battery', unit_of_measurement: '%' }, '55'),
  'sensor.power': state({ friendly_name: 'Putere', device_class: 'power', unit_of_measurement: 'W' }, '12'),
  'light.living': state({ friendly_name: 'Lumină living' }, 'on'),
};

describe('notification rules model', () => {
  it('creates a valid rule of every template once it watches something', () => {
    for (const kind of RULE_TEMPLATES) {
      const rule = createRule(kind, [], recipients);
      expect(rule.recipients).toEqual(['person.andrei']);
      const ready = rule.entities.length === 0 && kind !== 'low_battery' && kind !== 'safety'
        ? { ...rule, entities: [kind === 'left_open' ? 'cover.garage' : kind === 'left_on' ? 'light.living' : 'sensor.power'] }
        : rule;
      const filled = kind === 'custom' ? { ...ready, state: 'on' } : ready;
      expect(notificationRuleProblem(filled)).toBeNull();
    }
  });

  it('gives each new rule an id of its own', () => {
    const id = newRuleId(['r1']);
    expect(id).toMatch(/^[a-z0-9]{1,24}$/);
    expect(id).not.toBe('r1');
  });

  it('says what stops a rule from being saved', () => {
    expect(ruleIssues(sampleRule('left_open', { entities: [], recipients: [] }))).toEqual(['entities', 'recipients']);
    expect(ruleIssues(sampleRule('safety', { entities: [] }))).toEqual([]);
    expect(ruleIssues(sampleRule('custom', { state: '' }))).toEqual(['state']);
    expect(ruleIssues(sampleRule('custom', { entities: ['sensor.power'], action: { verb: 'off', entity_id: null } }))).toEqual(['action']);
    expect(ruleIssues(sampleRule('left_open', { quiet_hours: { start: '22:00', end: '22:00' } }))).toEqual(['quietHours']);
  });

  it('offers the entities each template can watch', () => {
    expect(entityCandidates('left_open', states).map((entry) => entry.id)).toEqual(['cover.garage', 'binary_sensor.refrigerator_door']);
    expect(entityCandidates('safety', states).map((entry) => entry.id)).toEqual(['binary_sensor.leak_bath']);
    expect(entityCandidates('low_battery', states).map((entry) => entry.id)).toEqual(['sensor.motion_battery']);
    expect(entityCandidates('left_on', states).map((entry) => entry.id)).toEqual(['light.living']);
    // What the rule already watches stays listed.
    expect(entityCandidates('left_open', states, ['binary_sensor.gone']).map((entry) => entry.id)).toContain('binary_sensor.gone');
    expect(filterCandidates(entityCandidates('custom', states), 'usa').map((entry) => entry.id)).toEqual([
      'binary_sensor.refrigerator_door',
    ]);
  });

  it('keeps the choices within the integration’s bounds', () => {
    expect(minuteChoices(sampleRule('safety'))).toEqual([]);
    expect(Math.min(...minuteChoices(sampleRule('left_on', { mode: 'duration', minutes: 120 })))).toBe(30);
    expect(minuteChoices(sampleRule('left_open', { minutes: 7 }))).toContain(7);
    expect(repeatChoices(sampleRule('low_battery'))).toEqual([]);
    expect(repeatChoices(sampleRule('safety'))).toContain(5);
    expect(repeatChoices(sampleRule('left_open'))[0]).toBeNull();
    const away = switchLeftOnMode(sampleRule('left_on', { mode: 'duration', minutes: 600 }), 'away');
    expect(notificationRuleProblem(away)).toBeNull();
  });

  it('says what a rule does in plain words', () => {
    const t = (key: string, parameters: Record<string, string | number> = {}) =>
      `${key}(${Object.entries(parameters).map(([name, value]) => `${name}=${value}`).join(',')})`;
    const overview = {
      id: 'r1', kind: 'left_open' as const, name: '', enabled: true, entities: ['binary_sensor.refrigerator_door'],
      minutes: 5, mode: null, threshold: null, state: null, action: null,
      quietHours: { start: '22:00', end: '07:00' }, repeatMinutes: 30, recipients: ['Andrei'],
    };
    const lines = describeRule(t as never, overview, states);
    expect(lines[0]).toContain('settings.notifications.describe.left_open(what=Ușa frigiderului');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('settings.notifications.describe.quietHours(start=22:00,end=07:00)');
    const custom = describeRule(t as never, { ...overview, kind: 'custom', minutes: 0, state: 'on', action: 'off', quietHours: null, repeatMinutes: null, entities: [] }, states);
    expect(custom[0]).toContain('describe.custom_now');
    expect(custom[1]).toContain('describe.button(verb=settings.notifications.verb.off');
  });

  it('changes one rule and keeps the others', () => {
    const rules = [sampleRule('left_open'), sampleRule('safety', { id: 'r2' })];
    expect(setRuleEnabled(rules, 'r2', false).map((rule) => rule.enabled)).toEqual([true, false]);
    expect(at(upsertRule(rules, sampleRule('left_open', { name: 'Frigider' })), 0).name).toBe('Frigider');
    expect(upsertRule(rules, sampleRule('unavailable', { id: 'r3' }))).toHaveLength(3);
  });
});
