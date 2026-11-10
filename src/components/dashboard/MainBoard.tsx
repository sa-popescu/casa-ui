import { Suspense, lazy, useEffect, useMemo } from 'react';
import type { Widget } from '../../types/dashboardModels';
import { useI18n } from '../../i18n/I18nProvider';
import { useNotifications } from '../../context/NotificationProvider';
import { HaDataProvider } from '../../context/HaDataContext';
import { CompactSidebar, CompactTabBar } from '../../compact/shell/CompactNavigation';
import { ShellActivityProvider } from '../../compact/shell/ShellActivity';
import { DeviceDetailProvider } from '../../compact/detail/DeviceDetailContext';
import { DeviceAgentProvider } from '../../compact/devices/DeviceAgent';
import { MEDIA_ROUTE, mediaTabOf } from '../../compact/media/mediaTabRoute';
import { CameraPlayerSheet } from '../../compact/media/CameraPlayerSheet';
import { RadioMiniPlayer } from '../../compact/radio/RadioMiniPlayer';
import { HaApiProvider } from '../../compact/shell/HaApiContext';
import { StaleDataLabel } from '../../compact/tablet/StaleDataMarker';
import { WallTabletLayer } from '../../compact/tablet/WallTabletLayer';
import { WallTabletShellProvider, useWallTabletShellValue } from '../../compact/tablet/wallTabletShell';
import { LastKnownHomeProvider, useLastKnownHomeSource, useLastKnownHomeStatus } from '../../hooks/useLastKnownHome';
import { useWallTabletSettings } from '../../services/wallTabletSettings';
import { hasCompactDetail } from '../../compact/detail/compactDetailKinds';
import { useConsumptionConfig } from '../../hooks/useConsumptionConfig';
import { useConsumptionCardSelection } from '../../hooks/useConsumptionCardSelection';
import { useDashboardGeneration } from '../../hooks/useDashboardGeneration';
import { useLocation, useNavigate } from 'react-router';
import { useDeviceAuth } from '../../hooks/useDeviceAuth';
import { useResumeLastPage } from '../../hooks/useResumeLastPage';
import { BABY_MONITOR_ROUTE, buildDashboardLocation, readStandaloneRoute } from '../../navigation/standaloneRoutes';
import { useEnergyAttentionWatcher } from '../../hooks/useEnergyInsights';
import { canPublishDashboardLayout } from '../../hooks/dashboardLayoutPersistence/layoutLoadStatus';
import { useHaRegistries } from '../../hooks/useHaRegistries';
import { useAccountSidebarPreference } from '../../hooks/useHaShellPreferences';
import { useProfileSettings } from '../../hooks/useProfileSettings';
import { DashboardSecurityProvider } from '../../security/dashboardAccess';
import { SensitiveActionGateProvider } from '../../security/SensitiveActionGate';
import { isHaConnectionRecoveryStatus } from '../../services/haConnectionState';
import type { HaRegistryKind } from '../../services/haRegistryService';
import { useWidgetSecrets } from '../../services/widgetSecrets';
import { useVisibleHomeAttention } from '../homeAttention/useVisibleHomeAttention';
import { HomeAssistantRecoveryBanner } from './HomeAssistantRecoveryBanner';
import { CasaUiIntegrationBanner } from './CasaUiIntegrationBanner';
import { EditSessionDialogs } from './mainboard/EditSessionDialogs';
import { resolveHomeHeading } from './mainboard/homeHeading';
import { MainBoardRoutes } from './mainboard/MainBoardRoutes';
import { MainBoardSheets } from './mainboard/MainBoardSheets';
import { SecurityQuickAuthLayer } from './mainboard/SecurityQuickAuthLayer';
import { BoardCommandToasts, EditToolbarLayer, MainGuideLayer } from './mainboard/ShellLayers';
import { buildCompactDeviceCommands } from './mainboard/compactDeviceCommands';
import { StoreActivityInbox, StoreMusicMiniPlayer, StoreRadioPlayerProvider } from './mainboard/storeViews';
import { toTrimmedString } from './mainboard/mainBoardValueUtils';
import { preloadShellOverlays } from './mainboard/mainBoardWorkspaces';
import { whenIdle } from '../../utils/whenIdle';
import { useActivityFeeds } from './mainboard/useActivityFeeds';
import { useActivityInbox } from './mainboard/useActivityInbox';
import { useBoardEditing } from './mainboard/useBoardEditing';
import { useCameraPtzEntityIds } from './mainboard/useCameraPtzCommands';
import { useCompactNavItems } from './mainboard/useCompactNavItems';
import { useDetailSelection, useSelectionState } from './mainboard/useDetailSelection';
import { useDeviceCommands } from './mainboard/useDeviceCommands';
import { useEditModeState } from './mainboard/useEditorSession';
import { useHaConnection, type HaConnection } from './mainboard/useHaConnection';
import { useHaServiceRegistry } from './mainboard/useHaServiceRegistry';
import { useMainGuides } from './mainboard/useMainGuides';
import { useOAuthFlow } from './mainboard/useOAuthFlow';
import { useProfileMembers } from './mainboard/useProfileMembers';
import { useSecurityQuickAuthState } from './mainboard/useSecurityQuickAuthState';
import { useSensorHistory } from './mainboard/useSensorHistory';
import { useShellNavigation, useViewportFlags } from './mainboard/useShellNavigation';

const SHELL_REGISTRIES: readonly HaRegistryKind[] = ['entity', 'device'];

/**
 * The board: the connection to Home Assistant, whose states (an external
 * store) and registries the screens below read for themselves.
 */
// Loaded apart from the shell: see watchesNewAppliances below.
const NewApplianceWatcher = lazy(() => import('../../compact/equipment/appliances/NewApplianceWatcher'));

export function MainBoard() {
  const profileSettings = useProfileSettings();
  const { addNotification, removeNotification } = useNotifications();
  const connection = useHaConnection({
    profileHaUrl: profileSettings.haUrl,
    haToken: profileSettings.haToken,
    addNotification,
    removeNotification,
  });
  // Until Home Assistant answers, a wall tablet shows the home it saved last.
  const lastKnown = useLastKnownHomeSource({ liveStore: connection.store, haStatus: connection.haStatus });
  // What opens over the pages (details, Activity) is fetched once the first
  // page is drawn, so a tap does not wait for a download.
  useEffect(() => whenIdle(preloadShellOverlays), []);
  return (
    <HaDataProvider store={lastKnown.store} registries={connection.registries}>
      <LastKnownHomeProvider value={lastKnown.status}>
        <MainBoardShell connection={connection} profileSettings={profileSettings} />
      </LastKnownHomeProvider>
    </HaDataProvider>
  );
}

/**
 * The shell around the pages: navigation, the edit session, the device
 * commands and the sheets. It renders again when the layout, the route or a
 * command changes; a state change in Home Assistant reaches only the
 * components that show that entity.
 */
function MainBoardShell({
  connection,
  profileSettings,
}: {
  connection: HaConnection;
  profileSettings: ReturnType<typeof useProfileSettings>;
}) {
  const { t } = useI18n();
  const { addNotification } = useNotifications();
  const { store, isHaConnected, haStatus, haUrl, haCurrentUser, dashboardSecurity, callHaApi, callHaService } = connection;
  const registries = useHaRegistries(SHELL_REGISTRIES);

  const selection = useSelectionState();
  const editMode = useEditModeState();
  const { isEditMode } = editMode;
  const navigation = useShellNavigation({
    onLeaveEditableRoute: () => {
      editMode.setIsEditMode(false);
      editMode.setEditConfirm(null);
    },
    onRouteSelected: () => {
      selection.setIsDeviceDetailOpen(false);
      selection.setSelectedWidgetId(null);
    },
  });
  const { isCompactViewport, isWideViewport } = useViewportFlags();

  // The layout and its edit session.
  const { layout, persistence, session, sessionActions, mutations } = useBoardEditing({
    connection,
    selection,
    editMode,
    navigation,
    addNotification,
  });

  // The open device, the people and the commands.
  const { sensorHistoryByEntity, loadSensorHistory } = useSensorHistory({
    isHaConnected,
    haUrl,
    haToken: profileSettings.haToken,
    callHaApi,
    widgets: layout.widgets,
  });
  const detail = useDetailSelection({ selection, widgets: layout.widgets, store, isHaConnected, isEditMode, loadSensorHistory });
  const selectedWidget = detail.selectedWidget;
  const activeWidget = selectedWidget ?? undefined;
  const activeWidgetSecrets = useWidgetSecrets(activeWidget?.id);
  const profile = useProfileMembers({ isHaConnected, haCurrentUser, callHaApi, haUrl });
  const deviceAuth = useDeviceAuth(profile.deviceAuthUser);
  const activity = useActivityFeeds({
    activeWidget,
    isHaConnected,
    callHaApi,
    currentUserName: haCurrentUser?.name,
    userNamesById: profile.haUserNamesById,
    readEntityName: (entityId) => toTrimmedString(store.getRawEntity(entityId)?.rawAttributes?.friendly_name),
  });
  const quickAuth = useSecurityQuickAuthState();
  const haServiceRegistry = useHaServiceRegistry({ isHaConnected, callHaApi });
  const commands = useDeviceCommands({
    store,
    entityRegistry: registries.entities,
    deviceRegistry: registries.devices,
    haUrl,
    isHaConnected,
    isEditMode,
    callHaService,
    activeWidget,
    setWidgets: layout.setWidgets,
    gridLayout: layout.gridLayout,
    updateWidget: mutations.updateWidget,
    updateWidgetWithAutoLayout: mutations.updateWidgetWithAutoLayout,
    resolveAutoWidgetLayoutChanges: mutations.resolveAutoWidgetLayoutChanges,
    quickAuth,
    deviceAuth,
    scheduleLockActivityRefresh: activity.scheduleLockActivityRefresh,
    scheduleAlarmActivityRefresh: activity.scheduleAlarmActivityRefresh,
    haServiceRegistry,
    openWidgetDetail: detail.openWidgetDetail,
    addNotification,
  });
  const registryEntityIds = useMemo(() => registries.entities.map((entry) => entry.entityId), [registries.entities]);
  const cameraPtzEntityIds = useCameraPtzEntityIds(haServiceRegistry, registryEntityIds);

  const attention = useVisibleHomeAttention({
    connected: isHaConnected,
    entityRegistry: registries.entities,
    deviceRegistry: registries.devices,
    areas: connection.haAreas,
    widgets: layout.widgets,
    sync: {
      callApi: callHaApi,
      canWrite: Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner),
      userId: haCurrentUser?.id ?? '',
    },
  });
  const generation = useDashboardGeneration({
    canEditDashboard: dashboardSecurity.can('edit_dashboard'),
    canManageRooms: dashboardSecurity.can('manage_rooms'),
    isConnected: isHaConnected,
    callApi: callHaApi,
    areas: connection.haAreas,
    store,
    layout: layout.authoritativeDashboardLayout,
    persistenceReady: canPublishDashboardLayout(persistence.persistence.loadStatus),
    isEditMode,
    onApply: layout.applyGeneratedDashboardLayout,
    onPublish: persistence.persistence.publishLayout,
    onBeginEdit: session.beginDashboardEditorMutation,
    onNotify: addNotification,
  });
  // The sidebar choice from Settings lives on the account; this applies it on
  // whichever device Casa UI is opened on.
  useAccountSidebarPreference({
    isBridgeAvailable: connection.capabilities.haShell,
    isConnected: isHaConnected,
    callHaApi,
  });
  const oauth = useOAuthFlow({
    canUseBrowserRouteNavigation: navigation.canUseBrowserRouteNavigation,
    haStatus,
    haUrl,
    setHaUrl: profileSettings.setHaUrl,
    haToken: profileSettings.haToken,
    setHaToken: profileSettings.setHaToken,
    setHaRememberToken: profileSettings.setHaRememberToken,
    connectHa: connection.connectHa,
    disconnectHa: connection.disconnectHa,
  });
  const consumption = useConsumptionConfig();
  // Unusual energy use for the Activity inbox, from Home Assistant's statistics.
  useEnergyAttentionWatcher({ connected: isHaConnected, callApi: callHaApi, cards: consumption.config.appliances });
  const [selectedConsumptionCardId, setSelectedConsumptionCardId] = useConsumptionCardSelection({
    isConsumptionView: navigation.isConsumptionView,
    isEditMode,
    isCompactViewport,
  });
  const guides = useMainGuides({
    isEditMode,
    isToolPageOpen: navigation.isConsumptionView || navigation.isAutomationView || navigation.isAppGalleryView,
    isDeviceDetailOpen: selection.isDeviceDetailOpen,
  });

  // ── Compact shell ──────────────────────────────────────────────────────
  const inbox = useActivityInbox({
    attentionCount: attention.items.length,
    isCompactViewport,
    widgets: layout.widgets,
    navigation,
    openWidgetDetail: detail.openWidgetDetail,
  });
  // Wall tablet mode, a choice of this device (Settings, For me).
  const [wallTablet] = useWallTabletSettings();
  // After a reload (an update, a restart of Home Assistant or of the tablet)
  // the device comes back to the page it showed, the baby monitor included.
  // The view drawn over the board (the baby monitor), when one is open.
  const routerNavigate = useNavigate();
  const openStandaloneRoute = readStandaloneRoute(useLocation().search);
  useResumeLastPage({
    page: navigation.currentNavigationRoute,
    onNavigate: navigation.navigateWithinDashboard,
    always: wallTablet.enabled,
  });
  const tablet = useWallTabletShellValue({
    settings: wallTablet,
    isHomeView: navigation.isHomeView,
    canToggleEditMode: session.canToggleEditMode,
    canEditDashboard: session.canEditDashboard,
    isEditMode,
    navigateHome: () => navigation.navigateWithinDashboard('/home'),
    enterEditMode: () => void sessionActions.confirmEditAction('enter'),
    isBabyMonitorAvailable: inbox.isBabyMonitorAvailable,
  });
  const lastKnownStatus = useLastKnownHomeStatus();
  const nav = useCompactNavItems({
    navigation,
    sidebarPaths: profileSettings.sidebarPaths,
    entityRegistry: registries.entities,
    isEditMode,
    canToggleEditMode: session.canToggleEditMode && tablet.allowsNavigationEdit,
    isDashboardSaveBusy: session.isDashboardSaveBusy,
    onToggleEdit: sessionActions.toggleEditFromShell,
    isBabyMonitorAvailable: inbox.isBabyMonitorAvailable,
    onOpenBabyMonitor: inbox.openBabyMonitor,
    isActivityInboxOpen: inbox.isOpen,
    setIsActivityInboxOpen: inbox.setIsOpen,
    activityBadgeCount: inbox.badgeCount,
  });
  const shouldShowCompactSidebar = !navigation.isImmersiveView && !isCompactViewport;
  const shouldShowCompactTabBar = !navigation.isImmersiveView && isCompactViewport && !navigation.isNestedDashboardPage;
  const homeHeading = resolveHomeHeading({
    property: generation.selectedProperty,
    floors: generation.floors,
    sections: layout.sections,
    t,
  });

  const showDeviceDetail = !isEditMode && selection.isDeviceDetailOpen && hasCompactDetail(selectedWidget);
  // Card settings open from Home's edit list, for a card the layout keeps.
  const cardSettingsWidget =
    isEditMode && selectedWidget && layout.widgets.some((widget) => widget.id === selectedWidget.id) ? selectedWidget : null;

  // A card's title changed from a device's detail. While editing it is one
  // more edit of the session; otherwise it is published at once, as the
  // layouts the app composes itself are.
  const renameCard = (widgetId: string, title: string) => {
    const rename = (widget: Widget) => (widget.id === widgetId ? { ...widget, title } : widget);
    if (isEditMode) {
      mutations.updateWidget(widgetId, rename);
      return;
    }
    const current = layout.authoritativeDashboardLayout;
    layout.setWidgets((widgets) => widgets.map(rename));
    if (dashboardSecurity.can('edit_dashboard') && canPublishDashboardLayout(persistence.persistence.loadStatus)) {
      void persistence.persistence.publishLayout({ ...current, widgets: current.widgets.map(rename) });
    }
  };

  // New appliances are announced to those who may change the household's
  // configuration; the watch needs the profile engine, so it loads apart.
  const watchesNewAppliances = isHaConnected && Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner) && dashboardSecurity.can('manage_rooms');

  return (
    <DashboardSecurityProvider value={dashboardSecurity}>
    {watchesNewAppliances ? (
      <Suspense fallback={null}>
        <NewApplianceWatcher
          connected={isHaConnected}
          callApi={callHaApi ?? undefined}
          canWrite
          userId={haCurrentUser?.id ?? ''}
          entityRegistry={registries.entities}
          deviceRegistry={registries.devices}
        />
      </Suspense>
    ) : null}
    <SensitiveActionGateProvider user={profile.deviceAuthUser}>
    <StoreRadioPlayerProvider
      connected={isHaConnected}
      callApi={callHaApi}
      callService={callHaService}
      entityRegistry={registries.entities}
      deviceRegistry={registries.devices}
      areas={connection.haAreas}
      supportsRadioStream={connection.capabilities.radioStream}
    >
    {/* This browser as a device: played on and controlled once its owner opts in. */}
    <DeviceAgentProvider
      connected={isHaConnected}
      callApi={callHaApi}
      callService={callHaService}
      // What this device shows: the view over the board, or the board's page.
      page={openStandaloneRoute ?? navigation.currentNavigationRoute}
      // Another device can open a page here, or the baby monitor over it.
      onNavigate={(route) => {
        if (route === BABY_MONITOR_ROUTE) {
          if (inbox.isBabyMonitorAvailable && !openStandaloneRoute) inbox.openBabyMonitor();
          return;
        }
        // A page asked for by name shows: the baby monitor makes room for it.
        if (openStandaloneRoute) void routerNavigate(buildDashboardLocation(), { replace: true });
        navigation.navigateWithinDashboard(route);
      }}
    >
    <HaApiProvider connected={isHaConnected} callApi={callHaApi}>
    {/* A device's controls drawn in place on a page (a room's appliances). */}
    <DeviceDetailProvider
      value={{
        entityRegistry: registries.entities,
        deviceRegistry: registries.devices,
        commandsFor: (widget) =>
          buildCompactDeviceCommands({
            widget,
            commands,
            callHaService,
            vacuumAreas: [],
            storedLockCode: undefined,
            cameraPtzEntityIds,
          }),
        callApi: isHaConnected ? callHaApi : undefined,
      }}
    >
    <ShellActivityProvider value={inbox.shellActivity}>
    <WallTabletShellProvider value={tablet.value}>
    <div
      className={`cx-app ${profileSettings.appearance === 'light' ? 'dashboard-theme-light' : 'dashboard-theme-dark'}`}
      data-tabbar={shouldShowCompactTabBar ? '' : undefined}
      {...tablet.appAttributes}
    >
      <a href="#dashboard-main-content" className="cx-skip-link">
        {t('compact.nav.skip')}
      </a>

      {session.canPersistDashboardLayout && !navigation.isHomeView && !isCompactViewport ? (
        <EditToolbarLayer session={session} actions={sessionActions} persistence={persistence} />
      ) : null}

      {isHaConnectionRecoveryStatus(haStatus) ? (
        <HomeAssistantRecoveryBanner
          status={haStatus}
          error={oauth.oauthFlowError ?? connection.haError}
          isRetrying={haStatus === 'reconnecting'}
          // Read when the banner shows: the last time Home Assistant sent states.
          lastUpdatedAt={store.getUpdatedAt()}
          lastUpdateNote={lastKnownStatus.isStale ? <StaleDataLabel /> : undefined}
          onRetry={connection.connectHa}
          onReconnect={oauth.returnToHomeAssistantConnection}
        />
      ) : null}

      {isHaConnected && persistence.persistence.loadStatus === 'unsupported' ? (
        <CasaUiIntegrationBanner onReload={() => window.location.reload()} />
      ) : null}

      {shouldShowCompactSidebar ? (
        <CompactSidebar
          variant={isWideViewport ? 'sidebar' : 'rail'}
          navLabel={t('compact.nav.main')}
          brand={{ title: homeHeading.title, subtitle: homeHeading.subtitle || undefined }}
          primary={nav.sidebarPrimaryItems}
          secondary={nav.sidebarSecondaryItems}
          utility={nav.sidebarUtilityItems}
          user={{
            name: profile.userName,
            detail: profile.profileUserRoleLabel,
            avatarUrl: profile.currentUserAvatarUrl,
            openLabel: t('navigation.profile.open'),
            onOpen: () => navigation.openProfileRoute('members'),
          }}
        />
      ) : null}

      <main id="dashboard-main-content" tabIndex={-1} className="cx-main">
        <MainBoardRoutes
          connection={connection}
          navigation={navigation}
          profileSettings={profileSettings}
          profile={profile}
          layout={layout}
          persistence={persistence}
          isEditMode={isEditMode}
          session={session}
          sessionActions={sessionActions}
          mutations={mutations}
          commands={commands}
          registries={registries}
          oauth={oauth}
          consumption={consumption}
          selectedConsumptionCardId={selectedConsumptionCardId}
          setSelectedConsumptionCardId={setSelectedConsumptionCardId}
          sensorHistoryByEntity={sensorHistoryByEntity}
          cameraPtzEntityIds={cameraPtzEntityIds}
          isCompactViewport={isCompactViewport}
          placeLabel={homeHeading.placeLabel}
          attentionItems={attention.items}
          activityBadgeCount={inbox.badgeCount}
          canRegenerate={generation.canRegenerate}
          onRegenerate={generation.regenerate}
          onOpenTile={detail.openWidgetDetail}
          onOpenEntity={detail.openEntityDetail}
          onConfigureWidget={(id) => selection.setSelectedWidgetId(id)}
          onConfigureWeather={() => selection.setIsWeatherSettingsOpen(true)}
          onOpenWeather={detail.openWeatherControls}
          onOpenActivity={() => inbox.setIsOpen(true)}
          onOpenBaby={inbox.isBabyMonitorAvailable ? inbox.openBabyMonitor : undefined}
          onNotify={addNotification}
        />
      </main>

      <MainBoardSheets
        selectedWidget={selectedWidget}
        showDeviceDetail={showDeviceDetail}
        cardSettingsWidget={cardSettingsWidget}
        sections={layout.sections}
        areas={connection.haAreas}
        registries={registries}
        registryService={connection.registries}
        canManageRooms={dashboardSecurity.can('manage_rooms')}
        isHaConnected={isHaConnected}
        callHaApi={callHaApi}
        callHaService={callHaService}
        commands={commands}
        storedLockCode={activeWidgetSecrets.values.lockCode}
        cameraPtzEntityIds={cameraPtzEntityIds}
        sensorHistoryByEntity={sensorHistoryByEntity}
        detailActivity={activity.detailActivity}
        onCloseDetail={detail.clearContextSelection}
        onUpdateWidget={mutations.updateWidget}
        onRenameCard={renameCard}
        isWeatherDetailOpen={selection.isWeatherDetailOpen}
        onCloseWeatherDetail={() => selection.setIsWeatherDetailOpen(false)}
        isWeatherSettingsOpen={isEditMode && selection.isWeatherSettingsOpen}
        onCloseWeatherSettings={() => selection.setIsWeatherSettingsOpen(false)}
        onUpdateWeatherSettings={mutations.updateWeatherSettings}
        consumptionSheet={{
          open: navigation.isConsumptionView && !navigation.isConsumptionDetailView && isEditMode && isCompactViewport,
          selectedCardId: selectedConsumptionCardId,
          setSelectedCardId: setSelectedConsumptionCardId,
          consumption,
        }}
      />

      {shouldShowCompactTabBar ? (
        <CompactTabBar
          navLabel={t('compact.nav.main')}
          tabs={nav.tabItems}
          more={{
            label: t('compact.nav.more'),
            sheetTitle: t('compact.nav.moreTitle'),
            closeLabel: t('compact.nav.close'),
            items: nav.moreItems,
          }}
        />
      ) : null}

      <StoreActivityInbox
        open={inbox.isOpen}
        onClose={() => inbox.setIsOpen(false)}
        attention={{
          items: attention.items,
          now: attention.now,
          onOpenItem: inbox.openAttentionItem,
          onSnooze: attention.snooze,
          onIgnore: attention.ignore,
          onIgnoreAll: attention.ignoreAll,
          dismissalScope: attention.dismissalScope,
        }}
        feed={{
          onCallApi: callHaApi,
          isConnected: isHaConnected,
          haAreas: connection.haAreas,
          haEntityRegistry: registries.entities,
          haDeviceRegistry: registries.devices,
          userNamesById: profile.haUserNamesById,
        }}
      />

      <MainGuideLayer guides={guides} isEditMode={isEditMode} />

      <SecurityQuickAuthLayer quickAuth={quickAuth} commands={commands.security} />

      <EditSessionDialogs editMode={editMode} session={session} actions={sessionActions} persistence={persistence} />

      <BoardCommandToasts
        commands={commands}
        haStatus={haStatus}
        store={store}
        widgets={layout.widgets}
        onOpenEntity={detail.openEntityDetail}
      />
      {/* The Radio page shows the same player at its top. */}
      <RadioMiniPlayer hidden={navigation.isRadioView} />
      {/* The music that plays, on every page but the one that shows it in full. */}
      <StoreMusicMiniPlayer
        connected={isHaConnected}
        callService={callHaService}
        hidden={navigation.isMediaView && mediaTabOf(navigation.currentNavigationRoute) === null}
        onOpen={() => navigation.navigateWithinDashboard(MEDIA_ROUTE)}
      />

      {/* Opened from a camera's bar, over the baby monitor or a device's camera. */}
      <CameraPlayerSheet connected={isHaConnected} callService={callHaService} />

      <WallTabletLayer
        settings={wallTablet}
        sections={layout.sections}
        widgets={layout.widgets}
        areas={connection.haAreas}
        attentionItems={attention.items}
        haStatus={haStatus}
        isEditMode={isEditMode}
        liveStore={store}
        callService={callHaService}
        onOpenBaby={inbox.isBabyMonitorAvailable ? inbox.openBabyMonitor : undefined}
      />
    </div>
    </WallTabletShellProvider>
    </ShellActivityProvider>
    </DeviceDetailProvider>
    </HaApiProvider>
    </DeviceAgentProvider>
    </StoreRadioPlayerProvider>
    </SensitiveActionGateProvider>
    </DashboardSecurityProvider>
  );
}

export default MainBoard;
