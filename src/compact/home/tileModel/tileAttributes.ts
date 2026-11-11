// Reads an entity's raw attributes for a tile: as a number, as text, as a
// temperature, and whether the entity is on.
import type { HaEntityState } from '../../../types/ha';
import type { FormatNumber } from './tileModelTypes';

function attribute(entity: HaEntityState | undefined, key: string): unknown {
  return entity?.rawAttributes?.[key];
}

export function numberAttribute(entity: HaEntityState | undefined, key: string): number | undefined {
  const raw = attribute(entity, key);
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

export function stringAttribute(entity: HaEntityState | undefined, key: string): string | undefined {
  const raw = attribute(entity, key);
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function temperature(value: number | undefined, format: FormatNumber): string | undefined {
  return value === undefined ? undefined : `${format(value, { maximumFractionDigits: 1 })}°`;
}

export function onOff(entity: HaEntityState | undefined): boolean {
  if (typeof entity?.toggleOn === 'boolean') return entity.toggleOn;
  return entity?.state === 'on';
}
