/**
 * Small text helpers over Home Assistant entities: the domain of an entity
 * id, the name an entity is shown by, a state made readable, and the
 * normalized form the search boxes compare.
 */
import type { HaEntityState } from '../../../types/ha';
import type { Translate } from '../automationTypes';

export function toDomain(entityId: string) {
  return entityId.split('.')[0] ?? '';
}

export function normalizeName(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, ' ');
}

export function entityLabel(entityId: string, state: HaEntityState | undefined) {
  const friendly = state?.rawAttributes?.friendly_name;
  if (typeof friendly === 'string' && friendly.trim()) {
    return friendly.trim();
  }
  const [, objectId = entityId] = entityId.split('.');
  return objectId.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

export function stateLabel(value: unknown, t: Translate) {
  if (typeof value !== 'string') {
    return t('automations.stateUpdated');
  }
  return value.replace(/_/g, ' ');
}
