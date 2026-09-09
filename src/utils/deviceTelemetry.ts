import { DEFAULT_LOCALE, translateForLocale, type AppLocale } from '../i18n/I18nProvider';
import type { HaEntityRegistryEntry } from '../services/haRegistryPresentation';
import type { MockEntityState, MockEntityStateMap } from '../types/ha';

export type DeviceConnectionState = 'online' | 'offline' | 'unknown';

export type DeviceConnectionTelemetry = {
  state: DeviceConnectionState;
  label: string;
};

export type DeviceTelemetryEntitySelection = {
  batteryEntity?: MockEntityState;
  batteryEntityId?: string;
  connectionEntity?: MockEntityState;
  connectionEntityId?: string;
};

const BATTERY_ATTRIBUTE_KEYS = [
  'battery_level',
  'battery',
  'battery_percentage',
  'battery_percent',
  'battery_state_of_charge',
] as const;

const CONNECTION_ATTRIBUTE_KEYS = [
  'connection_status',
  'connectivity',
  'connected',
  'connessa',
  'connesso',
  'online',
  'network_status',
  'linkquality',
  'link_quality',
  'rssi',
] as const;

const CONNECTION_ON_VALUES = new Set([
  'on',
  'online',
  'connected',
  'home',
  'available',
  'ok',
  'true',
  'yes',
  'open',
]);

const CONNECTION_OFF_VALUES = new Set([
  'off',
  'offline',
  'disconnected',
  'disconnessa',
  'disconnesso',
  'not_home',
  'unavailable',
  'down',
  'false',
  'no',
  'closed',
]);

function toFiniteNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || value.trim().length === 0) return undefined;
  const normalized = value.trim().replace(',', '.');
  // The whole string must be a number. Number.parseFloat would accept a
  // timestamp such as "2026-01-05T10:00:00" and quietly return 2026.
  if (!/^[-+]?\d+(?:\.\d+)?$/.test(normalized)) return undefined;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readFirstAttribute(attributes: Record<string, unknown> | undefined, keys: readonly string[]) {
  if (!attributes) return undefined;
  for (const key of keys) {
    if (attributes[key] !== undefined && attributes[key] !== null && attributes[key] !== '') {
      return { key, value: attributes[key] };
    }
  }
  return undefined;
}

function resolveRelatedEntityValue(entity: MockEntityState | undefined) {
  if (!entity) return undefined;
  return entity.numericValue ?? entity.state ?? entity.stateLabel ?? entity.secondary;
}

export function resolveDeviceBatteryLevel(
  primaryEntity: MockEntityState | undefined,
  batteryEntity?: MockEntityState,
) {
  const relatedValue = toFiniteNumber(resolveRelatedEntityValue(batteryEntity));
  if (relatedValue !== undefined) {
    return Math.max(0, Math.min(100, Math.round(relatedValue)));
  }

  const attribute = readFirstAttribute(primaryEntity?.rawAttributes, BATTERY_ATTRIBUTE_KEYS);
  const attributeValue = toFiniteNumber(attribute?.value);
  return attributeValue === undefined
    ? undefined
    : Math.max(0, Math.min(100, Math.round(attributeValue)));
}

function normalizeConnectionState(value: unknown): DeviceConnectionState {
  if (typeof value === 'boolean') return value ? 'online' : 'offline';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'unknown';
    return value === 0 ? 'offline' : 'online';
  }
  if (typeof value !== 'string') return 'unknown';
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (CONNECTION_ON_VALUES.has(normalized)) return 'online';
  if (CONNECTION_OFF_VALUES.has(normalized)) return 'offline';
  return 'unknown';
}

function normalizeToken(value: unknown) {
  return typeof value === 'string'
    ? value
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
    : '';
}

function resolveEntity(haStates: MockEntityStateMap, entityId: string | undefined) {
  const normalized = entityId?.trim();
  return normalized ? haStates[normalized] ?? haStates[normalized.toLowerCase()] : undefined;
}

function scoreBatteryCandidate(entry: HaEntityRegistryEntry, entity: MockEntityState | undefined) {
  const domain = entry.entityId.split('.')[0]?.toLowerCase() ?? '';
  if (domain !== 'sensor' && domain !== 'number') return -1;
  const attributes = entity?.rawAttributes;
  const deviceClass = normalizeToken(entry.deviceClass ?? attributes?.device_class);
  const token = normalizeToken(
    `${entry.entityId} ${entry.name ?? ''} ${entry.originalName ?? ''} ${attributes?.friendly_name ?? ''}`,
  );
  if (deviceClass === 'battery') return 100;
  if (token.includes('battery') || token.includes('batteria')) return 70;
  return -1;
}

function scoreConnectionCandidate(entry: HaEntityRegistryEntry, entity: MockEntityState | undefined) {
  const domain = entry.entityId.split('.')[0]?.toLowerCase() ?? '';
  if (domain !== 'sensor' && domain !== 'binary_sensor' && domain !== 'device_tracker') return -1;
  const attributes = entity?.rawAttributes;
  const deviceClass = normalizeToken(entry.deviceClass ?? attributes?.device_class);
  const token = normalizeToken(
    `${entry.entityId} ${entry.name ?? ''} ${entry.originalName ?? ''} ${attributes?.friendly_name ?? ''}`,
  );
  if (deviceClass === 'connectivity') return 110;
  if (deviceClass === 'signal strength') return 95;
  if (/(connection|connectivity|connected|online|connessione|conness|link quality|linkquality|rssi|wifi|wi fi|segnale)/.test(token)) {
    return domain === 'binary_sensor' ? 90 : 75;
  }
  return -1;
}

function selectBestRelatedEntity(
  candidates: HaEntityRegistryEntry[],
  haStates: MockEntityStateMap,
  scorer: (entry: HaEntityRegistryEntry, entity: MockEntityState | undefined) => number,
) {
  return candidates
    .map((entry) => ({ entry, entity: resolveEntity(haStates, entry.entityId) }))
    .filter((candidate) => Boolean(candidate.entity))
    .map((candidate) => ({ ...candidate, score: scorer(candidate.entry, candidate.entity) }))
    .filter((candidate) => candidate.score >= 0)
    .sort((left, right) => right.score - left.score || left.entry.entityId.localeCompare(right.entry.entityId))[0];
}

export function resolveDeviceTelemetryEntities({
  mainEntityId,
  haStates,
  entityRegistry,
  batteryEntityId,
  connectionEntityId,
}: {
  mainEntityId: string;
  haStates: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  batteryEntityId?: string;
  connectionEntityId?: string;
}): DeviceTelemetryEntitySelection {
  const explicitBatteryEntity = resolveEntity(haStates, batteryEntityId);
  const explicitConnectionEntity = resolveEntity(haStates, connectionEntityId);
  const mainRegistryEntry = entityRegistry.find(
    (entry) => entry.entityId.toLowerCase() === mainEntityId.trim().toLowerCase(),
  );
  const relatedEntries = mainRegistryEntry?.deviceId
    ? entityRegistry.filter(
        (entry) =>
          entry.deviceId === mainRegistryEntry.deviceId &&
          entry.entityId.toLowerCase() !== mainEntityId.trim().toLowerCase() &&
          !entry.disabledBy &&
          !entry.hiddenBy,
      )
    : [];
  const automaticBattery = explicitBatteryEntity
    ? undefined
    : selectBestRelatedEntity(relatedEntries, haStates, scoreBatteryCandidate);
  const automaticConnection = explicitConnectionEntity
    ? undefined
    : selectBestRelatedEntity(relatedEntries, haStates, scoreConnectionCandidate);

  return {
    batteryEntity: explicitBatteryEntity ?? automaticBattery?.entity,
    batteryEntityId: explicitBatteryEntity ? batteryEntityId?.trim() : automaticBattery?.entry.entityId,
    connectionEntity: explicitConnectionEntity ?? automaticConnection?.entity,
    connectionEntityId: explicitConnectionEntity ? connectionEntityId?.trim() : automaticConnection?.entry.entityId,
  };
}

// The label reaches the device telemetry strip, so callers outside a component
// hand this the active locale the way the other model helpers do.
export function resolveDeviceConnection(
  primaryEntity: MockEntityState | undefined,
  connectionEntity?: MockEntityState,
  locale: AppLocale = DEFAULT_LOCALE,
): DeviceConnectionTelemetry | undefined {
  const unavailableLabel = translateForLocale(locale, 'settings.common.unavailable');
  const relatedValue = connectionEntity
    ? connectionEntity.state ?? connectionEntity.stateLabel ?? connectionEntity.secondary
    : undefined;
  const attribute = readFirstAttribute(primaryEntity?.rawAttributes, CONNECTION_ATTRIBUTE_KEYS);
  const source = relatedValue ?? attribute?.value;

  // No explicit related entity and no supported attribute: the capability is absent.
  if (!connectionEntity && !attribute) return undefined;

  const relatedNumeric = connectionEntity
    ? toFiniteNumber(connectionEntity.numericValue ?? connectionEntity.state)
    : undefined;
  const relatedDeviceClass = normalizeToken(connectionEntity?.rawAttributes?.device_class);
  const relatedUnit = connectionEntity?.unit?.trim();
  if (
    connectionEntity &&
    relatedNumeric !== undefined &&
    (relatedDeviceClass === 'signal strength' || normalizeToken(relatedUnit) === 'dbm')
  ) {
    return {
      state: 'online',
      label: `${Math.round(relatedNumeric)} ${relatedUnit || 'dBm'}`,
    };
  }

  if (connectionEntity && relatedNumeric !== undefined) {
    // Only claim a percentage when the entity actually says so; otherwise show
    // the bare reading rather than inventing a unit for it.
    const isPercentage = relatedUnit === '%' || relatedDeviceClass === 'battery';
    return {
      state: 'online',
      label: `${Math.round(relatedNumeric)}${relatedUnit ? ` ${relatedUnit}` : isPercentage ? '%' : ''}`,
    };
  }

  if (!connectionEntity && attribute?.key === 'rssi') {
    const rssi = toFiniteNumber(attribute.value);
    return {
      state: rssi === undefined ? 'unknown' : 'online',
      label: rssi === undefined ? unavailableLabel : `${Math.round(rssi)} dBm`,
    };
  }

  if (!connectionEntity && (attribute?.key === 'linkquality' || attribute?.key === 'link_quality')) {
    // Zigbee link quality is reported on a 0-255 scale, so it has to be scaled
    // before it can carry a percent sign. Zero means the link is gone.
    const quality = toFiniteNumber(attribute.value);
    if (quality === undefined) {
      return { state: 'unknown', label: unavailableLabel };
    }
    const percentage = Math.max(0, Math.min(100, Math.round((quality / 255) * 100)));
    return {
      state: quality === 0 ? 'offline' : 'online',
      label: `${percentage}%`,
    };
  }

  const state = normalizeConnectionState(source);
  return {
    state,
    label:
      state === 'online'
        ? translateForLocale(locale, 'controls.sensor.connected')
        : state === 'offline'
          ? translateForLocale(locale, 'controls.sensor.disconnected')
          : unavailableLabel,
  };
}
