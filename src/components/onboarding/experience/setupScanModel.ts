// What the setup counts in Home Assistant, as plain functions: the entities
// the panel bridge delivered for the "home found" step, the registry answers
// the scan reduces to its summary, an existing shared configuration reduced
// to what the wizard shows of it, and how a failed scan reads. No React and
// no requests, so the scan's rules can be tested on plain answers.
import type { OnboardingTranslationKey } from '../../../i18n/onboardingTranslations';
import type { SharedHouseConfiguration } from '../../../services/dashboardConfigurationRepository';
import type { HaConnectionStatus } from '../../../services/haConnectionState';
import {
  buildSetupEntityGroupCounts,
  buildSetupEntityGroupCountsFromRegistry,
} from '../../../services/setupEntityGroups';
import type { SetupExistingConfigurationSummary, SetupScanSummary } from '../../../services/setupJourney';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';

export type SharedConfigurationProbeResult =
  | { status: 'found'; document: SharedHouseConfiguration }
  | { status: 'empty' }
  | { status: 'unavailable' }
  /** Home Assistant has no Casa UI integration this app can use. */
  | { status: 'integration_missing' }
  | { status: 'invalid' };

/** A probe that stops the scan with a message instead of a summary. */
export type SharedConfigurationProbeFailure = Extract<
  SharedConfigurationProbeResult,
  { status: 'invalid' | 'unavailable' | 'integration_missing' }
>['status'];

// How many entities the panel bridge has delivered, for the "home found" step.
export function countEntities(states: HaEntityStateMap) {
  return Object.keys(states).length;
}

export function countRegistryEntries(payload: unknown, key: 'entities' | 'devices') {
  if (Array.isArray(payload)) return payload.length;
  if (!payload || typeof payload !== 'object') return 0;
  const list = (payload as Record<string, unknown>)[key];
  return Array.isArray(list) ? list.length : 0;
}

/** What the existing-configuration step shows of a shared configuration found in Home Assistant. */
export function summarizeExistingConfiguration(document: SharedHouseConfiguration): SetupExistingConfigurationSummary {
  return {
    revision: document.revision,
    updatedAt: document.updatedAt,
    sections: document.dashboard.sections.length,
    widgets: document.dashboard.widgets.length,
  };
}

export function sharedConfigurationErrorKey(status: SharedConfigurationProbeFailure): OnboardingTranslationKey {
  return status === 'invalid'
    ? 'scan.error.invalidShared'
    : status === 'integration_missing'
      ? 'scan.error.integrationMissing'
      : 'scan.error.sharedUnavailable';
}

/**
 * The scan's summary from the registry answers and the states in the store.
 * The entity count and groups come from the entity registry, or from the
 * states when it gave none; domains and unavailable entities always come from
 * the states; the areas come from the area registry, or from the areas the
 * connection already knows when it did not answer.
 */
export function buildSetupScanSummary({
  currentUserPayload,
  entityRegistry,
  deviceRegistry,
  areaRegistry,
  entityEntries,
  knownAreaCount,
}: {
  currentUserPayload: unknown;
  entityRegistry: unknown;
  deviceRegistry: unknown;
  areaRegistry: unknown;
  entityEntries: Array<[string, HaEntityState]>;
  knownAreaCount: number;
}): SetupScanSummary {
  const currentUser = currentUserPayload && typeof currentUserPayload === 'object'
    ? currentUserPayload as Record<string, unknown>
    : {};
  const domains: Record<string, number> = {};
  entityEntries.forEach(([entityId]) => {
    const domain = entityId.split('.')[0] || 'other';
    domains[domain] = (domains[domain] ?? 0) + 1;
  });
  const areas = Array.isArray(areaRegistry) ? areaRegistry.length : knownAreaCount;
  const registryGroups = buildSetupEntityGroupCountsFromRegistry(entityRegistry);
  const liveGroups = buildSetupEntityGroupCounts(entityEntries);
  return {
    entities: countRegistryEntries(entityRegistry, 'entities') || entityEntries.length,
    devices: countRegistryEntries(deviceRegistry, 'devices'),
    areas,
    unavailable: entityEntries.filter(([, entity]) => entity.state === 'unavailable').length,
    domains,
    groups: Object.keys(registryGroups).length > 0 ? registryGroups : liveGroups,
    userName: typeof currentUser.name === 'string' ? currentUser.name : undefined,
    canManageHa: currentUser.is_owner === true || currentUser.is_admin === true,
  };
}

/** Whether the scan step shows the way out (retry, back to the connection) instead of its progress. */
export function hasScanConnectionFailed(status: HaConnectionStatus, scanProbeError: string | null) {
  return (
    status === 'error' ||
    status === 'offline' ||
    status === 'reauth_required' ||
    Boolean(scanProbeError)
  );
}

/** A direct connection whose session Home Assistant refused needs a new sign-in, not a retry. */
export function scanRequiresNewAccess(status: HaConnectionStatus, usesPanelConnection: boolean) {
  return !usesPanelConnection && status === 'reauth_required';
}
