import { describe, expect, it } from 'vitest';
import { applyAutomationEdit, automationBodyText, automationMode, summarizeAutomation } from './haAutomationConfig';

const MODERN = {
  id: '1752855524795',
  alias: 'Kitchen light',
  description: 'At dusk',
  mode: 'restart',
  triggers: [{ trigger: 'state', entity_id: 'binary_sensor.kitchen_motion', to: 'on' }],
  conditions: [{ condition: 'sun', after: 'sunset' }],
  actions: [{ action: 'light.turn_on', target: { entity_id: 'light.kitchen' } }, { delay: '00:05:00' }],
  variables: { kept: true },
};

const LEGACY = {
  id: 'old',
  alias: 'Old style',
  trigger: [{ platform: 'time', at: '07:00' }],
  action: [{ service: 'switch.turn_on', entity_id: 'switch.kettle' }],
};

describe('an automation edited as Home Assistant keeps it', () => {
  it('shows the three lists as JSON under the names the automation uses', () => {
    expect(JSON.parse(automationBodyText(MODERN))).toEqual({
      triggers: MODERN.triggers,
      conditions: MODERN.conditions,
      actions: MODERN.actions,
    });
    expect(Object.keys(JSON.parse(automationBodyText(LEGACY)))).toEqual(['trigger', 'conditions', 'action']);
    expect(automationMode(MODERN)).toBe('restart');
    expect(automationMode(LEGACY)).toBe('single');
  });

  it('keeps what it does not edit and takes the new name, mode and lists', () => {
    const body = JSON.stringify({ triggers: [{ trigger: 'time', at: '08:00' }], conditions: [], actions: MODERN.actions });
    const result = applyAutomationEdit(MODERN, { alias: ' Kitchen at eight ', description: '', mode: 'single', body });
    expect(result).toEqual({
      config: {
        id: '1752855524795',
        alias: 'Kitchen at eight',
        mode: 'single',
        triggers: [{ trigger: 'time', at: '08:00' }],
        conditions: [],
        actions: MODERN.actions,
        variables: { kept: true },
      },
    });
  });

  it('moves a list to the name the JSON gives it, never leaving both', () => {
    const body = JSON.stringify({ triggers: [{ trigger: 'time', at: '07:30' }], conditions: [], action: LEGACY.action });
    const result = applyAutomationEdit(LEGACY, { alias: 'Old style', description: 'x', mode: 'queued', body });
    expect('config' in result && result.config).toMatchObject({ triggers: [{ trigger: 'time', at: '07:30' }], description: 'x' });
    expect('config' in result && 'trigger' in result.config).toBe(false);
  });

  it('refuses what Home Assistant could not take, before asking it', () => {
    const edit = { alias: 'A', description: '', mode: 'single' as const };
    expect(applyAutomationEdit(MODERN, { ...edit, body: '{ triggers: [' })).toEqual({ error: 'json' });
    expect(applyAutomationEdit(MODERN, { ...edit, body: '[]' })).toEqual({ error: 'shape' });
    expect(applyAutomationEdit(MODERN, { ...edit, body: '{"id": "other"}' })).toEqual({ error: 'shape' });
    expect(applyAutomationEdit(MODERN, { ...edit, body: '{"triggers": 5}' })).toEqual({ error: 'shape' });
    expect(applyAutomationEdit(MODERN, { ...edit, alias: '  ', body: '{}' })).toEqual({ error: 'alias' });
  });

  it('sums the automation up in one line per item', () => {
    expect(summarizeAutomation(MODERN)).toEqual({
      triggers: ['state · binary_sensor.kitchen_motion · → on'],
      conditions: ['sun'],
      actions: ['light.turn_on · light.kitchen', 'delay'],
    });
    expect(summarizeAutomation(LEGACY)).toEqual({
      triggers: ['time · 07:00'],
      conditions: [],
      actions: ['switch.turn_on · switch.kettle'],
    });
  });
});
