// The host readings of the System page, picked from the classified system
// sensors (the systemSensors folder), and the tones that decide its overall health,
// which the hub's System row shows too. No React here, so the thresholds and
// the unit handling can be tested on their own.

import { binaryHealth, type BinaryHealth } from '../systemSensors/binaryHealth';
import { entityUnit, parseNumericState } from '../systemSensors/sensorEntityRead';
import { pickLatencySensor } from '../systemSensors/sensorLatency';
import { pickPreferredSensor } from '../systemSensors/pickSystemSensors';
import type { SystemSensorKind, SystemSensorMatch } from '../systemSensors/systemSensorKinds';
import { normalizeLower, normalizeText } from '../settingsText';
import { clamp } from '../../../utils/values';

export type MetricTone = 'ok' | 'warn' | 'danger';

export function metricTone(value: number | null, warnAt: number, dangerAt: number): MetricTone {
  if (value === null) {
    return 'ok';
  }
  if (value >= dangerAt) {
    return 'danger';
  }
  if (value >= warnAt) {
    return 'warn';
  }
  return 'ok';
}

/** A sensor's numeric state, or null when there is no sensor or no number. */
export function numericReading(match: SystemSensorMatch | null) {
  return match ? parseNumericState(match.entity) : null;
}

/** The preferred sensor of every kind the System page reads. */
export function pickSystemReadings(systemSensors: SystemSensorMatch[]) {
  const sensorOf = (kind: SystemSensorKind) => pickPreferredSensor(systemSensors, kind);
  const latencyPick = pickLatencySensor(systemSensors);
  return {
    diskUsage: sensorOf('diskUsage'),
    diskFree: sensorOf('diskFree'),
    diskUse: sensorOf('diskUse'),
    diskTotal: sensorOf('diskTotal'),
    memoryUsage: sensorOf('memoryUsage'),
    memoryUse: sensorOf('memoryUse'),
    memoryFree: sensorOf('memoryFree'),
    processorUse: sensorOf('processorUse'),
    processorTemperature: sensorOf('processorTemperature'),
    swapUsage: sensorOf('swapUsage'),
    swapUse: sensorOf('swapUse'),
    uptime: sensorOf('uptime'),
    ipAddress: sensorOf('ipAddress'),
    publicIp: sensorOf('publicIp'),
    networkIn: sensorOf('networkIn'),
    networkOut: sensorOf('networkOut'),
    // The router's WAN link is the next best answer to "is the internet up".
    internetSensor: sensorOf('internetConnection') ?? sensorOf('wanStatus'),
    speedDownload: sensorOf('speedDownload'),
    speedUpload: sensorOf('speedUpload'),
    speedPing: sensorOf('speedPing'),
    backupTimestamp: sensorOf('backupTimestamp'),
    backupNext: sensorOf('backupNext'),
    backupSize: sensorOf('backupSize'),
    backupsStale: sensorOf('backupsStale'),
    powerSupply: sensorOf('powerSupply'),
    zigbeeCoordinator: sensorOf('zigbeeCoordinator'),
    zigbeeLastReset: sensorOf('zigbeeLastReset'),
    coreCpu: sensorOf('coreCpu'),
    coreMemory: sensorOf('coreMemory'),
    osVersionSensor: sensorOf('osVersion'),
    loadAverages: (
      [
        ['load1m', 1],
        ['load5m', 5],
        ['load15m', 15],
      ] as const
    )
      .map(([kind, minutes]) => ({ minutes, value: numericReading(sensorOf(kind)) }))
      .filter((entry): entry is { minutes: 1 | 5 | 15; value: number } => entry.value !== null),
    latencyPick,
    latency: latencyPick?.match ?? null,
  };
}

export type SystemReadings = ReturnType<typeof pickSystemReadings>;

// Used plus free only adds up when both sensors speak the same unit; System
// Monitor reports GiB while the Supervisor's host sensors report GB.
export function derivedUsagePercent(
  used: SystemSensorMatch | null,
  free: SystemSensorMatch | null,
  total: SystemSensorMatch | null,
): number | null {
  const usedValue = used ? parseNumericState(used.entity) : null;
  if (!used || usedValue === null) {
    return null;
  }
  const unit = entityUnit(used.entity);
  const sameUnitValue = (other: SystemSensorMatch | null) =>
    other && entityUnit(other.entity) === unit ? parseNumericState(other.entity) : null;
  const totalValue = sameUnitValue(total);
  const freeValue = sameUnitValue(free);
  const denominator = totalValue ?? (freeValue === null ? null : usedValue + freeValue);
  return denominator && denominator > 0 ? clamp((usedValue / denominator) * 100, 0, 100) : null;
}

/** The telemetry values, their tones and the worst of them. */
export type SystemVitals = {
  cpuValue: number | null;
  tempValue: number | null;
  diskPercent: number | null;
  ramPercent: number | null;
  swapPercent: number | null;
  hasSwap: boolean;
  powerHealth: BinaryHealth | null;
  zigbeeHealth: BinaryHealth | null;
  internetHealth: BinaryHealth | null;
  backupsStaleHealth: BinaryHealth | null;
  cpuTone: MetricTone;
  ramTone: MetricTone;
  tempTone: MetricTone;
  diskTone: MetricTone;
  swapTone: MetricTone;
  worstTone: MetricTone;
  hasSystemTelemetry: boolean;
};

export function readSystemVitals(readings: SystemReadings): SystemVitals {
  const {
    diskUsage,
    diskFree,
    diskUse,
    diskTotal,
    memoryUsage,
    memoryUse,
    memoryFree,
    processorUse,
    processorTemperature,
    swapUsage,
    swapUse,
    internetSensor,
    backupsStale,
    powerSupply,
    zigbeeCoordinator,
  } = readings;
  const cpuValue = numericReading(processorUse);
  const tempValue = numericReading(processorTemperature);
  const diskPercent = numericReading(diskUsage) ?? derivedUsagePercent(diskUse, diskFree, diskTotal);
  const ramPercent = numericReading(memoryUsage) ?? derivedUsagePercent(memoryUse, memoryFree, null);
  const swapPercent = numericReading(swapUsage);
  const swapUseValue = numericReading(swapUse);
  const hasSwap = swapPercent !== null || swapUseValue !== null;

  const powerHealth: BinaryHealth | null = powerSupply ? binaryHealth(powerSupply) : null;
  const zigbeeHealth: BinaryHealth | null = zigbeeCoordinator ? binaryHealth(zigbeeCoordinator) : null;
  const internetHealth: BinaryHealth | null = internetSensor ? binaryHealth(internetSensor) : null;
  const backupsStaleHealth: BinaryHealth | null = backupsStale ? binaryHealth(backupsStale) : null;

  const cpuTone = metricTone(cpuValue, 60, 80);
  const ramTone = metricTone(ramPercent, 75, 90);
  const tempTone = metricTone(tempValue, 70, 82);
  const diskTone = metricTone(diskPercent, 75, 90);
  const swapTone = metricTone(swapPercent, 50, 80);
  // Low voltage and a stopped Zigbee coordinator break the house as surely as
  // a full disk, so they count towards the overall health as well.
  const healthTones: MetricTone[] = [
    cpuTone,
    ramTone,
    tempTone,
    diskTone,
    powerHealth === 'problem' ? 'danger' : 'ok',
    zigbeeHealth === 'problem' ? 'danger' : 'ok',
    internetHealth === 'problem' ? 'warn' : 'ok',
    backupsStaleHealth === 'problem' ? 'warn' : 'ok',
  ];
  const worstTone: MetricTone = healthTones.includes('danger')
    ? 'danger'
    : healthTones.includes('warn')
      ? 'warn'
      : 'ok';
  const hasSystemTelemetry = [cpuValue, ramPercent, tempValue, diskPercent].some(
    (value) => value !== null,
  );

  return {
    cpuValue,
    tempValue,
    diskPercent,
    ramPercent,
    swapPercent,
    hasSwap,
    powerHealth,
    zigbeeHealth,
    internetHealth,
    backupsStaleHealth,
    cpuTone,
    ramTone,
    tempTone,
    diskTone,
    swapTone,
    worstTone,
    hasSystemTelemetry,
  };
}

// Uptime can be exposed either as a boot timestamp (device_class timestamp)
// or as a numeric duration. Normalize both to a boot-time in ms.
export function resolveBootTimeMs(entity: SystemSensorMatch | null): number | null {
  if (!entity) {
    return null;
  }
  const raw = normalizeText(entity.entity.state);
  const deviceClass = normalizeLower(entity.entity.rawAttributes?.device_class);
  const parsedDate = Date.parse(raw);
  if ((deviceClass === 'timestamp' || raw.includes('T')) && Number.isFinite(parsedDate)) {
    return parsedDate;
  }
  const numeric = parseNumericState(entity.entity);
  if (numeric === null) {
    return null;
  }
  const unit = normalizeLower(entity.entity.unit);
  const seconds = unit.startsWith('h')
    ? numeric * 3600
    : unit.startsWith('min') || unit === 'm'
      ? numeric * 60
      : unit.startsWith('d')
        ? numeric * 86400
        : numeric;
  return Date.now() - seconds * 1000;
}

export function resolveHistoryForEntity(historyMap: Record<string, number[]> | undefined, entityId: string | undefined) {
  const normalizedEntityId = entityId?.trim();
  if (!normalizedEntityId) {
    return [];
  }
  const direct = historyMap?.[normalizedEntityId];
  const lower = historyMap?.[normalizedEntityId.toLowerCase()];
  return (direct ?? lower ?? []).filter((value) => Number.isFinite(value));
}
