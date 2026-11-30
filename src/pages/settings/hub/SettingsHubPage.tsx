// The Settings hub at /settings: grouped rows, phone settings style, each
// with a short status, and the area assistant it can open.

import type { DeviceHealthSnapshot } from '../../../components/settings/deviceHealthModel';
import type { ProfileHouseMember } from '../../../components/settings/settingsHouseAccessModel';
import { SettingsDeviceAreaAssistant } from '../../../components/settings/SettingsDeviceAreaAssistant';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { resolveHaShellAccess } from '../../../services/haShellPreferences';
import type { DashboardAppearanceMode } from '../../../theme/dashboardTheme';
import type { DeviceAreaAssistant } from '../devices/useDeviceAreaAssistant';
import { SettingsList } from '../rows/SettingsList';
import { buildSettingsHubGroups } from '../settingsHub';
import type { SettingsHouse, SettingsNavigate, SettingsProfile } from '../settingsPageTypes';
import type { SystemStatus } from '../system/useSystemStatus';
import { CasaUiUpdateCard } from '../system/CasaUiUpdateCard';
import type { CasaUiUpdateState } from '../system/useCasaUiUpdate';
import { usePluralLabel } from '../usePluralLabel';
import { HUB_GROUP_TITLE_KEYS, describeHubRow } from './hubRowsModel';
import { SettingsHubRow, type HubRowActions } from './SettingsHubRow';
import { useHubRowContext } from './useHubRowContext';

export function SettingsHubPage({
  house,
  houseMembers,
  profile,
  developerMode,
  appearanceMode,
  canChangeAppearance,
  deviceHealthSnapshots,
  systemStatus,
  areaAssistant,
  casaUiUpdate,
  onNavigate,
  onOpenUpdates,
}: {
  house: SettingsHouse;
  houseMembers: ProfileHouseMember[];
  profile?: SettingsProfile;
  developerMode: boolean;
  appearanceMode?: DashboardAppearanceMode;
  canChangeAppearance: boolean;
  deviceHealthSnapshots: DeviceHealthSnapshot[];
  systemStatus: SystemStatus;
  areaAssistant: DeviceAreaAssistant;
  /** Casa UI's own update; absent in tests that do not need it. */
  casaUiUpdate?: CasaUiUpdateState;
  onNavigate: SettingsNavigate;
  onOpenUpdates: () => void;
}) {
  const { locale, t, formatNumber } = useI18n();
  const pluralLabel = usePluralLabel();
  const security = useDashboardSecurity();
  const rowContext = useHubRowContext({
    house,
    houseMembers,
    profile,
    appearanceMode,
    developerMode,
    deviceHealthSnapshots,
    deviceAreaCandidateCount: areaAssistant.candidateCount,
    systemVitals: systemStatus.vitals,
    availableUpdateCount: systemStatus.availableUpdates.length,
  });
  const canManageData =
    security.can('download_backup') || security.can('restore_backup') || security.can('reset_dashboard');
  const hubGroups = buildSettingsHubGroups({
    manageRooms: security.can('manage_rooms'),
    manageSecurity: security.can('manage_security_config'),
    maintainSystem: security.can('manage_system_maintenance'),
    manageData: canManageData,
    developerMode: security.can('developer_mode'),
    hasProfile: Boolean(profile),
    canChangeAppearance,
    panelAvailable: resolveHaShellAccess().available,
    hasUpdates: systemStatus.updateEntities.length > 0,
    unassignedDeviceCount: areaAssistant.candidateCount,
    houseModes: Boolean(house.callApi),
  });
  const rowActions: HubRowActions = {
    onNavigate,
    onOpenAreaAssistant: areaAssistant.open,
    onOpenUpdates,
    onOpenProfile: profile?.onOpen,
  };
  const rowText = { t, locale, formatNumber, pluralLabel };

  return (
    <div className="dashboard-page-scroll text-[color:var(--ui-text-primary)]">
      <header className="dashboard-page-content-wide">
        <h1 className="dashboard-page-title">{t('settings.hub.title')}</h1>
      </header>
      {/* Two columns from the laptop width up, so the list does not stretch
          across the whole window; a group never splits between columns. */}
      {casaUiUpdate ? (
        <CasaUiUpdateCard
          update={casaUiUpdate}
          isConnected={house.connected}
          className="dashboard-page-content-wide mt-5"
        />
      ) : null}
      <main className="dashboard-page-content-wide mt-5 pb-10 lg:columns-2 lg:gap-6">
        {hubGroups.map((group) => (
          <SettingsList
            key={group.id}
            title={t(HUB_GROUP_TITLE_KEYS[group.id])}
            className="mb-6 break-inside-avoid"
          >
            {group.rows.map((row) => {
              const view = describeHubRow(row, rowContext, rowText);
              return view ? <SettingsHubRow key={row} view={view} actions={rowActions} /> : null;
            })}
          </SettingsList>
        ))}
      </main>
      <SettingsDeviceAreaAssistant {...areaAssistant.dialogProps} />
    </div>
  );
}
