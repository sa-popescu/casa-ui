// Reads one entity for the device health model: its state, its name, its
// shown value, its device class, and whether it is unavailable or has an
// update waiting.

import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { translateForLocale, type AppLocale } from '../../../i18n/I18nProvider';

const UNAVAILABLE_STATES = new Set(['', 'unknown', 'unavailable']);

export function normalize(value: unknown) {
  return typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
    : '';
}

export function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function toTimestamp(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function entityDomain(entityId: string) {
  return entityId.split('.', 1)[0] || 'other';
}

function fallbackName(value: string) {
  return value
    .replace(/^[^.]+\./, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function resolveEntityName(
  entityId: string,
  state: HaEntityState | undefined,
  registryEntry: HaEntityRegistryEntry,
) {
  return (
    text(state?.rawAttributes?.friendly_name) ||
    text(registryEntry.name) ||
    text(registryEntry.originalName) ||
    fallbackName(entityId)
  );
}

export function resolveEntityValue(state: HaEntityState | undefined, locale: AppLocale) {
  if (!state) return translateForLocale(locale, 'settings.common.unavailable');
  const stateLabel = text(state.stateLabel);
  if (stateLabel) return stateLabel;
  const value = text(state.state) || translateForLocale(locale, 'settings.common.unknown');
  return state.unit ? `${value} ${state.unit}` : value;
}

export function resolveState(
  states: HaEntityStateMap,
  entityId: string,
) {
  return states[entityId] ?? states[entityId.toLowerCase()];
}

export function isUnavailable(state: HaEntityState | undefined) {
  return !state || UNAVAILABLE_STATES.has(normalize(state.state));
}

// Entities whose state is the time of their last use: a button never
// pressed, a scene never activated or an event never fired reads "unknown",
// which is normal and not a missing device.
const STATELESS_DOMAINS = new Set([
  'button',
  'input_button',
  'scene',
  'event',
  'notify',
  'tts',
  'stt',
  'conversation',
  'image',
]);

/** Unavailable as the device health counts it: "unknown" on a stateless entity is fine. */
export function isEntityUnavailable(entityId: string, state: HaEntityState | undefined) {
  if (!isUnavailable(state)) return false;
  if (state && normalize(state.state) === 'unknown' && STATELESS_DOMAINS.has(entityDomain(entityId))) {
    return false;
  }
  return true;
}

/** No integration provides the entity any more: Home Assistant only restored its registry entry. */
export function isOrphaned(state: HaEntityState | undefined) {
  return state?.rawAttributes?.restored === true && normalize(state.state) === 'unavailable';
}

export function deviceClass(
  entry: HaEntityRegistryEntry,
  state: HaEntityState | undefined,
) {
  return normalize(entry.deviceClass ?? state?.rawAttributes?.device_class);
}

export function isUpdateAvailable(state: HaEntityState | undefined) {
  const normalized = normalize(state?.state);
  return normalized === 'on' || normalized === 'available' || normalized === 'update available';
}
