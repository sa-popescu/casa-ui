export const STORAGE_KEY = 'ha.dashboard.automations.builder.v3';

/**
 * Suggested triggers shown next to the live Home Assistant entities.
 * They are factories rather than constants because every visible field
 * (label, description and the keywords used by the search box) is localized.
 */
export function createTemplateEvents(t) {
  return [
    {
      id: 'e0',
      label: t('automations.template.manualStart.label'),
      icon: 'Play',
      description: t('automations.template.manualStart.description'),
      keywords: t('automations.template.manualStart.keywords'),
      group: t('automations.group.manual'),
      triggerType: 'manual_event',
      isExecutable: true,
    },
    {
      id: 'e4',
      label: t('automations.template.atTime.label'),
      icon: 'Clock3',
      description: t('automations.template.atTime.description'),
      keywords: t('automations.template.atTime.keywords'),
      group: t('automations.group.schedule'),
      triggerType: 'time',
      defaultTime: '19:00',
      isExecutable: true,
    },
    {
      id: 'e1',
      label: t('automations.template.frontDoor.label'),
      icon: 'DoorOpen',
      description: t('automations.template.customEvent.description'),
      keywords: t('automations.template.frontDoor.keywords'),
      group: t('automations.group.entrances'),
      triggerConfig: { trigger: 'event', event_type: 'ha_dashboard_porta_ingresso_aperta' },
      isExecutable: true,
    },
    {
      id: 'e2',
      label: t('automations.template.livingRoomMotion.label'),
      icon: 'PersonStanding',
      description: t('automations.template.customEvent.description'),
      keywords: t('automations.template.livingRoomMotion.keywords'),
      group: t('automations.group.presence'),
      triggerConfig: { trigger: 'event', event_type: 'ha_dashboard_movimento_salotto' },
      isExecutable: true,
    },
    {
      id: 'e3',
      label: t('automations.template.sunset.label'),
      icon: 'Sunset',
      description: t('automations.template.sunset.description'),
      keywords: t('automations.template.sunset.keywords'),
      group: t('automations.group.schedule'),
      triggerConfig: { trigger: 'sun', event: 'sunset' },
      isExecutable: true,
    },
  ];
}

export function createTemplateConditions(t) {
  return [
    {
      id: 'c1',
      label: t('automations.template.night.label'),
      icon: 'Moon',
      description: t('automations.template.night.description'),
      keywords: t('automations.template.night.keywords'),
      group: t('automations.group.schedule'),
      isExecutable: false,
    },
    {
      id: 'c2',
      label: t('automations.template.nobodyHome.label'),
      icon: 'Home',
      description: t('automations.template.nobodyHome.description'),
      keywords: t('automations.template.nobodyHome.keywords'),
      group: t('automations.group.presence'),
      isExecutable: false,
    },
  ];
}

export function createTemplateActions(t) {
  return [
    {
      id: 'a1',
      label: t('automations.template.livingRoomLights.label'),
      icon: 'Lightbulb',
      description: t('automations.template.livingRoomLights.description'),
      keywords: t('automations.template.livingRoomLights.keywords'),
      group: t('automations.group.lighting'),
      isExecutable: false,
    },
    {
      id: 'a2',
      label: t('automations.template.alarm.label'),
      icon: 'Siren',
      description: t('automations.template.alarm.description'),
      keywords: t('automations.template.alarm.keywords'),
      group: t('automations.group.security'),
      isExecutable: false,
    },
    {
      id: 'a3',
      label: t('automations.template.climate22.label'),
      icon: 'Thermometer',
      description: t('automations.template.climate22.description'),
      keywords: t('automations.template.climate22.keywords'),
      group: t('automations.group.climate'),
      isExecutable: false,
    },
  ];
}

export const DOMAIN_ICON = {
  alarm_control_panel: 'Siren',
  automation: 'Sparkles',
  binary_sensor: 'DoorOpen',
  climate: 'Thermometer',
  cover: 'DoorOpen',
  device_tracker: 'PersonStanding',
  fan: 'Wind',
  light: 'Lightbulb',
  lock: 'Lock',
  media_player: 'Power',
  person: 'PersonStanding',
  scene: 'Sparkles',
  script: 'Sparkles',
  sensor: 'Sparkles',
  sun: 'Sunset',
  switch: 'Power',
};

export const ACTION_SERVICE = {
  automation: {
    serviceName: 'trigger',
    serviceData: (entityId) => ({ entity_id: entityId, skip_condition: false }),
  },
  climate: {
    serviceName: 'set_temperature',
    serviceData: (entityId) => ({ entity_id: entityId, temperature: 22 }),
  },
  fan: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  light: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  lock: {
    serviceName: 'unlock',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  media_player: {
    serviceName: 'media_play_pause',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  scene: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  script: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  switch: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
};

export function createStatusFilterOptions(t) {
  return [
    { value: 'all', label: t('automations.filter.status.all') },
    { value: 'active', label: t('automations.filter.status.active') },
    { value: 'inactive', label: t('automations.filter.status.inactive') },
  ];
}

export function createSourceFilterOptions(t) {
  return [
    { value: 'all', label: t('automations.filter.source.all') },
    { value: 'ha', label: t('automations.filter.source.ha') },
    { value: 'local', label: t('automations.filter.source.local') },
  ];
}

export function createSortOptions(t) {
  return [
    { value: 'recent', label: t('automations.sort.recent') },
    { value: 'name', label: t('automations.sort.name') },
    { value: 'last_trigger', label: t('automations.sort.lastTrigger') },
  ];
}

export function toDomain(entityId) {
  return entityId.split('.')[0] ?? '';
}

export function normalizeName(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, ' ');
}

export function createHaSafeId(name) {
  const normalized = normalizeName(name)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = normalized || 'automazione_builder';
  return `${base}_${Date.now().toString(36)}`;
}

export function entityLabel(entityId, state) {
  const friendly = state?.rawAttributes?.friendly_name;
  if (typeof friendly === 'string' && friendly.trim()) {
    return friendly.trim();
  }
  const [, objectId = entityId] = entityId.split('.');
  return objectId.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

export function stateLabel(value, t) {
  if (typeof value !== 'string') {
    return t('automations.stateUpdated');
  }
  return value.replace(/_/g, ' ');
}

function eventGroupByDomain(domain, t) {
  if (domain === 'sun') {
    return t('automations.group.schedule');
  }
  if (domain === 'binary_sensor' || domain === 'lock' || domain === 'cover') {
    return t('automations.group.entrances');
  }
  return t('automations.group.presence');
}

function actionGroupByDomain(domain, t) {
  if (domain === 'light' || domain === 'switch') {
    return t('automations.group.lighting');
  }
  if (domain === 'climate' || domain === 'fan') {
    return t('automations.group.climate');
  }
  if (domain === 'lock' || domain === 'automation') {
    return t('automations.group.security');
  }
  if (domain === 'media_player') {
    return t('automations.group.media');
  }
  return t('automations.group.scene');
}

function actionDescriptionByDomain(domain, label, t) {
  if (domain === 'climate') {
    return t('automations.option.action.climate', { label });
  }
  if (domain === 'light' || domain === 'switch') {
    return t('automations.option.action.turnOn', { label });
  }
  if (domain === 'fan') {
    return t('automations.option.action.fan', { label });
  }
  if (domain === 'lock') {
    return t('automations.option.action.unlock', { label });
  }
  if (domain === 'automation') {
    return t('automations.option.action.run', { label });
  }
  if (domain === 'media_player') {
    return t('automations.option.action.media', { label });
  }
  return t('automations.option.action.activate', { label });
}

export function withTemplates(haList, templates, keyPrefix) {
  const mappedTemplates = templates.map((entry) => ({
    ...entry,
    id: `${keyPrefix}-${entry.id}`,
    source: 'template',
  }));
  return haList.length > 0 ? [...haList, ...mappedTemplates] : mappedTemplates;
}

export function buildTitle(record, t) {
  const eventText =
    record.event?.triggerType === 'time' && record.eventTime
      ? t('automations.summary.eventAtTime', {
          label: record.event.label,
          time: record.eventTime,
        })
      : record.event.label;
  const conditionsList = Array.isArray(record.conditions)
    ? record.conditions
    : record.condition
      ? [record.condition]
      : [];
  const conditionLabels = conditionsList
    .map((item) => item?.label)
    .filter((item) => typeof item === 'string' && item.trim());

  // One key per sentence shape, so translators never have to glue fragments.
  if (record.showCondition && conditionLabels.length > 0) {
    return t('automations.summary.withCondition', {
      event: eventText,
      conditions: conditionLabels.join(
        t(
          record.conditionLogic === 'or'
            ? 'automations.logic.joinOr'
            : 'automations.logic.joinAnd',
        ),
      ),
      action: record.action.label,
    });
  }

  return t('automations.summary.withoutCondition', {
    event: eventText,
    action: record.action.label,
  });
}

export function formatDate(value, t, locale) {
  if (typeof value !== 'number') {
    return t('automations.never');
  }
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

function normalizeNonNegativeInteger(value, fallback = 0) {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseInt(value.trim(), 10)
        : Number.NaN;
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.max(0, Math.round(numeric));
}

function normalizeSavedRecord(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }
  if (!entry.event || !entry.action) {
    return null;
  }

  const now = Date.now();
  const record = entry;
  const normalizedConditions = Array.isArray(record.conditions)
    ? record.conditions.filter((item) => item && typeof item === 'object')
    : record.condition
      ? [record.condition]
      : [];
  return {
    id:
      typeof record.id === 'string'
        ? record.id
        : `aut-${now}-${Math.round(Math.random() * 100000)}`,
    name: typeof record.name === 'string' ? record.name : '',
    event: record.event,
    conditions: normalizedConditions,
    condition: normalizedConditions[0] ?? null,
    conditionLogic: record.conditionLogic === 'or' ? 'or' : 'and',
    action: record.action,
    showCondition:
      typeof record.showCondition === 'boolean'
        ? record.showCondition
        : normalizedConditions.length > 0,
    enabled: record.enabled !== false,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : now,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : now,
    lastTriggeredAt:
      typeof record.lastTriggeredAt === 'number' ? record.lastTriggeredAt : null,
    haConfigId:
      typeof record.haConfigId === 'string' && record.haConfigId.trim()
        ? record.haConfigId.trim()
        : null,
    linkedHaEntityId:
      typeof record.linkedHaEntityId === 'string' && record.linkedHaEntityId.trim()
        ? record.linkedHaEntityId.trim()
        : null,
    autoLinkByName: record.autoLinkByName !== false,
    linkedHaState:
      typeof record.linkedHaState === 'string' ? record.linkedHaState : null,
    linkedHaLastTriggered:
      typeof record.linkedHaLastTriggered === 'number'
        ? record.linkedHaLastTriggered
        : null,
    eventTime:
      typeof record.eventTime === 'string' && record.eventTime.trim()
        ? record.eventTime.trim()
        : null,
    manualEventType:
      typeof record.manualEventType === 'string' && record.manualEventType.trim()
        ? record.manualEventType.trim()
        : null,
    eventPersistenceSeconds: normalizeNonNegativeInteger(
      record.eventPersistenceSeconds,
      0,
    ),
    conditionPersistenceSeconds: normalizeNonNegativeInteger(
      record.conditionPersistenceSeconds,
      0,
    ),
    actionDelaySeconds: normalizeNonNegativeInteger(record.actionDelaySeconds, 0),
    missingInHaSince:
      typeof record.missingInHaSince === 'number' ? record.missingInHaSince : null,
  };
}

export function readSavedAutomations() {
  if (typeof window === 'undefined') {
    return [];
  }
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((entry) => normalizeSavedRecord(entry))
      .filter((entry) => entry !== null);
  } catch {
    return [];
  }
}

export function createHaAutomations(haStates, locale) {
  return Object.entries(haStates)
    .filter(([entityId]) => entityId.startsWith('automation.'))
    .map(([entityId, state]) => ({
      entityId,
      name: entityLabel(entityId, state),
      configId:
        typeof state?.rawAttributes?.id === 'string' && state.rawAttributes.id.trim()
          ? state.rawAttributes.id.trim()
          : null,
      state: state.state,
      lastTriggered:
        typeof state?.rawAttributes?.last_triggered === 'string'
          ? Date.parse(state.rawAttributes.last_triggered)
          : null,
    }))
    .sort((first, second) => first.name.localeCompare(second.name, locale));
}

export function createEventOptions(haStates, t, locale) {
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
        isExecutable: true,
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

export function createConditionOptions(haStates, t, locale) {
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
        isExecutable: true,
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

export function createActionOptions(haStates, t, locale) {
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
        isExecutable: true,
        group: actionGroupByDomain(domain, t),
        description: actionDescriptionByDomain(domain, label, t),
        keywords: `${label} ${domain}`,
        serviceDomain: domain,
        serviceName: serviceConfig.serviceName,
        serviceData: serviceConfig.serviceData(entityId),
      };
    })
    .filter((entry) => entry !== null)
    .sort((first, second) => first.label.localeCompare(second.label, locale));
}

function toHaTime(timeValue) {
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

export function toHaDurationFromSeconds(secondsValue) {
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

export function toHaTrigger(eventOption, context = {}) {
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

export function toHaCondition(conditionOption, context = {}) {
  if (!conditionOption?.entityId) {
    return null;
  }
  const conditionPersistence = toHaDurationFromSeconds(context.persistenceSeconds ?? 0);
  const nextCondition = {
    condition: 'state',
    entity_id: conditionOption.entityId,
    state: conditionOption.expectedState ?? 'on',
  };
  if (conditionPersistence) {
    nextCondition.for = conditionPersistence;
  }
  return nextCondition;
}

export function toHaAction(actionOption) {
  if (!actionOption?.serviceDomain || !actionOption?.serviceName) {
    return null;
  }
  const rawData =
    actionOption.serviceData && typeof actionOption.serviceData === 'object'
      ? actionOption.serviceData
      : {};
  const { entity_id: entityId, ...restData } = rawData;
  const action = {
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

export function autoLinkEntityIdByName(recordName, haAutomations) {
  if (!recordName || haAutomations.length === 0) {
    return null;
  }
  const target = normalizeName(recordName);
  const match = haAutomations.find((entry) => normalizeName(entry.name) === target);
  return match?.entityId ?? null;
}

export function applySearchStatusAndSort({
  records,
  query,
  statusFilter,
  sortBy,
  getSearchText,
  getIsActive,
  getRecentTs,
  getLastTriggerTs,
  getName,
  locale,
}) {
  const normalizedQuery = normalizeName(query);

  const filtered = records.filter((record) => {
    if (statusFilter === 'active' && !getIsActive(record)) {
      return false;
    }
    if (statusFilter === 'inactive' && getIsActive(record)) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }
    const text = normalizeName(getSearchText(record));
    return text.includes(normalizedQuery);
  });

  filtered.sort((first, second) => {
    if (sortBy === 'name') {
      return getName(first).localeCompare(getName(second), locale);
    }
    if (sortBy === 'last_trigger') {
      return (getLastTriggerTs(second) ?? 0) - (getLastTriggerTs(first) ?? 0);
    }
    return (getRecentTs(second) ?? 0) - (getRecentTs(first) ?? 0);
  });

  return filtered;
}
