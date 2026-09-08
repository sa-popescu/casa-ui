import { useEffect, useMemo, useState } from 'react';
import type { MockEntityStateMap } from '../types/ha';

const STORAGE_KEY = 'ha.dashboard.consumption.config.v1';

export type ConsumptionCardId = 'electricity' | 'water' | 'gas' | 'trend';

export type ConsumptionEntityConfig = {
  solarPowerEntityId: string;
  gridPowerEntityId: string;
  homePowerEntityId: string;
  solarMixEntityId: string;
  batteryPowerEntityId: string;
  batterySocEntityId: string;
  evSocEntityId: string;
  evPowerEntityId: string;
  waterCurrentEntityId: string;
  waterGoalEntityId: string;
  waterRainRecoveryEntityId: string;
  gasTodayEntityId: string;
};

/**
 * Every field is nullable on purpose. `null` means "no entity is configured for
 * this reading, or the configured entity is missing/unavailable in Home
 * Assistant". The dashboard renders an empty placeholder for a null, so an
 * installation without meters can never be mistaken for a working one.
 */
export type ConsumptionDashboardData = {
  solarPowerKw: number | null;
  gridPowerKw: number | null;
  homePowerKw: number | null;
  batterySocPct: number | null;
  batteryPowerKw: number | null;
  evSocPct: number | null;
  evPowerKw: number | null;
  solarMixPct: number | null;
  waterCurrentLiters: number | null;
  waterGoalLiters: number | null;
  waterRainRecoveryLitersPerMin: number | null;
  gasTodayCubicMeters: number | null;
};

/**
 * Suggested entity ids for a common Home Assistant energy setup. They are only
 * starting points: when no entity with that id exists the reading resolves to
 * null, exactly as an empty field would. The EV fields start empty because
 * there is no widely shared naming convention for them.
 */
const DEFAULT_CONSUMPTION_CONFIG: ConsumptionEntityConfig = {
  solarPowerEntityId: 'sensor.solar_power_kw',
  gridPowerEntityId: 'sensor.grid_power_kw',
  homePowerEntityId: 'sensor.home_power_kw',
  solarMixEntityId: 'sensor.solar_mix_percent',
  batteryPowerEntityId: 'sensor.battery_power_kw',
  batterySocEntityId: 'sensor.battery_soc',
  evSocEntityId: '',
  evPowerEntityId: '',
  waterCurrentEntityId: 'sensor.water_today_liters',
  waterGoalEntityId: 'input_number.water_daily_goal_liters',
  waterRainRecoveryEntityId: 'sensor.water_rain_recovery_lpm',
  gasTodayEntityId: 'sensor.gas_today_m3',
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function toFiniteNumber(value: unknown): number | undefined {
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

/**
 * Keeps a field the user deliberately cleared cleared. Only a missing or
 * non-string value falls back to the suggested entity id; an empty string is a
 * decision ("I have no such sensor") and must survive a reload.
 */
function normalizeConfigValue(value: unknown, fallback: string) {
  if (typeof value !== 'string') {
    return fallback;
  }
  return value.trim();
}

/**
 * Reads one numeric measurement. Returns null whenever there is nothing real to
 * show: no entity id configured, the entity is unknown to Home Assistant, or
 * its state is not a number (`unavailable`, `unknown`, an empty string).
 */
function resolveNumericValue(states: MockEntityStateMap, entityId: string): number | null {
  const normalizedId = entityId.trim();
  if (!normalizedId) {
    return null;
  }

  const entity = states[normalizedId];
  if (!entity) {
    return null;
  }

  const directValue =
    toFiniteNumber(entity.numericValue) ??
    toFiniteNumber(entity.currentValue) ??
    toFiniteNumber(entity.targetValue) ??
    toFiniteNumber(entity.brightness);
  if (directValue !== undefined) {
    return directValue;
  }

  return toFiniteNumber(entity.state) ?? null;
}

function readStoredConfig() {
  if (typeof window === 'undefined') {
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ConsumptionEntityConfig>;
    return {
      solarPowerEntityId: normalizeConfigValue(parsed.solarPowerEntityId, DEFAULT_CONSUMPTION_CONFIG.solarPowerEntityId),
      gridPowerEntityId: normalizeConfigValue(parsed.gridPowerEntityId, DEFAULT_CONSUMPTION_CONFIG.gridPowerEntityId),
      homePowerEntityId: normalizeConfigValue(parsed.homePowerEntityId, DEFAULT_CONSUMPTION_CONFIG.homePowerEntityId),
      solarMixEntityId: normalizeConfigValue(parsed.solarMixEntityId, DEFAULT_CONSUMPTION_CONFIG.solarMixEntityId),
      batteryPowerEntityId: normalizeConfigValue(parsed.batteryPowerEntityId, DEFAULT_CONSUMPTION_CONFIG.batteryPowerEntityId),
      batterySocEntityId: normalizeConfigValue(parsed.batterySocEntityId, DEFAULT_CONSUMPTION_CONFIG.batterySocEntityId),
      evSocEntityId: normalizeConfigValue(parsed.evSocEntityId, DEFAULT_CONSUMPTION_CONFIG.evSocEntityId),
      evPowerEntityId: normalizeConfigValue(parsed.evPowerEntityId, DEFAULT_CONSUMPTION_CONFIG.evPowerEntityId),
      waterCurrentEntityId: normalizeConfigValue(parsed.waterCurrentEntityId, DEFAULT_CONSUMPTION_CONFIG.waterCurrentEntityId),
      waterGoalEntityId: normalizeConfigValue(parsed.waterGoalEntityId, DEFAULT_CONSUMPTION_CONFIG.waterGoalEntityId),
      waterRainRecoveryEntityId: normalizeConfigValue(parsed.waterRainRecoveryEntityId, DEFAULT_CONSUMPTION_CONFIG.waterRainRecoveryEntityId),
      gasTodayEntityId: normalizeConfigValue(parsed.gasTodayEntityId, DEFAULT_CONSUMPTION_CONFIG.gasTodayEntityId),
    };
  } catch {
    return DEFAULT_CONSUMPTION_CONFIG;
  }
}

export function createConsumptionDashboardData(
  config: ConsumptionEntityConfig,
  states: MockEntityStateMap,
): ConsumptionDashboardData {
  const solarPowerKw = resolveNumericValue(states, config.solarPowerEntityId);
  const gridPowerKw = resolveNumericValue(states, config.gridPowerEntityId);
  const homePowerKw = resolveNumericValue(states, config.homePowerEntityId);
  const waterCurrentLiters = resolveNumericValue(states, config.waterCurrentEntityId);
  const waterGoalLitersRaw = resolveNumericValue(states, config.waterGoalEntityId);
  const waterRainRecoveryRaw = resolveNumericValue(states, config.waterRainRecoveryEntityId);
  const gasTodayCubicMeters = resolveNumericValue(states, config.gasTodayEntityId);
  const solarMixRaw = resolveNumericValue(states, config.solarMixEntityId);
  const batterySocRaw = resolveNumericValue(states, config.batterySocEntityId);
  const batteryPowerKw = resolveNumericValue(states, config.batteryPowerEntityId);
  const evSocRaw = resolveNumericValue(states, config.evSocEntityId);
  const evPowerKw = resolveNumericValue(states, config.evPowerEntityId);

  // A sensor reporting the solar share as a 0-1 fraction is normalised to a
  // percentage; anything already on a 0-100 scale is left alone.
  const solarMixPct =
    solarMixRaw === null
      ? null
      : clamp(Math.round(solarMixRaw >= 0 && solarMixRaw <= 1 ? solarMixRaw * 100 : solarMixRaw), 0, 100);

  return {
    solarPowerKw,
    gridPowerKw,
    homePowerKw,
    batterySocPct: batterySocRaw === null ? null : clamp(Math.round(batterySocRaw), 0, 100),
    batteryPowerKw,
    evSocPct: evSocRaw === null ? null : clamp(Math.round(evSocRaw), 0, 100),
    evPowerKw,
    solarMixPct,
    waterCurrentLiters,
    waterGoalLiters: waterGoalLitersRaw === null ? null : Math.max(0, waterGoalLitersRaw),
    waterRainRecoveryLitersPerMin: waterRainRecoveryRaw === null ? null : Math.max(0, waterRainRecoveryRaw),
    gasTodayCubicMeters,
  };
}

/**
 * What an installation without any configured meter starts from: nothing is
 * known, so nothing is shown. There is deliberately no set of sample values.
 */
export const EMPTY_CONSUMPTION_DATA: ConsumptionDashboardData = {
  solarPowerKw: null,
  gridPowerKw: null,
  homePowerKw: null,
  batterySocPct: null,
  batteryPowerKw: null,
  evSocPct: null,
  evPowerKw: null,
  solarMixPct: null,
  waterCurrentLiters: null,
  waterGoalLiters: null,
  waterRainRecoveryLitersPerMin: null,
  gasTodayCubicMeters: null,
};

export function hasAnyConsumptionReading(data: ConsumptionDashboardData) {
  return Object.values(data).some((value) => value !== null);
}

/**
 * Self-sufficiency: the share of what the house is drawing right now that is
 * not imported from the grid. A positive grid reading is an import and a
 * negative one an export, so only the positive part is subtracted. It needs
 * both a home and a grid reading, and a home draw above zero to divide by.
 */
export function deriveSelfSufficiencyPct(data: ConsumptionDashboardData): number | null {
  const { homePowerKw, gridPowerKw } = data;
  if (homePowerKw === null || gridPowerKw === null || homePowerKw <= 0) {
    return null;
  }
  const importedKw = Math.max(0, gridPowerKw);
  return clamp(Number((((homePowerKw - importedKw) / homePowerKw) * 100).toFixed(1)), 0, 100);
}

/**
 * Solar mix: the configured percentage sensor when there is one. Otherwise the
 * share of the current home draw the panels can cover, which is what a solar
 * and a home power reading together actually say.
 */
export function deriveSolarMixPct(data: ConsumptionDashboardData): number | null {
  if (data.solarMixPct !== null) {
    return data.solarMixPct;
  }
  const { solarPowerKw, homePowerKw } = data;
  if (solarPowerKw === null || homePowerKw === null || homePowerKw <= 0) {
    return null;
  }
  return clamp(Math.round((Math.min(solarPowerKw, homePowerKw) / homePowerKw) * 100), 0, 100);
}

export function useConsumptionConfig() {
  const [config, setConfig] = useState<ConsumptionEntityConfig>(readStoredConfig);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }, [config]);

  const updateConfigField = (field: keyof ConsumptionEntityConfig, value: string) => {
    setConfig((current) => ({
      ...current,
      [field]: value.trim(),
    }));
  };

  const resetConfig = () => {
    setConfig(DEFAULT_CONSUMPTION_CONFIG);
  };

  const memoizedConfig = useMemo(() => config, [config]);

  return {
    config: memoizedConfig,
    updateConfigField,
    resetConfig,
  };
}

export { DEFAULT_CONSUMPTION_CONFIG };
