/**
 * The builder's records as this browser keeps them: the storage key, the
 * reading of the stored list, and the one normalizer every record passes
 * through, whether it comes from this browser or from Home Assistant.
 */

export const STORAGE_KEY = 'ha.dashboard.automations.builder.v3';

function normalizeNonNegativeInteger(value: unknown, fallback = 0) {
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

export function normalizeSavedRecord(entry: unknown) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }
  // Any object is read field by field; each field is checked where it is used.
  const record = entry as Record<string, unknown>;
  if (!record.event || !record.action) {
    return null;
  }

  const now = Date.now();
  const normalizedConditions: unknown[] = Array.isArray(record.conditions)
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
    // Every action in order, on records written since there could be several.
    ...(Array.isArray(record.actions)
      ? { actions: record.actions.filter((item) => item && typeof item === 'object') }
      : {}),
    showCondition:
      typeof record.showCondition === 'boolean'
        ? record.showCondition
        : normalizedConditions.length > 0,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : now,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : now,
    haConfigId:
      typeof record.haConfigId === 'string' && record.haConfigId.trim()
        ? record.haConfigId.trim()
        : null,
    linkedHaEntityId:
      typeof record.linkedHaEntityId === 'string' && record.linkedHaEntityId.trim()
        ? record.linkedHaEntityId.trim()
        : null,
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
    const parsed: unknown = JSON.parse(raw);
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
