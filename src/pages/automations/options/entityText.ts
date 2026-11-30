/**
 * Small text helpers over Home Assistant entities: the domain of an entity
 * id, the name an entity is shown by, the normalized form the search boxes
 * compare, and a label made to sit inside a sentence.
 */
import type { HaEntityState } from '../../../types/ha';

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

// A label that starts a pill ("Turn on the hall light") made to sit inside a
// sentence ("…, then turn on the hall light"). Only the first letter changes,
// so the entity's own name keeps its capitals.
export function lowerFirst(value: string, locale: string) {
  if (!value) return value;
  const first = value.charAt(0);
  return first.toLocaleLowerCase(locale) + value.slice(1);
}
