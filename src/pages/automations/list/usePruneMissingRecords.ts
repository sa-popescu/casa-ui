/**
 * Drops the builder records whose automation Home Assistant no longer has,
 * once they have been missing for a while.
 */
import React from 'react';
import type { AutomationRecord } from '../automationRecordsStore';
import type { BuilderEntry } from '../automationTypes';

// How long a builder record may point at an automation Home Assistant no
// longer has before it is dropped from the list.
const HA_MISSING_GRACE_MS = 60_000;

export function usePruneMissingRecords({
  entries,
  haAutomationCount,
  hasHaSnapshot,
  canManageAutomations,
  updateRecords,
}: {
  entries: BuilderEntry[];
  haAutomationCount: number;
  hasHaSnapshot: boolean;
  canManageAutomations: boolean;
  updateRecords: (updater: (current: AutomationRecord[]) => AutomationRecord[]) => void;
}) {
  // A record whose automation Home Assistant no longer has (deleted in Home
  // Assistant itself) leaves the list after a grace period. Only a writer
  // prunes, and only against a snapshot that has automations at all, so a
  // Home Assistant still starting up cannot empty the shared list.
  const missingSinceRef = React.useRef(new Map<string, number>());
  React.useEffect(() => {
    if (!hasHaSnapshot || !canManageAutomations || haAutomationCount === 0) {
      missingSinceRef.current = new Map();
      return;
    }
    const now = Date.now();
    const next = new Map<string, number>();
    const expired = new Set<string>();
    entries.forEach((entry) => {
      if (entry.ha || !entry.record?.haConfigId) return;
      const since = missingSinceRef.current.get(entry.record.id) ?? now;
      if (now - since >= HA_MISSING_GRACE_MS) expired.add(entry.record.id);
      else next.set(entry.record.id, since);
    });
    missingSinceRef.current = next;
    if (expired.size > 0) {
      updateRecords((current) => current.filter((record) => !expired.has(record.id)));
    }
  }, [canManageAutomations, entries, haAutomationCount, hasHaSnapshot, updateRecords]);
}
