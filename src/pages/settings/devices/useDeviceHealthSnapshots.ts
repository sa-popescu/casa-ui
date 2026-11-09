// Every device's health, as the hub counts it, a device's page shows it and
// the support diagnostics report it.

import { useMemo } from 'react';
import { buildDeviceHealthSnapshots } from '../../../components/settings/deviceHealthModel';
import { useHomeAttentionPreferences } from '../../../components/homeAttention/homeAttentionPreferences';
import { useI18n } from '../../../i18n/I18nProvider';
import type { Widget } from '../../../types/dashboardModels';
import type { SettingsHouse } from '../settingsPageTypes';

export function useDeviceHealthSnapshots(house: SettingsHouse, widgets: Widget[]) {
  const { locale } = useI18n();
  const { preferences: attentionPreferences } = useHomeAttentionPreferences();
  const { connected, states, entityRegistry, deviceRegistry, areas } = house;
  return useMemo(
    () =>
      buildDeviceHealthSnapshots({
        locale,
        connected,
        states,
        entityRegistry,
        deviceRegistry,
        areas,
        widgets,
        batteryWarningThreshold: attentionPreferences.batteryWarningThreshold,
      }),
    [
      attentionPreferences.batteryWarningThreshold,
      locale,
      areas,
      deviceRegistry,
      entityRegistry,
      states,
      connected,
      widgets,
    ],
  );
}
