// The thresholds of the House health page, the severities and sections it
// counts by, and what the model is given to work from.

import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../../types/ha';
import type { HomeAssistantStartup } from '../../../../utils/haStartup';
import type { HaConfigEntry, ZhaDevice } from '../houseHealthPayloads';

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
