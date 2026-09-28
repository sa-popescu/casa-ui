import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { isEntityUnavailable } from '../../services/entityAvailability';
import type { MockEntityStateMap } from '../../types/ha';
import type { DetailReading, DetailToggle } from './DetailParts';

const TOGGLE_DOMAINS = new Set(['switch', 'input_boolean', 'light', 'fan']);
const MAX_READINGS = 6;

export type RelatedEntities = { toggles: DetailToggle[]; readings: DetailReading[] };

type RelatedInput = {
  entityId: string;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  states: MockEntityStateMap;
  format: (value: number, options?: Intl.NumberFormatOptions) => string;
};

// "GreeAC Panel light" → "Panel light": the device's name is already the
// sheet's title, so it would only repeat on every row.
function withoutDeviceName(label: string, deviceName: string | undefined) {
  if (!deviceName) return label;
  const trimmed = label.startsWith(deviceName) ? label.slice(deviceName.length).trim() : label;
  return trimmed ? trimmed.charAt(0).toUpperCase() + trimmed.slice(1) : label;
}

// The switches and readings that belong to the same device as the one the
// sheet is about: the display light and X-Fan of an air conditioner, the
// power draw of a plug. Hidden, disabled and diagnostic entities stay out.
export function findRelatedEntities({ entityId, entityRegistry, deviceRegistry, states, format }: RelatedInput): RelatedEntities {
  const own = entityRegistry.find((entry) => entry.entityId === entityId);
  if (!own?.deviceId) return { toggles: [], readings: [] };
  const device = deviceRegistry.find((entry) => entry.id === own.deviceId);
  const deviceName = device?.nameByUser || device?.name;

  const siblings = entityRegistry.filter(
    (entry) =>
      entry.deviceId === own.deviceId &&
      entry.entityId !== entityId &&
      !entry.disabledBy &&
      !entry.hiddenBy &&
      entry.entityCategory !== 'diagnostic',
  );

  const labelOf = (entry: HaEntityRegistryEntry) => {
    const friendly = states[entry.entityId]?.rawAttributes?.friendly_name;
    const raw = entry.name || (typeof friendly === 'string' ? friendly : undefined) || entry.originalName || entry.entityId;
    return withoutDeviceName(raw, deviceName);
  };

  const toggles: DetailToggle[] = [];
  const readings: DetailReading[] = [];
  for (const entry of siblings) {
    const domain = entry.entityId.split('.')[0];
    const entity = states[entry.entityId];
    if (!entity || isEntityUnavailable(entry.entityId, entity.state)) continue;
    if (TOGGLE_DOMAINS.has(domain)) {
      toggles.push({ entityId: entry.entityId, label: labelOf(entry), isOn: entity.state === 'on' });
      continue;
    }
    if (domain === 'sensor' && readings.length < MAX_READINGS) {
      const unit = entity.unit ?? entity.rawAttributes?.unit_of_measurement;
      const numeric = typeof entity.numericValue === 'number' ? entity.numericValue : Number(entity.state);
      const value = Number.isFinite(numeric) ? format(numeric, { maximumFractionDigits: 1 }) : entity.state;
      readings.push({
        entityId: entry.entityId,
        label: labelOf(entry),
        value: typeof unit === 'string' && unit ? `${value} ${unit}` : value,
      });
    }
  }
  return { toggles, readings };
}
