import React from 'react';
import { motion } from 'framer-motion';
import GlassToggle from '../components/ui/GlassToggle';
import GlassSlider from '../components/ui/GlassSlider';
import GlassModal from '../components/ui/GlassModal';
import AppWorkspaceShell from '../components/apps/AppWorkspaceShell';
import {
  IrrigationHero,
  IrrigationConsumptionSnapshotCard,
  IrrigationMobileOverview,
  IrrigationMoistureCard,
  IrrigationScheduleSnapshotCard,
  IrrigationZoneCard,
  IrrigationZonesEmptyState,
  IrrigationZonesSnapshotCard,
} from '../components/apps/irrigation/IrrigationDashboardCards';
import IrrigationConfigurationPage from '../components/apps/irrigation/IrrigationConfigurationPage';
import IrrigationCalendarPage from '../components/apps/irrigation/IrrigationCalendarPage';
import IrrigationConsumptionPage from '../components/apps/irrigation/IrrigationConsumptionPage';
import IrrigationZonesManagementPage from '../components/apps/irrigation/IrrigationZonesManagementPage';
import {
  resolveSoilMoistureLevel,
  SOIL_MOISTURE_COPY,
  SOIL_MOISTURE_COPY_PARAMS,
} from '../components/apps/irrigation/irrigationSoilMoisture';
import {
  buildIrrigationConsumptionSeries,
  irrigationConsumptionPeriodDays,
  irrigationConsumptionPeriodStart,
  waterUnitMultiplier,
} from '../components/apps/irrigation/irrigationConsumptionModel';
import {
  IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
  IRRIGATION_MINIMUM_MAX_DURATION_MIN,
  formatIrrigationEntityStateLabel,
  validateIrrigationConfiguration,
} from '../components/apps/irrigation/irrigationConfigurationModel';
import {
  createHaAppConfigurationsRepository,
  IRRIGATION_CONFIGURATION_CACHE_KEY,
} from '../services/haAppConfigurationsRepository';
import { loadHassAuthTokensFromStorage, normalizeHassUrl } from '../services/haLive';
import { useI18n } from '../i18n/I18nProvider';
import {
  CalendarDays,
  Clock3,
  CloudRain,
  Droplets,
  Flower2,
  Gauge,
  Leaf,
  LeafyGreen,
  LayoutDashboard,
  Plus,
  Sprout,
  Settings2,
  TreePine,
  Trees,
  Waves,
  X,
} from 'lucide-react';

// Every entry gets its label from the `irrigation.nav.*` translation keys when
// the workspace is rendered, so none is stored here.
const IRRIGATION_WORKSPACE_NAVIGATION = [
  { id: 'overview', icon: LayoutDashboard },
  { id: 'zones', icon: Sprout },
  { id: 'calendar', icon: CalendarDays },
  { id: 'usage', icon: Gauge },
  { id: 'configuration', icon: Settings2, placement: 'footer', mobileHidden: true },
];

const IRRIGATION_SECTION_ROUTES = {
  overview: '/appgallery/irrigation',
  zones: '/appgallery/irrigation/zones',
  zonesManagement: '/appgallery/irrigation/zones/manage',
  calendar: '/appgallery/irrigation/calendar',
  usage: '/appgallery/irrigation/consumption',
  configuration: '/appgallery/irrigation/settings',
};

// The label is rendered as visible text and as the tooltip, so it carries a
// key rather than a word.
const IRRIGATION_ZONE_ICON_OPTIONS = [
  { key: 'sprout', labelKey: 'irrigation.icon.sprout', icon: Sprout },
  { key: 'leaf', labelKey: 'irrigation.icon.leaf', icon: Leaf },
  { key: 'leafy-green', labelKey: 'irrigation.icon.leafyGreen', icon: LeafyGreen },
  { key: 'flower-2', labelKey: 'irrigation.icon.flower', icon: Flower2 },
  { key: 'tree-pine', labelKey: 'irrigation.icon.pine', icon: TreePine },
  { key: 'trees', labelKey: 'irrigation.icon.trees', icon: Trees },
];

const IRRIGATION_ZONE_ICON_COMPONENTS = {
  ...Object.fromEntries(IRRIGATION_ZONE_ICON_OPTIONS.map((option) => [option.key, option.icon])),
  droplets: Droplets,
  rain: CloudRain,
  waves: Waves,
};

const IRRIGATION_ZONE_STATUS_VALUES = new Set(['active', 'idle', 'scheduled', 'alert']);
const DEFAULT_NEW_ZONE_ICON_KEY = 'sprout';

// A zone exists only once someone has created it and pointed it at a valve or
// a switch. The app ships none: the installation decides how many there are.
const DEFAULT_IRRIGATION_ZONES = [];

// No water-usage history is wired to the snapshot sparkline yet; the card
// renders its empty state until real Home Assistant history is passed in.
const NO_WATER_USAGE_BARS = [];
const IRRIGATION_CONSUMPTION_CACHE_TTL_MS = 5 * 60 * 1000;
const IRRIGATION_WEEKDAY_TOKENS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const IRRIGATION_JS_DAY_TO_TOKEN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// Only the manual-run length has a starting value, because it is a control the
// user nudges rather than a claim about the garden. Days and start times stay
// empty until someone picks them.
const DEFAULT_ZONE_BASE_DURATION = 10;

// Every entity id starts empty. The previous defaults named entities that only
// existed in the upstream demo home, which made the interface talk about a rain
// sensor and a water meter nobody had connected.
const DEFAULT_IRRIGATION_CONFIG = {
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

async function readHaErrorResponse(response) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (payload && typeof payload === 'object') {
    if (typeof payload.message === 'string' && payload.message.trim()) {
      return payload.message.trim();
    }
    if (typeof payload.error === 'string' && payload.error.trim()) {
      return payload.error.trim();
    }
  }

  return `HTTP ${response.status}`;
}

function toErrorMessage(error, fallback) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return fallback;
}

async function resolveHaApiContext(haUrl, haToken) {
  const directUrl = normalizeHassUrl(haUrl ?? '');
  const directToken = typeof haToken === 'string' ? haToken.trim() : '';
  const storedTokens = directToken ? undefined : await loadHassAuthTokensFromStorage();
  const oauthUrl = normalizeHassUrl(storedTokens?.hassUrl ?? '');
  const oauthToken =
    typeof storedTokens?.access_token === 'string' ? storedTokens.access_token.trim() : '';
  const baseUrl = directUrl || oauthUrl;
  const token = directToken || oauthToken;

  // This helper is module scoped and cannot translate, so it reports a
  // stable code and the caller turns it into a message.
  if (!baseUrl) {
    const error = new Error('Home Assistant URL missing');
    error.code = 'ha_url_missing';
    throw error;
  }
  if (!token) {
    const error = new Error('Home Assistant token missing');
    error.code = 'ha_token_missing';
    throw error;
  }
  return { baseUrl, token };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeEntityId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeZoneName(value, fallback) {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed || fallback;
}

function sanitizeZoneId(value, fallback) {
  const source = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const sanitized = source
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return sanitized || fallback;
}

function buildUniqueZoneId(existingZones, candidateId) {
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

// A zone with nothing stored for a field reports nothing for it: no progress,
// no running status, no schedule and no sentence about a past run. Those fill
// in from Home Assistant, or from what the user configures.
function normalizeIrrigationZone(rawZone, index) {
  const source = rawZone && typeof rawZone === 'object' ? rawZone : {};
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

function cloneDefaultIrrigationConfig() {
  return {
    ...DEFAULT_IRRIGATION_CONFIG,
    zones: [...DEFAULT_IRRIGATION_ZONES],
  };
}

function normalizeIrrigationConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const legacyZoneSource = Array.isArray(source.zoneEntityIds) ? source.zoneEntityIds : [];
  const zonesSource = Array.isArray(source.zones) ? source.zones : [];
  // A configuration saved before zones became objects carries a flat list of
  // entity ids. Each one becomes a zone that holds the entity and nothing else.
  const migratedLegacyZones = legacyZoneSource
    .map((entityId, index) => ({ id: `zona-${index + 1}`, entityId: normalizeEntityId(entityId) }))
    .filter((zone) => zone.entityId);
  const normalizedZonesSource = zonesSource.length ? zonesSource : migratedLegacyZones;
  const normalizedZones = normalizedZonesSource.map((zone, index) => normalizeIrrigationZone(zone, index));

  const usedIds = new Set();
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

function readStoredIrrigationConfig() {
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

function toNumberOrUndefined(value) {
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

function isEntityOnState(state) {
  const normalized = `${state ?? ''}`.trim().toLowerCase();
  return ['on', 'open', 'running', 'active', 'true', 'wet', 'detected'].includes(normalized);
}

function isEntityUnavailableState(state) {
  const normalized = `${state ?? ''}`.trim().toLowerCase();
  return normalized === 'unavailable' || normalized === 'unknown' || normalized === '';
}

function formatEntityName(entityId) {
  const source = (entityId.split('.').pop() ?? entityId).replace(/_/g, ' ').trim();
  if (!source) {
    // An id with nothing after the domain has no name to show; the raw id is
    // the most honest label and needs no translation.
    return entityId.trim() || '—';
  }
  return source.charAt(0).toUpperCase() + source.slice(1);
}

function resolveEntityDisplayName(entityId, entity, fallback) {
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

function resolveNumericEntityValue(states, entityId, fallback) {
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

function resolveBooleanEntityValue(states, entityId, fallback = false) {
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

function isValidTimeToken(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

function normalizeWeekdays(days, fallback = []) {
  const source = Array.isArray(days) ? days : [];
  const normalized = source
    .map((day) => `${day ?? ''}`.trim().toLowerCase())
    .filter((day) => IRRIGATION_WEEKDAY_TOKENS.includes(day));
  const unique = Array.from(new Set(normalized));
  if (unique.length > 0) {
    return unique;
  }
  return [...fallback];
}

function normalizeStartTimes(startTimes, fallback = []) {
  const source = Array.isArray(startTimes) ? startTimes : [];
  const normalized = source
    .map((time) => `${time ?? ''}`.trim())
    .filter((time) => isValidTimeToken(time));
  const unique = Array.from(new Set(normalized));
  if (unique.length > 0) {
    return unique;
  }
  return [...fallback];
}

function formatForecastDayLabel(datetime, locale, nowDate = new Date()) {
  const today = () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day');
  if (typeof datetime !== 'string' || !datetime.trim()) {
    return today();
  }
  const candidateDate = new Date(datetime);
  if (Number.isNaN(candidateDate.getTime())) {
    return today();
  }

  const startOfToday = new Date(nowDate);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfCandidate = new Date(candidateDate);
  startOfCandidate.setHours(0, 0, 0, 0);
  const daysDistance = Math.round((startOfCandidate.getTime() - startOfToday.getTime()) / 86400000);

  if (daysDistance <= 0) {
    return today();
  }
  if (daysDistance === 1) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(1, 'day');
  }
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(candidateDate);
}

function resolveRainForecastInfo(weatherEntity, locale) {
  if (!weatherEntity || typeof weatherEntity !== 'object') {
    return null;
  }

  const forecastEntries = Array.isArray(weatherEntity.forecast)
    ? weatherEntity.forecast
    : Array.isArray(weatherEntity?.rawAttributes?.forecast)
      ? weatherEntity.rawAttributes.forecast
      : [];
  const entryWithProbability = forecastEntries.find((entry) => {
    const probability = toNumberOrUndefined(entry?.precipitationProbability ?? entry?.precipitation_probability);
    return probability !== undefined;
  });
  const fallbackEntry = forecastEntries.find((entry) => {
    const precipitation = toNumberOrUndefined(entry?.precipitation);
    return precipitation !== undefined;
  });

  const resolvedValue =
    toNumberOrUndefined(entryWithProbability?.precipitationProbability ?? entryWithProbability?.precipitation_probability) ??
    toNumberOrUndefined(weatherEntity?.rawAttributes?.precipitation_probability) ??
    toNumberOrUndefined(fallbackEntry?.precipitation);

  if (resolvedValue === undefined) {
    return null;
  }

  const dayLabel = formatForecastDayLabel(
    entryWithProbability?.datetime ?? fallbackEntry?.datetime,
    locale,
  );
  return {
    probability: clamp(Math.round(resolvedValue), 0, 100),
    dayLabel,
  };
}

function findNextIrrigationSlot(days, startTimes, nowDate = new Date()) {
  const normalizedDays = normalizeWeekdays(days, []);
  const normalizedTimes = normalizeStartTimes(startTimes, []);

  if (normalizedDays.length === 0 || normalizedTimes.length === 0) {
    return null;
  }

  const sortedTimes = [...normalizedTimes].sort((first, second) => first.localeCompare(second));

  for (let offset = 0; offset <= 13; offset += 1) {
    const baseDate = new Date(nowDate);
    baseDate.setHours(0, 0, 0, 0);
    baseDate.setDate(baseDate.getDate() + offset);
    const dayToken = IRRIGATION_JS_DAY_TO_TOKEN[baseDate.getDay()];

    if (!normalizedDays.includes(dayToken)) {
      continue;
    }

    for (const timeToken of sortedTimes) {
      if (!isValidTimeToken(timeToken)) {
        continue;
      }
      const [hoursText, minutesText] = timeToken.split(':');
      const hours = Number.parseInt(hoursText, 10);
      const minutes = Number.parseInt(minutesText, 10);
      const candidateDate = new Date(baseDate);
      candidateDate.setHours(hours, minutes, 0, 0);
      if (candidateDate > nowDate) {
        return {
          date: candidateDate,
          dayToken,
          timeToken,
        };
      }
    }
  }

  return null;
}

function formatNextIrrigationLabel(days, startTimes, nowDate = new Date(), locale = 'en', t) {
  const nextSlot = findNextIrrigationSlot(days, startTimes, nowDate);
  if (!nextSlot) {
    return t ? t('irrigation.notScheduled') : 'not scheduled';
  }

  const startOfToday = new Date(nowDate);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfSlotDay = new Date(nextSlot.date);
  startOfSlotDay.setHours(0, 0, 0, 0);
  const daysDistance = Math.round((startOfSlotDay.getTime() - startOfToday.getTime()) / 86400000);

  if (daysDistance === 0) {
    return `${new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day')} ${nextSlot.timeToken}`;
  }
  if (daysDistance === 1) {
    return `${new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(1, 'day')} ${nextSlot.timeToken}`;
  }
  return `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(nextSlot.date)} ${nextSlot.timeToken}`;
}

function buildZoneConfigFromZone(zone, index) {
  return {
    id: zone?.id ?? `zone_${index + 1}`,
    name: normalizeZoneName(zone?.name, `Zona ${index + 1}`),
    entityId: normalizeEntityId(zone?.entityId),
    enabled: typeof zone?.enabled === 'boolean' ? zone.enabled : true,
    days: normalizeWeekdays(zone?.days),
    startTimes: normalizeStartTimes(zone?.startTimes),
    baseDuration: clamp(
      Math.round(toNumberOrUndefined(zone?.baseDuration) ?? toNumberOrUndefined(zone?.manualDurationMin) ?? DEFAULT_ZONE_BASE_DURATION),
      1,
      IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
    ),
  };
}

function buildIrrigationState(irrigationConfig) {
  const zones = Array.isArray(irrigationConfig?.zones) ? irrigationConfig.zones : [];
  return {
    rainSensorEnabled: irrigationConfig?.rainSensorEnabled !== false,
    globalRainSensor: normalizeEntityId(irrigationConfig?.rainSensorEntityId),
    globalWeatherEntity: normalizeEntityId(irrigationConfig?.weatherEntityId),
    globalHumiditySensor: normalizeEntityId(irrigationConfig?.humidityEntityId),
    globalTempSensor: normalizeEntityId(irrigationConfig?.outdoorTempEntityId),
    soilMoistureSensor: normalizeEntityId(irrigationConfig?.soilMoistureEntityId),
    waterConsumptionSensor: normalizeEntityId(irrigationConfig?.waterUsageEntityId),
    zones: zones.map((zone) => ({
      id: zone.id,
      zoneEntity: normalizeEntityId(zone.entityId),
    })),
    zoneEntityById: Object.fromEntries(
      zones.map((zone) => [zone.id, normalizeEntityId(zone.entityId)]),
    ),
  };
}

function buildIrrigationConditionTemplate(irrigationState) {
  const conditions = [];

  if (irrigationState.rainSensorEnabled && irrigationState.globalRainSensor) {
    conditions.push(`is_state('${irrigationState.globalRainSensor}', 'off')`);
  }
  if (irrigationState.soilMoistureSensor) {
    conditions.push(`states('${irrigationState.soilMoistureSensor}') | float(0) < 60`);
  }
  if (irrigationState.globalHumiditySensor) {
    conditions.push(`states('${irrigationState.globalHumiditySensor}') | float(0) < 85`);
  }
  if (irrigationState.globalTempSensor) {
    conditions.push(`states('${irrigationState.globalTempSensor}') | float(0) > 3`);
  }

  if (conditions.length === 0) {
    return '{{ true }}';
  }
  return `{{ ${conditions.join(' and ')} }}`;
}

function resolveZoneTurnService(entityId, shouldTurnOn) {
  const domain = normalizeEntityId(entityId).split('.')[0];
  if (domain === 'switch' || domain === 'input_boolean') {
    return `${domain}.${shouldTurnOn ? 'turn_on' : 'turn_off'}`;
  }
  if (domain === 'valve') {
    return `valve.${shouldTurnOn ? 'open_valve' : 'close_valve'}`;
  }
  return `homeassistant.${shouldTurnOn ? 'turn_on' : 'turn_off'}`;
}

/**
 * `labels` carries the names the automation is written with, in the owner's
 * language. They land in Home Assistant's own automation list, which is where
 * the Italian and the old product name used to show. The id stays the same, so
 * an existing automation is renamed on the next save rather than duplicated.
 */
const generateZoneAutomation = (zoneConfig, irrigationState, labels) => {
  const zoneEntityId = normalizeEntityId(zoneConfig.entityId) || irrigationState.zoneEntityById[zoneConfig.id] || '';
  const startService = resolveZoneTurnService(zoneEntityId, true);
  const stopService = resolveZoneTurnService(zoneEntityId, false);

  return {
    id: `irrigation_${zoneConfig.id}`,
    alias: labels.alias,
    description: labels.description,
    mode: 'single',
    trigger: zoneConfig.startTimes.map((time) => ({ platform: 'time', at: time })),
    condition: [
      { condition: 'time', weekday: zoneConfig.days },
      {
        alias: labels.conditionAlias,
        condition: 'template',
        value_template: buildIrrigationConditionTemplate(irrigationState),
      },
    ],
    action: [
      { service: startService, target: { entity_id: zoneEntityId } },
      { delay: { minutes: zoneConfig.baseDuration } },
      { service: stopService, target: { entity_id: zoneEntityId } },
    ],
  };
};

const containerVariants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.1,
      delayChildren: 0.08,
    },
  },
};

const cardVariants = {
  hidden: { opacity: 0, y: 18, scale: 0.985 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] },
  },
};

function resolveOptionalNumericEntityValue(states, entityId) {
  return resolveNumericEntityValue(states, entityId, null);
}

/** Rounds a percentage into 0-100, keeping null when nothing was measured. */
function clampOptionalPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return clamp(Math.round(value), 0, 100);
}

function getEntityAttributes(entity) {
  return entity?.rawAttributes ?? entity?.attributes ?? {};
}

function resolveIrrigationSectionFromTarget(pathLike) {
  const fallback = 'overview';
  try {
    const parsed = new URL(pathLike || '/appgallery/irrigation', 'http://dashboard.local');
    const candidates = [parsed.pathname, parsed.hash.replace(/^#/, '')];
    for (const candidate of candidates) {
      const segments = `${candidate ?? ''}`
        .split('/')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);
      const irrigationIndex = segments.findIndex((entry) => entry === 'irrigation');
      if (irrigationIndex === -1) continue;
      const token = segments[irrigationIndex + 1] ?? '';
      if (!token || token === 'overview') return 'overview';
      if (token === 'zones' || token === 'zone') {
        const nestedToken = segments[irrigationIndex + 2] ?? '';
        return nestedToken === 'manage' || nestedToken === 'edit' ? 'zonesManagement' : 'zones';
      }
      if (token === 'calendar' || token === 'schedule') return 'calendar';
      if (token === 'consumption' || token === 'usage' || token === 'consumi') return 'usage';
      if (token === 'settings' || token === 'configuration' || token === 'config') return 'configuration';
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function resolveIrrigationSectionFromLocation() {
  if (typeof window === 'undefined') return 'overview';
  return resolveIrrigationSectionFromTarget(window.location.href);
}

function navigateTo(path) {
  if (typeof window === 'undefined') {
    return;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const currentRoute = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (normalized === currentRoute) {
    return;
  }

  window.history.pushState({}, '', normalized);
  window.dispatchEvent(new PopStateEvent('popstate'));
  console.log(`Navigating to ${normalized}`);
}

function ZoneConfigModal({
  isOpen,
  zoneConfig,
  onClose,
  onSave,
  onToggleDay,
  onStartTimeChange,
  onAddStartTime,
  onRemoveStartTime,
  onBaseDurationChange,
}) {
  const { t } = useI18n();
  if (!zoneConfig) return null;

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={t('irrigation.program.eyebrow')}
      title={zoneConfig.name}
      description={t('irrigation.program.description')}
      size="lg"
      zIndex={170}
      closeLabel={t('irrigation.program.close')}
      backdropClassName="bg-[color:var(--ui-scrim)]"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-tertiary)] px-4 text-sm font-semibold"
          >
            {t('irrigation.program.cancel')}
          </button>
          <button
            type="button"
            onClick={onSave}
            className="min-h-11 rounded-xl bg-[color:var(--ui-accent)] px-5 text-sm font-semibold text-[color:var(--ui-accent-contrast)] transition-colors hover:bg-[color:var(--ui-accent-strong)]"
          >
            {t('irrigation.program.save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)]">{t('irrigation.program.activeDays')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {IRRIGATION_WEEKDAY_TOKENS.map((day) => {
                    const active = zoneConfig.days.includes(day);
                    return (
                      <button
                        key={`day-${zoneConfig.id}-${day}`}
                        type="button"
                        onClick={() => onToggleDay(day)}
                        aria-pressed={active}
                        className={`inline-flex h-11 min-w-11 items-center justify-center rounded-xl border px-2 text-sm font-semibold transition-colors ${
                          active
                            ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-tone-cool-bg)] text-[color:var(--ui-accent-text)]'
                            : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-secondary)] hover:text-[color:var(--ui-text-primary)]'
                        }`}
                      >
                        {t(`irrigation.weekday.${day}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)]">{t('irrigation.program.startTimes')}</p>
                  <button
                    type="button"
                    onClick={onAddStartTime}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-tertiary)] px-3 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('irrigation.program.add')}</span>
                  </button>
                </div>

                <div className="mt-2 space-y-2">
                  {zoneConfig.startTimes.map((time, index) => (
                    <div key={`time-${zoneConfig.id}-${index}`} className="flex items-center gap-2">
                      <input
                        type="time"
                        value={time}
                        onChange={(event) => onStartTimeChange(index, event.target.value)}
                        className="min-h-11 w-full rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 text-sm text-[color:var(--ui-text-primary)] outline-none focus-visible:border-[color:var(--ui-accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => onRemoveStartTime(index)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-tertiary)]"
                        aria-label={t('irrigation.program.removeTime', { count: index + 1 })}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)]">{t('irrigation.program.duration')}</span>
                <GlassSlider
                  min={1}
                  max={IRRIGATION_ABSOLUTE_MAX_DURATION_MIN}
                  value={zoneConfig.baseDuration}
                  onChange={(event) => onBaseDurationChange(event.target.value)}
                  className="mt-2"
                  tone="cyan"
                  aria-label={t('irrigation.program.durationA11y')}
                />
                <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 py-1 text-sm font-semibold text-[color:var(--ui-text-primary)]">
                  <Clock3 className="h-4 w-4" />
                  <span>{zoneConfig.baseDuration} min</span>
                </div>
              </label>
      </div>
    </GlassModal>
  );
}

function IrrigationRouteHeader({ eyebrow, title, description, action }) {
  return (
    <header className="xl:col-span-12">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[color:var(--ui-text-tertiary)]">{eyebrow}</p>
          <h1 className="dashboard-page-title mt-1">{title}</h1>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-[color:var(--ui-text-secondary)] sm:text-sm">{description}</p>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </header>
  );
}

function IrrigationDashboardView({
  canConfigureApps = false,
  currentUserId = null,
  haConnected = false,
  haStates = {},
  haEntityIds = [],
  haUrl = '',
  haToken = '',
  onCallService,
  onCallApi,
  onNotify,
  navigationRoute = '',
  onNavigate = navigateTo,
}) {
  const { locale, t } = useI18n();
  const [activeWorkspaceSection, setActiveWorkspaceSection] = React.useState(() => {
    const initialSection = navigationRoute
      ? resolveIrrigationSectionFromTarget(navigationRoute)
      : resolveIrrigationSectionFromLocation();
    return ['configuration', 'zonesManagement'].includes(initialSection) && !canConfigureApps ? 'overview' : initialSection;
  });
  const [irrigationConfig, setIrrigationConfig] = React.useState(() => readStoredIrrigationConfig());
  const [irrigationConfigurationDraft, setIrrigationConfigurationDraft] = React.useState(
    () => readStoredIrrigationConfig(),
  );
  const [zoneEnabled, setZoneEnabled] = React.useState(() =>
    Object.fromEntries(irrigationConfig.zones.map((zone) => [zone.id, Boolean(zone.enabled)])),
  );
  const [isConfigOpen, setIsConfigOpen] = React.useState(false);
  const [editingZone, setEditingZone] = React.useState(null);
  const [zonesConfig, setZonesConfig] = React.useState(() =>
    irrigationConfig.zones.map((zone, index) => buildZoneConfigFromZone(zone, index)),
  );
  const [manualZoneSessions, setManualZoneSessions] = React.useState({});
  const [manualNowTs, setManualNowTs] = React.useState(() => Date.now());
  const [isRainSensorSyncing, setIsRainSensorSyncing] = React.useState(false);
  const [zoneCommandPending, setZoneCommandPending] = React.useState({});
  const [configurationStatus, setConfigurationStatus] = React.useState(haConnected ? 'loading' : 'offline');
  const [configurationRevision, setConfigurationRevision] = React.useState(null);
  const [persistedConfigurationSignature, setPersistedConfigurationSignature] = React.useState('');
  const [consumptionPeriod, setConsumptionPeriod] = React.useState('7d');
  const [consumptionHistory, setConsumptionHistory] = React.useState({
    status: 'empty',
    points: [],
    isRefreshing: false,
    isStale: false,
    updatedAt: null,
  });
  const consumptionHistoryCacheRef = React.useRef(new Map());
  const manualZoneTimeoutsRef = React.useRef({});
  const haStatesRef = React.useRef(haStates);
  const irrigationProgressRootRef = React.useRef(null);
  const configuredConsumptionEntityId = normalizeEntityId(irrigationConfig.waterUsageEntityId);
  const configuredConsumptionEntity = configuredConsumptionEntityId ? haStates[configuredConsumptionEntityId] : null;
  const configuredConsumptionUnit = getEntityAttributes(configuredConsumptionEntity).unit_of_measurement ?? '';
  const resolveConfiguredZoneName = React.useCallback(
    (zone, index) => zone?.name?.trim() || t('irrigation.summary.zoneNumber', { count: index + 1 }),
    [t],
  );

  React.useEffect(() => {
    if (!navigationRoute) return;
    const nextSection = resolveIrrigationSectionFromTarget(navigationRoute);
    setActiveWorkspaceSection(['configuration', 'zonesManagement'].includes(nextSection) && !canConfigureApps ? 'overview' : nextSection);
  }, [canConfigureApps, navigationRoute]);

  React.useEffect(() => {
    if (navigationRoute) return undefined;
    const syncSection = () => {
      const nextSection = resolveIrrigationSectionFromLocation();
      setActiveWorkspaceSection(['configuration', 'zonesManagement'].includes(nextSection) && !canConfigureApps ? 'overview' : nextSection);
    };
    window.addEventListener('popstate', syncSection);
    window.addEventListener('hashchange', syncSection);
    return () => {
      window.removeEventListener('popstate', syncSection);
      window.removeEventListener('hashchange', syncSection);
    };
  }, [canConfigureApps, navigationRoute]);

  React.useEffect(() => {
    if (activeWorkspaceSection === 'configuration' || activeWorkspaceSection === 'zonesManagement') return undefined;
    const root = irrigationProgressRootRef.current;
    const scrollContainer = root?.closest('main');
    if (!root || !scrollContainer) return undefined;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let animationFrame = 0;
    const updateProgress = () => {
      animationFrame = 0;
      const progress = reduceMotion ? 1 : Math.max(0, Math.min(1, scrollContainer.scrollTop / 220));
      root.style.setProperty('--irrigation-scroll-progress', progress.toFixed(4));
    };
    const handleScroll = () => {
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollContainer.removeEventListener('scroll', handleScroll);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [activeWorkspaceSection]);

  React.useEffect(() => {
    haStatesRef.current = haStates;
  }, [haStates]);

  React.useEffect(() => {
    if (activeWorkspaceSection !== 'usage') return undefined;

    const entityId = configuredConsumptionEntityId;
    const cacheKey = `${entityId}|${configuredConsumptionUnit}|${consumptionPeriod}`;
    const cached = consumptionHistoryCacheRef.current.get(cacheKey) ?? null;

    if (!haConnected) {
      setConsumptionHistory(cached
        ? { status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt }
        : { status: 'offline', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      return undefined;
    }

    if (!entityId || !configuredConsumptionEntity) {
      setConsumptionHistory({ status: 'empty', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      return undefined;
    }

    if (typeof onCallApi !== 'function') {
      setConsumptionHistory(cached
        ? { status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt }
        : { status: 'error', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      return undefined;
    }

    const cacheIsFresh = cached && Date.now() - cached.updatedAt < IRRIGATION_CONSUMPTION_CACHE_TTL_MS;
    if (cacheIsFresh) {
      setConsumptionHistory({
        status: 'available',
        points: cached.points,
        isRefreshing: false,
        isStale: false,
        updatedAt: cached.updatedAt,
      });
      return undefined;
    }

    let cancelled = false;
    const endTime = new Date();
    const startTime = irrigationConsumptionPeriodStart(consumptionPeriod, endTime);
    const multiplier = waterUnitMultiplier(configuredConsumptionUnit);
    setConsumptionHistory(cached
      ? { status: 'available', points: cached.points, isRefreshing: true, isStale: false, updatedAt: cached.updatedAt }
      : { status: 'loading', points: [], isRefreshing: false, isStale: false, updatedAt: null });

    const loadConsumptionHistory = async () => {
      let payload = null;
      try {
        payload = await onCallApi({
          type: 'history/history_during_period',
          start_time: startTime.toISOString(),
          end_time: endTime.toISOString(),
          entity_ids: [entityId],
          include_start_time_state: true,
          significant_changes_only: false,
          minimal_response: true,
          no_attributes: true,
        }, { reportError: false });
      } catch {
        payload = null;
      }

      if (payload === null) {
        const normalizedUrl = normalizeHassUrl(haUrl);
        const token = haToken.trim();
        if (normalizedUrl && token) {
          try {
            const endpoint = new URL(`${normalizedUrl}/api/history/period/${encodeURIComponent(startTime.toISOString())}`);
            endpoint.searchParams.set('filter_entity_id', entityId);
            endpoint.searchParams.set('end_time', endTime.toISOString());
            endpoint.searchParams.set('minimal_response', '1');
            endpoint.searchParams.set('no_attributes', '1');
            endpoint.searchParams.set('significant_changes_only', '0');
            const response = await fetch(endpoint.toString(), {
              headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
            });
            if (response.ok) payload = await response.json();
          } catch {
            payload = null;
          }
        }
      }

      if (cancelled) return;
      if (payload === null) {
        setConsumptionHistory(cached
          ? { status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt }
          : { status: 'error', points: [], isRefreshing: false, isStale: false, updatedAt: null });
        return;
      }
      const points = buildIrrigationConsumptionSeries(payload, entityId, consumptionPeriod, multiplier);
      if (points.length) {
        const updatedAt = Date.now();
        consumptionHistoryCacheRef.current.set(cacheKey, { points, updatedAt });
        setConsumptionHistory({ status: 'available', points, isRefreshing: false, isStale: false, updatedAt });
      } else if (cached) {
        setConsumptionHistory({ status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt });
      } else {
        setConsumptionHistory({ status: 'insufficient', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      }
    };

    void loadConsumptionHistory();
    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceSection, configuredConsumptionEntityId, Boolean(configuredConsumptionEntity), configuredConsumptionUnit, consumptionPeriod, haConnected, haToken, haUrl, onCallApi]);
  const appConfigurationsRepository = React.useMemo(
    () => typeof onCallApi === 'function'
      ? createHaAppConfigurationsRepository({
          callApi: onCallApi,
          isConnected: () => haConnected,
          canManage: () => canConfigureApps,
        })
      : null,
    [canConfigureApps, haConnected, onCallApi],
  );
  const irrigationConfigurationSignature = React.useMemo(
    () => JSON.stringify(normalizeIrrigationConfig(irrigationConfigurationDraft)),
    [irrigationConfigurationDraft],
  );
  const hasUnsavedConfigurationChanges = irrigationConfigurationSignature !== persistedConfigurationSignature;

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    window.localStorage.setItem(IRRIGATION_CONFIGURATION_CACHE_KEY, JSON.stringify(irrigationConfig));
  }, [irrigationConfig]);

  React.useEffect(() => {
    if (!haConnected || !appConfigurationsRepository) {
      setConfigurationStatus('offline');
      return undefined;
    }

    let cancelled = false;
    setConfigurationStatus('loading');
    const loadSharedConfiguration = async () => {
      const result = await appConfigurationsRepository.load();
      if (cancelled) return;
      if (result.status === 'found') {
        const storedIrrigation = result.document.apps.irrigation;
        setConfigurationRevision(result.document.revision);
        if (storedIrrigation && typeof storedIrrigation === 'object') {
          const normalized = normalizeIrrigationConfig(storedIrrigation);
          setIrrigationConfig(normalized);
          setIrrigationConfigurationDraft(normalized);
          setPersistedConfigurationSignature(JSON.stringify(normalized));
        } else {
          setPersistedConfigurationSignature('');
        }
        setConfigurationStatus('ready');
        return;
      }
      if (result.status === 'empty') {
        setConfigurationRevision(null);
        setPersistedConfigurationSignature('');
        setConfigurationStatus('ready');
        return;
      }
      setConfigurationStatus(result.status);
    };
    void loadSharedConfiguration();
    return () => {
      cancelled = true;
    };
  }, [appConfigurationsRepository, haConnected]);

  React.useEffect(() => {
    if (configurationStatus === 'saved' && hasUnsavedConfigurationChanges) {
      setConfigurationStatus('ready');
    }
  }, [configurationStatus, hasUnsavedConfigurationChanges]);

  React.useEffect(() => {
    setZoneEnabled((current) => {
      const next = {};
      irrigationConfig.zones.forEach((zone) => {
        next[zone.id] = Object.prototype.hasOwnProperty.call(current, zone.id)
          ? Boolean(current[zone.id])
          : Boolean(zone.enabled);
      });
      return next;
    });
  }, [irrigationConfig.zones]);

  React.useEffect(() => {
    setZonesConfig((current) => {
      const currentById = new Map(current.map((zoneConfig) => [zoneConfig.id, zoneConfig]));
      return irrigationConfig.zones.map((zone, index) => {
        const normalized = buildZoneConfigFromZone(zone, index);
        const previous = currentById.get(normalized.id);
        if (!previous) {
          return normalized;
        }
        return {
          ...normalized,
          enabled: typeof previous.enabled === 'boolean' ? previous.enabled : normalized.enabled,
          days: normalizeWeekdays(previous.days, normalized.days),
          startTimes: normalizeStartTimes(previous.startTimes, normalized.startTimes),
          baseDuration: clamp(
            Math.round(toNumberOrUndefined(previous.baseDuration) ?? normalized.baseDuration),
            1,
            IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
          ),
        };
      });
    });

    if (editingZone && !irrigationConfig.zones.some((zone) => zone.id === editingZone)) {
      setEditingZone(null);
      setIsConfigOpen(false);
    }
  }, [editingZone, irrigationConfig.zones]);

  React.useEffect(() => {
    const activeZoneIds = new Set(irrigationConfig.zones.map((zone) => zone.id));
    Object.keys(manualZoneTimeoutsRef.current).forEach((zoneId) => {
      if (activeZoneIds.has(zoneId)) {
        return;
      }
      clearTimeout(manualZoneTimeoutsRef.current[zoneId]);
      delete manualZoneTimeoutsRef.current[zoneId];
    });

    setManualZoneSessions((current) => {
      const next = {};
      Object.entries(current).forEach(([zoneId, session]) => {
        if (activeZoneIds.has(zoneId)) {
          next[zoneId] = session;
        }
      });
      return next;
    });
  }, [irrigationConfig.zones]);

  React.useEffect(
    () => () => {
      Object.values(manualZoneTimeoutsRef.current).forEach((timeoutId) => {
        clearTimeout(timeoutId);
      });
      manualZoneTimeoutsRef.current = {};
    },
    [],
  );

  React.useEffect(() => {
    if (Object.keys(manualZoneSessions).length === 0) {
      return;
    }
    const intervalId = window.setInterval(() => {
      setManualNowTs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [manualZoneSessions]);

  const sortedEntityIds = React.useMemo(
    () => [...haEntityIds].sort((first, second) => first.localeCompare(second)),
    [haEntityIds],
  );
  const binarySensorOptions = React.useMemo(
    () => sortedEntityIds.filter((entityId) => entityId.startsWith('binary_sensor.')),
    [sortedEntityIds],
  );
  const weatherOptions = React.useMemo(
    () => sortedEntityIds.filter((entityId) => entityId.startsWith('weather.')),
    [sortedEntityIds],
  );
  const sensorOptions = React.useMemo(
    () => sortedEntityIds.filter((entityId) => entityId.startsWith('sensor.')),
    [sortedEntityIds],
  );
  const zoneEntityOptions = React.useMemo(
    () =>
      sortedEntityIds.filter(
        (entityId) =>
          entityId.startsWith('switch.') ||
          entityId.startsWith('input_boolean.') ||
          entityId.startsWith('valve.'),
      ),
    [sortedEntityIds],
  );
  const editingZoneConfig = React.useMemo(
    () => zonesConfig.find((zoneConfig) => zoneConfig.id === editingZone) ?? null,
    [editingZone, zonesConfig],
  );
  const irrigationState = React.useMemo(
    () => buildIrrigationState(irrigationConfig),
    [irrigationConfig],
  );

  const rainSensorEntityId = normalizeEntityId(irrigationConfig.rainSensorEntityId);
  const rainSensorEnabled = irrigationConfig.rainSensorEnabled !== false;
  // Only the weather entity someone selected. Falling back to the first one in
  // the list attributed a rain forecast to a source nobody chose, and this
  // instance exposes five of them across two homes.
  const weatherEntityId = normalizeEntityId(irrigationConfig.weatherEntityId);
  const weatherEntity = weatherEntityId ? haStates[weatherEntityId] : null;
  const rainForecastInfo = resolveRainForecastInfo(weatherEntity, locale);
  const rainForecastProbability = rainForecastInfo?.probability;
  const rainForecastDayLabel = rainForecastInfo?.dayLabel ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day');
  const rainSensorEntity = rainSensorEntityId ? haStates[rainSensorEntityId] : null;
  const rainSensorUnavailable = Boolean(
    rainSensorEntityId && (!rainSensorEntity || isEntityUnavailableState(rainSensorEntity.state)),
  );
  // With no sensor selected there is no reading, so rain is neither detected nor
  // ruled out. Reporting it as detected was a claim about weather nobody measured.
  const rainSensorActive = Boolean(rainSensorEntityId)
    && !rainSensorUnavailable
    && resolveBooleanEntityValue(haStates, rainSensorEntityId, false);
  const rainStatusLabel = !rainSensorEnabled
    ? t('irrigation.summary.bypassStatus')
    : !rainSensorEntityId
      ? t('irrigation.summary.sensorMissing')
      : rainSensorUnavailable
        ? t('irrigation.summary.sensorUnavailable')
        : rainSensorActive
          ? t('irrigation.summary.rainDetected')
          : t('irrigation.summary.sensorReady');
  let rainSummaryTitle = '';
  let rainSummaryDescription = '';

  if (!rainSensorEnabled) {
    rainSummaryTitle = t('irrigation.summary.bypass');
    rainSummaryDescription =
      rainForecastProbability !== undefined
        ? t('irrigation.summary.forecast', { probability: rainForecastProbability, day: rainForecastDayLabel })
        : t('irrigation.rain.disabled');
  } else if (rainSensorUnavailable) {
    rainSummaryTitle = t('irrigation.summary.unavailable');
    rainSummaryDescription = `${t('irrigation.summary.sensorUnavailable')}: ${rainSensorEntityId}`;
  } else if (!rainSensorEntityId) {
    rainSummaryTitle = t('irrigation.summary.sensorMissing');
    rainSummaryDescription = t('irrigation.summary.configureRain');
  } else if (rainSensorActive) {
    rainSummaryTitle = t('irrigation.summary.pausedRain');
    rainSummaryDescription =
      rainForecastProbability !== undefined
        ? t('irrigation.summary.forecast', { probability: rainForecastProbability, day: rainForecastDayLabel })
        : t('irrigation.calendar.rainDescription');
  } else if (rainForecastProbability !== undefined) {
    rainSummaryTitle = t('irrigation.summary.forecast', { probability: rainForecastProbability, day: rainForecastDayLabel });
    if (rainForecastProbability >= 70) {
      rainSummaryDescription = t('irrigation.summary.highRisk');
    } else if (rainForecastProbability >= 35) {
      rainSummaryDescription = t('irrigation.summary.mediumRisk');
    } else {
      rainSummaryDescription = t('irrigation.summary.lowRisk');
    }
  } else if (weatherEntityId) {
    rainSummaryTitle = t('irrigation.summary.forecastUnavailable');
    rainSummaryDescription =
      t('irrigation.consumption.historyUnavailable');
  } else {
    rainSummaryTitle = t('irrigation.summary.noWeather');
    rainSummaryDescription =
      t('irrigation.configure');
  }

  // Null until the configured sensor reports. The previous fallbacks printed
  // 88% humidity, 18°C and 45% soil moisture on a home with none of the three.
  const humidityValue = clampOptionalPercent(
    resolveOptionalNumericEntityValue(haStates, irrigationConfig.humidityEntityId),
  );
  const outdoorTempValue = resolveOptionalNumericEntityValue(haStates, irrigationConfig.outdoorTempEntityId);
  const moisturePct = clampOptionalPercent(
    resolveOptionalNumericEntityValue(haStates, irrigationConfig.soilMoistureEntityId),
  );
  const moistureText = t(
    SOIL_MOISTURE_COPY[resolveSoilMoistureLevel(moisturePct)].descriptionKey,
    SOIL_MOISTURE_COPY_PARAMS,
  );
  // No configured meter means the reading is unknown. Inventing one produced a
  // confident saving percentage measured against nothing.
  const rawWaterUsage = resolveNumericEntityValue(haStates, irrigationConfig.waterUsageEntityId, null);
  const rawWaterAverage = resolveNumericEntityValue(
    haStates,
    irrigationConfig.waterAverageEntityId,
    null,
  );
  const waterUsageLiters =
    typeof rawWaterUsage === 'number' && Number.isFinite(rawWaterUsage)
      ? Math.max(0, Math.round(rawWaterUsage))
      : null;
  const waterAverageLiters =
    typeof rawWaterAverage === 'number' && Number.isFinite(rawWaterAverage)
      ? Math.max(1, Math.round(rawWaterAverage))
      : null;
  const savingsPct =
    waterUsageLiters === null || waterAverageLiters === null
      ? null
      : Math.round(((waterAverageLiters - waterUsageLiters) / waterAverageLiters) * 100);
  const isPositiveSavings = savingsPct === null ? true : savingsPct >= 0;
  const savingsLabel =
    savingsPct === null
      ? null
      : `${isPositiveSavings ? '-' : '+'}${Math.abs(savingsPct)}% ${
          isPositiveSavings ? t('irrigation.usage.saving') : t('irrigation.usage.consumption')
        }`;
  const configuredZonesCount = irrigationConfig.zones.filter((zone) => normalizeEntityId(zone.entityId)).length;
  const consumptionTotalLiters = consumptionHistory.status === 'available'
    ? Math.round(consumptionHistory.points.reduce((sum, point) => sum + point.value, 0) * 10) / 10
    : null;
  const consumptionDays = irrigationConsumptionPeriodDays(consumptionPeriod);
  const consumptionDailyAverageLiters = consumptionTotalLiters === null
    ? null
    : Math.round((consumptionTotalLiters / consumptionDays) * 10) / 10;
  const configuredAverageRaw = resolveOptionalNumericEntityValue(haStates, irrigationConfig.waterAverageEntityId);
  const configuredAverageEntity = normalizeEntityId(irrigationConfig.waterAverageEntityId)
    ? haStates[normalizeEntityId(irrigationConfig.waterAverageEntityId)]
    : null;
  const configuredAverageMultiplier = waterUnitMultiplier(
    getEntityAttributes(configuredAverageEntity).unit_of_measurement,
  );
  const consumptionReferenceLiters = configuredAverageRaw === null
    ? null
    : configuredAverageRaw * configuredAverageMultiplier * (consumptionDays / 7);
  const consumptionComparisonPct = consumptionTotalLiters === null || consumptionReferenceLiters === null || consumptionReferenceLiters <= 0
    ? null
    : Math.round(((consumptionTotalLiters - consumptionReferenceLiters) / consumptionReferenceLiters) * 100);
  const plannedWeeklyMinutes = irrigationConfig.zones.reduce((sum, zone) => {
    const daysCount = Array.isArray(zone.days) ? zone.days.length : 0;
    const startsCount = Array.isArray(zone.startTimes) ? zone.startTimes.length : 0;
    const duration = clamp(Math.round(toNumberOrUndefined(zone.baseDuration) ?? 0), 0, IRRIGATION_ABSOLUTE_MAX_DURATION_MIN);
    return sum + daysCount * startsCount * duration;
  }, 0);
  const consumptionZoneBreakdown = irrigationConfig.zones
    .map((zone, index) => {
      const daysCount = Array.isArray(zone.days) ? zone.days.length : 0;
      const startsCount = Array.isArray(zone.startTimes) ? zone.startTimes.length : 0;
      const duration = clamp(Math.round(toNumberOrUndefined(zone.baseDuration) ?? 0), 0, IRRIGATION_ABSOLUTE_MAX_DURATION_MIN);
      const plannedMinutes = daysCount * startsCount * duration;
      const share = plannedWeeklyMinutes > 0 ? Math.round((plannedMinutes / plannedWeeklyMinutes) * 100) : 0;
      return {
        id: zone.id,
        name: resolveConfiguredZoneName(zone, index),
        plannedMinutes,
        share,
        liters: consumptionTotalLiters === null ? null : Math.round(consumptionTotalLiters * share) / 100,
      };
    })
    .filter((zone) => zone.plannedMinutes > 0)
    .sort((first, second) => second.plannedMinutes - first.plannedMinutes);
  const consumptionDataSourceLabel = consumptionHistory.isRefreshing
      ? t('irrigation.source.updating')
      : consumptionHistory.isStale
        ? t('irrigation.source.latest')
        : consumptionHistory.status === 'available'
          ? t('irrigation.source.history')
          : t('irrigation.source.unavailable');

  const zones = React.useMemo(
    () =>
      irrigationConfig.zones.map((zone, index) => {
        const entityId = normalizeEntityId(zone.entityId);
        const entity = entityId ? haStates[entityId] : null;
        const hasUnavailableEntity = Boolean(entityId && (!entity || isEntityUnavailableState(entity.state)));
        const liveEnabled = entity ? isEntityOnState(entity.state) : undefined;
        const enabled = liveEnabled ?? zoneEnabled[zone.id] ?? Boolean(zone.enabled);
        let status = zone.status;
        let detail = zone.detail || t('irrigation.zone.noSchedule');
        let progress = zone.progress;
        const manualDurationMin = clamp(
          Math.round(toNumberOrUndefined(zone.manualDurationMin) ?? 10),
          1,
          irrigationConfig.maximumManualDurationMin,
        );
        const manualSession = manualZoneSessions[zone.id];
        const manualRemainingSeconds = manualSession
          ? Math.max(0, Math.ceil((manualSession.endAt - manualNowTs) / 1000))
          : 0;
        const nextIrrigationLabel = formatNextIrrigationLabel(zone.days, zone.startTimes, new Date(), locale, t);

        if (entityId) {
          if (hasUnavailableEntity && haConnected) {
            status = 'alert';
            detail = t('irrigation.summary.entityUnavailable');
            progress = 0;
          } else if (entity) {
            status = enabled ? 'active' : 'idle';
            detail = t('irrigation.summary.state', { state: formatIrrigationEntityStateLabel(entity.stateLabel ?? entity.state ?? 'off', locale) });
            const liveProgress = toNumberOrUndefined(entity.progress);
            if (liveProgress !== undefined) {
              progress = clamp(Math.round(liveProgress), 0, 100);
            }
          }
        }

        if (manualSession) {
          status = 'active';
          detail = t('irrigation.summary.running');
          progress = clamp(Math.round((manualRemainingSeconds / (manualDurationMin * 60)) * 100), 0, 100);
        }

        if (status !== 'alert') {
          detail = enabled ? t('irrigation.summary.running') : t('irrigation.summary.closedNext', { next: nextIrrigationLabel });
        }

        const fallbackName = t('irrigation.summary.zoneNumber', { count: index + 1 });
        const displayName = zone.name?.trim() || resolveEntityDisplayName(entityId, entity, fallbackName);
        const Icon = IRRIGATION_ZONE_ICON_COMPONENTS[zone.iconKey] ?? Droplets;

        return {
          ...zone,
          name: displayName,
          detail: detail || t('irrigation.summary.closedNext', { next: nextIrrigationLabel }),
          status: status || 'idle',
          progress: clamp(Math.round(progress ?? 0), 0, 100),
          enabled,
          entityId,
          icon: Icon,
          manualDurationMin,
          maximumManualDurationMin: irrigationConfig.maximumManualDurationMin,
          manualRemainingSeconds,
          isManualActive: Boolean(manualSession),
          isCommandPending: Boolean(zoneCommandPending[zone.id]),
        };
      }),
    [haConnected, haStates, irrigationConfig.maximumManualDurationMin, irrigationConfig.zones, locale, manualNowTs, manualZoneSessions, resolveConfiguredZoneName, zoneCommandPending, zoneEnabled],
  );

  const calendarZones = React.useMemo(
    () => zones.map((zone) => ({
      id: zone.id,
      name: zone.name,
      icon: zone.icon,
      days: normalizeWeekdays(zone.days, []),
      startTimes: normalizeStartTimes(zone.startTimes, []),
      durationMin: clamp(
        Math.round(toNumberOrUndefined(zone.baseDuration) ?? zone.manualDurationMin ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        irrigationConfig.maximumManualDurationMin,
      ),
      scheduleEnabled: irrigationConfig.zones.find((configuredZone) => configuredZone.id === zone.id)?.enabled !== false,
      available: !haConnected || Boolean(zone.entityId && haStates[zone.entityId] && !isEntityUnavailableState(haStates[zone.entityId].state)),
      running: zone.isManualActive,
    })),
    [haConnected, haStates, irrigationConfig.maximumManualDurationMin, irrigationConfig.zones, zones],
  );

  const overviewNextCycleLabel = React.useMemo(() => {
    const nextZone = irrigationConfig.zones
      .filter((zone) => zone.enabled !== false)
      .map((zone) => ({
        zone,
        slot: findNextIrrigationSlot(zone.days, zone.startTimes),
      }))
      .filter((entry) => entry.slot)
      .sort((left, right) => left.slot.date.getTime() - right.slot.date.getTime())[0];

    if (!nextZone) return t('irrigation.summary.noCycle');
    const displayName = resolveConfiguredZoneName(nextZone.zone, irrigationConfig.zones.indexOf(nextZone.zone));
    return `${displayName} · ${formatNextIrrigationLabel(nextZone.zone.days, nextZone.zone.startTimes, new Date(), locale, t)}`;
  }, [irrigationConfig.zones, locale, resolveConfiguredZoneName, t]);

  const overviewScheduleItems = React.useMemo(() => irrigationConfig.zones
    .filter((zone) => zone.enabled !== false)
    .map((zone, index) => ({
      zone,
      index,
      slot: findNextIrrigationSlot(zone.days, zone.startTimes),
    }))
    .filter((entry) => entry.slot)
    .sort((left, right) => left.slot.date.getTime() - right.slot.date.getTime())
    .slice(0, 3)
    .map(({ zone, index }) => ({
      id: zone.id,
      name: resolveConfiguredZoneName(zone, index),
      when: formatNextIrrigationLabel(zone.days, zone.startTimes, new Date(), locale, t),
      durationMin: clamp(
        Math.round(toNumberOrUndefined(zone.baseDuration) ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        irrigationConfig.maximumManualDurationMin,
      ),
    })), [irrigationConfig.maximumManualDurationMin, irrigationConfig.zones, locale, resolveConfiguredZoneName]);

  const updateConfigurationDraftField = (field, value) => {
    setIrrigationConfigurationDraft((current) => ({
      ...current,
      [field]: field === 'rainSensorEnabled' || field === 'blockOnRainSensorUnavailable'
        ? Boolean(value)
        : field === 'maximumManualDurationMin'
          ? clamp(
              Math.round(toNumberOrUndefined(value) ?? current.maximumManualDurationMin),
              IRRIGATION_MINIMUM_MAX_DURATION_MIN,
              IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
            )
          : normalizeEntityId(value),
    }));
  };

  const applySuggestedIrrigationConfiguration = (nextConfig) => {
    setIrrigationConfigurationDraft(normalizeIrrigationConfig(nextConfig));
  };

  const updateZoneConfigurationField = (zoneId, field, value) => {
    if (!['name', 'entityId', 'soilMoistureEntityId', 'iconKey', 'enabled'].includes(field)) return;
    setIrrigationConfigurationDraft((current) => ({
      ...current,
      zones: current.zones.map((zone) => zone.id === zoneId
        ? {
            ...zone,
            [field]: field === 'name'
              ? value
              : field === 'enabled'
                ? Boolean(value)
                : field === 'iconKey'
                  ? IRRIGATION_ZONE_ICON_COMPONENTS[value] ? value : zone.iconKey
                  : normalizeEntityId(value),
          }
        : zone),
    }));
  };

  const moveConfigurationZone = (zoneId, direction) => {
    setIrrigationConfigurationDraft((current) => {
      const currentIndex = current.zones.findIndex((zone) => zone.id === zoneId);
      const nextIndex = currentIndex + direction;
      if (currentIndex < 0 || nextIndex < 0 || nextIndex >= current.zones.length) return current;
      const zones = [...current.zones];
      const [movedZone] = zones.splice(currentIndex, 1);
      zones.splice(nextIndex, 0, movedZone);
      return { ...current, zones };
    });
  };

  const updateZoneManualDuration = (zoneId, value) => {
    const parsedValue = toNumberOrUndefined(value);
    const nextDurationMin = clamp(
      Math.round(parsedValue ?? 10),
      1,
      irrigationConfig.maximumManualDurationMin,
    );

    setIrrigationConfig((current) => ({
      ...current,
      zones: current.zones.map((zone) =>
        zone.id === zoneId
          ? {
              ...zone,
              manualDurationMin: nextDurationMin,
            }
          : zone,
      ),
    }));
  };

  const appendNewZone = (current) => {
      const nextZoneNumber = current.zones.length + 1;
      const nextId = buildUniqueZoneId(current.zones, `zona-${nextZoneNumber}`);
      const nextZone = normalizeIrrigationZone(
        {
          id: nextId,
          name: t('irrigation.zone.fallbackName', { index: nextZoneNumber }),
          detail: '',
          progress: 0,
          status: 'idle',
          enabled: false,
          iconKey: DEFAULT_NEW_ZONE_ICON_KEY,
          entityId: '',
          manualDurationMin: 10,
          days: [],
          startTimes: [],
          baseDuration: DEFAULT_ZONE_BASE_DURATION,
        },
        current.zones.length,
      );

      return {
        ...current,
        zones: [...current.zones, nextZone],
      };
  };

  const addConfigurationZone = () => {
    setIrrigationConfigurationDraft(appendNewZone);
  };

  const openZoneConfigModal = (zoneId) => {
    if (!zoneId) {
      return;
    }

    const zone = irrigationConfig.zones.find((item) => item.id === zoneId);
    if (!zone) {
      return;
    }

    if (!normalizeEntityId(zone.entityId)) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.incomplete'));
      }
      return;
    }

    setEditingZone(zoneId);
    setIsConfigOpen(true);
  };

  const closeZoneConfigModal = () => {
    setIsConfigOpen(false);
    setEditingZone(null);
  };

  const updateEditingZoneConfig = (updater) => {
    if (!editingZone) {
      return;
    }
    setZonesConfig((current) =>
      current.map((zoneConfig) => (zoneConfig.id === editingZone ? updater(zoneConfig) : zoneConfig)),
    );
  };

  const handleEditingZoneToggleDay = (dayToken) => {
    updateEditingZoneConfig((zoneConfig) => {
      const hasDay = zoneConfig.days.includes(dayToken);
      if (hasDay && zoneConfig.days.length === 1) {
        return zoneConfig;
      }
      return {
        ...zoneConfig,
        days: hasDay
          ? zoneConfig.days.filter((day) => day !== dayToken)
          : [...zoneConfig.days, dayToken].filter((day) => IRRIGATION_WEEKDAY_TOKENS.includes(day)),
      };
    });
  };

  const handleEditingZoneStartTimeChange = (index, value) => {
    updateEditingZoneConfig((zoneConfig) => {
      const nextTimes = [...zoneConfig.startTimes];
      nextTimes[index] = value;
      return {
        ...zoneConfig,
        startTimes: nextTimes,
      };
    });
  };

  const handleEditingZoneAddStartTime = () => {
    updateEditingZoneConfig((zoneConfig) => ({
      ...zoneConfig,
      startTimes: [...zoneConfig.startTimes, zoneConfig.startTimes[zoneConfig.startTimes.length - 1] ?? '06:00'],
    }));
  };

  const handleEditingZoneRemoveStartTime = (index) => {
    updateEditingZoneConfig((zoneConfig) => {
      if (zoneConfig.startTimes.length <= 1) {
        return zoneConfig;
      }
      return {
        ...zoneConfig,
        startTimes: zoneConfig.startTimes.filter((_, timeIndex) => timeIndex !== index),
      };
    });
  };

  const handleEditingZoneBaseDurationChange = (value) => {
    const parsed = toNumberOrUndefined(value);
    updateEditingZoneConfig((zoneConfig) => ({
      ...zoneConfig,
      baseDuration: clamp(
        Math.round(parsed ?? zoneConfig.baseDuration ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
      ),
    }));
  };

  const saveAutomationToHA = async (automationPayload, options = {}) => {
    const { notifySuccess = true, notifyError = true } = options;
    const automationId = typeof automationPayload?.id === 'string' ? automationPayload.id.trim() : '';
    if (!automationId) {
      if (notifyError && typeof onNotify === 'function') {
        onNotify('alert', t('irrigation.notify.automationMissing'));
      }
      return false;
    }

    try {
      const { baseUrl, token } = await resolveHaApiContext(haUrl, haToken);
      const response = await fetch(
        `${baseUrl}/api/config/automation/config/${encodeURIComponent(automationId)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(automationPayload),
        },
      );

      if (!response.ok) {
        const errorMessage = await readHaErrorResponse(response);
        throw new Error(`HTTP ${response.status}: ${errorMessage}`);
      }

      console.log('[Irrigation] Automation saved via Home Assistant REST API', {
        automation_id: automationId,
      });
      if (notifySuccess && typeof onNotify === 'function') {
        onNotify('info', t('irrigation.notify.automationSaved', { id: automationId }));
      }
      return true;
    } catch (error) {
      const rawMessage = toErrorMessage(error, t('common.error.unknown'));
      const networkLikeFailure =
        error instanceof TypeError && /fetch/i.test(rawMessage.toLowerCase());
      const credentialKey =
        error?.code === 'ha_url_missing'
          ? 'common.haUrlMissing'
          : error?.code === 'ha_token_missing'
            ? 'common.haTokenMissing'
            : null;
      const detailMessage = credentialKey
        ? t(credentialKey)
        : networkLikeFailure
          ? t('common.error.restFailed')
          : rawMessage;

      if (notifyError && typeof onNotify === 'function') {
        onNotify('alert', `${t('irrigation.notify.automationFailed')} ${detailMessage}`);
      }

      console.warn(
        `[Irrigation] ${haConnected ? 'Failed' : 'Offline'} REST save automation config`,
        {
          automation_id: automationId,
          error: rawMessage,
        },
      );
      return false;
    }
  };

  const saveZoneAutomation = async (
    zoneConfig,
    irrigationStateOverride = irrigationState,
    saveOptions = {},
  ) => {
    const automationJson = generateZoneAutomation(zoneConfig, irrigationStateOverride, {
      alias: t('irrigation.automation.alias', { zone: zoneConfig.name }),
      description: t('irrigation.automation.description'),
      conditionAlias: t('irrigation.automation.conditionAlias'),
    });
    return saveAutomationToHA(automationJson, saveOptions);
  };

  const syncZoneAutomationsForConfig = async (configSnapshot) => {
    const snapshot = normalizeIrrigationConfig(configSnapshot);
    const snapshotIrrigationState = buildIrrigationState(snapshot);
    let saved = 0;
    let skipped = 0;
    let failed = 0;

    for (let index = 0; index < snapshot.zones.length; index += 1) {
      const zone = snapshot.zones[index];
      const normalizedZoneConfig = {
        ...buildZoneConfigFromZone(zone, index),
        name: normalizeZoneName(zone?.name, `Zona ${index + 1}`),
        entityId:
          normalizeEntityId(zone?.entityId) ||
          snapshotIrrigationState.zoneEntityById[zone?.id] ||
          '',
      };

      if (!normalizedZoneConfig.entityId) {
        skipped += 1;
        continue;
      }

      const ok = await saveZoneAutomation(
        normalizedZoneConfig,
        snapshotIrrigationState,
        { notifySuccess: false, notifyError: false },
      );

      if (ok) {
        saved += 1;
      } else {
        failed += 1;
      }
    }

    return { saved, skipped, failed };
  };

  const handleSaveZoneProgramming = async () => {
    if (!editingZoneConfig) {
      return;
    }

    const resolvedZoneEntityId =
      normalizeEntityId(editingZoneConfig.entityId) || irrigationState.zoneEntityById[editingZoneConfig.id] || '';
    if (!resolvedZoneEntityId) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.incomplete'));
      }
      return;
    }

    const scheduledDays = normalizeWeekdays(editingZoneConfig.days);
    const scheduledStartTimes = normalizeStartTimes(editingZoneConfig.startTimes);
    // An automation with no day or no start time would never run, so the user
    // picks both rather than inheriting a schedule the app made up.
    if (!scheduledDays.length || !scheduledStartTimes.length) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.scheduleIncomplete'));
      }
      return;
    }

    const normalizedZoneConfig = {
      ...editingZoneConfig,
      name: normalizeZoneName(editingZoneConfig.name, t('irrigation.summary.zoneFallback')),
      entityId: resolvedZoneEntityId,
      enabled: Boolean(editingZoneConfig.enabled),
      days: scheduledDays,
      startTimes: scheduledStartTimes,
      baseDuration: clamp(
        Math.round(toNumberOrUndefined(editingZoneConfig.baseDuration) ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
      ),
    };

    setZonesConfig((current) =>
      current.map((zoneConfig) =>
        zoneConfig.id === normalizedZoneConfig.id ? normalizedZoneConfig : zoneConfig,
      ),
    );

    setIrrigationConfig((current) => ({
      ...current,
      zones: current.zones.map((zone) =>
        zone.id === normalizedZoneConfig.id
          ? {
              ...zone,
              name: normalizedZoneConfig.name,
              entityId: normalizedZoneConfig.entityId,
              enabled: normalizedZoneConfig.enabled,
              days: [...normalizedZoneConfig.days],
              startTimes: [...normalizedZoneConfig.startTimes],
              baseDuration: normalizedZoneConfig.baseDuration,
            }
          : zone,
      ),
    }));

    const isSaved = await saveZoneAutomation(normalizedZoneConfig);
    if (isSaved) {
      closeZoneConfigModal();
    }
  };

  const handleRainSensorToggle = async () => {
    const nextConfig = normalizeIrrigationConfig({
      ...irrigationConfig,
      rainSensorEnabled: !rainSensorEnabled,
    });

    setIrrigationConfig(nextConfig);

    if (!haConnected) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.rainLocal'));
      }
      return;
    }

    setIsRainSensorSyncing(true);
    const result = await syncZoneAutomationsForConfig(nextConfig);
    setIsRainSensorSyncing(false);

    if (typeof onNotify === 'function') {
      if (result.failed > 0) {
        onNotify(
          'alert',
          t('irrigation.notify.rainSyncFailed', { count: result.failed }),
        );
      } else {
        onNotify(
          'info',
          t('irrigation.notify.rainSyncDone', { saved: result.saved, skipped: result.skipped }),
        );
      }
    }
  };

  const waitForZoneStateConfirmation = async (entityId, shouldTurnOn, timeoutMs = 6000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const entity = haStatesRef.current?.[entityId];
      if (entity && !isEntityUnavailableState(entity.state) && isEntityOnState(entity.state) === shouldTurnOn) {
        return true;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
    return false;
  };

  const setZonePowerState = async (zone, shouldTurnOn) => {
    const entityId = normalizeEntityId(zone.entityId);
    if (!entityId) return false;

    if (!haConnected || typeof onCallService !== 'function') {
      if (typeof onNotify === 'function') {
        onNotify('error', t('irrigation.notify.offline'));
      }
      return false;
    }

    setZoneCommandPending((current) => ({ ...current, [zone.id]: true }));
    try {
      const domain = entityId.split('.')[0];
      let ok = false;

      if (domain === 'switch' || domain === 'input_boolean') {
        ok = await onCallService(domain, shouldTurnOn ? 'turn_on' : 'turn_off', {
          entity_id: entityId,
        });
      } else if (domain === 'valve') {
        ok = await onCallService('valve', shouldTurnOn ? 'open_valve' : 'close_valve', {
          entity_id: entityId,
        });
      } else {
        ok = await onCallService('homeassistant', shouldTurnOn ? 'turn_on' : 'turn_off', {
          entity_id: entityId,
        });
      }

      if (!ok) {
        if (typeof onNotify === 'function') onNotify('error', t('irrigation.notify.commandRejected'));
        return false;
      }

      const confirmed = await waitForZoneStateConfirmation(entityId, shouldTurnOn);
      if (!confirmed) {
        if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.unconfirmed'));
        return false;
      }
      setZoneEnabled((current) => ({ ...current, [zone.id]: shouldTurnOn }));
      return true;
    } finally {
      setZoneCommandPending((current) => ({ ...current, [zone.id]: false }));
    }
  };

  const clearManualSession = (zoneId) => {
    const timeoutId = manualZoneTimeoutsRef.current[zoneId];
    if (timeoutId) {
      clearTimeout(timeoutId);
      delete manualZoneTimeoutsRef.current[zoneId];
    }

    setManualZoneSessions((current) => {
      if (!Object.prototype.hasOwnProperty.call(current, zoneId)) {
        return current;
      }
      const next = { ...current };
      delete next[zoneId];
      return next;
    });
  };

  const stopZoneManualMode = async (zone) => {
    clearManualSession(zone.id);
    await setZonePowerState(zone, false);
    setManualNowTs(Date.now());
  };

  const startZoneManualMode = async (zone) => {
    if (zone.status === 'alert') {
      return;
    }
    if (!normalizeEntityId(zone.entityId)) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.incomplete'));
      }
      return;
    }

    if (rainSensorEnabled && rainSensorActive) {
      if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.raining'));
      return;
    }
    if (rainSensorEnabled && rainSensorUnavailable && irrigationConfig.blockOnRainSensorUnavailable) {
      if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.rainBlocked'));
      return;
    }

    const durationMin = clamp(
      Math.round(toNumberOrUndefined(zone.manualDurationMin) ?? 10),
      1,
      irrigationConfig.maximumManualDurationMin,
    );
    const durationMs = durationMin * 60 * 1000;
    const startedAt = Date.now();
    const endAt = startedAt + durationMs;

    const started = await setZonePowerState(zone, true);
    if (!started) return;
    clearManualSession(zone.id);

    setManualZoneSessions((current) => ({
      ...current,
      [zone.id]: {
        startedAt,
        endAt,
      },
    }));

    manualZoneTimeoutsRef.current[zone.id] = setTimeout(async () => {
      await setZonePowerState(zone, false);
      setManualZoneSessions((current) => {
        if (!Object.prototype.hasOwnProperty.call(current, zone.id)) {
          return current;
        }
        const next = { ...current };
        delete next[zone.id];
        return next;
      });
      delete manualZoneTimeoutsRef.current[zone.id];
      setManualNowTs(Date.now());
    }, durationMs);

    setManualNowTs(Date.now());
  };

  // The master state is read from the zones, never from a local flag: it is
  // running when a zone entity reports on, idle when the configured zones all
  // report off, and unknown while no zone points at an entity yet. Nothing here
  // claims a state the home has not reported.
  const commandableZones = zones.filter((zone) => Boolean(zone.entityId));
  const runningZones = commandableZones.filter((zone) => zone.status === 'active');
  const masterState = commandableZones.length === 0
    ? 'unknown'
    : runningZones.length > 0
      ? 'running'
      : 'idle';
  const masterIsRunning = masterState === 'running';
  const masterIsKnown = masterState !== 'unknown';
  const masterTitle = masterIsRunning
    ? t('irrigation.summary.systemActive')
    : masterIsKnown
      ? t('irrigation.summary.systemStopped')
      : t('irrigation.summary.systemUnconfigured');

  // One button, and it does what it says: stop every zone that is running. It
  // is only there while something runs. Starting stays on the zones: opening
  // every valve at once can ask for more water than the supply delivers.
  const handleMasterPrimaryAction = async () => {
    if (!masterIsRunning) return;
    await Promise.all(runningZones.map((zone) => stopZoneManualMode(zone)));
  };

  // Removing the last zone is allowed: a home with no irrigation is a real
  // state, and the zones page explains how to create the first one again.
  const removeZone = (zoneId) => {
    setIrrigationConfigurationDraft((current) => ({
      ...current,
      zones: current.zones.filter((zone) => zone.id !== zoneId),
    }));
  };

  const saveSharedIrrigationConfiguration = async () => {
    if (!canConfigureApps || !appConfigurationsRepository || !haConnected || !currentUserId) {
      setConfigurationStatus(haConnected ? 'error' : 'offline');
      return;
    }
    const normalized = normalizeIrrigationConfig(irrigationConfigurationDraft);
    const blockingIssues = validateIrrigationConfiguration(normalized, haStates)
      .filter((issue) => issue.severity === 'error');
    if (blockingIssues.length > 0) {
      setConfigurationStatus('ready');
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.config.errors', { count: blockingIssues.length }));
      }
      return;
    }
    setConfigurationStatus('saving');
    const result = await appConfigurationsRepository.saveAppConfiguration(
      'irrigation',
      normalized,
      configurationRevision,
      currentUserId,
    );
    if (result.status === 'saved') {
      setIrrigationConfig(normalized);
      setIrrigationConfigurationDraft(normalized);
      setConfigurationRevision(result.document.revision);
      setPersistedConfigurationSignature(JSON.stringify(normalized));
      setConfigurationStatus('saved');
      if (typeof onNotify === 'function') onNotify('success', t('irrigation.notify.saved'));
      return;
    }
    if (result.status === 'conflict') {
      setConfigurationRevision(result.current?.revision ?? null);
      setConfigurationStatus('conflict');
      if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.conflict'));
      return;
    }
    setConfigurationStatus(result.status);
    if (typeof onNotify === 'function') onNotify('error', t('irrigation.notify.saveFailed'));
  };

  const handleWorkspaceNavigation = (sectionId) => {
    if (!Object.prototype.hasOwnProperty.call(IRRIGATION_SECTION_ROUTES, sectionId)) return;
    if ((sectionId === 'configuration' || sectionId === 'zonesManagement') && !canConfigureApps) return;
    setActiveWorkspaceSection(sectionId);
    onNavigate(IRRIGATION_SECTION_ROUTES[sectionId]);
    window.requestAnimationFrame(() => {
      const root = irrigationProgressRootRef.current;
      const scrollContainer = root?.closest('main') ?? document.querySelector('[data-testid="app-workspace-shell"] main');
      if (typeof scrollContainer?.scrollTo === 'function') {
        scrollContainer.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  };

  const workspaceNavigationItems = (canConfigureApps
    ? IRRIGATION_WORKSPACE_NAVIGATION
    : IRRIGATION_WORKSPACE_NAVIGATION.filter((item) => item.id !== 'configuration'))
    .map((item) => ({
      ...item,
      label: t(`irrigation.nav.${item.id === 'configuration' ? 'settings' : item.id}`),
    }));

  return (
    <AppWorkspaceShell
      appName={t('irrigation.appName')}
      appSubtitle={t('irrigation.appSubtitle')}
      appIcon={Sprout}
      // Green from the theme: the fixed mint read at 1.9:1 on the light canvas.
      accentColor="var(--ui-tone-power-icon-bg)"
      navigationItems={workspaceNavigationItems}
      activeNavigationId={activeWorkspaceSection === 'zonesManagement' ? 'zones' : activeWorkspaceSection}
      onNavigationChange={handleWorkspaceNavigation}
      onBack={() => onNavigate('/home')}
      statusLabel={haConnected ? t('irrigation.status.connected') : t('irrigation.status.local')}
      mobileHeaderOverlay={!['configuration', 'zonesManagement'].includes(activeWorkspaceSection)}
      mobileHeaderHidden
      mobileBackInNavigation
      mobileNavigationHidden={activeWorkspaceSection === 'configuration' || activeWorkspaceSection === 'zonesManagement'}
      contentClassName="bg-[color:var(--ui-bg-grouped)] md:bg-transparent"
    >
      {activeWorkspaceSection === 'configuration' ? (
        <IrrigationConfigurationPage
          config={irrigationConfigurationDraft}
          canConfigure={canConfigureApps}
          status={configurationStatus}
          revision={configurationRevision}
          hasUnsavedChanges={hasUnsavedConfigurationChanges}
          binarySensorOptions={binarySensorOptions}
          weatherOptions={weatherOptions}
          sensorOptions={sensorOptions}
          zoneEntityOptions={zoneEntityOptions}
          entityStates={haStates}
          onFieldChange={updateConfigurationDraftField}
          onApplySuggestedConfiguration={applySuggestedIrrigationConfiguration}
          onSave={() => {
            void saveSharedIrrigationConfiguration();
          }}
          onBack={() => handleWorkspaceNavigation('overview')}
        />
      ) : activeWorkspaceSection === 'zonesManagement' ? (
        <IrrigationZonesManagementPage
          config={irrigationConfigurationDraft}
          canConfigure={canConfigureApps}
          status={configurationStatus}
          hasUnsavedChanges={hasUnsavedConfigurationChanges}
          sensorOptions={sensorOptions}
          zoneEntityOptions={zoneEntityOptions}
          entityStates={haStates}
          onZoneChange={updateZoneConfigurationField}
          onAddZone={addConfigurationZone}
          onRemoveZone={removeZone}
          onMoveZone={moveConfigurationZone}
          onSave={() => {
            void saveSharedIrrigationConfiguration();
          }}
          onBack={() => handleWorkspaceNavigation('zones')}
        />
      ) : (
      <>
      <motion.div
        ref={irrigationProgressRootRef}
        data-testid="irrigation-progressive-root"
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className={`relative isolate grid min-h-full content-start grid-cols-1 bg-[color:var(--ui-bg-grouped)] pb-6 md:bg-transparent xl:grid-cols-12 ${activeWorkspaceSection === 'overview' ? 'gap-0 md:gap-5 md:px-6 md:pt-6 lg:px-8 xl:px-10' : 'gap-4 px-3 pt-[calc(var(--app-safe-top)+1rem)] sm:px-5 md:gap-5 md:px-6 md:pt-6 lg:px-8 xl:px-10'}`}
        style={{ '--irrigation-scroll-progress': 0 }}
      >
        <motion.section
          id="irrigation-overview"
          variants={cardVariants}
          className={`relative scroll-mt-5 overflow-hidden xl:col-span-8 ${activeWorkspaceSection !== 'overview' ? 'hidden' : 'sticky top-0 z-0 md:static'}`}
        >
          <IrrigationHero
            masterTitle={masterTitle}
            masterIsRunning={masterIsRunning}
            masterControlAvailable={masterIsKnown}
            temperature={outdoorTempValue}
            humidity={humidityValue}
            rainProbability={rainForecastProbability}
            rainStatusLabel={rainStatusLabel}
            rainSummaryTitle={rainSummaryTitle}
            rainSummaryDescription={rainSummaryDescription}
            rainSensorEnabled={rainSensorEnabled}
            rainSensorSyncing={isRainSensorSyncing}
            onRainSensorToggle={() => {
              void handleRainSensorToggle();
            }}
            onPrimaryAction={() => {
              void handleMasterPrimaryAction();
            }}
          />
        </motion.section>

        <div
          data-testid="irrigation-progressive-sheet"
          className={activeWorkspaceSection === 'overview'
            ? 'sticky top-[calc(var(--app-safe-top)+0.5rem)] z-10 isolate -mt-5 min-h-[calc(100svh-var(--app-safe-top)-7.75rem)] rounded-t-[var(--ui-radius-sheet)] pb-4 pt-4 md:contents md:min-h-0 md:rounded-none md:pb-0 md:pt-0'
            : 'contents'}
        >
          {activeWorkspaceSection === 'overview' ? <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-20 overflow-hidden rounded-t-[var(--ui-radius-sheet)] md:hidden"
            style={{
              background: 'linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--ui-bg-grouped) 62%, transparent) 8rem, var(--ui-bg-grouped) 15rem)',
            }}
          /> : null}
          {activeWorkspaceSection === 'overview' ? <div
            data-testid="irrigation-progressive-sheet-backdrop"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 rounded-t-[var(--ui-radius-sheet)] bg-[color:var(--ui-bg-grouped)] motion-reduce:!opacity-100 md:hidden"
            style={{ opacity: 'calc(var(--irrigation-scroll-progress) * 0.96)' }}
          /> : null}

          {activeWorkspaceSection === 'overview' ? <div className="relative z-10 mx-3 mb-3 md:hidden">
            <IrrigationMobileOverview
              masterTitle={masterTitle}
              masterIsRunning={masterIsRunning}
              masterControlAvailable={masterIsKnown}
              temperature={outdoorTempValue}
              humidity={humidityValue}
              rainProbability={rainForecastProbability}
              rainStatusLabel={rainStatusLabel}
              rainSummaryTitle={rainSummaryTitle}
              rainSummaryDescription={rainSummaryDescription}
              rainSensorEnabled={rainSensorEnabled}
              rainSensorSyncing={isRainSensorSyncing}
              onRainSensorToggle={() => {
                void handleRainSensorToggle();
              }}
              onPrimaryAction={() => {
                void handleMasterPrimaryAction();
              }}
              onConfigure={canConfigureApps ? () => handleWorkspaceNavigation('configuration') : undefined}
            />
          </div> : null}

          {activeWorkspaceSection === 'zones' ? (
            <IrrigationRouteHeader
              eyebrow={t('irrigation.route.eyebrow')}
              title={t('irrigation.route.zonesTitle')}
              description={t('irrigation.route.zonesDescription')}
              action={canConfigureApps ? (
                <button type="button" onClick={() => handleWorkspaceNavigation('zonesManagement')} className="liquid-glass-control inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-xs font-semibold" aria-label={t('irrigation.action.manageZones')}>
                  <Settings2 className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('irrigation.action.manage')}</span>
                </button>
              ) : null}
            />
          ) : null}

          {activeWorkspaceSection === 'calendar' ? (
            <>
              <IrrigationRouteHeader
                eyebrow={t('irrigation.calendar.programming')}
                title={t('irrigation.route.calendarTitle')}
                description={t('irrigation.route.calendarDescription')}
                action={canConfigureApps ? (
                  <button type="button" onClick={() => handleWorkspaceNavigation('configuration')} className="liquid-glass-control flex h-10 w-10 items-center justify-center rounded-full" aria-label={t('irrigation.configure')}>
                    <Settings2 className="h-4 w-4" />
                  </button>
                ) : null}
              />
              <motion.section variants={cardVariants} className="xl:col-span-12">
                <IrrigationCalendarPage
                  zones={calendarZones}
                  rainProtectionActive={rainSensorEnabled}
                  rainDetected={Boolean(rainSensorEntityId && !rainSensorUnavailable && rainSensorActive)}
                  onOpenProgram={openZoneConfigModal}
                  onOpenSettings={canConfigureApps ? () => handleWorkspaceNavigation('configuration') : undefined}
                />
              </motion.section>
            </>
          ) : null}

          {activeWorkspaceSection === 'usage' ? (
            <IrrigationRouteHeader
              eyebrow={t('irrigation.usage.water')}
              title={t('irrigation.route.usageTitle')}
              description={t('irrigation.route.usageDescription')}
            />
          ) : null}

        <motion.section
          variants={cardVariants}
          className={`${activeWorkspaceSection !== 'overview' ? 'hidden' : ''} mx-3 mb-3 md:mx-0 md:mb-0 xl:col-span-4`}
        >
          <div className="h-full xl:grid xl:grid-rows-2 xl:gap-5">
            <IrrigationMoistureCard value={moisturePct} description={moistureText} />
            <div className="hidden min-h-0 xl:block">
              <IrrigationScheduleSnapshotCard
                items={overviewScheduleItems}
                onOpen={() => handleWorkspaceNavigation('calendar')}
              />
            </div>
          </div>
        </motion.section>

        <motion.section
          variants={cardVariants}
          className={`${activeWorkspaceSection !== 'overview' ? 'hidden' : ''} mx-3 mb-3 md:mx-0 md:mb-0 xl:col-span-8`}
        >
          <IrrigationZonesSnapshotCard
            zones={zones}
            nextCycleLabel={overviewNextCycleLabel}
            onOpen={() => handleWorkspaceNavigation('zones')}
          />
        </motion.section>

        <motion.section
          variants={cardVariants}
          className={`${activeWorkspaceSection !== 'overview' ? 'hidden' : ''} mx-3 mb-3 md:mx-0 md:mb-0 xl:col-span-4`}
        >
          <IrrigationConsumptionSnapshotCard
            usage={waterUsageLiters}
            average={waterAverageLiters}
            savingsLabel={savingsLabel}
            positiveSavings={isPositiveSavings}
            bars={NO_WATER_USAGE_BARS}
            onOpen={() => handleWorkspaceNavigation('usage')}
          />
        </motion.section>

        <motion.section
          id="irrigation-zones"
          variants={cardVariants}
          className={`scroll-mt-5 ${activeWorkspaceSection !== 'zones' ? 'hidden' : ''} xl:col-span-12`}
        >
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.route.sectors')}</p>
                <h2 className="mt-0.5 text-xl font-semibold tracking-[-0.035em] text-[color:var(--ui-text-primary)]">{t('irrigation.route.yourZones')}</h2>
              </div>
              <span className="rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[10px] font-semibold text-[color:var(--ui-text-secondary)]">
                {configuredZonesCount}
              </span>
            </div>
            {zones.length ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 lg:gap-3 xl:grid-cols-4">
                {zones.map((zone) => (
                  <IrrigationZoneCard
                    key={`mobile-${zone.id}`}
                    zone={zone}
                    onProgram={() => openZoneConfigModal(zone.id)}
                    onDurationChange={(value) => updateZoneManualDuration(zone.id, value)}
                    onManualToggle={() => {
                      if (zone.isManualActive) {
                        void stopZoneManualMode(zone);
                        return;
                      }
                      void startZoneManualMode(zone);
                    }}
                  />
                ))}
              </div>
            ) : (
              <IrrigationZonesEmptyState
                onAddZone={canConfigureApps ? () => handleWorkspaceNavigation('zonesManagement') : undefined}
              />
            )}
          </div>
        </motion.section>

        <motion.section
          id="irrigation-usage"
          variants={cardVariants}
          className={`scroll-mt-5 ${activeWorkspaceSection !== 'usage' ? 'hidden' : ''} xl:col-span-12`}
        >
          <IrrigationConsumptionPage
            period={consumptionPeriod}
            onPeriodChange={setConsumptionPeriod}
            status={consumptionHistory.status}
            totalLiters={consumptionTotalLiters}
            dailyAverageLiters={consumptionDailyAverageLiters}
            comparisonPct={consumptionComparisonPct}
            points={consumptionHistory.points}
            zones={consumptionZoneBreakdown}
            configuredZones={configuredZonesCount}
            plannedMinutes={plannedWeeklyMinutes}
            dataSourceLabel={consumptionDataSourceLabel}
            isRefreshing={Boolean(consumptionHistory.isRefreshing)}
            isStale={Boolean(consumptionHistory.isStale)}
            updatedAt={consumptionHistory.updatedAt}
            isEstimatedBreakdown={consumptionTotalLiters !== null}
            onOpenSettings={canConfigureApps ? () => handleWorkspaceNavigation('configuration') : undefined}
            onManageZones={canConfigureApps ? () => handleWorkspaceNavigation('zonesManagement') : undefined}
          />
        </motion.section>
        </div>
      </motion.div>

      <ZoneConfigModal
        isOpen={isConfigOpen}
        zoneConfig={editingZoneConfig}
        onClose={closeZoneConfigModal}
        onSave={() => {
          void handleSaveZoneProgramming();
        }}
        onToggleDay={handleEditingZoneToggleDay}
        onStartTimeChange={handleEditingZoneStartTimeChange}
        onAddStartTime={handleEditingZoneAddStartTime}
        onRemoveStartTime={handleEditingZoneRemoveStartTime}
        onBaseDurationChange={handleEditingZoneBaseDurationChange}
      />
      </>
      )}
    </AppWorkspaceShell>
  );
}

/**
 * @typedef {Object} AppGalleryProps
 * @property {boolean=} canConfigureApps
 * @property {string | null=} currentUserId
 * @property {boolean=} suppressBrowserNavigation
 * @property {string=} navigationRoute
 * @property {boolean=} haConnected
 * @property {Record<string, unknown>=} haStates
 * @property {string[]=} haEntityIds
 * @property {string=} haUrl
 * @property {string=} haToken
 * @property {(domain: string, service: string, serviceData?: Record<string, unknown>) => Promise<unknown>} [onCallService]
 * @property {(message: Record<string, unknown>, options?: { reportError?: boolean }) => Promise<unknown>} [onCallApi]
 * @property {(notification: unknown) => void} [onNotify]
 * @property {(path: string) => void} [onNavigate]
 */

/**
 * @param {AppGalleryProps} [props]
 */
export function AppGallery({
  canConfigureApps = false,
  currentUserId = null,
  suppressBrowserNavigation = false,
  navigationRoute = '',
  haConnected = false,
  haStates = {},
  haEntityIds = [],
  haUrl = '',
  haToken = '',
  onCallService,
  onCallApi,
  onNotify,
  onNavigate: externalOnNavigate,
} = {}) {
  const handleNavigate = React.useCallback(
    (path) => {
      if (typeof externalOnNavigate === 'function') {
        externalOnNavigate(path);
        return;
      }
      if (suppressBrowserNavigation) {
        return;
      }
      navigateTo(path);
    },
    [externalOnNavigate, suppressBrowserNavigation],
  );

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden bg-transparent">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--ui-bg-canvas)_22%,transparent),transparent_36%,color-mix(in_srgb,var(--ui-bg-grouped)_28%,transparent)_100%)]"
      />

      <IrrigationDashboardView
        canConfigureApps={canConfigureApps}
        currentUserId={currentUserId}
        haConnected={haConnected}
        haStates={haStates}
        haEntityIds={haEntityIds}
        haUrl={haUrl}
        haToken={haToken}
        onCallService={onCallService}
        onCallApi={onCallApi}
        onNotify={onNotify}
        navigationRoute={navigationRoute}
        onNavigate={handleNavigate}
      />
    </div>
  );
}

export default AppGallery;


