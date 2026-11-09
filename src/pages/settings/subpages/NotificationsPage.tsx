// The push notification rules page, loaded only when it opens.

import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';

// The notification rules page is administrative and rarely opened: its own chunk.
const SettingsNotificationsPage = React.lazy(
  () => import('../../../components/settings/notifications/SettingsNotificationsPage'),
);

export function NotificationsPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  return (
    <SettingsDetailShell
      title={t('settings.notifications.title')}
      subtitle={t('settings.notifications.subtitle')}
      onBack={() => onNavigate('/settings')}
    >
      <React.Suspense fallback={null}>
        {/* The rules run in the integration. An administrator edits them;
            everyone else reads them (casaui/notifications/summary). */}
        <SettingsNotificationsPage
          connected={house.connected}
          callApi={house.callApi}
          states={house.states}
          canManage={security.can('manage_system_maintenance')}
        />
      </React.Suspense>
    </SettingsDetailShell>
  );
}
