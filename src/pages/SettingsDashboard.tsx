// The Settings page: the hub of grouped rows and every page below it. This
// entry keeps the state the pages share (the Updates window, the area
// assistant, the System actions, the diagnostics flag) and draws the page the
// address asks for; the pages, their parts and their logic live under
// ./settings.

import React, { useState } from 'react';
import { DeviceDetailPage } from './settings/devices/DeviceDetailPage';
import { DevicesPage } from './settings/devices/DevicesPage';
import { useDeviceAreaAssistant } from './settings/devices/useDeviceAreaAssistant';
import { useDeviceHealthSnapshots } from './settings/devices/useDeviceHealthSnapshots';
import { isHaSettingsPath } from './settings/homeAssistant/haSettingsRoutes';
import { isServicesPath } from './settings/services/servicesRoutes';
import { HOUSE_HEALTH_ROUTE } from './settings/houseHealth/useHouseHealthAttention';
import { SettingsHubPage } from './settings/hub/SettingsHubPage';
import { MovedOutOfSettings } from './settings/MovedOutOfSettings';
import type { SettingsDashboardProps, SettingsHouse } from './settings/settingsPageTypes';
import { movedOutOfSettingsTarget, resolveSettingsPagePath, settingsDeviceId } from './settings/settingsRoutes';
import { settingsBackTarget, settingsCategoryOfRoute } from './settings/settingsCategories';
import { AdvancedPage } from './settings/subpages/AdvancedPage';
import { AppearanceLanguagePage } from './settings/subpages/AppearanceLanguagePage';
import { AttentionPage } from './settings/subpages/AttentionPage';
import { EntitiesPage } from './settings/subpages/EntitiesPage';
import { HouseHealthSettingsPage } from './settings/subpages/HouseHealthSettingsPage';
import { HouseModesPage } from './settings/subpages/HouseModesPage';
import { LayoutHistoryPage } from './settings/subpages/LayoutHistoryPage';
import { MANAGED_SETTINGS_PATHS, ManagedSettingsPage } from './settings/subpages/ManagedSettingsPage';
import { NotificationsPage } from './settings/subpages/NotificationsPage';
import { SupportPage } from './settings/subpages/SupportPage';
import { useSupportDiagnosticsDownload } from './settings/subpages/useSupportDiagnosticsDownload';
import { SystemStatusPage } from './settings/system/SystemStatusPage';
import { useLatencyHistory } from './settings/system/useLatencyHistory';
import { useSystemActions } from './settings/system/useSystemActions';
import { useSystemStatus } from './settings/system/useSystemStatus';
import { useCasaUiUpdate } from './settings/system/useCasaUiUpdate';
import { useMinuteTick } from './settings/useMinuteTick';

// Home Assistant's own settings are for administrators and opened now and
// then: their own chunk.
const HomeAssistantSettings = React.lazy(() => import('./settings/homeAssistant/HomeAssistantSettings'));
const ServicesSettings = React.lazy(() => import('./settings/services/ServicesSettings'));

export default function SettingsDashboard({
  developerMode,
  haStatus,
  haError,
  haStates,
  haAreas,
  haEntityRegistry = [],
  haDeviceRegistry = [],
  sections,
  widgets,
  houseMembers,
  sensorHistoryByEntity,
  onDeveloperModeChange,
  appearanceMode,
  onAppearanceModeChange,
  layoutRevisions = [],
  layoutRevisionHistoryStatus = 'idle',
  onRefreshLayoutRevisions,
  onRestoreLayoutRevision,
  onCallService,
  onCallHaApi,
  navigationRoute,
  onNavigate,
  managedSectionContent,
  profile,
}: SettingsDashboardProps) {
  const isConnected = haStatus === 'connected';
  const house: SettingsHouse = {
    status: haStatus,
    error: haError,
    connected: isConnected,
    states: haStates,
    areas: haAreas,
    entityRegistry: haEntityRegistry,
    deviceRegistry: haDeviceRegistry,
    callApi: onCallHaApi,
  };
  const settingsPath = resolveSettingsPagePath(navigationRoute);
  // The pages lead back to the hub's old long list (/settings, or /settings/ha
  // for Home Assistant's); back from a page now opens the category it is in.
  const navigateTo = (path: string) => onNavigate?.(settingsBackTarget(settingsPath, path));
  const category = settingsCategoryOfRoute(settingsPath);
  const nowTick = useMinuteTick();

  // The Updates window is drawn on the System page; the hub, House health and
  // a device's page open it there.
  const [updatesPageOpen, setUpdatesPageOpen] = useState(false);
  const openUpdatesPage = () => {
    setUpdatesPageOpen(true);
    navigateTo('/settings/system');
  };

  const areaAssistant = useDeviceAreaAssistant(house);
  const deviceHealthSnapshots = useDeviceHealthSnapshots(house, widgets);
  const systemStatus = useSystemStatus(haStates, haEntityRegistry);
  const systemActions = useSystemActions({
    onCallService,
    systemEntityIds: systemStatus.systemEntityIds,
    availableUpdates: systemStatus.availableUpdates,
  });
  const casaUiUpdate = useCasaUiUpdate({
    updateEntities: systemStatus.updateEntities,
    isConnected,
    onCallService,
    onCallHaApi,
  });
  const latencyHistory = useLatencyHistory({
    latency: systemStatus.readings.latency,
    sensorHistoryByEntity,
    active: settingsPath === '/settings/system',
    isConnected,
    onCallHaApi,
  });
  const diagnostics = useSupportDiagnosticsDownload({ house, sections, widgets, deviceHealthSnapshots });
  const movedTo = movedOutOfSettingsTarget(settingsPath);

  // Each page is keyed by its address, so moving between two addresses of
  // the same page still opens it fresh, scrolled to the top.
  if (settingsPath === '/support') {
    return <SupportPage key={settingsPath} haStatus={haStatus} onNavigate={navigateTo} />;
  }
  if (settingsPath === '/settings' || category) {
    return (
      <SettingsHubPage
        key={settingsPath}
        category={category}
        house={house}
        houseMembers={houseMembers}
        profile={profile}
        developerMode={developerMode}
        appearanceMode={appearanceMode}
        canChangeAppearance={Boolean(appearanceMode && onAppearanceModeChange)}
        deviceHealthSnapshots={deviceHealthSnapshots}
        systemStatus={systemStatus}
        areaAssistant={areaAssistant}
        casaUiUpdate={casaUiUpdate}
        onNavigate={navigateTo}
        onOpenUpdates={openUpdatesPage}
      />
    );
  }
  if (settingsPath === '/settings/appearance' || settingsPath === '/settings/language') {
    return (
      <AppearanceLanguagePage
        key={settingsPath}
        isAppearance={settingsPath === '/settings/appearance'}
        appearanceMode={appearanceMode}
        onAppearanceModeChange={onAppearanceModeChange}
        onNavigate={navigateTo}
      />
    );
  }
  if (settingsPath === HOUSE_HEALTH_ROUTE) {
    return <HouseHealthSettingsPage key={settingsPath} house={house} onOpenUpdates={openUpdatesPage} onNavigate={navigateTo} />;
  }
  if (movedTo !== null) {
    return <MovedOutOfSettings to={movedTo} onNavigate={onNavigate} />;
  }
  if (isServicesPath(settingsPath)) {
    return (
      <React.Suspense fallback={null}>
        <ServicesSettings key={settingsPath} path={settingsPath} house={house} onNavigate={navigateTo} />
      </React.Suspense>
    );
  }
  if (isHaSettingsPath(settingsPath)) {
    return (
      <React.Suspense fallback={null}>
        <HomeAssistantSettings
          key={settingsPath}
          path={settingsPath}
          route={navigationRoute}
          house={house}
          onNavigate={navigateTo}
        />
      </React.Suspense>
    );
  }
  if (settingsPath === '/settings/devices') {
    return <DevicesPage key={settingsPath} house={house} widgets={widgets} areaAssistant={areaAssistant} onNavigate={navigateTo} />;
  }
  if (settingsPath.startsWith('/settings/devices/')) {
    return (
      <DeviceDetailPage
        key={settingsPath}
        deviceId={settingsDeviceId(settingsPath)}
        deviceHealthSnapshots={deviceHealthSnapshots}
        house={house}
        onOpenUpdates={openUpdatesPage}
        onNavigate={navigateTo}
      />
    );
  }
  if (settingsPath === '/settings/entities') {
    return <EntitiesPage key={settingsPath} house={house} onNavigate={navigateTo} />;
  }
  if (settingsPath === '/settings/modes') {
    return <HouseModesPage key={settingsPath} house={house} onNavigate={navigateTo} />;
  }
  if (settingsPath === '/settings/attention') {
    return <AttentionPage key={settingsPath} onNavigate={navigateTo} />;
  }
  if (settingsPath === '/settings/notifications') {
    return <NotificationsPage key={settingsPath} house={house} onNavigate={navigateTo} />;
  }
  if (settingsPath === '/settings/advanced') {
    return (
      <AdvancedPage
        key={settingsPath}
        house={house}
        developerMode={developerMode}
        onDeveloperModeChange={onDeveloperModeChange}
        diagnostics={diagnostics}
        onNavigate={navigateTo}
      />
    );
  }
  if (settingsPath === '/settings/data/history') {
    return (
      <LayoutHistoryPage
        key={settingsPath}
        layoutRevisions={layoutRevisions}
        layoutRevisionHistoryStatus={layoutRevisionHistoryStatus}
        houseMembers={houseMembers}
        onRefreshLayoutRevisions={onRefreshLayoutRevisions}
        onRestoreLayoutRevision={onRestoreLayoutRevision}
        onNavigate={navigateTo}
      />
    );
  }
  if (MANAGED_SETTINGS_PATHS.has(settingsPath)) {
    return (
      <ManagedSettingsPage
        key={settingsPath}
        settingsPath={settingsPath}
        managedSectionContent={managedSectionContent}
        onNavigate={navigateTo}
      />
    );
  }

  // Every other address resolveSettingsPagePath lets through is /settings/system.
  return (
    <SystemStatusPage
      key={settingsPath}
      status={systemStatus}
      actions={systemActions}
      latencyHistory={latencyHistory}
      sensorHistoryByEntity={sensorHistoryByEntity}
      nowTick={nowTick}
      isConnected={isConnected}
      haError={haError}
      developerMode={developerMode}
      entityCount={Object.keys(haStates).length}
      updatesPageOpen={updatesPageOpen}
      onOpenUpdates={() => setUpdatesPageOpen(true)}
      onCloseUpdates={() => setUpdatesPageOpen(false)}
      onNavigate={navigateTo}
    />
  );
}
