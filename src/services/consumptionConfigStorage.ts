/**
 * Where this browser keeps the Consumption configuration: the storage key, the
 * normalisation of a stored blob, and the read and write that never throw.
 */
import { DEFAULT_CONSUMPTION_CONFIG } from './consumptionDefaults';
import type { ConsumptionEntityConfig, MeasuredApplianceConfig } from './consumptionTypes';

/**
 * v2 replaces the solar / grid / battery / EV / water-goal model of v1. A stored
 * v1 blob describes entities this page no longer reads, so the key is bumped
 * rather than migrated: there is nothing in it worth carrying over.
 */
const STORAGE_KEY = 'ha.dashboard.consumption.config.v2';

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

function normalizeStoredAppliance(value: unknown, index: number): MeasuredApplianceConfig | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const raw = value as Partial<MeasuredApplianceConfig>;
  const powerEntityId = typeof raw.powerEntityId === 'string' ? raw.powerEntityId.trim() : '';
  const todayEnergyEntityId = typeof raw.todayEnergyEntityId === 'string' ? raw.todayEnergyEntityId.trim() : '';
  const monthEnergyEntityId = typeof raw.monthEnergyEntityId === 'string' ? raw.monthEnergyEntityId.trim() : '';
  if (!powerEntityId && !todayEnergyEntityId && !monthEnergyEntityId) {
    // A row with no entity at all cannot describe anything; drop it rather than
    // restoring an empty card.
    return null;
  }
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `appliance-${index + 1}`,
    label: typeof raw.label === 'string' ? raw.label.trim() : '',
    powerEntityId,
    todayEnergyEntityId,
    monthEnergyEntityId,
  };
}

export function readStoredConfig(): ConsumptionEntityConfig {
  if (typeof window === 'undefined') {
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    // Private browsing and blocked site data both throw here. The defaults are a
    // working starting point, so this is recoverable.
    console.warn('Consumption configuration could not be read from local storage.', error);
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  if (!raw) {
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ConsumptionEntityConfig>;
    const storedAppliances = Array.isArray(parsed.appliances)
      ? parsed.appliances
          .map((entry, index) => normalizeStoredAppliance(entry, index))
          .filter((entry): entry is MeasuredApplianceConfig => entry !== null)
      : null;

    return {
      buildingAccountEntityId: normalizeConfigValue(
        parsed.buildingAccountEntityId,
        DEFAULT_CONSUMPTION_CONFIG.buildingAccountEntityId,
      ),
      buildingMeterIndexEntityId: normalizeConfigValue(
        parsed.buildingMeterIndexEntityId,
        DEFAULT_CONSUMPTION_CONFIG.buildingMeterIndexEntityId,
      ),
      buildingPaymentsEntityId: normalizeConfigValue(
        parsed.buildingPaymentsEntityId,
        DEFAULT_CONSUMPTION_CONFIG.buildingPaymentsEntityId,
      ),
      // An empty list is a decision ("I removed every plug"), so only a missing
      // or malformed list falls back to the suggested plugs.
      appliances: storedAppliances ?? DEFAULT_CONSUMPTION_CONFIG.appliances,
    };
  } catch (error) {
    console.warn('Consumption configuration was not valid JSON; falling back to the defaults.', error);
    return DEFAULT_CONSUMPTION_CONFIG;
  }
}

export function writeStoredConfig(config: ConsumptionEntityConfig): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (error) {
    // The edit still applies for this session; only persistence is lost.
    console.warn('Consumption configuration could not be saved to local storage.', error);
  }
}
