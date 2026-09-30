import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../types/ha';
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

export type VisibleHomeAttentionInput = {
  connected: boolean;
  states: MockEntityStateMap;
  entityRegistry?: HaEntityRegistryEntry[];
  deviceRegistry?: HaDeviceRegistryEntry[];
  areas?: HomeAttentionArea[];
  widgets?: Widget[];
  // Shares ignored and snoozed alerts, and the attention preferences, through
  // Home Assistant; without it both stay on this device.
  sync?: { callApi?: DashboardHaApiCaller | null; canWrite: boolean; userId: string };
};

// What needs the household's attention right now: the engine's items, filtered
// by the user's preferences and by what they snoozed or chose to ignore. The
// Home status line and the Activity inbox read the same list, so they can
// never disagree about how many things are wrong.
export function useVisibleHomeAttention({
  connected,
  states,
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
  const hasStates = connected && Object.keys(states).length > 0;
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

  const candidateItems = useMemo(
    () =>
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
    [areas, connected, deviceRegistry, entityRegistry, locale, now, preferences, states, widgets],
  );

  useEffect(() => {
    if (!hasStates) return;
    pruneSuppressions(candidateItems, new Set(Object.keys(states)), now);
  }, [candidateItems, hasStates, now, pruneSuppressions, states]);

  const items = useMemo(
    () => candidateItems.filter((item) => !isHomeAttentionItemSuppressed(item, suppressions, now)),
    [candidateItems, now, suppressions],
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
