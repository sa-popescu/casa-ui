// Small readers for what the Irrigation workspace gets from Home Assistant
// and from stored documents: an entity id, a number, an on or off state, a
// name to show. Each answers with a neutral value instead of inventing one.

import { clamp } from '../../../utils/values';
import type { IrrigationEntityState } from './irrigationConfigurationModel';
import type { IrrigationStates } from './irrigationWorkspaceTypes';

export function toErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return fallback;
}

export function normalizeEntityId(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function toNumberOrUndefined(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().replace(',', '.');
    if (!normalized) {
      return undefined;
    }
    const parsed = Number.parseFloat(normalized);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

export function isEntityOnState(state: unknown) {
  const normalized = `${state ?? ''}`.trim().toLowerCase();
  return ['on', 'open', 'running', 'active', 'true', 'wet', 'detected'].includes(normalized);
}

export function isEntityUnavailableState(state: unknown) {
  const normalized = `${state ?? ''}`.trim().toLowerCase();
  return normalized === 'unavailable' || normalized === 'unknown' || normalized === '';
}

function formatEntityName(entityId: string) {
  const source = (entityId.split('.').pop() ?? entityId).replace(/_/g, ' ').trim();
  if (!source) {
    // An id with nothing after the domain has no name to show; the raw id is
    // the most honest label and needs no translation.
    return entityId.trim() || '—';
  }
  return source.charAt(0).toUpperCase() + source.slice(1);
}

export function resolveEntityDisplayName(
  entityId: string,
  entity: IrrigationEntityState | null | undefined,
  fallback: string,
) {
  const friendlyName =
    typeof entity?.rawAttributes?.friendly_name === 'string' ? entity.rawAttributes.friendly_name.trim() : '';
  if (friendlyName) {
    return friendlyName;
  }
  if (entityId) {
    return formatEntityName(entityId);
  }
  return fallback;
}

export function resolveNumericEntityValue<Fallback>(
  states: IrrigationStates | null | undefined,
  entityId: unknown,
  fallback: Fallback,
) {
  const normalizedId = normalizeEntityId(entityId);
  if (!normalizedId) {
    return fallback;
  }
  const entity = states?.[normalizedId];
  if (!entity) {
    return fallback;
  }
  return (
    toNumberOrUndefined(entity.numericValue) ??
    toNumberOrUndefined(entity.currentValue) ??
    toNumberOrUndefined(entity.targetValue) ??
    toNumberOrUndefined(entity.state) ??
    fallback
  );
}

export function resolveBooleanEntityValue(
  states: IrrigationStates | null | undefined,
  entityId: unknown,
  fallback = false,
) {
  const normalizedId = normalizeEntityId(entityId);
  if (!normalizedId) {
    return fallback;
  }
  const entity = states?.[normalizedId];
  if (!entity) {
    return fallback;
  }
  return isEntityOnState(entity.state);
}

export function resolveOptionalNumericEntityValue(states: IrrigationStates | null | undefined, entityId: unknown) {
  return resolveNumericEntityValue(states, entityId, null);
}

/** Rounds a percentage into 0-100, keeping null when nothing was measured. */
export function clampOptionalPercent(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return clamp(Math.round(value), 0, 100);
}

export function getEntityAttributes(entity: IrrigationEntityState | null | undefined): Record<string, unknown> {
  return entity?.rawAttributes ?? entity?.attributes ?? {};
}
