/**
 * What the builder offers to pick, read from the live Home Assistant states:
 * the entities that can start an automation, those a condition can check and
 * those an action can be called on. Each list is sorted by name.
 */
import type { HaEntityStateMap } from '../../../types/ha';
import type { ActionOption, ConditionOption, EventOption, Translate } from '../automationTypes';
import { ACTION_SERVICE, DOMAIN_ICON } from './domainTables';
import { entityLabel, stateLabel, toDomain } from './entityText';
import { actionDescriptionByDomain, actionGroupByDomain, eventGroupByDomain } from './optionGroups';

export function createEventOptions(haStates: HaEntityStateMap, t: Translate, locale: string): EventOption[] {
  const allowedDomains = new Set([
    'binary_sensor',
    'sun',
    'person',
    'device_tracker',
    'lock',
    'cover',
  ]);

  return Object.entries(haStates)
    .filter(([entityId]) => allowedDomains.has(toDomain(entityId)))
    .map(([entityId, state]) => {
      const domain = toDomain(entityId);
      const label = entityLabel(entityId, state);
      return {
        id: `ha-event-${entityId}`,
        label,
        icon: DOMAIN_ICON[domain] ?? 'Sparkles',
        source: 'ha',
        entityId,
        domain,
        triggerType: domain === 'sun' ? 'sun' : 'state',
        group: eventGroupByDomain(domain, t),
        description:
          domain === 'sun'
            ? t('automations.template.sunset.description')
            : t('automations.option.stateChange', {
                label,
                state: stateLabel(state.state, t),
              }),
        keywords: `${label} ${domain} ${stateLabel(state.state, t)}`,
        triggerConfig:
          domain === 'sun'
            ? { trigger: 'sun', event: 'sunset' }
            : { trigger: 'state', entity_id: entityId },
      };
    })
    .sort((first, second) => first.label.localeCompare(second.label, locale));
}

export function createConditionOptions(haStates: HaEntityStateMap, t: Translate, locale: string): ConditionOption[] {
  const allowedDomains = new Set([
    'person',
    'device_tracker',
    'sun',
    'input_boolean',
    'alarm_control_panel',
  ]);

  return Object.entries(haStates)
    .filter(([entityId]) => allowedDomains.has(toDomain(entityId)))
    .map(([entityId, state]) => {
      const domain = toDomain(entityId);
      const label = entityLabel(entityId, state);
      return {
        id: `ha-condition-${entityId}`,
        label,
        icon: DOMAIN_ICON[domain] ?? 'Sparkles',
        source: 'ha',
        entityId,
        group: eventGroupByDomain(domain, t),
        description: t('automations.option.conditionState', {
          label,
          state: stateLabel(state.state, t),
        }),
        keywords: `${label} ${domain} ${stateLabel(state.state, t)}`,
        expectedState: state.state,
      };
    })
    .sort((first, second) => first.label.localeCompare(second.label, locale));
}

export function createActionOptions(haStates: HaEntityStateMap, t: Translate, locale: string): ActionOption[] {
  const allowedDomains = new Set(Object.keys(ACTION_SERVICE));

  return Object.entries(haStates)
    .filter(([entityId]) => allowedDomains.has(toDomain(entityId)))
    .map(([entityId, state]) => {
      const domain = toDomain(entityId);
      const serviceConfig = ACTION_SERVICE[domain];
      if (!serviceConfig) {
        return null;
      }
      const label = entityLabel(entityId, state);
      return {
        id: `ha-action-${entityId}`,
        label,
        icon: DOMAIN_ICON[domain] ?? 'Sparkles',
        source: 'ha',
        entityId,
        domain,
        group: actionGroupByDomain(domain, t),
        description: actionDescriptionByDomain(domain, label, t),
        keywords: `${label} ${domain}`,
        serviceDomain: domain,
        serviceName: serviceConfig.serviceName,
        serviceData: serviceConfig.serviceData(entityId),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((first, second) => first.label.localeCompare(second.label, locale));
}
