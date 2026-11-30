import { describe, expect, it } from 'vitest';
import english from '../../i18n/locales/en.json';
import type { HaEntityStateMap } from '../../types/ha';
import type { ActionOption, ConditionOption, EventOption, Translate } from './automationTypes';
import { planAutomationSave, type SavableDraft } from './builder/automationSavePlan';
import { buildNarrativePreview } from './builder/narrativePreview';
import { toHaAction, toHaCondition, toHaTrigger } from './ha/haAutomationPayload';
import { createActionOptions, createConditionOptions, createEventOptions } from './options/entityOptions';
import {
  createScheduleConditionTemplates,
  describeScheduleCondition,
  withScheduleValues,
} from './options/scheduleConditions';
import { buildTitle } from './records/automationTitle';

// The English catalog, with its {placeholders} filled in.
const t = ((key: string, params: Record<string, string | number> = {}) =>
  String((english as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, name) =>
    String(params[name] ?? `{${name}}`),
  )) as Translate;

function entity(entityId: string, state: string, attributes: Record<string, unknown> = {}) {
  return { entityId, state, rawAttributes: attributes } as unknown as HaEntityStateMap[string];
}

const states: HaEntityStateMap = {
  'binary_sensor.front_door': entity('binary_sensor.front_door', 'off', {
    friendly_name: 'Front door',
    device_class: 'door',
  }),
  'binary_sensor.hall_motion': entity('binary_sensor.hall_motion', 'off', {
    friendly_name: 'Hall motion',
    device_class: 'motion',
  }),
  'person.ana': entity('person.ana', 'home', { friendly_name: 'Ana' }),
  'light.hall': entity('light.hall', 'off', { friendly_name: 'Hall light' }),
  'climate.living': entity('climate.living', 'heat', { friendly_name: 'Living room' }),
  'lock.front': entity('lock.front', 'locked', { friendly_name: 'Front lock' }),
  'sun.sun': entity('sun.sun', 'below_horizon', { friendly_name: 'Sun' }),
};

const byId = <T extends { id: string }>(options: T[], id: string) => {
  const found = options.find((option) => option.id === id);
  if (!found) throw new Error(`no option ${id} in ${options.map((option) => option.id).join(', ')}`);
  return found;
};

// The three schedule templates, in their order: a window, workdays, weekend.
function scheduleTemplates() {
  const [window, workdays, weekend] = createScheduleConditionTemplates(t, 'en');
  if (!window || !workdays || !weekend) throw new Error('missing schedule templates');
  return { window, workdays, weekend };
}

describe('the builder triggers', () => {
  const events = createEventOptions(states, t, 'en');

  it('offers a door opening and closing, each with the state it reaches', () => {
    const opens = byId(events, 'ha-event-binary_sensor.front_door-on');
    expect(opens.label).toBe('Front door opens');
    expect(toHaTrigger(opens)).toEqual({ trigger: 'state', entity_id: 'binary_sensor.front_door', to: 'on' });
    expect(byId(events, 'ha-event-binary_sensor.front_door-off').label).toBe('Front door closes');
    expect(byId(events, 'ha-event-binary_sensor.hall_motion-on').label).toBe('Hall motion detects motion');
  });

  it('reads leaving home as leaving the home state, whatever zone comes next', () => {
    const leaves = byId(events, 'ha-event-person.ana-leaves');
    expect(leaves.label).toBe('Ana leaves home');
    expect(toHaTrigger(leaves, { persistenceSeconds: 60 })).toEqual({
      trigger: 'state',
      entity_id: 'person.ana',
      from: 'home',
      for: '00:01:00',
    });
  });

  it('leaves the sun to the sunrise and sunset suggestions', () => {
    expect(events.some((option) => option.entityId === 'sun.sun')).toBe(false);
  });
});

describe('the builder actions', () => {
  const actions = createActionOptions(states, t, 'en');

  it('can turn a light off as well as on, each verb a service of its own', () => {
    const off = byId(actions, 'ha-action-light.hall-off');
    expect(off.label).toBe('Turn off Hall light');
    expect(off.phrase).toBe('turn off Hall light');
    expect(toHaAction(off)).toEqual({ action: 'light.turn_off', target: { entity_id: 'light.hall' } });
    expect(toHaAction(byId(actions, 'ha-action-light.hall-on'))?.action).toBe('light.turn_on');
  });

  it('can lock a door, not only unlock it', () => {
    expect(toHaAction(byId(actions, 'ha-action-lock.front-lock'))?.action).toBe('lock.lock');
    expect(toHaAction(byId(actions, 'ha-action-lock.front-unlock'))?.action).toBe('lock.unlock');
  });

  it('keeps the target temperature in the service data', () => {
    const heat = byId(actions, 'ha-action-climate.living-temperature');
    expect(heat).toMatchObject({ valueKind: 'temperature', entityName: 'Living room', label: 'Set Living room to 22°' });
    expect(toHaAction(heat)).toEqual({
      action: 'climate.set_temperature',
      target: { entity_id: 'climate.living' },
      data: { temperature: 22 },
    });
  });

  it('lists the verbs of one entity together', () => {
    const lightIds = actions.filter((option) => option.entityId === 'light.hall').map((option) => option.id);
    const firstIndex = actions.findIndex((option) => option.entityId === 'light.hall');
    expect(actions.slice(firstIndex, firstIndex + 2).map((option) => option.id)).toEqual(lightIds);
  });
});

describe('the builder conditions', () => {
  const conditions = createConditionOptions(states, t, 'en');

  it('checks a chosen state, not whatever state the entity happened to be in', () => {
    const away = byId(conditions, 'ha-condition-person.ana-not_home');
    expect(away.label).toBe('Ana is away');
    expect(toHaCondition(away)).toEqual({ condition: 'state', entity_id: 'person.ana', state: 'not_home' });
    expect(byId(conditions, 'ha-condition-sun.sun-night')).toMatchObject({
      label: 'It is night',
      phrase: 'it is night',
      expectedState: 'below_horizon',
    });
  });

  it('turns a window of the day into a time condition, across midnight too', () => {
    const { window } = scheduleTemplates();
    expect(window.label).toBe('The time is between 22:00 and 06:00');
    expect(toHaCondition(window, { persistenceSeconds: 30 })).toEqual({
      condition: 'time',
      after: '22:00:00',
      before: '06:00:00',
    });
    expect(toHaCondition({ ...window, before: '22:00' })).toBeNull();
  });

  it('turns days of the week into a weekday condition, in week order', () => {
    const { workdays, weekend } = scheduleTemplates();
    expect(workdays.label).toBe('It is a workday');
    expect(weekend.label).toBe('It is the weekend');
    const custom = withScheduleValues(weekend, { weekdays: ['sun', 'mon'] }, t, 'en');
    expect(custom.label).toBe('The day is Monday, Sunday');
    expect(toHaCondition(custom)).toEqual({ condition: 'time', weekday: ['mon', 'sun'] });
    expect(toHaCondition({ ...custom, weekdays: [] })).toBeNull();
    expect(describeScheduleCondition({ ...custom, weekdays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }, t, 'en').label).toBe(
      'It is any day of the week',
    );
  });
});

describe('a whole automation', () => {
  const event = byId(createEventOptions(states, t, 'en'), 'ha-event-binary_sensor.hall_motion-on') as EventOption;
  const action = byId(createActionOptions(states, t, 'en'), 'ha-action-light.hall-on') as ActionOption;
  const { window, weekend } = scheduleTemplates();
  const night = byId(createConditionOptions(states, t, 'en'), 'ha-condition-sun.sun-night') as ConditionOption;

  const draft: SavableDraft = {
    event,
    action,
    conditions: [night, window],
    conditionLogic: 'or',
    showCondition: true,
    automationName: '',
    eventTime: '19:00',
    eventPersistenceSeconds: 0,
    conditionPersistenceSeconds: 0,
    actionDelaySeconds: 0,
  };

  it('reads as one sentence', () => {
    expect(buildTitle(draft, t)).toBe(
      'When Hall motion detects motion, but only if it is night or the time is between 22:00 and 06:00, then turn on Hall light',
    );
    expect(
      buildNarrativePreview({ ...draft, eventPersistenceSeconds: 0, conditionPersistenceSeconds: 0 }, t),
    ).toContain('then turn on Hall light.');
  });

  it('is written for Home Assistant with each condition in its own shape', () => {
    const result = planAutomationSave(draft, null, t);
    if (!('plan' in result)) throw new Error(result.error);
    expect(result.plan.payload).toMatchObject({
      trigger: [{ trigger: 'state', entity_id: 'binary_sensor.hall_motion', to: 'on' }],
      condition: [
        {
          condition: 'or',
          conditions: [
            { condition: 'state', entity_id: 'sun.sun', state: 'below_horizon' },
            { condition: 'time', after: '22:00:00', before: '06:00:00' },
          ],
        },
      ],
      action: [{ action: 'light.turn_on', target: { entity_id: 'light.hall' } }],
    });
  });

  it('is refused while a schedule condition has nothing to hold on', () => {
    const result = planAutomationSave(
      { ...draft, conditions: [{ ...weekend, weekdays: [] }] },
      null,
      t,
    );
    expect(result).toEqual({ error: t('automations.error.invalidConditions') });
  });
});
