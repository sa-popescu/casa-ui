/**
 * The read-only Home Assistant commands the energy insights use, their exact
 * shapes, and parsers for what Home Assistant answers.
 *
 * The same shape checks guard both sides of the panel bridge: the app
 * (validatePanelApiMessage) imports them from here, and the parent in
 * docs/home-assistant-panel-bridge.md repeats them in plain JavaScript.
 * panelBridgeEnergy.test.ts proves the two agree.
 *
 * Payload shapes were checked against Home Assistant 2026.9
 * (homeassistant/components/energy/websocket_api.py and
 * homeassistant/components/recorder/websocket_api.py).
 */

export const ENERGY_PREFS_TYPE = 'energy/get_prefs';
export const ENERGY_INFO_TYPE = 'energy/info';
export const LIST_STATISTIC_IDS_TYPE = 'recorder/list_statistic_ids';
export const STATISTICS_DURING_PERIOD_TYPE = 'recorder/statistics_during_period';

export type StatisticsPeriod = '5minute' | 'hour' | 'day' | 'week' | 'month';
export type StatisticsValueType = 'change' | 'last_reset' | 'max' | 'mean' | 'min' | 'state' | 'sum';

export const STATISTICS_PERIODS: readonly StatisticsPeriod[] = ['5minute', 'hour', 'day', 'week', 'month'];
export const STATISTICS_VALUE_TYPES: readonly StatisticsValueType[] = [
  'change',
  'last_reset',
  'max',
  'mean',
  'min',
  'state',
  'sum',
];
// Only the two unit classes the energy insights convert, to the units they read.
export const STATISTICS_UNITS: Readonly<Record<'energy' | 'power', readonly string[]>> = {
  energy: ['Wh', 'kWh', 'MWh'],
  power: ['W', 'kW'],
};
export const STATISTICS_MAX_IDS = 64;
// An entity id ("sensor.plug_energy") or an external statistic ("tibber:energy_home").
export const STATISTIC_ID_PATTERN = /^[a-z0-9_]{1,64}[.:][a-z0-9_]{1,191}$/;
// An ISO 8601 moment, as Date.prototype.toISOString writes it (or with an offset).
export const STATISTICS_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key));
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && STATISTICS_TIMESTAMP_PATTERN.test(value) && Number.isFinite(Date.parse(value));
}

function isUniqueList(values: readonly unknown[]) {
  return new Set(values).size === values.length;
}

// ---------------------------------------------------------------------------
// Shape checks (the bridge allow-list)
// ---------------------------------------------------------------------------

/** Exactly `{ type: 'energy/get_prefs' }`: the Energy dashboard's configuration. */
export function isValidEnergyPrefsMessage(message: Record<string, unknown>) {
  return message.type === ENERGY_PREFS_TYPE && hasOnlyKeys(message, ['type']);
}

/** Exactly `{ type: 'energy/info' }`: which cost sensors the Energy dashboard created. */
export function isValidEnergyInfoMessage(message: Record<string, unknown>) {
  return message.type === ENERGY_INFO_TYPE && hasOnlyKeys(message, ['type']);
}

/** `{ type }` or `{ type, statistic_type: 'sum' | 'mean' }`. */
export function isValidListStatisticIdsMessage(message: Record<string, unknown>) {
  return (
    message.type === LIST_STATISTIC_IDS_TYPE &&
    hasOnlyKeys(message, ['type', 'statistic_type']) &&
    (message.statistic_type === undefined || message.statistic_type === 'sum' || message.statistic_type === 'mean')
  );
}

/**
 * `{ type, start_time, statistic_ids, period }` with optional `end_time`,
 * `types` and `units`: 1-64 statistic ids, a known period, known value types
 * and only energy and power units. Nothing else, such as `units` for another
 * class, passes.
 */
export function isValidStatisticsDuringPeriodMessage(message: Record<string, unknown>) {
  if (message.type !== STATISTICS_DURING_PERIOD_TYPE) return false;
  if (!hasOnlyKeys(message, ['type', 'start_time', 'end_time', 'statistic_ids', 'period', 'types', 'units'])) {
    return false;
  }
  if (!isTimestamp(message.start_time)) return false;
  if (message.end_time !== undefined) {
    if (!isTimestamp(message.end_time)) return false;
    if (Date.parse(message.end_time) <= Date.parse(message.start_time)) return false;
  }
  const ids = message.statistic_ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > STATISTICS_MAX_IDS || !isUniqueList(ids)) return false;
  if (!ids.every((id) => typeof id === 'string' && STATISTIC_ID_PATTERN.test(id))) return false;
  if (typeof message.period !== 'string' || !STATISTICS_PERIODS.includes(message.period as StatisticsPeriod)) {
    return false;
  }
  if (message.types !== undefined) {
    const types = message.types;
    if (!Array.isArray(types) || types.length < 1 || types.length > STATISTICS_VALUE_TYPES.length) return false;
    if (!isUniqueList(types)) return false;
    if (!types.every((type) => STATISTICS_VALUE_TYPES.includes(type as StatisticsValueType))) return false;
  }
  if (message.units !== undefined) {
    const units = message.units;
    if (!isRecord(units)) return false;
    for (const [unitClass, unit] of Object.entries(units)) {
      // Own keys only: "toString" or "constructor" is not a unit class.
      if (!Object.prototype.hasOwnProperty.call(STATISTICS_UNITS, unitClass)) return false;
      const allowed = STATISTICS_UNITS[unitClass as keyof typeof STATISTICS_UNITS];
      if (typeof unit !== 'string' || !allowed.includes(unit)) return false;
    }
  }
  return true;
}

export const ENERGY_STATISTICS_MESSAGE_TYPES = [
  ENERGY_PREFS_TYPE,
  ENERGY_INFO_TYPE,
  LIST_STATISTIC_IDS_TYPE,
  STATISTICS_DURING_PERIOD_TYPE,
] as const;

/** The one check the bridge runs for any of the four types. */
export function isValidEnergyStatisticsMessage(message: Record<string, unknown>) {
  switch (message.type) {
    case ENERGY_PREFS_TYPE:
      return isValidEnergyPrefsMessage(message);
    case ENERGY_INFO_TYPE:
      return isValidEnergyInfoMessage(message);
    case LIST_STATISTIC_IDS_TYPE:
      return isValidListStatisticIdsMessage(message);
    case STATISTICS_DURING_PERIOD_TYPE:
      return isValidStatisticsDuringPeriodMessage(message);
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

export function buildEnergyPrefsMessage() {
  return { type: ENERGY_PREFS_TYPE };
}

export function buildEnergyInfoMessage() {
  return { type: ENERGY_INFO_TYPE };
}

export function buildListStatisticIdsMessage() {
  return { type: LIST_STATISTIC_IDS_TYPE };
}

/**
 * Energy in kWh and power in W, whatever unit each sensor reports, so sums
 * across sensors are sums of the same unit.
 */
export function buildStatisticsDuringPeriodMessage({
  start,
  end,
  statisticIds,
  period,
}: {
  start: number;
  end: number;
  statisticIds: readonly string[];
  period: StatisticsPeriod;
}) {
  return {
    type: STATISTICS_DURING_PERIOD_TYPE,
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: [...new Set(statisticIds)].sort(),
    period,
    types: ['change', 'mean'],
    units: { energy: 'kWh', power: 'W' },
  };
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

export type StatisticRow = {
  /** Milliseconds since the epoch. */
  start: number;
  end: number;
  /** kWh for an energy statistic (the difference over the row), else null. */
  change: number | null;
  /** W for a power statistic (the time-weighted mean), else null. */
  mean: number | null;
};

export type StatisticRowsById = Record<string, StatisticRow[]>;

function toMilliseconds(value: unknown): number | null {
  // Home Assistant sends milliseconds since 2023.3 and ISO strings before.
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toNumberOrNull(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parseStatisticsResponse(value: unknown): StatisticRowsById {
  if (!isRecord(value)) return {};
  const result: StatisticRowsById = {};
  for (const [statisticId, rows] of Object.entries(value)) {
    if (!STATISTIC_ID_PATTERN.test(statisticId) || !Array.isArray(rows)) continue;
    const parsed: StatisticRow[] = [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const start = toMilliseconds(row.start);
      const end = toMilliseconds(row.end);
      if (start === null || end === null || end <= start) continue;
      parsed.push({ start, end, change: toNumberOrNull(row.change), mean: toNumberOrNull(row.mean) });
    }
    result[statisticId] = parsed.sort((left, right) => left.start - right.start);
  }
  return result;
}

export type StatisticMetadata = {
  statisticId: string;
  unitClass: string | null;
  unit: string | null;
  hasSum: boolean;
  hasMean: boolean;
  name: string | null;
};

export function parseStatisticIdList(value: unknown): StatisticMetadata[] {
  if (!Array.isArray(value)) return [];
  const list: StatisticMetadata[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.statistic_id !== 'string' || !STATISTIC_ID_PATTERN.test(entry.statistic_id)) {
      continue;
    }
    const unit =
      typeof entry.statistics_unit_of_measurement === 'string'
        ? entry.statistics_unit_of_measurement
        : typeof entry.display_unit_of_measurement === 'string'
          ? entry.display_unit_of_measurement
          : null;
    list.push({
      statisticId: entry.statistic_id,
      unitClass: typeof entry.unit_class === 'string' ? entry.unit_class : null,
      unit,
      hasSum: entry.has_sum === true,
      // Since 2025.4 `mean_type` replaces `has_mean`; 0 means none.
      hasMean: entry.has_mean === true || (typeof entry.mean_type === 'number' && entry.mean_type > 0),
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : null,
    });
  }
  return list;
}

export type EnergyPrefsDevice = {
  statConsumption: string;
  name: string | null;
  /** The power sensor of this device, for "right now". */
  statRate: string | null;
  /** The upstream device this one is part of, so it is not counted twice. */
  includedInStat: string | null;
};

export type EnergyPrefs = {
  gridImports: Array<{ statEnergyFrom: string; statCost: string | null }>;
  gridExports: string[];
  gridPower: string[];
  solar: string[];
  batteryOut: string[];
  batteryIn: string[];
  devices: EnergyPrefsDevice[];
};

function statisticIdOrNull(value: unknown) {
  return typeof value === 'string' && STATISTIC_ID_PATTERN.test(value) ? value : null;
}

/**
 * Reads the Energy dashboard's sources. Unknown source types (gas, water) and
 * malformed entries are skipped. Returns null when nothing electrical is
 * configured, which the page treats the same as "no prefs".
 */
export function parseEnergyPrefs(value: unknown): EnergyPrefs | null {
  if (!isRecord(value)) return null;
  const prefs: EnergyPrefs = {
    gridImports: [],
    gridExports: [],
    gridPower: [],
    solar: [],
    batteryOut: [],
    batteryIn: [],
    devices: [],
  };
  const sources = Array.isArray(value.energy_sources) ? value.energy_sources : [];
  for (const source of sources) {
    if (!isRecord(source)) continue;
    if (source.type === 'grid') {
      const flowFrom = Array.isArray(source.flow_from) ? source.flow_from : [];
      for (const flow of flowFrom) {
        const from = isRecord(flow) ? statisticIdOrNull(flow.stat_energy_from) : null;
        if (from) prefs.gridImports.push({ statEnergyFrom: from, statCost: statisticIdOrNull((flow as Record<string, unknown>).stat_cost) });
      }
      const flowTo = Array.isArray(source.flow_to) ? source.flow_to : [];
      for (const flow of flowTo) {
        const to = isRecord(flow) ? statisticIdOrNull(flow.stat_energy_to) : null;
        if (to) prefs.gridExports.push(to);
      }
      // A single-meter grid source written by a newer Home Assistant.
      const directFrom = statisticIdOrNull(source.stat_energy_from);
      if (directFrom) prefs.gridImports.push({ statEnergyFrom: directFrom, statCost: statisticIdOrNull(source.stat_cost) });
      const directTo = statisticIdOrNull(source.stat_energy_to);
      if (directTo) prefs.gridExports.push(directTo);
      const power = Array.isArray(source.power) ? source.power : [];
      for (const entry of power) {
        const rate = isRecord(entry) ? statisticIdOrNull(entry.stat_rate) : null;
        if (rate) prefs.gridPower.push(rate);
      }
    } else if (source.type === 'solar') {
      const from = statisticIdOrNull(source.stat_energy_from);
      if (from) prefs.solar.push(from);
    } else if (source.type === 'battery') {
      const from = statisticIdOrNull(source.stat_energy_from);
      const to = statisticIdOrNull(source.stat_energy_to);
      if (from) prefs.batteryOut.push(from);
      if (to) prefs.batteryIn.push(to);
    }
  }
  const devices = Array.isArray(value.device_consumption) ? value.device_consumption : [];
  for (const device of devices) {
    if (!isRecord(device)) continue;
    const statConsumption = statisticIdOrNull(device.stat_consumption);
    if (!statConsumption) continue;
    prefs.devices.push({
      statConsumption,
      name: typeof device.name === 'string' && device.name.trim() ? device.name.trim() : null,
      statRate: statisticIdOrNull(device.stat_rate),
      includedInStat: statisticIdOrNull(device.included_in_stat),
    });
  }
  const hasAnything =
    prefs.gridImports.length > 0 || prefs.solar.length > 0 || prefs.batteryOut.length > 0 || prefs.devices.length > 0;
  return hasAnything ? prefs : null;
}

/** `cost_sensors` maps an energy statistic to the cost sensor Home Assistant made for it. */
export function parseEnergyInfoCostSensors(value: unknown): Record<string, string> {
  if (!isRecord(value) || !isRecord(value.cost_sensors)) return {};
  const result: Record<string, string> = {};
  for (const [energyId, costId] of Object.entries(value.cost_sensors)) {
    if (STATISTIC_ID_PATTERN.test(energyId) && typeof costId === 'string' && STATISTIC_ID_PATTERN.test(costId)) {
      result[energyId] = costId;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------

export type EnergyRequestFailure = 'not_configured' | 'unsupported' | 'unauthorized' | 'offline' | 'error';

export function describeFailure(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error)) {
    for (const key of ['message', 'error', 'code']) {
      if (typeof error[key] === 'string') return error[key] as string;
    }
  }
  return '';
}

/**
 * "No prefs" is Home Assistant's answer when the Energy dashboard was never
 * set up. "not allowed" comes from a panel file older than these commands.
 */
export function classifyEnergyFailure(error: unknown): EnergyRequestFailure {
  const message = describeFailure(error).toLowerCase();
  if (/no prefs|not_found/.test(message)) return 'not_configured';
  if (/unauthor|forbidden|permission|\b401\b|\b403\b/.test(message)) return 'unauthorized';
  if (/unknown command|not allowed|non ammess|unsupported|not supported|invalid_format/.test(message)) {
    return 'unsupported';
  }
  if (/not available|offline|disconnected|timed out|timeout/.test(message)) return 'offline';
  return 'error';
}
