/**
 * What the builder offers to pick, read from the live Home Assistant states:
 * the entities that can start an automation, those a condition can check and
 * those an action can be called on. An entity is offered once per thing it
 * can do or be ("the door opens", "the door closes"), so every option says
 * exactly what Home Assistant will be told. Each list is sorted by name.
 */
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import type { ActionOption, ConditionOption, EventOption, Translate } from '../automationTypes';
import { ACTION_VERBS, DOMAIN_ICON } from './domainTables';
import { entityLabel, lowerFirst, toDomain } from './entityText';
import { actionGroupByDomain, eventGroupByDomain } from './optionGroups';

// One way an entity can be: the state Home Assistant reports, the key of the
// sentence that says it, and, for a trigger, whether it is the state reached
// ("to") or the state left ("from": leaving home is any state but home).
type StateVariant = {
  key: string;
  state: string;
  labelKey: TranslationKey;
  match?: 'to' | 'from';
};

const OPENING_CLASSES = new Set(['door', 'window', 'garage_door', 'opening']);
const MOTION_CLASSES = new Set(['motion', 'occupancy', 'presence']);

function deviceClassOf(state: HaEntityState | undefined) {
  const value = state?.rawAttributes?.device_class;
  return typeof value === 'string' ? value : '';
}

function triggerVariants(domain: string, deviceClass: string): StateVariant[] {
  if (domain === 'binary_sensor') {
    if (OPENING_CLASSES.has(deviceClass)) {
      return [
        { key: 'on', state: 'on', labelKey: 'automations.trigger.opens' },
        { key: 'off', state: 'off', labelKey: 'automations.trigger.closes' },
      ];
    }
    if (MOTION_CLASSES.has(deviceClass)) {
      return [
        { key: 'on', state: 'on', labelKey: 'automations.trigger.motion' },
        { key: 'off', state: 'off', labelKey: 'automations.trigger.motionCleared' },
      ];
    }
    return [
      { key: 'on', state: 'on', labelKey: 'automations.trigger.activates' },
      { key: 'off', state: 'off', labelKey: 'automations.trigger.deactivates' },
    ];
  }
  if (domain === 'person' || domain === 'device_tracker') {
    return [
      { key: 'arrives', state: 'home', labelKey: 'automations.trigger.arrives' },
      { key: 'leaves', state: 'home', labelKey: 'automations.trigger.leaves', match: 'from' },
    ];
  }
  if (domain === 'lock') {
    return [
      { key: 'locked', state: 'locked', labelKey: 'automations.trigger.locks' },
      { key: 'unlocked', state: 'unlocked', labelKey: 'automations.trigger.unlocks' },
    ];
  }
  if (domain === 'cover') {
    return [
      { key: 'open', state: 'open', labelKey: 'automations.trigger.opens' },
      { key: 'closed', state: 'closed', labelKey: 'automations.trigger.closes' },
    ];
  }
  if (domain === 'light' || domain === 'switch' || domain === 'input_boolean') {
    return [
      { key: 'on', state: 'on', labelKey: 'automations.trigger.turnsOn' },
      { key: 'off', state: 'off', labelKey: 'automations.trigger.turnsOff' },
    ];
  }
  return [];
}

function conditionVariants(domain: string, deviceClass: string): StateVariant[] {
  if (domain === 'person' || domain === 'device_tracker') {
    return [
      { key: 'home', state: 'home', labelKey: 'automations.condition.home' },
      { key: 'not_home', state: 'not_home', labelKey: 'automations.condition.notHome' },
    ];
  }
  if (domain === 'sun') {
    return [
      { key: 'day', state: 'above_horizon', labelKey: 'automations.condition.day' },
      { key: 'night', state: 'below_horizon', labelKey: 'automations.condition.night' },
    ];
  }
  if (domain === 'binary_sensor') {
    if (OPENING_CLASSES.has(deviceClass)) {
      return [
        { key: 'on', state: 'on', labelKey: 'automations.condition.open' },
        { key: 'off', state: 'off', labelKey: 'automations.condition.closed' },
      ];
    }
    if (MOTION_CLASSES.has(deviceClass)) {
      return [
        { key: 'on', state: 'on', labelKey: 'automations.condition.motion' },
        { key: 'off', state: 'off', labelKey: 'automations.condition.noMotion' },
      ];
    }
    return [
      { key: 'on', state: 'on', labelKey: 'automations.condition.active' },
      { key: 'off', state: 'off', labelKey: 'automations.condition.inactive' },
    ];
  }
  if (domain === 'cover') {
    return [
      { key: 'open', state: 'open', labelKey: 'automations.condition.open' },
      { key: 'closed', state: 'closed', labelKey: 'automations.condition.closed' },
    ];
  }
  if (domain === 'lock') {
    return [
      { key: 'locked', state: 'locked', labelKey: 'automations.condition.locked' },
      { key: 'unlocked', state: 'unlocked', labelKey: 'automations.condition.unlocked' },
    ];
  }
  if (domain === 'light' || domain === 'switch' || domain === 'input_boolean') {
    return [
      { key: 'on', state: 'on', labelKey: 'automations.condition.on' },
      { key: 'off', state: 'off', labelKey: 'automations.condition.off' },
    ];
  }
  if (domain === 'alarm_control_panel') {
    return [
      { key: 'armed_away', state: 'armed_away', labelKey: 'automations.condition.armedAway' },
      { key: 'armed_home', state: 'armed_home', labelKey: 'automations.condition.armedHome' },
      { key: 'armed_night', state: 'armed_night', labelKey: 'automations.condition.armedNight' },
      { key: 'disarmed', state: 'disarmed', labelKey: 'automations.condition.disarmed' },
    ];
  }
  return [];
}

export function createEventOptions(haStates: HaEntityStateMap, t: Translate, locale: string): EventOption[] {
  return Object.entries(haStates)
    .flatMap(([entityId, state]) => {
      const domain = toDomain(entityId);
      const label = entityLabel(entityId, state);
      return triggerVariants(domain, deviceClassOf(state)).map((variant): EventOption => {
        const text = t(variant.labelKey, { label });
        return {
          id: `ha-event-${entityId}-${variant.key}`,
          label: text,
          icon: DOMAIN_ICON[domain] ?? 'Sparkles',
          source: 'ha',
          entityId,
          domain,
          triggerType: 'state',
          group: eventGroupByDomain(domain, t),
          description: entityId,
          keywords: `${label} ${domain} ${text}`,
          triggerConfig: {
            trigger: 'state',
            entity_id: entityId,
            [variant.match ?? 'to']: variant.state,
          },
        };
      });
    })
    .sort((first, second) => (first.sortKey ?? first.label).localeCompare(second.sortKey ?? second.label, locale));
}

export function createConditionOptions(haStates: HaEntityStateMap, t: Translate, locale: string): ConditionOption[] {
  return Object.entries(haStates)
    .flatMap(([entityId, state]) => {
      const domain = toDomain(entityId);
      const label = entityLabel(entityId, state);
      return conditionVariants(domain, deviceClassOf(state)).map((variant): ConditionOption => {
        const text = t(variant.labelKey, { label });
        return {
          id: `ha-condition-${entityId}-${variant.key}`,
          label: text,
          phrase: domain === 'sun' ? lowerFirst(text, locale) : text,
          icon: domain === 'sun' && variant.key === 'night' ? 'Moon' : DOMAIN_ICON[domain] ?? 'Sparkles',
          source: 'ha',
          entityId,
          domain,
          group: eventGroupByDomain(domain, t),
          description: entityId,
          keywords: `${label} ${domain} ${text}`,
          conditionType: 'state',
          expectedState: variant.state,
        };
      });
    })
    .sort((first, second) => (first.sortKey ?? first.label).localeCompare(second.sortKey ?? second.label, locale));
}

/** The label of a thermostat action for a target temperature. */
export function temperatureActionLabel(entityName: string, value: unknown, t: Translate) {
  return t('automations.action.setTemperature', { label: entityName, value: String(value) });
}

export function createActionOptions(haStates: HaEntityStateMap, t: Translate, locale: string): ActionOption[] {
  return Object.entries(haStates)
    .flatMap(([entityId, state]) => {
      const domain = toDomain(entityId);
      const verbs = ACTION_VERBS[domain] ?? [];
      const label = entityLabel(entityId, state);
      return verbs.map((verb, verbIndex): ActionOption => {
        const serviceData: Record<string, unknown> = { entity_id: entityId, ...(verb.serviceData ?? {}) };
        const text =
          verb.valueKind === 'temperature'
            ? temperatureActionLabel(label, serviceData.temperature, t)
            : t(verb.labelKey, { label });
        return {
          id: `ha-action-${entityId}-${verb.verb}`,
          label: text,
          phrase: lowerFirst(text, locale),
          icon: DOMAIN_ICON[domain] ?? 'Sparkles',
          source: 'ha',
          entityId,
          domain,
          group: actionGroupByDomain(domain, t),
          description: entityId,
          keywords: `${label} ${domain} ${text}`,
          sortKey: `${label} ${verbIndex}`,
          serviceDomain: domain,
          serviceName: verb.serviceName,
          serviceData,
          ...(verb.valueKind ? { valueKind: verb.valueKind, entityName: label } : {}),
        };
      });
    })
    .sort((first, second) => (first.sortKey ?? first.label).localeCompare(second.sortKey ?? second.label, locale));
}
