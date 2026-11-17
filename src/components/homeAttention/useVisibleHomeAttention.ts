import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { sameStringList, useEntityStates } from '../../hooks/useHaEntities';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../types/ha';
import type { Widget } from '../../types/dashboardModels';
import { buildHomeAttentionItems, type HomeAttentionArea, type HomeAttentionItem } from './homeAttentionEngine';
import { useHomeAttentionPreferences } from './homeAttentionPreferences';
import {
  isHomeAttentionItemSuppressed,
  resolveHomeAttentionSnoozeUntil,
  useHomeAttentionSuppressions,
  type HomeAttentionSnoozePreset,
} from './homeAttentionSuppressions';
import { useHomeAttentionSync } from './homeAttentionSync';
import { useHomeAttentionPreferencesSync } from './homeAttentionPreferencesSync';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { buildEnergyAttentionItems, useEnergyAnomalies } from '../../services/energyAttention';
import { useHouseHealthAttention } from '../../pages/settings/houseHealth/useHouseHealthAttention';
import { useConsumableNotices } from './consumableNotices';
import { useNewApplianceNotices } from './newApplianceNotices';

export type VisibleHomeAttentionInput = {
  connected: boolean;
  entityRegistry?: HaEntityRegistryEntry[];
  deviceRegistry?: HaDeviceRegistryEntry[];
  areas?: HomeAttentionArea[];
  widgets?: Widget[];
  // Shares ignored and snoozed alerts, and the attention preferences, through
  // Home Assistant; without it both stay on this device.
  sync?: { callApi?: DashboardHaApiCaller | null; canWrite: boolean; userId: string };
};

function selectEntityIds(states: HaEntityStateMap) {
  return Object.keys(states);
}

function sameAttentionItems(left: HomeAttentionItem[], right: HomeAttentionItem[]) {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.severity === other.severity &&
      item.category === other.category &&
      item.title === other.title &&
      item.description === other.description &&
      item.entityId === other.entityId &&
      item.deviceId === other.deviceId &&
      item.deviceName === other.deviceName &&
      item.areaId === other.areaId &&
      item.areaName === other.areaName &&
      item.activeSince === other.activeSince &&
      item.value === other.value
    );
  });
}

// What needs the household's attention right now: the engine's items, filtered
// by the user's preferences and by what they snoozed or chose to ignore. The
// Home status line and the Activity inbox read the same list, so they can
// never disagree about how many things are wrong. The states are read from the
// store, and the board renders again only when the list itself changes.
export function useVisibleHomeAttention({
  connected,
  entityRegistry = [],
  deviceRegistry = [],
  areas = [],
  widgets = [],
  sync,
}: VisibleHomeAttentionInput) {
  const { locale } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const { preferences } = useHomeAttentionPreferences();
  const { suppressions, suppressItem, suppressItems, pruneSuppressions } = useHomeAttentionSuppressions();
  // Pruning drops the dismissals of items that are gone. Before Home Assistant
  // has sent its states every item is "gone", so pruning then wiped every
  // dismissal on each reload; it waits for a connected, populated snapshot.
  const entityIds = useEntityStates(selectEntityIds, sameStringList);
  const hasStates = connected && entityIds.length > 0;
  const syncOptions = {
    connected: connected && Boolean(sync),
    callApi: sync?.callApi,
    canWrite: sync?.canWrite ?? false,
    userId: sync?.userId ?? '',
  };
  useHomeAttentionSync(syncOptions);
  // The preferences ride on the same connection and the same authority: an
  // administrator's change reaches every member, members only read.
  useHomeAttentionPreferencesSync(syncOptions);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const selectCandidateItems = useCallback(
    (states: HaEntityStateMap) =>
      preferences.enabled
        ? buildHomeAttentionItems({
            connected,
            states,
            entityRegistry,
            deviceRegistry,
            areas,
            widgets,
            now,
            batteryWarningThreshold: preferences.batteryWarningThreshold,
            openingWarningMinutes: preferences.openingWarningMinutes,
            locale,
          }).filter((item) => preferences.categories[item.category])
        : [],
    [areas, connected, deviceRegistry, entityRegistry, locale, now, preferences, widgets],
  );
  const engineItems = useEntityStates(selectCandidateItems, sameAttentionItems);
  // The House health page's count, as one item while something there is
  // critical (pages/settings/houseHealth/useHouseHealthAttention.ts). It goes
  // right after the critical items, which stay first.
  const houseHealthItem = useHouseHealthAttention({
    connected,
    callApi: sync?.callApi,
    entityRegistry,
    deviceRegistry,
    areas,
  });
  // A new appliance, told to administrators; found by a watcher the shell
  // loads apart (compact/equipment/appliances/NewApplianceWatcher.tsx).
  const newApplianceItems = useNewApplianceNotices();
  // A consumable that is due, told to everyone (anyone may say it was
  // replaced); found by compact/equipment/consumables/ConsumableWatcher.tsx.
  const consumableItems = useConsumableNotices();
  const stateItems = useMemo(() => {
    if (!houseHealthItem || !preferences.enabled || !preferences.categories.availability) return engineItems;
    const firstNonCritical = engineItems.findIndex((item) => item.severity !== 'critical');
    const at = firstNonCritical === -1 ? engineItems.length : firstNonCritical;
    return [...engineItems.slice(0, at), houseHealthItem, ...engineItems.slice(at)];
  }, [engineItems, houseHealthItem, preferences]);
  // Unusual energy use comes from Home Assistant's statistics, checked in the
  // background (useEnergyAttentionWatcher), and joins the list as one item.
  const energyAnomalies = useEnergyAnomalies();
  const candidateItems = useMemo(() => {
    if (!connected || !preferences.enabled || !preferences.categories.energy) return stateItems;
    const energyItems = buildEnergyAttentionItems(energyAnomalies, locale);
    return energyItems.length > 0 ? [...stateItems, ...energyItems] : stateItems;
  }, [connected, energyAnomalies, locale, preferences, stateItems]);
  const withNewAppliances = useMemo(() => {
    const appliances = newApplianceItems.length > 0 && preferences.enabled && preferences.categories.configuration ? newApplianceItems : [];
    const consumables = consumableItems.length > 0 && preferences.enabled && preferences.categories.maintenance ? consumableItems : [];
    return appliances.length + consumables.length > 0 ? [...candidateItems, ...consumables, ...appliances] : candidateItems;
  }, [candidateItems, consumableItems, newApplianceItems, preferences]);

  useEffect(() => {
    if (!hasStates) return;
    pruneSuppressions(withNewAppliances, new Set(entityIds), now);
  }, [withNewAppliances, entityIds, hasStates, now, pruneSuppressions]);

  const items = useMemo(
    () => withNewAppliances.filter((item) => !isHomeAttentionItemSuppressed(item, suppressions, now)),
    [withNewAppliances, now, suppressions],
  );

  const snooze = useCallback(
    (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => {
      suppressItem(item, 'snooze', resolveHomeAttentionSnoozeUntil(preset, now));
    },
    [now, suppressItem],
  );

  const ignore = useCallback(
    (item: HomeAttentionItem) => {
      suppressItem(item, 'until_change');
    },
    [suppressItem],
  );

  const ignoreAll = useCallback(() => {
    suppressItems(items, 'until_change');
  }, [items, suppressItems]);

  // Who an Ignore or a Snooze reaches, for the inbox to say so: the household
  // when this user's choices are written to Home Assistant, which takes an
  // administrator and a connection, this device otherwise.
  const dismissalScope: 'household' | 'device' =
    syncOptions.connected && syncOptions.canWrite && Boolean(syncOptions.callApi) ? 'household' : 'device';

  return { items, now, snooze, ignore, ignoreAll, dismissalScope };
}
