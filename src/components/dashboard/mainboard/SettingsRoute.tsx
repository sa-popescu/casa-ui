import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { useProfileSettings } from '../../../hooks/useProfileSettings';
import type { HaRegistrySnapshot } from '../../../services/haRegistryService';
import { SecondaryWorkspaceLoading, SettingsDashboard, SettingsManagementPanel } from './mainBoardWorkspaces';
import { WithHaStates } from './storeViews';
import type { DashboardLayoutState } from './useDashboardLayoutState';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { HaConnection } from './useHaConnection';
import type { useOAuthFlow } from './useOAuthFlow';
import type { ProfileMembers } from './useProfileMembers';
import { useSettingsActions } from './useSettingsActions';
import type { ShellNavigation } from './useShellNavigation';

/**
 * Settings, with the connection, backup and reset pages loaded only when one
 * of them is open.
 */
export function SettingsRoute({
  connection,
  navigation,
  profileSettings,
  profile,
  layout,
  persistence,
  registries,
  oauth,
  sensorHistoryByEntity,
}: {
  connection: HaConnection;
  navigation: ShellNavigation;
  profileSettings: ReturnType<typeof useProfileSettings>;
  profile: ProfileMembers;
  layout: DashboardLayoutState;
  persistence: DashboardPersistence;
  registries: HaRegistrySnapshot;
  oauth: ReturnType<typeof useOAuthFlow>;
  sensorHistoryByEntity: Record<string, number[]>;
}) {
  const { t } = useI18n();
  const settingsActions = useSettingsActions({
    dashboardSecurity: connection.dashboardSecurity,
    persistence,
    setDeveloperMode: profileSettings.setDeveloperMode,
  });
  const layoutPersistence = persistence.persistence;
  const haError = oauth.oauthFlowError ?? connection.haError;

  return (
    <div className="h-full min-h-0 flex-1 overflow-hidden">
      <WithHaStates>
        {(haStates) => (
          <SettingsDashboard
            developerMode={profileSettings.developerMode}
            haStatus={connection.haStatus}
            haError={haError}
            haStates={haStates}
            haAreas={connection.haAreas}
            haEntityRegistry={registries.entities}
            haDeviceRegistry={registries.devices}
            sections={layout.sections}
            widgets={layout.widgets}
            houseMembers={profile.profileHouseMembers}
            sensorHistoryByEntity={sensorHistoryByEntity}
            onDeveloperModeChange={settingsActions.handleDeveloperModeChange}
            appearanceMode={profileSettings.appearanceMode}
            onAppearanceModeChange={profileSettings.setAppearanceMode}
            layoutRevisions={layoutPersistence.revisions}
            layoutRevisionHistoryStatus={layoutPersistence.revisionHistoryStatus}
            onRefreshLayoutRevisions={layoutPersistence.refreshRevisionHistory}
            onRestoreLayoutRevision={layoutPersistence.restoreRevision}
            onCallService={connection.callHaService}
            onCallHaApi={connection.callHaApi}
            navigationRoute={navigation.currentNavigationRoute}
            onNavigate={navigation.navigateWithinDashboard}
            profile={{
              name: profile.userName,
              detail: profile.profileUserEmail ?? profile.profileUserRoleLabel,
              avatarUrl: profile.currentUserAvatarUrl,
              onOpen: () => navigation.openProfileRoute('members'),
            }}
            managedSectionContent={
              navigation.settingsManagementSection ? (
                <React.Suspense fallback={<SecondaryWorkspaceLoading label={t('surface.loading.settings')} />}>
                  <SettingsManagementPanel
                    key={navigation.settingsManagementSection}
                    isOpen
                    presentation="embedded"
                    onClose={() => navigation.navigateWithinDashboard('/settings')}
                    initialSection={navigation.settingsManagementSection}
                    userAvatarUrl={profile.currentUserAvatarUrl}
                    userAvatarAlt={profile.userName}
                    userEmail={profile.profileUserEmail}
                    userRoleLabel={profile.profileUserRoleLabel}
                    houseMembers={profile.profileHouseMembers}
                    haUrl={connection.haUrl}
                    onUrlChange={profileSettings.setHaUrl}
                    haToken={profileSettings.haToken}
                    onTokenChange={profileSettings.setHaToken}
                    haRememberToken={profileSettings.haRememberToken}
                    onRememberTokenChange={profileSettings.setHaRememberToken}
                    haStatus={connection.haStatus}
                    haError={haError}
                    haManagedByParent={connection.isHaManagedByParent}
                    onConnect={connection.connectHa}
                    onDisconnect={connection.disconnectHa}
                    onStartOAuth={oauth.startHomeAssistantOAuth}
                    isOAuthBusy={oauth.isOAuthFlowBusy}
                    onDownloadBackup={settingsActions.downloadConfigurationBackup}
                    onRestoreBackup={settingsActions.restoreConfigurationFromFile}
                    onResetAll={settingsActions.resetAllConfiguration}
                    onCallHaApi={connection.callHaApi}
                    onOpenLayoutVersions={() => navigation.navigateWithinDashboard('/settings/data/history')}
                  />
                </React.Suspense>
              ) : undefined
            }
          />
        )}
      </WithHaStates>
    </div>
  );
}
