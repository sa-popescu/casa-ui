// The kinds of host sensor the System status page knows, the shape of one
// matched entity, and which kinds belong to the machine itself.

import type { HaEntityState } from '../../../types/ha';

/*
 * Picks the Home Assistant entities that describe the host itself for the
 * System status page.
 *
 * A real install carries many look-alikes: every add-on publishes its own
 * "CPU percent" and "Memory percent", a speed test reports a ping of 1 800 000
 * ms when it failed, the router exposes the public address under an "IP" name,
 * and the backup integration has an enum "manager state" next to the real
 * timestamp. Taking the first entity whose name contains "memory" or "ip" is
 * what put an add-on's 6% RAM and the router's public address on the page, so
 * every kind is classified strictly and the candidates are ranked instead.
 *
 * Entity names come from Home Assistant in the owner's language, which is why
 * the word lists below carry English, Italian, French and Romanian wordings.
 * They live in regular expressions and word checks rather than string
 * literals on purpose: they are matched against data, never shown.
 */

export type SystemSensorKind =
  // Host telemetry
  | 'processorUse'
  | 'processorTemperature'
  | 'memoryUsage'
  | 'memoryUse'
  | 'memoryFree'
  | 'diskUsage'
  | 'diskUse'
  | 'diskFree'
  | 'diskTotal'
  | 'swapUsage'
  | 'swapUse'
  | 'load1m'
  | 'load5m'
  | 'load15m'
  | 'uptime'
  | 'networkIn'
  | 'networkOut'
  // Connectivity
  | 'ipAddress'
  | 'publicIp'
  | 'latency'
  | 'internetConnection'
  | 'wanStatus'
  | 'speedDownload'
  | 'speedUpload'
  | 'speedPing'
  // Backups
  | 'backupTimestamp'
  | 'backupNext'
  | 'backupSize'
  | 'backupsStale'
  // Hardware and services
  | 'powerSupply'
  | 'zigbeeCoordinator'
  | 'zigbeeLastReset'
  | 'coreCpu'
  | 'coreMemory'
  | 'osVersion';

export type SystemSensorMatch = {
  entityId: string;
  entity: HaEntityState;
  kind: SystemSensorKind;
  /** Integration that owns the entity, when the entity registry says so. */
  platform?: string;
  /** Higher wins when several entities claim the same kind. */
  score: number;
};

/** Kinds that describe the machine, where System Monitor is the reference source. */
export const HOST_KINDS: ReadonlySet<SystemSensorKind> = new Set<SystemSensorKind>([
  'processorUse',
  'processorTemperature',
  'memoryUsage',
  'memoryUse',
  'memoryFree',
  'diskUsage',
  'diskUse',
  'diskFree',
  'diskTotal',
  'swapUsage',
  'swapUse',
  'load1m',
  'load5m',
  'load15m',
  'uptime',
  'networkIn',
  'networkOut',
]);

/**
 * Kinds the "Refresh sensors" button may poll with `homeassistant.update_entity`.
 * A speed test is left out because polling it runs a full test and burns
 * bandwidth; backups, Zigbee and the Supervisor stats refresh on their own.
 */
export const REFRESHABLE_SYSTEM_KINDS: ReadonlySet<SystemSensorKind> = new Set<SystemSensorKind>([
  ...HOST_KINDS,
  'ipAddress',
  'latency',
]);
