// The readings the Settings hub's rows report, gathered from the house, the
// shared stores and the page's own state for hubRowsModel.ts to word.

import { useMemo } from 'react';
import type { ProfileHouseMember } from '../../../components/settings/settingsHouseAccessModel';
import type { DeviceHealthSnapshot } from '../../../components/settings/deviceHealthModel';
import { useHomeAttentionPreferences } from '../../../components/homeAttention/homeAttentionPreferences';
import { useWallTabletSettings } from '../../../services/wallTabletSettings';
import type { DashboardAppearanceMode } from '../../../theme/dashboardTheme';
import { buildHouseHealthSummary } from '../houseHealth/model/houseHealthReport';
import { useConfigEntriesSnapshot } from '../houseHealth/houseHealthSources';
import type { SettingsHouse, SettingsProfile } from '../settingsPageTypes';
import { normalizeLower } from '../settingsText';
import type { SystemVitals } from '../system/systemReadingsModel';
import type { HubRowContext } from './hubRowsModel';

export function useHubRowContext({
  house,
  houseMembers,
  profile,
  appearanceMode,
  developerMode,
  deviceHealthSnapshots,
  deviceAreaCandidateCount,
  systemVitals,
  availableUpdateCount,
}: {
  house: SettingsHouse;
  houseMembers: ProfileHouseMember[];
  profile?: SettingsProfile;
  appearanceMode?: DashboardAppearanceMode;
  developerMode: boolean;
  deviceHealthSnapshots: DeviceHealthSnapshot[];
  deviceAreaCandidateCount: number;
  systemVitals: SystemVitals;
  availableUpdateCount: number;
}): HubRowContext {
  const { connected, states, entityRegistry, deviceRegistry, areas } = house;
  const [wallTabletSettings] = useWallTabletSettings();
  const { preferences: attentionPreferences } = useHomeAttentionPreferences();
  // The House health row's count, the one the Activity inbox reads too. Only
  // the hub shows it; the page builds its own full report.
  const houseHealthEntries = useConfigEntriesSnapshot().entries;
  const houseHealthSummary = useMemo(
    () =>
      connected
        ? buildHouseHealthSummary({
            states,
            entityRegistry,
            deviceRegistry,
            areas,
            configEntries: houseHealthEntries,
          })
        : null,
    [areas, deviceRegistry, entityRegistry, states, houseHealthEntries, connected],
  );
  const deviceAttentionCount = deviceHealthSnapshots.filter(
    (device) => device.status === 'warning' || device.status === 'offline',
  ).length;
  const alarmStates = Object.entries(states).filter(([entityId]) =>
    entityId.startsWith('alarm_control_panel.'),
  );
  const armedAlarmCount = alarmStates.filter(([, entity]) =>
    normalizeLower(entity.state).startsWith('armed_'),
  ).length;

  return {
    houseHealthSummary,
    roomCount: areas.length,
    deviceAreaCandidateCount,
    memberCount: houseMembers.length,
    attentionEnabled: attentionPreferences.enabled,
    activeAttentionCategories: Object.values(attentionPreferences.categories).filter(Boolean).length,
    alarmCount: alarmStates.length,
    armedAlarmCount,
    profile,
    appearanceMode,
    wallTabletEnabled: wallTabletSettings.enabled,
    haStatus: house.status,
    deviceAttentionCount,
    deviceCount: deviceRegistry.length,
    entityCount: Object.keys(states).length,
    systemVitals,
    availableUpdateCount,
    developerMode,
    appVersion: __APP_VERSION__,
  };
}
