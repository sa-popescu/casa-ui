// The whole House health report and its count: what the page, the Settings
// row and the Activity inbox all read.

import { collectAvailableUpdates, type UpdateRow } from './availableUpdates';
import { buildBatteryRows, type BatteryRow } from './batteryRows';
import { collectIssues, summarizeIssues, type HouseHealthIssue, type HouseHealthSummary } from './healthIssues';
import { buildLookups } from './healthLookups';
import type { HouseHealthInput } from './healthTypes';
import { buildUnavailableReport } from './unavailableReport';
import type { UnavailableReport } from './unavailableTypes';
import { buildZigbeeRecovery, type ZigbeeRecovery } from './zigbeeRecovery';
import { buildZigbeeReport, type ZigbeeReport } from './zigbeeReport';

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
