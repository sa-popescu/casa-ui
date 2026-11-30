/**
 * Thresholds on a number an entity reports (a temperature, a humidity, a
 * power): "the living room temperature rises above 25 °C" as a trigger, "the
 * humidity is below 40 %" as a condition. The value is chosen in the builder,
 * so the label and phrase are written again each time it changes.
 */
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import type { ConditionOption, EventOption, NumericThreshold, Translate } from '../automationTypes';
import { entityLabel, toDomain } from './entityText';

const NUMERIC_DOMAINS = new Set(['sensor', 'number', 'input_number']);

function unitOf(state: HaEntityState | undefined) {
  const raw = state?.rawAttributes?.unit_of_measurement ?? state?.unit;
  return typeof raw === 'string' ? raw.trim() : '';
}

// A sensor with a unit and a number for a state is a measurement; a timestamp
// or a text sensor is not, and neither is one that is unavailable right now
// without a unit to say what it measures.
function currentNumber(state: HaEntityState | undefined) {
  const value = Number.parseFloat(String(state?.state ?? ''));
  return Number.isFinite(value) ? value : null;
}

function isMeasurement(entityId: string, state: HaEntityState | undefined) {
  const domain = toDomain(entityId);
  if (!NUMERIC_DOMAINS.has(domain)) return false;
  if (domain === 'sensor') return Boolean(unitOf(state)) && currentNumber(state) !== null;
  return true;
}

export function formatThreshold(numeric: NumericThreshold, locale: string) {
  const value = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(numeric.value);
  return numeric.unit ? `${value} ${numeric.unit}` : value;
}

const TRIGGER_KEYS: Record<NumericThreshold['direction'], TranslationKey> = {
  above: 'automations.trigger.above',
  below: 'automations.trigger.below',
};

const CONDITION_KEYS: Record<NumericThreshold['direction'], TranslationKey> = {
  above: 'automations.condition.above',
  below: 'automations.condition.below',
};

function describe(
  kind: 'trigger' | 'condition',
  entityName: string,
  numeric: NumericThreshold,
  t: Translate,
  locale: string,
) {
  const key = (kind === 'trigger' ? TRIGGER_KEYS : CONDITION_KEYS)[numeric.direction];
  return t(key, { label: entityName, value: formatThreshold(numeric, locale) });
}

/** A threshold option with a new value, its label written again. */
export function withThresholdValue<T extends EventOption | ConditionOption>(
  option: T,
  value: number,
  kind: 'trigger' | 'condition',
  t: Translate,
  locale: string,
): T {
  if (!option.numeric) return option;
  const numeric = { ...option.numeric, value };
  const label = describe(kind, option.entityName ?? '', numeric, t, locale);
  return { ...option, numeric, label, phrase: label };
}

export function isThreshold(option: { numeric?: NumericThreshold } | null | undefined) {
  return Boolean(option?.numeric);
}

function defaultValue(state: HaEntityState | undefined) {
  const current = currentNumber(state);
  return current === null ? 0 : Math.round(current * 10) / 10;
}

function thresholds(haStates: HaEntityStateMap) {
  return Object.entries(haStates)
    .filter(([entityId, state]) => isMeasurement(entityId, state))
    .flatMap(([entityId, state]) => {
      const entityName = entityLabel(entityId, state);
      const unit = unitOf(state);
      return (['above', 'below'] as const).map((direction) => ({
        entityId,
        domain: toDomain(entityId),
        entityName,
        direction,
        numeric: { direction, value: defaultValue(state), ...(unit ? { unit } : {}) } as NumericThreshold,
      }));
    });
}

export function createThresholdEventOptions(
  haStates: HaEntityStateMap,
  t: Translate,
  locale: string,
): EventOption[] {
  return thresholds(haStates).map((entry) => {
    const label = describe('trigger', entry.entityName, entry.numeric, t, locale);
    return {
      id: `ha-event-${entry.entityId}-${entry.direction}`,
      label,
      icon: 'Thermometer',
      source: 'ha',
      entityId: entry.entityId,
      domain: entry.domain,
      group: t('automations.group.measurements'),
      description: entry.entityId,
      keywords: `${entry.entityName} ${entry.domain} ${label}`,
      sortKey: `${entry.entityName} ${entry.direction}`,
      triggerType: 'numeric',
      numeric: entry.numeric,
      entityName: entry.entityName,
    };
  });
}

export function createThresholdConditionOptions(
  haStates: HaEntityStateMap,
  t: Translate,
  locale: string,
): ConditionOption[] {
  return thresholds(haStates).map((entry) => {
    const label = describe('condition', entry.entityName, entry.numeric, t, locale);
    return {
      id: `ha-condition-${entry.entityId}-${entry.direction}`,
      label,
      phrase: label,
      icon: 'Thermometer',
      source: 'ha',
      entityId: entry.entityId,
      domain: entry.domain,
      group: t('automations.group.measurements'),
      description: entry.entityId,
      keywords: `${entry.entityName} ${entry.domain} ${label}`,
      sortKey: `${entry.entityName} ${entry.direction}`,
      conditionType: 'numeric',
      numeric: entry.numeric,
      entityName: entry.entityName,
    };
  });
}
