// House health inside the Settings frame; the report itself is the
// houseHealth folder's HouseHealthPage.

import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import HouseHealthPage from '../houseHealth/HouseHealthPage';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';

export function HouseHealthSettingsPage({
  house,
  onOpenUpdates,
  onNavigate,
}: {
  house: SettingsHouse;
  onOpenUpdates: () => void;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  return (
    <SettingsDetailShell
      title={t('houseHealth.title')}
      subtitle={t('houseHealth.subtitle')}
      onBack={() => onNavigate('/settings')}
    >
      <HouseHealthPage
        connected={house.connected}
        states={house.states}
        entityRegistry={house.entityRegistry}
        deviceRegistry={house.deviceRegistry}
        areas={house.areas}
        callApi={house.callApi}
        isHaAdmin={Boolean(security.user?.isAdmin || security.user?.isOwner)}
        canManageUpdates={security.can('manage_system_maintenance')}
        onOpenUpdates={onOpenUpdates}
        onOpenDevice={(deviceId) => onNavigate(`/settings/devices/${encodeURIComponent(deviceId)}`)}
      />
    </SettingsDetailShell>
  );
}
