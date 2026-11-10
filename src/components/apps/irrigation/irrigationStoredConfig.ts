// The irrigation configuration as it is stored: its defaults, and the reading
// of whatever a browser or the shared document holds (older shapes included)
// into the one shape the workspace works with.

import { IRRIGATION_CONFIGURATION_CACHE_KEY } from '../../../services/haAppConfigurationsRepository';
import { clamp } from '../../../utils/values';
import {
  IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
  IRRIGATION_MINIMUM_MAX_DURATION_MIN,
} from './irrigationConfigurationModel';
import { normalizeStartTimes, normalizeWeekdays } from './irrigationSchedule';
import { normalizeEntityId, toNumberOrUndefined } from './irrigationValueReaders';
import type { IrrigationConfig, IrrigationZone } from './irrigationWorkspaceTypes';
import { DEFAULT_NEW_ZONE_ICON_KEY, IRRIGATION_ZONE_ICON_COMPONENTS } from './irrigationZoneIcons';

const IRRIGATION_ZONE_STATUS_VALUES = new Set(['active', 'idle', 'scheduled', 'alert']);

// A zone exists only once someone has created it and pointed it at a valve or
// a switch. The app ships none: the installation decides how many there are.
const DEFAULT_IRRIGATION_ZONES: IrrigationZone[] = [];

// Only the manual-run length has a starting value, because it is a control the
// user nudges rather than a claim about the garden. Days and start times stay
// empty until someone picks them.
export const DEFAULT_ZONE_BASE_DURATION = 10;

// Every entity id starts empty. The previous defaults named entities that only
// existed in an earlier demo home, which made the interface talk about a rain
// sensor and a water meter nobody had connected.
const DEFAULT_IRRIGATION_CONFIG: IrrigationConfig = {
  rainSensorEnabled: false,
  blockOnRainSensorUnavailable: true,
  maximumManualDurationMin: 30,
  rainSensorEntityId: '',
  weatherEntityId: '',
  humidityEntityId: '',
  outdoorTempEntityId: '',
  soilMoistureEntityId: '',
  waterUsageEntityId: '',
  waterAverageEntityId: '',
  zones: [...DEFAULT_IRRIGATION_ZONES],
};

export function normalizeZoneName(value: unknown, fallback: string) {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed || fallback;
}

function sanitizeZoneId(value: unknown, fallback: string) {
  const source = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const sanitized = source
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return sanitized || fallback;
}

export function buildUniqueZoneId(existingZones: readonly IrrigationZone[], candidateId: string) {
  const usedIds = new Set(existingZones.map((zone) => zone.id));
  const baseId = sanitizeZoneId(candidateId, `zona-${existingZones.length + 1}`);
  if (!usedIds.has(baseId)) {
    return baseId;
  }

  let suffix = 2;
  while (usedIds.has(`${baseId}-${suffix}`)) {
    suffix += 1;
  }
  return `${baseId}-${suffix}`;
}

/** What was read, as an object whose fields are looked at one by one. */
function asFields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

// A zone with nothing stored for a field reports nothing for it: no progress,
// no running status, no schedule and no sentence about a past run. Those fill
// in from Home Assistant, or from what the user configures.
export function normalizeIrrigationZone(rawZone: unknown, index: number): IrrigationZone {
  const source = asFields(rawZone);
  const fallback = {
    id: `zona-${index + 1}`,
    name: '',
    detail: '',
    progress: 0,
    status: 'idle',
    enabled: false,
    iconKey: DEFAULT_NEW_ZONE_ICON_KEY,
    entityId: '',
    soilMoistureEntityId: '',
    manualDurationMin: 10,
    days: [],
    startTimes: [],
    baseDuration: DEFAULT_ZONE_BASE_DURATION,
  };

  const statusSource = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
  const iconSource = typeof source.iconKey === 'string' ? source.iconKey.trim().toLowerCase() : '';
  const progressSource =
    toNumberOrUndefined(source.progress) ??
    toNumberOrUndefined(source.rawProgress) ??
    toNumberOrUndefined(source.defaultProgress);
  const manualDurationSource =
    toNumberOrUndefined(source.manualDurationMin) ??
    toNumberOrUndefined(source.manual_duration_min) ??
    toNumberOrUndefined(source.manualDuration);
  const baseDurationSource =
    toNumberOrUndefined(source.baseDuration) ??
    toNumberOrUndefined(source.base_duration) ??
    toNumberOrUndefined(source.duration);

  return {
    id: sanitizeZoneId(source.id, fallback.id),
    name: normalizeZoneName(source.name, fallback.name),
    detail: normalizeZoneName(source.detail, fallback.detail),
    progress: clamp(Math.round(progressSource ?? fallback.progress ?? 0), 0, 100),
    status: IRRIGATION_ZONE_STATUS_VALUES.has(statusSource) ? statusSource : fallback.status,
    enabled: typeof source.enabled === 'boolean' ? source.enabled : Boolean(fallback.enabled),
    iconKey: IRRIGATION_ZONE_ICON_COMPONENTS[iconSource] ? iconSource : fallback.iconKey,
    entityId: normalizeEntityId(source.entityId ?? source.entity_id ?? source.zoneEntity ?? fallback.entityId),
    soilMoistureEntityId: normalizeEntityId(
      source.soilMoistureEntityId ?? source.soil_moisture_entity_id ?? fallback.soilMoistureEntityId,
    ),
    manualDurationMin: clamp(
      Math.round(manualDurationSource ?? fallback.manualDurationMin ?? 10),
      1,
      IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
    ),
    days: normalizeWeekdays(source.days ?? source.selectedDays, fallback.days),
    startTimes: normalizeStartTimes(
      source.startTimes ?? source.start_times ?? source.scheduleTimes,
      fallback.startTimes,
    ),
    baseDuration: clamp(
      Math.round(baseDurationSource ?? fallback.baseDuration ?? fallback.manualDurationMin ?? DEFAULT_ZONE_BASE_DURATION),
      1,
      IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
    ),
  };
}

function cloneDefaultIrrigationConfig(): IrrigationConfig {
  return {
    ...DEFAULT_IRRIGATION_CONFIG,
    zones: [...DEFAULT_IRRIGATION_ZONES],
  };
}

export function normalizeIrrigationConfig(raw: unknown): IrrigationConfig {
  const source = asFields(raw);
  const legacyZoneSource: unknown[] = Array.isArray(source.zoneEntityIds) ? source.zoneEntityIds : [];
  const zonesSource: unknown[] = Array.isArray(source.zones) ? source.zones : [];
  // A configuration saved before zones became objects carries a flat list of
  // entity ids. Each one becomes a zone that holds the entity and nothing else.
  const migratedLegacyZones = legacyZoneSource
    .map((entityId, index) => ({ id: `zona-${index + 1}`, entityId: normalizeEntityId(entityId) }))
    .filter((zone) => zone.entityId);
  const normalizedZonesSource = zonesSource.length ? zonesSource : migratedLegacyZones;
  const normalizedZones = normalizedZonesSource.map((zone, index) => normalizeIrrigationZone(zone, index));

  const usedIds = new Set<string>();
  const zones = normalizedZones.map((zone, index) => {
    let nextId = sanitizeZoneId(zone.id, `zona-${index + 1}`);
    let suffix = 2;
    while (usedIds.has(nextId)) {
      nextId = `${sanitizeZoneId(zone.id, 'zona')}-${suffix}`; // i18n-audit-ignore: id slug, never displayed
      suffix += 1;
    }
    usedIds.add(nextId);
    return {
      ...zone,
      id: nextId,
    };
  });

  return {
    rainSensorEnabled:
      typeof source.rainSensorEnabled === 'boolean'
        ? source.rainSensorEnabled
        : typeof source.rainBypass === 'boolean'
          ? !source.rainBypass
          : DEFAULT_IRRIGATION_CONFIG.rainSensorEnabled,
    blockOnRainSensorUnavailable:
      typeof source.blockOnRainSensorUnavailable === 'boolean'
        ? source.blockOnRainSensorUnavailable
        : DEFAULT_IRRIGATION_CONFIG.blockOnRainSensorUnavailable,
    maximumManualDurationMin: clamp(
      Math.round(
        toNumberOrUndefined(source.maximumManualDurationMin) ??
        toNumberOrUndefined(source.maxManualDurationMin) ??
        DEFAULT_IRRIGATION_CONFIG.maximumManualDurationMin,
      ),
      IRRIGATION_MINIMUM_MAX_DURATION_MIN,
      IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
    ),
    rainSensorEntityId: normalizeEntityId(
      source.rainSensorEntityId ?? source.globalRainSensor ?? DEFAULT_IRRIGATION_CONFIG.rainSensorEntityId,
    ),
    weatherEntityId: normalizeEntityId(
      source.weatherEntityId ?? source.globalWeatherEntity ?? DEFAULT_IRRIGATION_CONFIG.weatherEntityId,
    ),
    humidityEntityId: normalizeEntityId(
      source.humidityEntityId ?? source.globalHumiditySensor ?? DEFAULT_IRRIGATION_CONFIG.humidityEntityId,
    ),
    outdoorTempEntityId: normalizeEntityId(
      source.outdoorTempEntityId ?? source.globalTempSensor ?? DEFAULT_IRRIGATION_CONFIG.outdoorTempEntityId,
    ),
    soilMoistureEntityId: normalizeEntityId(
      source.soilMoistureEntityId ?? source.soilMoistureSensor ?? DEFAULT_IRRIGATION_CONFIG.soilMoistureEntityId,
    ),
    waterUsageEntityId: normalizeEntityId(
      source.waterUsageEntityId ?? source.waterConsumptionSensor ?? DEFAULT_IRRIGATION_CONFIG.waterUsageEntityId,
    ),
    waterAverageEntityId: normalizeEntityId(source.waterAverageEntityId ?? DEFAULT_IRRIGATION_CONFIG.waterAverageEntityId),
    zones,
  };
}

export function readStoredIrrigationConfig(): IrrigationConfig {
  if (typeof window === 'undefined') {
    return cloneDefaultIrrigationConfig();
  }
  const raw = window.localStorage.getItem(IRRIGATION_CONFIGURATION_CACHE_KEY);
  if (!raw) {
    return cloneDefaultIrrigationConfig();
  }
  try {
    return normalizeIrrigationConfig(JSON.parse(raw));
  } catch {
    return cloneDefaultIrrigationConfig();
  }
}
