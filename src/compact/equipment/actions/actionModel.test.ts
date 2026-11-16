import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../../../types/ha';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { discoverAppliances, type Appliance } from '../appliances/applianceModel';
import { compileProfiles, effectiveProfiles, effectiveRules, parseApplianceSettings } from '../profiles/applianceSettings';
import type { ApplianceAction } from '../profiles/profileTypes';
import {
  actionCall,
  checkAction,
  checkActionData,
  isActionServiceAllowed,
  mayPress,
  needsConfirmation,
  newActionId,
  serviceFields,
  servicesOf,
  type HaServices,
  type ResolvedAction,
} from './actionModel';

// What get_services answers, as much of it as these tests need.
const services: HaServices = {
  number: { set_value: { fields: { value: { required: true, example: 42, selector: { text: {} } } } } },
  select: { select_option: { fields: { option: { required: true, selector: { text: {} } } } } },
  switch: { turn_on: { fields: {} }, turn_off: { fields: {} }, toggle: { fields: {} } },
  climate: {
    set_temperature: {
      fields: {
        temperature: { selector: { number: { min: 0, max: 50, step: 0.5 } } },
        hvac_mode: { selector: { select: { options: ['off', 'cool', { value: 'heat', label: 'Heat' }] } } },
        advanced_fields: { collapsed: true, fields: { target_temp_high: { selector: { number: {} } } } },
      },
    },
  },
  light: { turn_on: { fields: { entity_id: { selector: { entity: {} } }, rgb_color: { selector: { color_rgb: {} } } } } },
  script: { turn_on: { fields: {} }, feed_morning: { fields: { grams: { required: true, selector: { number: { min: 5, max: 50 } } } } } },
  button: { press: { fields: {} } },
  lock: { unlock: { fields: {} } },
  homeassistant: { restart: { fields: {} } },
  update: { install: { fields: {} } },
  hassio: { host_reboot: { fields: {} } },
};

// The test house, plus a script, a lock and another device's switch.
const states: HaEntityStateMap = {
  ...applianceHouse.states,
  'script.feed_morning': { state: 'off', rawAttributes: {} },
  'lock.front_door': { state: 'locked', rawAttributes: {} },
  'switch.garden_lights': { state: 'off', rawAttributes: {} },
} as HaEntityStateMap;

const label = { text: { en: 'Double portion' } };

function discoverWith(stored: unknown): Appliance[] {
  const settings = parseApplianceSettings(stored);
  return discoverAppliances({
    ...applianceHouse,
    states,
    profiles: compileProfiles(effectiveProfiles(settings.profiles)),
    rules: effectiveRules(settings.rules),
    deviceEdits: settings.devices,
  });
}

const feederOf = (appliances: Appliance[]) => appliances.find((appliance) => appliance.id === 'feeder')!;
const actionIds = (appliance: Appliance) => appliance.actions.map((resolved) => `${resolved.action.id}:${resolved.entityId}`);

const resolved = (action: Partial<ApplianceAction> & Pick<ApplianceAction, 'service'>, entityId: string): ResolvedAction => ({
  action: { id: 'a1', label, icon: 'zap', target: { entity: entityId }, ...action },
  source: 'device',
  entityId,
});

describe('what an action may call', () => {
  it('never a lock, the alarm, a restart or a change of the installation', () => {
    expect(isActionServiceAllowed('number', 'set_value')).toBe(true);
    expect(isActionServiceAllowed('lock', 'unlock')).toBe(false);
    expect(isActionServiceAllowed('alarm_control_panel', 'alarm_disarm')).toBe(false);
    expect(isActionServiceAllowed('homeassistant', 'restart')).toBe(false);
    expect(isActionServiceAllowed('update', 'install')).toBe(false);
    expect(isActionServiceAllowed('hassio', 'host_reboot')).toBe(false);
    expect(isActionServiceAllowed('camera', 'snapshot')).toBe(false);
  });

  it('lists only the services of a domain it may call, in name order', () => {
    expect(servicesOf(services, 'switch')).toEqual(['toggle', 'turn_off', 'turn_on']);
    expect(servicesOf(services, 'lock')).toEqual([]);
    expect(servicesOf(services, 'missing')).toEqual([]);
    expect(servicesOf(null, 'switch')).toEqual([]);
  });
});

describe("a service's fields, as Home Assistant describes them", () => {
  it('opens up sections and turns selectors into what can be filled in', () => {
    expect(serviceFields(services, 'climate', 'set_temperature')).toEqual([
      { key: 'temperature', required: false, input: { kind: 'number', min: 0, max: 50, step: 0.5 } },
      { key: 'hvac_mode', required: false, input: { kind: 'choice', options: ['off', 'cool', 'heat'] } },
      { key: 'target_temp_high', required: false, input: { kind: 'number' } },
    ]);
  });

  it('leaves out the target, and marks what Casa UI cannot fill in', () => {
    expect(serviceFields(services, 'light', 'turn_on')).toEqual([{ key: 'rgb_color', required: false, input: { kind: 'unsupported', selector: 'color_rgb' } }]);
    expect(serviceFields(services, 'light', 'turn_off')).toBeNull();
  });

  it("takes a number's limits and a select's options from the target itself", () => {
    expect(serviceFields(services, 'number', 'set_value', states['number.cat_feeder_feed_amount'])?.[0]?.input).toEqual({ kind: 'number', min: 1, max: 10, step: 1 });
    expect(serviceFields(services, 'select', 'select_option', states['select.pool_pump_mode'])?.[0]?.input).toEqual({ kind: 'choice', options: ['eco', 'boost'] });
  });

  it('says the first thing wrong with the data', () => {
    const fields = serviceFields(services, 'number', 'set_value', states['number.cat_feeder_feed_amount'])!;
    expect(checkActionData(fields, { value: 2 })).toBeNull();
    expect(checkActionData(fields, {})).toEqual({ key: 'value', problem: 'missing' });
    expect(checkActionData(fields, { value: 11 })).toEqual({ key: 'value', problem: 'invalid' });
    expect(checkActionData(fields, { value: 2, speed: 3 })).toEqual({ key: 'speed', problem: 'unknown' });
    const light = serviceFields(services, 'light', 'turn_on')!;
    expect(checkActionData(light, { rgb_color: 'red' })).toEqual({ key: 'rgb_color', problem: 'unsupported' });
  });
});

describe("an appliance's actions", () => {
  const double = { id: 'double', label, icon: 'paw-print', target: { slot: 'amount' }, service: 'set_value', data: { value: 2 } };

  it("puts its kind's actions on the first entity of their part", () => {
    const feeder = feederOf(discoverWith({ profiles: { feeder: { actions: [double] } } }));
    expect(actionIds(feeder)).toEqual(['double:number.cat_feeder_feed_amount']);
    expect(feeder.actions[0]?.source).toBe('kind');
  });

  it("leaves out a kind's action the device leaves out, and adds its own after the kind's", () => {
    const morning = { id: 'morning', label, icon: 'sparkles', target: { entity: 'script.feed_morning' }, service: 'turn_on' };
    const feeder = feederOf(
      discoverWith({
        profiles: { feeder: { actions: [double, { ...double, id: 'single', data: { value: 1 } }] } },
        devices: { feeder: { hiddenActions: ['single'], actions: [morning] } },
      }),
    );
    expect(actionIds(feeder)).toEqual(['double:number.cat_feeder_feed_amount', 'morning:script.feed_morning']);
  });

  it('calls only its own entities and the scripts, scenes and buttons of the house', () => {
    const own = (entity: string, service: string) => ({ id: entity.replace(/\W/g, '_').slice(0, 24), label, icon: 'zap', target: { entity }, service });
    const feeder = feederOf(
      discoverWith({
        devices: {
          feeder: {
            actions: [
              own('light.cat_feeder_indicator', 'turn_off'),
              own('switch.garden_lights', 'turn_on'),
              own('lock.front_door', 'unlock'),
              own('script.feed_morning', 'turn_off'),
            ],
          },
        },
      }),
    );
    expect(actionIds(feeder)).toEqual(['light_cat_feeder_indicat:light.cat_feeder_indicator']);
  });

  it('drops an action of a part the device does not have', () => {
    const feeder = feederOf(discoverWith({ profiles: { feeder: { actions: [{ ...double, target: { slot: 'nothing' } }] } } }));
    expect(feeder.actions).toEqual([]);
  });
});

describe('checking an action before it is sent', () => {
  it('sends one that Home Assistant takes as it is', () => {
    expect(checkAction(resolved({ service: 'set_value', data: { value: 2 } }, 'number.cat_feeder_feed_amount'), services, states)).toEqual({ ok: true });
  });

  it('says why one cannot be sent', () => {
    const amount = 'number.cat_feeder_feed_amount';
    expect(checkAction(resolved({ service: 'set_value', data: { value: 2 } }, amount), null, states)).toEqual({ ok: false, reason: 'checking' });
    expect(checkAction(resolved({ service: 'set_value', data: { value: 2 } }, 'number.gone'), services, states)).toEqual({ ok: false, reason: 'targetMissing' });
    expect(checkAction(resolved({ service: 'increment' }, amount), services, states)).toEqual({ ok: false, reason: 'serviceMissing' });
    expect(checkAction(resolved({ service: 'set_value', data: { value: 40 } }, amount), services, states)).toEqual({ ok: false, reason: 'dataChanged' });
    const offline = { ...states, [amount]: { state: 'unavailable', rawAttributes: {} } } as HaEntityStateMap;
    expect(checkAction(resolved({ service: 'set_value', data: { value: 2 } }, amount), services, offline)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it("checks a script's data against the script's own fields", () => {
    const script = (data?: Record<string, number>) => resolved({ service: 'turn_on', data }, 'script.feed_morning');
    expect(checkAction(script({ grams: 20 }), services, states)).toEqual({ ok: true });
    expect(checkAction(script(), services, states)).toEqual({ ok: false, reason: 'dataChanged' });
  });
});

describe('the call an action makes', () => {
  it('names its target and never takes one from the data', () => {
    expect(actionCall(resolved({ service: 'set_value', data: { value: 2 } }, 'number.cat_feeder_feed_amount'))).toEqual({
      domain: 'number',
      service: 'set_value',
      data: { value: 2, entity_id: 'number.cat_feeder_feed_amount' },
    });
  });

  it("passes a script's fields as its variables", () => {
    expect(actionCall(resolved({ service: 'turn_on', data: { grams: 20 } }, 'script.feed_morning'))).toEqual({
      domain: 'script',
      service: 'turn_on',
      data: { entity_id: 'script.feed_morning', variables: { grams: 20 } },
    });
    expect(actionCall(resolved({ service: 'turn_on' }, 'script.feed_morning')).data).toEqual({ entity_id: 'script.feed_morning' });
  });

  it('asks first when told to, and always for a cover', () => {
    expect(needsConfirmation(resolved({ service: 'set_value' }, 'number.cat_feeder_feed_amount'))).toBe(false);
    expect(needsConfirmation(resolved({ service: 'set_value', confirm: true }, 'number.cat_feeder_feed_amount'))).toBe(true);
    expect(needsConfirmation(resolved({ service: 'open_cover' }, 'cover.garage'))).toBe(true);
  });

  it('lets only administrators press one kept for them', () => {
    const action = resolved({ service: 'press', who: 'admins' }, 'button.x').action;
    expect(mayPress(action, false)).toBe(false);
    expect(mayPress(action, true)).toBe(true);
    expect(mayPress({ ...action, who: undefined }, false)).toBe(true);
  });

  it('gives a new action an id none of the others has', () => {
    const action = resolved({ service: 'press' }, 'button.x').action;
    expect(newActionId([])).toBe('a1');
    expect(newActionId([{ ...action, id: 'a2' }])).toBe('a3');
  });
});
