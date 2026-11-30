/**
 * The builder's choices turned into what Home Assistant's automation config
 * takes: the config id, a trigger, a condition, an action and the HH:MM:SS
 * durations. The shapes here are what travels through the REST channel and
 * its allow-list, so they change only together with it.
 */
import type { ActionOption, ConditionOption, EventOption } from '../automationTypes';
import { normalizeName } from '../options/entityText';
import { normalizeWeekdays } from '../options/scheduleConditions';

// The id has to survive the panel bridge allow-list, which accepts at most 128
// characters of [A-Za-z0-9_-]. The suffix keeps two automations with the same
// name apart.
export function createHaSafeId(name: string) {
  const normalized = normalizeName(name)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96)
    .replace(/_+$/g, '');
  const base = normalized || 'casaui_automation';
  return `${base}_${Date.now().toString(36)}`;
}

function toHaTime(timeValue: unknown) {
  if (typeof timeValue !== 'string') {
    return null;
  }
  const normalized = timeValue.trim();
  if (!/^\d{2}:\d{2}$/.test(normalized) && !/^\d{2}:\d{2}:\d{2}$/.test(normalized)) {
    return null;
  }
  if (normalized.length === 5) {
    return `${normalized}:00`;
  }
  return normalized;
}

export function toHaDurationFromSeconds(secondsValue: number | string | null | undefined) {
  const totalSeconds =
    typeof secondsValue === 'number'
      ? Math.round(secondsValue)
      : Number.parseInt(String(secondsValue ?? '').trim(), 10);
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return null;
  }
  const safeSeconds = Math.max(0, totalSeconds);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds,
  ).padStart(2, '0')}`;
}

type TriggerContext = {
  timeAt?: string;
  manualEventType?: string;
  persistenceSeconds?: number;
};

export function toHaTrigger(
  eventOption: EventOption | null | undefined,
  context: TriggerContext = {},
): Record<string, unknown> | null {
  const triggerPersistence = toHaDurationFromSeconds(context.persistenceSeconds ?? 0);
  if (eventOption?.triggerType === 'time') {
    const at = toHaTime(context.timeAt ?? eventOption.defaultTime ?? '19:00');
    if (!at) {
      return null;
    }
    return {
      trigger: 'time',
      at,
    };
  }

  if (eventOption?.triggerType === 'numeric') {
    const numeric = eventOption.numeric;
    if (!eventOption.entityId || !numeric || !Number.isFinite(numeric.value)) {
      return null;
    }
    return {
      trigger: 'numeric_state',
      entity_id: eventOption.entityId,
      [numeric.direction]: numeric.value,
      ...(triggerPersistence ? { for: triggerPersistence } : {}),
    };
  }

  if (eventOption?.triggerType === 'manual_event') {
    const eventType = String(context.manualEventType ?? '').trim();
    if (!eventType) {
      return null;
    }
    return {
      trigger: 'event',
      event_type: eventType,
    };
  }

  if (eventOption?.triggerConfig) {
    const baseTrigger =
      eventOption.triggerConfig && typeof eventOption.triggerConfig === 'object'
        ? { ...eventOption.triggerConfig }
        : null;
    if (!baseTrigger) {
      return null;
    }
    if (baseTrigger.trigger === 'state' && triggerPersistence) {
      return {
        ...baseTrigger,
        for: triggerPersistence,
      };
    }
    return baseTrigger;
  }
  if (eventOption?.entityId) {
    if (triggerPersistence) {
      return {
        trigger: 'state',
        entity_id: eventOption.entityId,
        for: triggerPersistence,
      };
    }
    return { trigger: 'state', entity_id: eventOption.entityId };
  }
  return null;
}

type HaStateCondition = {
  condition: 'state';
  entity_id: string;
  state: string;
  for?: string;
};

type HaNumericCondition = {
  condition: 'numeric_state';
  entity_id: string;
  above?: number;
  below?: number;
};

type HaTimeCondition = {
  condition: 'time';
  after?: string;
  before?: string;
  weekday?: string[];
};

/**
 * One condition as Home Assistant takes it, or null when it cannot be one: a
 * state with no entity, a window whose ends are missing or equal (it would
 * hold never or always), days of the week with no day.
 */
export function toHaCondition(
  conditionOption: ConditionOption | null | undefined,
  context: { persistenceSeconds?: number } = {},
): HaStateCondition | HaNumericCondition | HaTimeCondition | null {
  if (conditionOption?.conditionType === 'numeric') {
    const numeric = conditionOption.numeric;
    if (!conditionOption.entityId || !numeric || !Number.isFinite(numeric.value)) {
      return null;
    }
    return { condition: 'numeric_state', entity_id: conditionOption.entityId, [numeric.direction]: numeric.value };
  }
  if (conditionOption?.conditionType === 'time') {
    const after = toHaTime(conditionOption.after);
    const before = toHaTime(conditionOption.before);
    if (!after || !before || after === before) {
      return null;
    }
    return { condition: 'time', after, before };
  }
  if (conditionOption?.conditionType === 'weekday') {
    const weekday = normalizeWeekdays(conditionOption.weekdays);
    if (weekday.length === 0) {
      return null;
    }
    return { condition: 'time', weekday };
  }
  if (!conditionOption?.entityId) {
    return null;
  }
  // "Valid for" is how long an entity has been in its state; Home Assistant's
  // numeric and time conditions take no duration, so it only ever applies here.
  const conditionPersistence = toHaDurationFromSeconds(context.persistenceSeconds ?? 0);
  const nextCondition: HaStateCondition = {
    condition: 'state',
    entity_id: conditionOption.entityId,
    state: conditionOption.expectedState ?? 'on',
  };
  if (conditionPersistence) {
    nextCondition.for = conditionPersistence;
  }
  return nextCondition;
}

type HaServiceAction = {
  action: string;
  target?: { entity_id: unknown };
  data?: Record<string, unknown>;
};

export function toHaAction(actionOption: ActionOption | null | undefined) {
  if (!actionOption?.serviceDomain || !actionOption?.serviceName) {
    return null;
  }
  const rawData: Record<string, unknown> =
    actionOption.serviceData && typeof actionOption.serviceData === 'object'
      ? actionOption.serviceData
      : {};
  const { entity_id: entityId, ...restData } = rawData;
  const action: HaServiceAction = {
    action: `${actionOption.serviceDomain}.${actionOption.serviceName}`,
  };
  if (entityId) {
    action.target = { entity_id: entityId };
  }
  if (Object.keys(restData).length > 0) {
    action.data = restData;
  }
  return action;
}
