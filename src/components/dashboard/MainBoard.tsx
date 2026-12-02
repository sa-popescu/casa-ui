import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { Widget } from '../../types/dashboardModels';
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
import { AgendaProvider } from '../../compact/home/agenda/AgendaProvider';
import { useAgendaNav } from '../../compact/home/agenda/useAgendaNav';
import { StaleDataLabel } from '../../compact/tablet/StaleDataMarker';
import { WallTabletLayer } from '../../compact/tablet/WallTabletLayer';
import { WallTabletShellProvider } from '../../compact/tablet/wallTabletShell';
import { LastKnownHomeProvider, useLastKnownHomeSource } from '../../hooks/useLastKnownHome';
import { hasCompactDetail } from '../../compact/detail/compactDetailKinds';
import { BABY_MONITOR_ROUTE, buildDashboardLocation } from '../../navigation/standaloneRoutes';
import { subscribePanelDeepLinks, type PanelDeepLinkTarget } from '../../navigation/panelDeepLinks';
import { canPublishDashboardLayout } from '../../hooks/dashboardLayoutPersistence/layoutLoadStatus';
import { useProfileSettings } from '../../hooks/useProfileSettings';
import { DashboardSecurityProvider } from '../../security/dashboardAccess';
import { SensitiveActionGateProvider } from '../../security/SensitiveActionGate';
import { isHaConnectionRecoveryStatus } from '../../services/haConnectionState';
import { useLookPreferences, type ActiveTileStyle } from '../../services/lookPreferences';
import { HomeAssistantRecoveryBanner } from './HomeAssistantRecoveryBanner';
import { CasaUiIntegrationBanner } from './CasaUiIntegrationBanner';
import { EditSessionDialogs } from './mainboard/EditSessionDialogs';
import { resolveHomeHeading } from './mainboard/homeHeading';
import { MainBoardRoutes } from './mainboard/MainBoardRoutes';
import { MainBoardSheets } from './mainboard/MainBoardSheets';
import { NotificationPageLayer } from './mainboard/NotificationPageLayer';
import { SecurityQuickAuthLayer } from './mainboard/SecurityQuickAuthLayer';
import { BoardCommandToasts, EditToolbarLayer, MainGuideLayer } from './mainboard/ShellLayers';
import { buildCompactDeviceCommands } from './mainboard/compactDeviceCommands';
import { StoreActivityInbox, StoreMusicMiniPlayer, StoreRadioPlayerProvider } from './mainboard/storeViews';
import { preloadShellOverlays } from './mainboard/mainBoardWorkspaces';
import { whenIdle } from '../../utils/whenIdle';
import { useHaConnection, type HaConnection } from './mainboard/useHaConnection';
import { useMainBoardShell } from './mainboard/useMainBoardShell';

// Loaded apart from the shell: see watchesNewAppliances below.
const NewApplianceWatcher = lazy(() => import('../../compact/equipment/appliances/NewApplianceWatcher'));
const ConsumableWatcher = lazy(() => import('../../compact/equipment/consumables/ConsumableWatcher'));

/**
 * The board: the connection to Home Assistant, whose states (an external
 * store) and registries the screens below read for themselves.
 */
export function MainBoard() {
  const profileSettings = useProfileSettings();
  // How a tile that is on looks on this device (Settings › Appearance).
  const [look] = useLookPreferences();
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
        <MainBoardShell connection={connection} profileSettings={profileSettings} tileStyle={look.activeTiles} />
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
  tileStyle,
}: {
  connection: HaConnection;
  profileSettings: ReturnType<typeof useProfileSettings>;
  tileStyle: ActiveTileStyle;
}) {
  // Every hook of the shell, in order, lives in useMainBoardShell.
  const {
    t, addNotification, store, isHaConnected, haStatus, haCurrentUser, dashboardSecurity, callHaApi, callHaService,
    registries, selection, editMode, isEditMode, navigation, isCompactViewport, isWideViewport,
    layout, persistence, session, sessionActions, mutations,
    sensorHistoryByEntity, detail, selectedWidget, activeWidgetSecrets, profile, activity, quickAuth,
    commands, cameraPtzEntityIds, haServiceRegistry, attention, generation, oauth,
    consumption, selectedConsumptionCardId, setSelectedConsumptionCardId, guides,
    inbox, wallTablet, routerNavigate, openStandaloneRoute, tablet, lastKnownStatus, nav,
  } = useMainBoardShell({ connection, profileSettings });
  // A push notification's page (/casaui/ebloc, /casaui/activitate): the
  // activity sheet opens over the board, any other page replaces it.
  // A notification's own page (/casaui/notificare-<id>) opens over the board.
  const [openNotificationId, setOpenNotificationId] = useState<string | null>(null);
  const openDeepLinkRef = useRef<(target: PanelDeepLinkTarget) => void>(() => undefined);
  openDeepLinkRef.current = (target) => {
    if (target.kind === 'notification') {
      inbox.setIsOpen(false);
      setOpenNotificationId(target.id);
      return;
    }
    setOpenNotificationId(null);
    if (target.kind === 'activity') {
      inbox.setIsOpen(true);
      return;
    }
    inbox.setIsOpen(false);
    if (openStandaloneRoute) void routerNavigate(buildDashboardLocation(), { replace: true });
    navigation.navigateWithinDashboard(target.route);
  };
  useEffect(() => subscribePanelDeepLinks((target) => openDeepLinkRef.current(target)), []);
  // The house's calendars and lists: a card on Home, an entry in More.
  const agendaNav = useAgendaNav();
  const withCalendar = (items: typeof nav.moreItems) => (agendaNav.item ? [agendaNav.item, ...items] : items);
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
    {/* Consumables that are due, told to everyone: anyone may say one was replaced. */}
    {isHaConnected ? (
      <Suspense fallback={null}>
        <ConsumableWatcher
          connected={isHaConnected}
          callApi={callHaApi ?? undefined}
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
    <HaApiProvider connected={isHaConnected} callApi={callHaApi} services={haServiceRegistry}>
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
    <AgendaProvider connected={isHaConnected} callApi={callHaApi} isOpen={agendaNav.isOpen} onOpenChange={agendaNav.setIsOpen}>
    <WallTabletShellProvider value={tablet.value}>
    <div
      className={`cx-app ${profileSettings.appearance === 'light' ? 'dashboard-theme-light' : 'dashboard-theme-dark'}`}
      data-tabbar={shouldShowCompactTabBar ? '' : undefined}
      data-tile-style={tileStyle}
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
          secondary={withCalendar(nav.sidebarSecondaryItems)}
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
            items: withCalendar(nav.moreItems),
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

      <NotificationPageLayer
        notificationId={openNotificationId}
        callApi={callHaApi}
        connected={isHaConnected}
        entityRegistry={registries.entities}
        onClose={() => setOpenNotificationId(null)}
        onOpenEntity={detail.openEntityDetail}
        onNavigate={navigation.navigateWithinDashboard}
        onOpenTarget={(target) => openDeepLinkRef.current(target)}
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
    </AgendaProvider>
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
