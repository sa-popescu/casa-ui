// The Batteries section: every battery reading of the house, lowest first.

import { isRestoredAtStartup } from '../../../../utils/haStartup';
import { lastActivityOf, zhaLastSeenByDevice } from './deviceActivity';
import {
  areaNameFor,
  deviceName,
  domainOf,
  entityName,
  isShown,
  lastChangedOf,
  normalize,
  toNumber,
} from './healthEntityRead';
import { buildLookups } from './healthLookups';
import { BATTERY_CRITICAL_BELOW, BATTERY_LOW_BELOW, QUIET_AFTER_MS, type HouseHealthInput } from './healthTypes';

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
