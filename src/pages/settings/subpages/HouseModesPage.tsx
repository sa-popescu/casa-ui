// The house modes page, with its editor loaded only when the page opens.

import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';

// The house modes page and its editor: their own chunk, loaded when opened.
const SettingsHouseModesSection = React.lazy(
  () => import('../../../components/settings/houseModes/SettingsHouseModesSection'),
);

export function HouseModesPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  // Everyone sees the modes; the integration lets only an administrator save.
  return (
    <SettingsDetailShell
      title={t('houseModes.settings.title')}
      subtitle={t('houseModes.settings.subtitle')}
      onBack={() => onNavigate('/settings')}
    >
      <React.Suspense fallback={null}>
        <SettingsHouseModesSection
          callApi={house.callApi}
          connected={house.connected}
          canEdit={security.can('manage_rooms')}
          areas={house.areas}
          states={house.states}
        />
      </React.Suspense>
    </SettingsDetailShell>
  );
}
