// The integrations Home Assistant could not load or that are stopped.

import type { HaConfigEntry } from '../houseHealthPayloads';
import { integrationLabel } from './integrationLabel';
import type { FailingIntegration } from './unavailableTypes';

// Home Assistant tried and failed: nothing from the integration works.
const FAILED_ENTRY_STATES = new Set(['setup_error', 'setup_retry', 'migration_error']);
// Not running, without Home Assistant calling it a failure.
const STOPPED_ENTRY_STATES = new Set(['not_loaded', 'failed_unload']);

/** The config entries that need attention: not disabled, not an ignored discovery, not running. */
export function failingIntegrations(entries: HaConfigEntry[] | null | undefined): FailingIntegration[] {
  return (entries ?? [])
    .filter((entry) => !entry.disabledBy && entry.source !== 'ignore')
    .filter((entry) => FAILED_ENTRY_STATES.has(entry.state) || STOPPED_ENTRY_STATES.has(entry.state))
    .map((entry) => ({
      entryId: entry.entryId,
      domain: entry.domain,
      label: integrationLabel(entry.domain),
      title: entry.title,
      state: entry.state,
      reason: entry.reason,
      reasonKey: entry.reasonKey,
      severity: FAILED_ENTRY_STATES.has(entry.state) ? ('critical' as const) : ('warning' as const),
      deviceNames: [],
      unavailableEntityCount: 0,
    }));
}
