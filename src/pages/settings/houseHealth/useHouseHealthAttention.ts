import { useCallback, useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useEntityStates } from '../../../hooks/useHaEntities';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import type { HomeAttentionItem } from '../../../components/homeAttention/homeAttentionEngine';
import { buildHouseHealthSummary } from './model/houseHealthReport';
import type { HealthArea } from './model/healthTypes';
import type { HouseHealthSummary } from './model/healthIssues';
import { useConfigEntriesRefresh, useConfigEntriesSnapshot, type HealthApiCaller } from './houseHealthSources';

/** The page's address below the panel. */
export const HOUSE_HEALTH_ROUTE = '/settings/health';
/**
 * The inbox item's id starts with this. It is never "<category>:<entity id>",
 * so the dismissals' pruning cannot mistake it for an entity that left.
 */
export const HOUSE_HEALTH_ATTENTION_PREFIX = 'availability:house-health';

type Counts = Pick<HouseHealthSummary, 'attentionCount' | 'criticalCount'> & { criticalKey: string };

function sameCounts(left: Counts, right: Counts) {
  return (
    left.attentionCount === right.attentionCount &&
    left.criticalCount === right.criticalCount &&
    left.criticalKey === right.criticalKey
  );
}

// FNV-1a: a short, stable name for a set of problems. Only the hash is kept
// with a dismissal (and shared through Home Assistant), never the entity ids.
function hashKey(value: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function countsFromSummary(summary: Pick<HouseHealthSummary, 'attentionCount' | 'criticalCount' | 'criticalIds'>): Counts {
  return {
    attentionCount: summary.attentionCount,
    criticalCount: summary.criticalCount,
    criticalKey: summary.criticalIds.length > 0 ? hashKey(summary.criticalIds.join('\n')) : '',
  };
}

/**
 * The one inbox item, only while something on the page is critical. It is a
 * warning, so it can be snoozed or ignored like the others; its id carries the
 * set of critical problems, so a new one brings it back after an Ignore.
 */
export function buildHouseHealthAttentionItem(
  counts: Counts,
  t: (key: 'houseHealth.attention.title' | 'houseHealth.attention.description', parameters: { count: number }) => string,
): HomeAttentionItem | null {
  if (counts.criticalCount === 0) return null;
  return {
    id: `${HOUSE_HEALTH_ATTENTION_PREFIX}:${counts.criticalKey}`,
    severity: 'warning',
    category: 'availability',
    title: t('houseHealth.attention.title', { count: counts.attentionCount }),
    description: t('houseHealth.attention.description', { count: counts.criticalCount }),
    route: HOUSE_HEALTH_ROUTE,
  };
}

/**
 * The House health count, kept by the shell while Casa UI is open, and the
 * Activity inbox item it becomes when something is critical. The inbox's own
 * items already cover single devices (a card's entity unavailable, a low
 * battery); this one only says how many things the health page lists and
 * opens it, so no device appears there twice.
 */
export function useHouseHealthAttention({
  connected,
  callApi,
  entityRegistry,
  deviceRegistry,
  areas,
}: {
  connected: boolean;
  callApi?: HealthApiCaller | null;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  areas: HealthArea[];
}): HomeAttentionItem | null {
  const { t } = useI18n();
  useConfigEntriesRefresh(connected, callApi);
  const { entries } = useConfigEntriesSnapshot();

  const selectCounts = useCallback(
    (states: HaEntityStateMap): Counts =>
      connected
        ? countsFromSummary(buildHouseHealthSummary({ states, entityRegistry, deviceRegistry, areas, configEntries: entries }))
        : { attentionCount: 0, criticalCount: 0, criticalKey: '' },
    [areas, connected, deviceRegistry, entityRegistry, entries],
  );
  const counts = useEntityStates(selectCounts, sameCounts);

  return useMemo(() => buildHouseHealthAttentionItem(counts, t), [counts, t]);
}
