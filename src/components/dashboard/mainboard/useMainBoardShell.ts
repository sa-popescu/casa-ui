// The board shell's hooks, in the order the shell calls them: navigation, the
// layout and its edit session, the open device, the people, the commands and
// the compact shell. MainBoard.tsx draws what they return.
import { useMemo } from 'react';
import { useAccountPreferencesSync } from '../../../hooks/useAccountPreferencesSync';
import { useI18n } from '../../../i18n/I18nProvider';
import { useNotifications } from '../../../context/NotificationProvider';
import { useWallTabletShellValue } from '../../../compact/tablet/wallTabletShell';
import { useLastKnownHomeStatus } from '../../../hooks/useLastKnownHome';
import { useWallTabletSettings } from '../../../services/wallTabletSettings';
import { useConsumptionConfig } from '../../../hooks/useConsumptionConfig';
import { useConsumptionCardSelection } from '../../../hooks/useConsumptionCardSelection';
import { useDashboardGeneration } from '../../../hooks/useDashboardGeneration';
import { useLocation, useNavigate } from 'react-router';
import { useDeviceAuth } from '../../../hooks/useDeviceAuth';
import { useResumeLastPage } from '../../../hooks/useResumeLastPage';
import { readStandaloneRoute } from '../../../navigation/standaloneRoutes';
import { useEnergyAttentionWatcher } from '../../../hooks/useEnergyInsights';
import { canPublishDashboardLayout } from '../../../hooks/dashboardLayoutPersistence/layoutLoadStatus';
import { useHaRegistries } from '../../../hooks/useHaRegistries';
import { useAccountSidebarPreference } from '../../../hooks/useHaShellPreferences';
import type { useProfileSettings } from '../../../hooks/useProfileSettings';
import type { HaRegistryKind } from '../../../services/haRegistryService';
import { useWidgetSecrets } from '../../../services/widgetSecrets';
import { useVisibleHomeAttention } from '../../homeAttention/useVisibleHomeAttention';
import { toTrimmedString } from './mainBoardValueUtils';
import { useActivityFeeds } from './useActivityFeeds';
import { useActivityInbox } from './useActivityInbox';
import { useBoardEditing } from './useBoardEditing';
import { useCameraPtzEntityIds } from './useCameraPtzCommands';
import { useCompactNavItems } from './useCompactNavItems';
import { useDetailSelection, useSelectionState } from './useDetailSelection';
import { useDeviceCommands } from './useDeviceCommands';
import { useEditModeState } from './useEditorSession';
import type { HaConnection } from './useHaConnection';
import { useHaServiceRegistry } from './useHaServiceRegistry';
import { useMainGuides } from './useMainGuides';
import { useOAuthFlow } from './useOAuthFlow';
import { useProfileMembers } from './useProfileMembers';
import { useSecurityQuickAuthState } from './useSecurityQuickAuthState';
import { useSensorHistory } from './useSensorHistory';
import { useShellNavigation, useViewportFlags } from './useShellNavigation';

const SHELL_REGISTRIES: readonly HaRegistryKind[] = ['entity', 'device'];

export function useMainBoardShell({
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
  // The theme, background, look and menu follow the account to every device.
  useAccountPreferencesSync({
    connected: isHaConnected,
    callApi: callHaApi,
    appearanceMode: profileSettings.appearanceMode,
    setAppearanceMode: profileSettings.setAppearanceMode,
    background: profileSettings.background,
    setBackground: profileSettings.setBackground,
  });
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
    isToolPageOpen: navigation.isConsumptionView || navigation.isAutomationView,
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
  const routerNavigate = useNavigate();
  // The view drawn over the board (the baby monitor), when one is open.
  const openStandaloneRoute = readStandaloneRoute(useLocation().search);
  // After a reload (an update, a restart of Home Assistant or of the tablet)
  // the device comes back to the page it showed, the baby monitor included.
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
    showHomeAssistant: Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner) && !tablet.value.active,
  });

  return {
    t,
    addNotification,
    store,
    isHaConnected,
    haStatus,
    haCurrentUser,
    dashboardSecurity,
    callHaApi,
    callHaService,
    registries,
    selection,
    editMode,
    isEditMode,
    navigation,
    isCompactViewport,
    isWideViewport,
    layout,
    persistence,
    session,
    sessionActions,
    mutations,
    sensorHistoryByEntity,
    detail,
    selectedWidget,
    activeWidgetSecrets,
    profile,
    activity,
    quickAuth,
    commands,
    cameraPtzEntityIds,
    // The services Home Assistant offers, for the appliance pages' actions.
    haServiceRegistry,
    attention,
    generation,
    oauth,
    consumption,
    selectedConsumptionCardId,
    setSelectedConsumptionCardId,
    guides,
    inbox,
    wallTablet,
    routerNavigate,
    openStandaloneRoute,
    tablet,
    lastKnownStatus,
    nav,
  };
}
