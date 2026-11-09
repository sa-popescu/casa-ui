// The Devices page: every device with its health, and a way into the area
// assistant while some device has no room.

import { MapPin } from 'lucide-react';
import SettingsDevicesList from '../../../components/settings/SettingsDevicesList';
import { SettingsDeviceAreaAssistant } from '../../../components/settings/SettingsDeviceAreaAssistant';
import { useHomeAttentionPreferences } from '../../../components/homeAttention/homeAttentionPreferences';
import { useI18n } from '../../../i18n/I18nProvider';
import type { Widget } from '../../../types/dashboardModels';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import type { DeviceAreaAssistant } from './useDeviceAreaAssistant';

export function DevicesPage({
  house,
  widgets,
  areaAssistant,
  onNavigate,
}: {
  house: SettingsHouse;
  widgets: Widget[];
  areaAssistant: DeviceAreaAssistant;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const { preferences: attentionPreferences } = useHomeAttentionPreferences();
  return (
    <SettingsDetailShell
      title={t('settings.devices.title')}
      subtitle={t('settings.devices.subtitle')}
      onBack={() => onNavigate('/settings')}
    >
      {areaAssistant.candidateCount > 0 && areaAssistant.access.allowed ? (
        <SettingsList className="mb-3">
          <SettingsListRow
            icon={MapPin}
            title={t('settings.deviceAreas.open')}
            subtitle={t('settings.deviceAreas.openHint', { count: areaAssistant.candidateCount })}
            onClick={areaAssistant.open}
          />
        </SettingsList>
      ) : null}
      <SettingsDeviceAreaAssistant {...areaAssistant.dialogProps} />
      <SettingsDevicesList
        connected={house.connected}
        haStates={house.states}
        entityRegistry={house.entityRegistry}
        deviceRegistry={house.deviceRegistry}
        areas={house.areas}
        widgets={widgets}
        batteryWarningThreshold={attentionPreferences.batteryWarningThreshold}
        onOpenDevice={(deviceId) =>
          onNavigate(`/settings/devices/${encodeURIComponent(deviceId)}`)
        }
      />
    </SettingsDetailShell>
  );
}
