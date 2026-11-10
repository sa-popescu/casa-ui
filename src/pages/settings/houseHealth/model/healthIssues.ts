// Turns the sections into one list of issues and counts them by severity.

import type { UpdateRow } from './availableUpdates';
import type { BatteryRow } from './batteryRows';
import type { HealthSeverity, HouseHealthSection } from './healthTypes';
import type { UnavailableReport } from './unavailableTypes';
import type { ZigbeeRecovery } from './zigbeeRecovery';
import type { ZigbeeReport } from './zigbeeReport';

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

export function collectIssues(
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
