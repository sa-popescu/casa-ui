import { useHiddenMenuModules } from '../../../services/menuModules';
import { useCallback } from 'react';
import { Activity, House, PencilLine, Settings2, Tv, UserRound, Video } from 'lucide-react';
import type { CompactNavItem } from '../../../compact/shell/CompactNavigation';
import { TV_ROUTE } from '../../../compact/tv/tvRoute';
import { HA_SETTINGS_ROUTE } from '../../../pages/settings/homeAssistant/haSettingsRoutes';
import { useEntityStates } from '../../../hooks/useHaEntities';
import type { SidebarQuickPath } from '../../../hooks/useProfileSettings';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import {
  getDashboardNavigationIcon,
  isDashboardNavigationEntryActive,
  resolveAvailableNavigationRouteIds,
  resolveDashboardNavigationEntries,
  resolveHomeNavigationCapabilities,
  TOOL_DASHBOARD_ROUTE_IDS,
  type HomeNavigationCapabilities,
  type NavigationEntitySignal,
} from '../dashboardNavigation';
import { loadTvPage, prefetchDashboardWorkspace } from './mainBoardWorkspaces';
import type { ShellNavigation } from './useShellNavigation';

function sameCapabilities(left: HomeNavigationCapabilities, right: HomeNavigationCapabilities) {
  return (
    left.hasMediaPlayer === right.hasMediaPlayer &&
    left.hasSecuritySurface === right.hasSecuritySurface &&
    left.hasConsumptionSource === right.hasConsumptionSource
  );
}

/**
 * Which optional destinations this home can reach. The navigation surfaces
 * are derived from it rather than from a fixed tab list, so a home with no
 * alarm and no cameras does not spend a slot on Security and one with
 * fourteen players does spend one on Media.
 *
 * Both registries are read: the entity registry carries the integration and
 * the device class, and the live states cover entities that never reached
 * the registry.
 */
function useHomeNavigationCapabilities(entityRegistry: HaEntityRegistryEntry[]) {
  const selector = useCallback(
    (states: HaEntityStateMap) => {
      const signals: NavigationEntitySignal[] = entityRegistry.map((entry) => ({
        entityId: entry.entityId,
        deviceClass: entry.deviceClass,
        platform: entry.platform,
      }));
      Object.entries(states).forEach(([entityId, entity]) => {
        const deviceClass = entity?.rawAttributes?.device_class;
        signals.push({ entityId, deviceClass: typeof deviceClass === 'string' ? deviceClass : undefined });
      });
      return resolveHomeNavigationCapabilities(signals);
    },
    [entityRegistry],
  );
  return useEntityStates(selector, sameCapabilities, { raw: true });
}

/**
 * One navigation per screen size: a labelled sidebar from 1024 px, an icon
 * rail from 768 px and a tab bar with "More" below that. The entries come
 * from the same route list and capabilities.
 */
export function useCompactNavItems({
  navigation,
  sidebarPaths,
  entityRegistry,
  isEditMode,
  canToggleEditMode,
  isDashboardSaveBusy,
  onToggleEdit,
  isBabyMonitorAvailable,
  onOpenBabyMonitor,
  isActivityInboxOpen,
  setIsActivityInboxOpen,
  activityBadgeCount,
  showHomeAssistant = false,
}: {
  navigation: ShellNavigation;
  sidebarPaths: SidebarQuickPath[];
  entityRegistry: HaEntityRegistryEntry[];
  isEditMode: boolean;
  canToggleEditMode: boolean;
  isDashboardSaveBusy: boolean;
  onToggleEdit: () => void;
  isBabyMonitorAvailable: boolean;
  onOpenBabyMonitor: () => void;
  isActivityInboxOpen: boolean;
  setIsActivityInboxOpen: (open: boolean) => void;
  activityBadgeCount: number;
  // Home Assistant's own settings, for administrators and never on the wall tablet.
  showHomeAssistant?: boolean;
}) {
  const { t } = useI18n();
  const homeNavigationCapabilities = useHomeNavigationCapabilities(entityRegistry);
  const hiddenModules = useHiddenMenuModules();
  const { isProfileOpen, isSettingsView, isTvView, isHomeView, currentNavigationRoute } = navigation;

  const toCompactNavItem = (entry: SidebarQuickPath, routeId?: string): CompactNavItem => ({
    id: routeId ?? entry.id,
    label: routeId === 'home' ? t('compact.home.title') : entry.label,
    icon: getDashboardNavigationIcon(entry.icon),
    current:
      !isProfileOpen &&
      !isSettingsView &&
      !(routeId === 'media' && isTvView) &&
      isDashboardNavigationEntryActive({ entry, isEditMode: false, activeRoute: currentNavigationRoute }),
    onSelect: () => {
      setIsActivityInboxOpen(false);
      navigation.setRequestedRoomId(null);
      navigation.handleSidebarPathClick(entry);
    },
    onPrefetch: () => prefetchDashboardWorkspace(entry.path),
  });

  // The parts this device left out of its menu (Settings › Appearance).
  const shown = (item: CompactNavItem) => !(hiddenModules as ReadonlySet<string>).has(item.id);
  const primaryRouteIds = resolveAvailableNavigationRouteIds(homeNavigationCapabilities);
  const compactPrimaryNavItems = resolveDashboardNavigationEntries(sidebarPaths, primaryRouteIds, t)
    .map((entry, index) => toCompactNavItem(entry, primaryRouteIds[index]))
    .filter(shown);
  const compactToolNavItems = resolveDashboardNavigationEntries(sidebarPaths, TOOL_DASHBOARD_ROUTE_IDS, t)
    .map((entry, index) => toCompactNavItem(entry, TOOL_DASHBOARD_ROUTE_IDS[index]))
    .filter(shown);
  const tvNavItem: CompactNavItem = {
    id: 'tv',
    label: t('compact.tv.title'),
    icon: Tv,
    current: isTvView && !isProfileOpen && !isSettingsView,
    onSelect: () => {
      setIsActivityInboxOpen(false);
      navigation.navigateWithinDashboard(TV_ROUTE);
    },
    onPrefetch: () => void loadTvPage(),
  };
  // TV sits right after Media in the sidebar (Radio and the library are tabs
  // of Media). The phone's four tab slots keep the main rooms of the app, so
  // there TV is one tap away in More.
  const mediaNavIndex = compactPrimaryNavItems.findIndex((item) => item.id === 'media');
  const tvNavItems = shown(tvNavItem) ? [tvNavItem] : [];
  const primaryWithMedia =
    mediaNavIndex >= 0
      ? [
          ...compactPrimaryNavItems.slice(0, mediaNavIndex + 1),
          ...tvNavItems,
          ...compactPrimaryNavItems.slice(mediaNavIndex + 1),
        ]
      : [...compactPrimaryNavItems, ...tvNavItems];
  const babyNavItems: CompactNavItem[] = isBabyMonitorAvailable
    ? [{ id: 'baby', label: t('babyMonitor.title'), icon: Video, onSelect: onOpenBabyMonitor }]
    : [];
  // The baby monitor is opened in a hurry, often from the wall tablet: it sits
  // right after Home so no short screen hides it below the fold of the rail.
  const homeNavIndex = primaryWithMedia.findIndex((item) => item.id === 'home');
  const sidebarPrimaryItems = [
    ...primaryWithMedia.slice(0, homeNavIndex + 1),
    ...babyNavItems,
    ...primaryWithMedia.slice(homeNavIndex + 1),
  ];
  const activityNavItem: CompactNavItem = {
    id: 'activity',
    label: t('compact.nav.activity'),
    icon: Activity,
    pressed: isActivityInboxOpen,
    badge: activityBadgeCount,
    onSelect: () => setIsActivityInboxOpen(true),
  };
  const settingsNavItem: CompactNavItem = {
    id: 'settings',
    label: t('navigation.settings'),
    icon: Settings2,
    current: isSettingsView || isProfileOpen,
    onSelect: () => {
      setIsActivityInboxOpen(false);
      navigation.openSettingsRoute();
    },
    onPrefetch: () => prefetchDashboardWorkspace('/settings'),
  };
  const editNavItem: CompactNavItem | null = canToggleEditMode
    ? {
        id: 'edit',
        label: isHomeView ? t('compact.nav.edit') : t('compact.edit.enter'),
        icon: PencilLine,
        pressed: isEditMode,
        disabled: isDashboardSaveBusy,
        onSelect: onToggleEdit,
      }
    : null;
  // Home Assistant's own settings, inside Casa UI: the integrations, repairs,
  // bell, log and backups drawn by Casa UI, and every other Home Assistant
  // page opened in a frame with the way back. The name is Home Assistant's
  // own, the same in every language.
  const homeAssistantNavItem: CompactNavItem | null = showHomeAssistant
    ? {
        id: 'home-assistant',
        label: 'Home Assistant',
        icon: House,
        onSelect: () => navigation.navigateWithinDashboard(HA_SETTINGS_ROUTE),
      }
    : null;
  const profileNavItem: CompactNavItem = {
    id: 'profile',
    label: t('navigation.profile.open'),
    icon: UserRound,
    current: isProfileOpen,
    onSelect: () => navigation.openProfileRoute('members'),
    onPrefetch: () => prefetchDashboardWorkspace('/profile'),
  };

  return {
    sidebarPrimaryItems,
    // The sidebar's second group: the tools.
    sidebarSecondaryItems: compactToolNavItems,
    // Home has its own Edit button on tablets and desktops.
    sidebarUtilityItems: [
      activityNavItem,
      ...(editNavItem && !isHomeView ? [editNavItem] : []),
      settingsNavItem,
      ...(homeAssistantNavItem ? [homeAssistantNavItem] : []),
    ],
    tabItems: compactPrimaryNavItems.slice(0, 4),
    moreItems: [
      ...babyNavItems,
      ...tvNavItems,
      ...compactPrimaryNavItems.slice(4),
      ...compactToolNavItems,
      activityNavItem,
      ...(editNavItem ? [editNavItem] : []),
      settingsNavItem,
      profileNavItem,
      ...(homeAssistantNavItem ? [homeAssistantNavItem] : []),
    ],
  };
}
