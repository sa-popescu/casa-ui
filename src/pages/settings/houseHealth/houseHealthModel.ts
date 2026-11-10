import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { isRestoredAtStartup, type HomeAssistantStartup } from '../../../utils/haStartup';
import { binaryHealth } from '../systemSensors/binaryHealth';
import { pickPreferredSensor, pickSystemSensors } from '../systemSensors/pickSystemSensors';
import { resolveTimestampMs } from '../systemSensors/sensorEntityRead';
import type { HaConfigEntry, ZhaDevice, ZhaDeviceRole, ZhaPowerSource } from './houseHealthPayloads';

/*
 * What in the house needs attention, from what Home Assistant already says:
 * batteries, devices and integrations that do not answer, the Zigbee network
 * and the updates. Pure functions, so the page, the Settings row and the
 * Activity inbox count the same things the same way.
 *
 * Severity decides what is counted. "critical" and "warning" are the things
 * that "need attention" in the summary; "info" is shown but never counted,
 * because a count that includes what nobody can act on (a weak but working
 * Zigbee link, an update) only teaches people to ignore it.
 */

export const BATTERY_LOW_BELOW = 20;
export const BATTERY_CRITICAL_BELOW = 10;
/**
 * A device with no sign of life for this long is flagged on the page. States
 * carry no `last_reported`, so a sensor holding the same value looks the same
 * as a dead one from the states alone; the flag is a hint, never counted.
 */
export const QUIET_AFTER_MS = 48 * 60 * 60_000;
/** LQI below this loses messages; between it and the next it is usable. */
export const LQI_WEAK_BELOW = 100;
export const LQI_FAIR_BELOW = 150;

export type HealthSeverity = 'critical' | 'warning' | 'info';
export type HouseHealthSection = 'batteries' | 'devices' | 'integrations' | 'zigbee' | 'updates';

export type HealthArea = { area_id: string; name: string };

export type HouseHealthInput = {
  states: HaEntityStateMap;
  entityRegistry?: HaEntityRegistryEntry[];
  deviceRegistry?: HaDeviceRegistryEntry[];
  areas?: HealthArea[];
  /** config_entries/get, parsed; null or absent when it could not be read. */
  configEntries?: HaConfigEntry[] | null;
  /** zha/devices, parsed; null or absent when it could not be read. */
  zhaDevices?: ZhaDevice[] | null;
  now?: number;
  /** Home Assistant's last start, so a time restored on restart is not read as a change. */
  startup?: HomeAssistantStartup | null;
};

/* ------------------------------------------------------------------ */
/* Shared lookups                                                      */
/* ------------------------------------------------------------------ */

type Lookups = {
  registryByEntity: Map<string, HaEntityRegistryEntry>;
  deviceById: Map<string, HaDeviceRegistryEntry>;
  areaNameById: Map<string, string>;
  entityIdsByDevice: Map<string, string[]>;
};

// Built once per call. The registries hold a few thousand rows at most.
function buildLookups(input: HouseHealthInput): Lookups {
  const registryByEntity = new Map<string, HaEntityRegistryEntry>();
  const entityIdsByDevice = new Map<string, string[]>();
  for (const entry of input.entityRegistry ?? []) {
    registryByEntity.set(entry.entityId, entry);
    if (entry.deviceId) {
      const list = entityIdsByDevice.get(entry.deviceId) ?? [];
      list.push(entry.entityId);
      entityIdsByDevice.set(entry.deviceId, list);
    }
  }
  return {
    registryByEntity,
    deviceById: new Map((input.deviceRegistry ?? []).map((device) => [device.id, device])),
    areaNameById: new Map((input.areas ?? []).map((area) => [area.area_id, area.name])),
    entityIdsByDevice,
  };
}

function normalize(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function domainOf(entityId: string) {
  return entityId.slice(0, Math.max(0, entityId.indexOf('.'))) || 'other';
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function timestamp(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function lastChangedOf(entity: HaEntityState | undefined) {
  return timestamp(entity?.rawAttributes?.__last_changed) ?? timestamp(entity?.rawAttributes?.last_changed);
}

function lastUpdatedOf(entity: HaEntityState | undefined) {
  return timestamp(entity?.rawAttributes?.__last_updated) ?? lastChangedOf(entity);
}

function fallbackName(entityId: string) {
  const objectId = entityId.slice(entityId.indexOf('.') + 1);
  return objectId.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function entityName(entityId: string, entity: HaEntityState | undefined, entry: HaEntityRegistryEntry | undefined) {
  return (
    text(entity?.rawAttributes?.friendly_name) ||
    text(entry?.name) ||
    text(entry?.originalName) ||
    fallbackName(entityId)
  );
}

function deviceName(device: HaDeviceRegistryEntry | undefined) {
  return text(device?.nameByUser) || text(device?.name) || undefined;
}

function areaNameFor(lookups: Lookups, entry: HaEntityRegistryEntry | undefined, device: HaDeviceRegistryEntry | undefined) {
  const areaId = entry?.areaId ?? device?.areaId;
  return areaId ? lookups.areaNameById.get(areaId) ?? undefined : undefined;
}

// Hidden and disabled rows are the owner's "I do not want to see this".
function isShown(entry: HaEntityRegistryEntry | undefined, device: HaDeviceRegistryEntry | undefined) {
  return !entry?.disabledBy && !entry?.hiddenBy && !device?.disabledBy;
}

function isSupportEntity(entry: HaEntityRegistryEntry | undefined) {
  const category = normalize(entry?.entityCategory);
  return category === 'diagnostic' || category === 'config';
}

/**
 * The integration's name from its domain: "music_assistant" reads "Music
 * Assistant". Home Assistant keeps the real names in manifests the panel
 * cannot read; a few acronyms are spelled the way people know them.
 */
const INTEGRATION_NAMES: Readonly<Record<string, string>> = {
  zha: 'Zigbee (ZHA)',
  mqtt: 'MQTT',
  hacs: 'HACS',
  upnp: 'UPnP',
  tplink: 'TP-Link',
  esphome: 'ESPHome',
  homekit: 'HomeKit',
  homekit_controller: 'HomeKit',
  zwave_js: 'Z-Wave',
  hassio: 'Supervisor',
  lg_thinq: 'LG ThinQ',
};

export function integrationLabel(domain: string) {
  return (
    INTEGRATION_NAMES[domain] ??
    domain
      .split('_')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  );
}

/** The latest sign of life of a device: any of its entities updated, or ZHA hearing from it. */
function lastActivityOf(
  lookups: Lookups,
  states: HaEntityStateMap,
  deviceId: string | undefined,
  entityId: string,
  zhaLastSeen: ReadonlyMap<string, number>,
) {
  const entityIds = deviceId ? lookups.entityIdsByDevice.get(deviceId) ?? [entityId] : [entityId];
  let latest: number | undefined;
  for (const id of entityIds) {
    const updated = lastUpdatedOf(states[id]);
    if (updated !== undefined && (latest === undefined || updated > latest)) latest = updated;
  }
  const seen = deviceId ? zhaLastSeen.get(deviceId) : undefined;
  if (seen !== undefined && (latest === undefined || seen > latest)) latest = seen;
  return latest;
}

function zhaLastSeenByDevice(devices: ZhaDevice[] | null | undefined) {
  const map = new Map<string, number>();
  for (const device of devices ?? []) {
    if (device.deviceId && device.lastSeenMs !== undefined) map.set(device.deviceId, device.lastSeenMs);
  }
  return map;
}

/* ------------------------------------------------------------------ */
/* Batteries                                                           */
/* ------------------------------------------------------------------ */

export type BatteryStatus = 'critical' | 'low' | 'ok' | 'unavailable';

export type BatteryRow = {
  entityId: string;
  /** The device's name when there is one, else the entity's. */
  title: string;
  deviceId?: string;
  areaName?: string;
  /** Percent; null for a binary battery sensor or an unavailable reading. */
  level: number | null;
  status: BatteryStatus;
  lastChangedMs?: number;
  /** last_changed is Home Assistant's restart, not a change of the battery. */
  lastChangedAtStartup: boolean;
  lastActivityMs?: number;
  /** No sign of life from the device for QUIET_AFTER_MS. */
  quiet: boolean;
  source: 'level' | 'binary' | 'attribute';
};

const UNAVAILABLE_STATES = new Set(['unavailable', 'unknown', '']);
const NON_PERCENT_UNITS = new Set(['v', 'mv']);

function batteryStatusFor(level: number): BatteryStatus {
  if (level < BATTERY_CRITICAL_BELOW) return 'critical';
  if (level < BATTERY_LOW_BELOW) return 'low';
  return 'ok';
}

function attributeLevel(attributes: Record<string, unknown> | undefined) {
  return toNumber(attributes?.battery_level) ?? toNumber(attributes?.battery);
}

const BATTERY_STATUS_ORDER: Record<BatteryStatus, number> = { critical: 0, low: 1, unavailable: 2, ok: 3 };

/**
 * Every battery reading: sensors of the battery class (a level), binary
 * sensors of the battery class (low or not), and battery_level attributes of
 * entities whose device has no battery sensor already. Lowest first.
 */
export function buildBatteryRows(input: HouseHealthInput, lookups = buildLookups(input)): BatteryRow[] {
  const now = input.now ?? Date.now();
  const zhaLastSeen = zhaLastSeenByDevice(input.zhaDevices);
  const rows: BatteryRow[] = [];
  const attributeCandidates: BatteryRow[] = [];
  const devicesWithSensor = new Set<string>();

  for (const [entityId, entity] of Object.entries(input.states)) {
    const entry = lookups.registryByEntity.get(entityId);
    const device = entry?.deviceId ? lookups.deviceById.get(entry.deviceId) : undefined;
    if (!isShown(entry, device)) continue;
    const domain = domainOf(entityId);
    const deviceClass = normalize(entry?.deviceClass ?? entity.rawAttributes?.device_class);
    const state = normalize(entity.state);
    const lastChangedMs = lastChangedOf(entity);
    const base = {
      entityId,
      title: deviceName(device) ?? entityName(entityId, entity, entry),
      deviceId: entry?.deviceId,
      areaName: areaNameFor(lookups, entry, device),
      lastChangedMs,
      lastChangedAtStartup: isRestoredAtStartup(lastChangedMs, input.startup),
      lastActivityMs: lastActivityOf(lookups, input.states, entry?.deviceId, entityId, zhaLastSeen),
    };

    if ((domain === 'sensor' || domain === 'binary_sensor') && deviceClass === 'battery') {
      if (entry?.deviceId) devicesWithSensor.add(entry.deviceId);
      if (UNAVAILABLE_STATES.has(state)) {
        rows.push({ ...base, level: null, status: 'unavailable', quiet: false, source: domain === 'sensor' ? 'level' : 'binary' });
        continue;
      }
      if (domain === 'binary_sensor') {
        rows.push({ ...base, level: null, status: state === 'on' ? 'low' : 'ok', quiet: false, source: 'binary' });
        continue;
      }
      const unit = normalize(entity.unit ?? entity.rawAttributes?.unit_of_measurement);
      const level = toNumber(entity.numericValue ?? entity.state);
      if (level === undefined || NON_PERCENT_UNITS.has(unit)) continue;
      const rounded = Math.max(0, Math.min(100, Math.round(level)));
      rows.push({ ...base, level: rounded, status: batteryStatusFor(rounded), quiet: false, source: 'level' });
      continue;
    }

    const fromAttribute = attributeLevel(entity.rawAttributes);
    if (fromAttribute !== undefined && !UNAVAILABLE_STATES.has(state)) {
      const rounded = Math.max(0, Math.min(100, Math.round(fromAttribute)));
      attributeCandidates.push({ ...base, level: rounded, status: batteryStatusFor(rounded), quiet: false, source: 'attribute' });
    }
  }

  // A phone reports its battery as a sensor and again on its tracker: the
  // sensor wins, and one device gives at most one attribute reading.
  const devicesWithAttribute = new Set<string>();
  for (const candidate of attributeCandidates) {
    if (candidate.deviceId) {
      if (devicesWithSensor.has(candidate.deviceId) || devicesWithAttribute.has(candidate.deviceId)) continue;
      devicesWithAttribute.add(candidate.deviceId);
    }
    rows.push(candidate);
  }

  for (const row of rows) {
    row.quiet = row.status !== 'unavailable' && row.lastActivityMs !== undefined && now - row.lastActivityMs > QUIET_AFTER_MS;
  }

  return rows.sort(
    (left, right) =>
      BATTERY_STATUS_ORDER[left.status] - BATTERY_STATUS_ORDER[right.status] ||
      (left.level ?? 101) - (right.level ?? 101) ||
      left.title.localeCompare(right.title),
  );
}

/* ------------------------------------------------------------------ */
/* Integrations and devices that do not answer                          */
/* ------------------------------------------------------------------ */

// Home Assistant tried and failed: nothing from the integration works.
const FAILED_ENTRY_STATES = new Set(['setup_error', 'setup_retry', 'migration_error']);
// Not running, without Home Assistant calling it a failure.
const STOPPED_ENTRY_STATES = new Set(['not_loaded', 'failed_unload']);

export type FailingIntegration = {
  entryId: string;
  domain: string;
  label: string;
  title: string;
  state: string;
  reason?: string;
  reasonKey?: string;
  severity: HealthSeverity;
  /** Devices whose entities are unavailable because of it, by name. */
  deviceNames: string[];
  unavailableEntityCount: number;
};

export type UnavailableEntity = { entityId: string; name: string };

export type UnavailableDevice = {
  key: string;
  /** Absent for the entities of an integration that belong to no device. */
  deviceId?: string;
  name?: string;
  areaName?: string;
  unavailable: UnavailableEntity[];
  /** The device's own entities (no diagnostics, settings or hidden ones). */
  total: number;
  /** Every one of them is unavailable: the device does not answer at all. */
  whole: boolean;
  sinceMs?: number;
  /** The earliest unavailable entity went unavailable when Home Assistant started. */
  sinceStartup: boolean;
  /** Only a media player (and its buttons) does not answer: a TV or speaker that is off. */
  mediaOnly: boolean;
  severity: HealthSeverity;
};

// A player's companion buttons ("favourite current song") go with it.
const MEDIA_COMPANION_DOMAINS = new Set(['media_player', 'button']);

/**
 * TVs, speakers and Cast or Music Assistant players are unavailable whenever
 * they are switched off, which is normal use: listed, never counted.
 */
function isMediaOnly(lookups: Lookups, deviceId: string | undefined, entityIds: string[]) {
  if (!entityIds.every((entityId) => MEDIA_COMPANION_DOMAINS.has(domainOf(entityId)))) return false;
  if (entityIds.some((entityId) => domainOf(entityId) === 'media_player')) return true;
  // Only buttons: still a player when the device has one, even a hidden one.
  return Boolean(deviceId && (lookups.entityIdsByDevice.get(deviceId) ?? []).some((id) => domainOf(id) === 'media_player'));
}

export type UnavailableIntegrationGroup = {
  domain: string;
  label: string;
  devices: UnavailableDevice[];
};

export type UnavailableReport = {
  integrations: FailingIntegration[];
  groups: UnavailableIntegrationGroup[];
};

/** The config entries that need attention: not disabled, not an ignored discovery, not running. */
export function failingIntegrations(entries: HaConfigEntry[] | null | undefined): FailingIntegration[] {
  return (entries ?? [])
    .filter((entry) => !entry.disabledBy && entry.source !== 'ignore')
    .filter((entry) => FAILED_ENTRY_STATES.has(entry.state) || STOPPED_ENTRY_STATES.has(entry.state))
    .map((entry) => ({
      entryId: entry.entryId,
      domain: entry.domain,
      label: integrationLabel(entry.domain),
      title: entry.title,
      state: entry.state,
      reason: entry.reason,
      reasonKey: entry.reasonKey,
      severity: FAILED_ENTRY_STATES.has(entry.state) ? ('critical' as const) : ('warning' as const),
      deviceNames: [],
      unavailableEntityCount: 0,
    }));
}

/**
 * Unavailable entities by integration and device. Entities of hidden or
 * disabled rows, of disabled devices, diagnostics and settings are left out:
 * a Zigbee bulb's firmware entity being unavailable says nothing about the
 * bulb. A device whose integration failed to load is listed under that
 * integration, not again on its own.
 */
export function buildUnavailableReport(input: HouseHealthInput, lookups = buildLookups(input)): UnavailableReport {
  const integrations = failingIntegrations(input.configEntries);
  const failingById = new Map(integrations.map((integration) => [integration.entryId, integration]));
  const byDevice = new Map<string, { domain: string; deviceId?: string; entities: Array<UnavailableEntity & { since?: number }> }>();

  for (const [entityId, entity] of Object.entries(input.states)) {
    if (normalize(entity.state) !== 'unavailable') continue;
    const entry = lookups.registryByEntity.get(entityId);
    const device = entry?.deviceId ? lookups.deviceById.get(entry.deviceId) : undefined;
    if (!isShown(entry, device) || isSupportEntity(entry)) continue;

    const failing =
      (entry?.configEntryId ? failingById.get(entry.configEntryId) : undefined) ??
      device?.configEntries?.map((id) => failingById.get(id)).find(Boolean);
    if (failing) {
      failing.unavailableEntityCount += 1;
      const name = deviceName(device);
      if (name && !failing.deviceNames.includes(name)) failing.deviceNames.push(name);
      continue;
    }

    const domain = entry?.platform ?? domainOf(entityId);
    const key = entry?.deviceId ? `device:${entry.deviceId}` : `standalone:${domain}`;
    const group = byDevice.get(key) ?? { domain, deviceId: entry?.deviceId, entities: [] };
    group.entities.push({ entityId, name: entityName(entityId, entity, entry), since: lastChangedOf(entity) });
    byDevice.set(key, group);
  }

  const groups = new Map<string, UnavailableIntegrationGroup>();
  for (const [key, group] of byDevice) {
    const device = group.deviceId ? lookups.deviceById.get(group.deviceId) : undefined;
    const ownEntityIds = group.deviceId
      ? (lookups.entityIdsByDevice.get(group.deviceId) ?? []).filter((entityId) => {
          const entry = lookups.registryByEntity.get(entityId);
          return entityId in input.states && isShown(entry, device) && !isSupportEntity(entry);
        })
      : [];
    const total = group.deviceId ? Math.max(ownEntityIds.length, group.entities.length) : group.entities.length;
    const whole = group.deviceId ? group.entities.length >= total : true;
    const sinceValues = group.entities.map((entity) => entity.since).filter((value): value is number => value !== undefined);
    const sinceMs = sinceValues.length > 0 ? Math.min(...sinceValues) : undefined;
    // A group only exists once an entity was pushed to it.
    const firstEntity = group.entities[0]!;
    const firstEntry = lookups.registryByEntity.get(firstEntity.entityId);
    const mediaOnly = isMediaOnly(lookups, group.deviceId, group.entities.map((entity) => entity.entityId));
    const row: UnavailableDevice = {
      key,
      deviceId: group.deviceId,
      name: deviceName(device) ?? (group.deviceId ? firstEntity.name : undefined),
      areaName: group.deviceId ? areaNameFor(lookups, undefined, device) ?? areaNameFor(lookups, firstEntry, device) : undefined,
      unavailable: group.entities
        .map(({ entityId, name }) => ({ entityId, name }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      total,
      whole,
      sinceMs,
      sinceStartup: isRestoredAtStartup(sinceMs, input.startup),
      mediaOnly,
      // Some entities of a working device (a phone's kiosk sensors) and a
      // player that is off are shown but not counted; a device that answers
      // nothing else is.
      severity: whole && !mediaOnly ? 'warning' : 'info',
    };
    const integrationGroup = groups.get(group.domain) ?? { domain: group.domain, label: integrationLabel(group.domain), devices: [] };
    integrationGroup.devices.push(row);
    groups.set(group.domain, integrationGroup);
  }

  const severityRank = (device: UnavailableDevice) => (device.severity === 'warning' ? 0 : 1);
  const sortedGroups = [...groups.values()].map((group) => ({
    ...group,
    devices: group.devices.sort(
      (left, right) =>
        severityRank(left) - severityRank(right) ||
        // Devices before the integration's entities that belong to none.
        Number(!left.deviceId) - Number(!right.deviceId) ||
        (left.name ?? '').localeCompare(right.name ?? ''),
    ),
  }));
  sortedGroups.sort((left, right) => {
    const leftWhole = left.devices.filter((device) => device.severity === 'warning').length;
    const rightWhole = right.devices.filter((device) => device.severity === 'warning').length;
    return rightWhole - leftWhole || left.label.localeCompare(right.label);
  });

  return {
    integrations: integrations.sort(
      (left, right) =>
        (left.severity === 'critical' ? 0 : 1) - (right.severity === 'critical' ? 0 : 1) ||
        left.label.localeCompare(right.label),
    ),
    groups: sortedGroups,
  };
}

/* ------------------------------------------------------------------ */
/* Zigbee                                                              */
/* ------------------------------------------------------------------ */

export type ZigbeeLink = 'weak' | 'fair' | 'good' | 'unknown';
export type ZigbeeSortKey = 'lqi' | 'rssi' | 'lastSeen' | 'name';

export type ZigbeeRow = {
  ieee: string;
  name: string;
  deviceId?: string;
  areaName?: string;
  role: ZhaDeviceRole;
  power: ZhaPowerSource;
  lqi: number | null;
  rssi: number | null;
  lastSeenMs?: number;
  available: boolean;
  link: ZigbeeLink;
};

export type ZigbeeReport = {
  coordinator?: ZigbeeRow;
  devices: ZigbeeRow[];
};

export function classifyLqi(lqi: number | null): ZigbeeLink {
  if (lqi === null) return 'unknown';
  if (lqi < LQI_WEAK_BELOW) return 'weak';
  if (lqi < LQI_FAIR_BELOW) return 'fair';
  return 'good';
}

export function buildZigbeeReport(devices: ZhaDevice[], areas: HealthArea[] = []): ZigbeeReport {
  const areaNameById = new Map(areas.map((area) => [area.area_id, area.name]));
  const rows = devices.map((device): ZigbeeRow => ({
    ieee: device.ieee,
    name: device.name,
    deviceId: device.deviceId,
    areaName: device.areaId ? areaNameById.get(device.areaId) : undefined,
    role: device.role,
    power: device.power,
    lqi: device.lqi,
    rssi: device.rssi,
    lastSeenMs: device.lastSeenMs,
    available: device.available,
    link: classifyLqi(device.lqi),
  }));
  // The coordinator hears itself: its LQI of 255 and RSSI of 0 mean nothing.
  const coordinator = rows.find((row) => row.role === 'coordinator');
  return {
    coordinator,
    devices: sortZigbeeRows(rows.filter((row) => row !== coordinator), 'lqi'),
  };
}

function compareMissingLast(left: number | null | undefined, right: number | null | undefined) {
  if (left === null || left === undefined) return right === null || right === undefined ? 0 : 1;
  if (right === null || right === undefined) return -1;
  return left - right;
}

/**
 * Weakest first: a device that does not answer, then the lowest LQI or RSSI,
 * or the longest silence. A value never measured goes after the measured ones.
 */
export function sortZigbeeRows(rows: ZigbeeRow[], key: ZigbeeSortKey): ZigbeeRow[] {
  const byName = (left: ZigbeeRow, right: ZigbeeRow) => left.name.localeCompare(right.name);
  const unavailableFirst = (left: ZigbeeRow, right: ZigbeeRow) => Number(left.available) - Number(right.available);
  return [...rows].sort((left, right) => {
    if (key === 'name') return byName(left, right);
    const availability = unavailableFirst(left, right);
    if (availability !== 0) return availability;
    if (key === 'lqi') return compareMissingLast(left.lqi, right.lqi) || byName(left, right);
    if (key === 'rssi') return compareMissingLast(left.rssi, right.rssi) || byName(left, right);
    // Never seen is the longest silence of all.
    const leftSeen = left.lastSeenMs ?? Number.NEGATIVE_INFINITY;
    const rightSeen = right.lastSeenMs ?? Number.NEGATIVE_INFINITY;
    return leftSeen - rightSeen || byName(left, right);
  });
}

/* ------------------------------------------------------------------ */
/* The house's own Zigbee recovery helpers, when it has them            */
/* ------------------------------------------------------------------ */

export type ZigbeeRecovery = {
  coordinatorEntityId?: string;
  coordinatorHealth: 'ok' | 'problem' | 'unknown';
  coordinatorSinceMs?: number;
  lastResetEntityId?: string;
  lastResetMs?: number;
};

/**
 * A binary sensor that says whether the Zigbee coordinator is down and a
 * date helper holding its last automatic reset, found by what they are
 * called (systemSensors.ts), never by a fixed entity id. Null when the house
 * has neither.
 */
export function buildZigbeeRecovery(
  states: HaEntityStateMap,
  entityRegistry: HaEntityRegistryEntry[] = [],
): ZigbeeRecovery | null {
  const matches = pickSystemSensors(states, entityRegistry).filter(
    (match) => match.kind === 'zigbeeCoordinator' || match.kind === 'zigbeeLastReset',
  );
  const coordinator = pickPreferredSensor(matches, 'zigbeeCoordinator');
  const lastReset = pickPreferredSensor(matches, 'zigbeeLastReset');
  if (!coordinator && !lastReset) return null;
  return {
    coordinatorEntityId: coordinator?.entityId,
    coordinatorHealth: coordinator ? binaryHealth(coordinator) : 'unknown',
    coordinatorSinceMs: coordinator ? lastChangedOf(coordinator.entity) : undefined,
    lastResetEntityId: lastReset?.entityId,
    lastResetMs: lastReset ? resolveTimestampMs(lastReset.entity) ?? undefined : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Updates                                                             */
/* ------------------------------------------------------------------ */

export type UpdateRow = {
  entityId: string;
  title: string;
  installed?: string;
  latest?: string;
  inProgress: boolean;
};

export function collectAvailableUpdates(input: HouseHealthInput, lookups = buildLookups(input)): UpdateRow[] {
  return Object.entries(input.states)
    .filter(([entityId, entity]) => domainOf(entityId) === 'update' && normalize(entity.state) === 'on')
    .filter(([entityId]) => {
      const entry = lookups.registryByEntity.get(entityId);
      return isShown(entry, entry?.deviceId ? lookups.deviceById.get(entry.deviceId) : undefined);
    })
    .map(([entityId, entity]) => {
      const attributes = entity.rawAttributes ?? {};
      return {
        entityId,
        title: text(attributes.title) || entityName(entityId, entity, lookups.registryByEntity.get(entityId)),
        installed: text(attributes.installed_version) || undefined,
        latest: text(attributes.latest_version) || undefined,
        inProgress: attributes.in_progress === true || typeof attributes.update_percentage === 'number',
      };
    })
    .sort((left, right) => left.title.localeCompare(right.title));
}

/* ------------------------------------------------------------------ */
/* The whole report and its count                                     */
/* ------------------------------------------------------------------ */

export type HouseHealthIssue = { id: string; section: HouseHealthSection; severity: HealthSeverity };

export type SectionCount = { critical: number; warning: number; info: number };

export type HouseHealthSummary = {
  /** critical + warning: what the page says "needs attention". */
  attentionCount: number;
  criticalCount: number;
  warningCount: number;
  sections: Record<HouseHealthSection, SectionCount>;
  /** The critical issues' ids, sorted: what the inbox item is about. */
  criticalIds: string[];
};

export type HouseHealthReport = {
  batteries: BatteryRow[];
  unavailable: UnavailableReport;
  /** Null when the Zigbee network could not be read. */
  zigbee: ZigbeeReport | null;
  recovery: ZigbeeRecovery | null;
  updates: UpdateRow[];
  issues: HouseHealthIssue[];
  summary: HouseHealthSummary;
};

function collectIssues(
  batteries: BatteryRow[],
  unavailable: UnavailableReport,
  zigbee: ZigbeeReport | null,
  recovery: ZigbeeRecovery | null,
  updates: UpdateRow[],
): HouseHealthIssue[] {
  const issues: HouseHealthIssue[] = [];
  for (const battery of batteries) {
    if (battery.status === 'critical') issues.push({ id: `battery:${battery.entityId}`, section: 'batteries', severity: 'critical' });
    else if (battery.status === 'low') issues.push({ id: `battery:${battery.entityId}`, section: 'batteries', severity: 'warning' });
    else if (battery.quiet) issues.push({ id: `battery-quiet:${battery.entityId}`, section: 'batteries', severity: 'info' });
  }
  for (const integration of unavailable.integrations) {
    issues.push({ id: `integration:${integration.entryId}`, section: 'integrations', severity: integration.severity });
  }
  for (const group of unavailable.groups) {
    for (const device of group.devices) {
      issues.push({ id: `device:${device.key}`, section: 'devices', severity: device.severity });
    }
  }
  // A stopped coordinator is the whole Zigbee network. When the ZHA entry
  // itself is listed as failing, that is the same problem and counts once.
  const zhaEntryFailing = unavailable.integrations.some((integration) => integration.domain === 'zha');
  if (recovery?.coordinatorHealth === 'problem' && !zhaEntryFailing) {
    issues.push({ id: 'zigbee:coordinator', section: 'zigbee', severity: 'critical' });
  }
  // Zigbee devices that do not answer are already counted by their
  // entities; weak links are a hint.
  for (const device of zigbee?.devices ?? []) {
    if (!device.available) issues.push({ id: `zigbee:${device.ieee}:offline`, section: 'zigbee', severity: 'info' });
    else if (device.link === 'weak') issues.push({ id: `zigbee:${device.ieee}:weak`, section: 'zigbee', severity: 'info' });
  }
  for (const update of updates) {
    issues.push({ id: `update:${update.entityId}`, section: 'updates', severity: 'info' });
  }
  return issues;
}

export function summarizeIssues(issues: HouseHealthIssue[]): HouseHealthSummary {
  const empty = (): SectionCount => ({ critical: 0, warning: 0, info: 0 });
  const sections: Record<HouseHealthSection, SectionCount> = {
    batteries: empty(),
    devices: empty(),
    integrations: empty(),
    zigbee: empty(),
    updates: empty(),
  };
  for (const issue of issues) sections[issue.section][issue.severity] += 1;
  const criticalIds = issues
    .filter((issue) => issue.severity === 'critical')
    .map((issue) => issue.id)
    .sort();
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    attentionCount: criticalIds.length + warningCount,
    criticalCount: criticalIds.length,
    warningCount,
    sections,
    criticalIds,
  };
}

export function buildHouseHealthReport(input: HouseHealthInput): HouseHealthReport {
  const lookups = buildLookups(input);
  const batteries = buildBatteryRows(input, lookups);
  const unavailable = buildUnavailableReport(input, lookups);
  const zigbee = input.zhaDevices ? buildZigbeeReport(input.zhaDevices, input.areas) : null;
  const recovery = buildZigbeeRecovery(input.states, input.entityRegistry);
  const updates = collectAvailableUpdates(input, lookups);
  const issues = collectIssues(batteries, unavailable, zigbee, recovery, updates);
  return { batteries, unavailable, zigbee, recovery, updates, issues, summary: summarizeIssues(issues) };
}

/**
 * The count alone, for the Settings row and the Activity inbox. It never
 * needs the Zigbee list: nothing only zha/devices knows is counted, so the
 * count is the page's whether or not the viewer may read the network.
 */
export function buildHouseHealthSummary(input: Omit<HouseHealthInput, 'zhaDevices'>): HouseHealthSummary {
  return buildHouseHealthReport({ ...input, zhaDevices: null }).summary;
}
