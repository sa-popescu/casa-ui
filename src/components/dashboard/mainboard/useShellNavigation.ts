import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { resolveApplicationRoutePath } from '../../../navigation/applicationRoutes';
import type { ProfileSectionId } from '../../settings/profileModels';
import type { SettingsManagementSectionId } from '../../settings/settingsManagementRegistry';
import { isTvNavigationTarget } from '../../../compact/tv/tvRoute';
import { isLibraryNavigationTarget, isPodcastsNavigationTarget, isRadioNavigationTarget } from '../../../compact/media/mediaTabRoute';
import { isCompactViewportNow, isWideViewportNow } from '../dashboardViewport';
import {
  isExternalNavigationTarget,
  isNestedDashboardNavigationTarget,
  isProfileNavigationTarget,
  isSettingsNavigationTarget,
  resolveAppGalleryFromLocation,
  resolveAutomationFromLocation,
  resolveConsumptionDetailFromLocation,
  resolveConsumptionFromLocation,
  resolveDashboardRouteFlags,
  resolveEquipmentFromLocation,
  resolveEditAvailabilityFromLocation,
  resolveMediaFromLocation,
  resolveProfileFromLocation,
  resolveRoomsFromLocation,
  resolveSecurityCamerasFromLocation,
  resolveSecurityFromLocation,
  resolveSettingsFromLocation,
  shouldUseBrowserRouteNavigation,
  type DashboardRouteFlags,
} from './mainBoardNavigation';
import { prefetchDashboardWorkspace } from './mainBoardWorkspaces';
import { setClientLogRoute } from '../../../services/clientLog';

/** The screen's size class, followed on resize. */
export function useViewportFlags() {
  const [isCompactViewport, setIsCompactViewport] = useState(isCompactViewportNow);
  const [isWideViewport, setIsWideViewport] = useState(isWideViewportNow);
  useEffect(() => {
    const updateViewport = () => {
      const nextCompact = isCompactViewportNow();
      setIsCompactViewport((current) => (current === nextCompact ? current : nextCompact));
      const nextWide = isWideViewportNow();
      setIsWideViewport((current) => (current === nextWide ? current : nextWide));
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
    };
  }, []);
  return { isCompactViewport, isWideViewport };
}

/**
 * Which page the board shows and how it gets to another one. Outside Home
 * Assistant the browser's routes are used; inside the panel the route is kept
 * here, since the parent owns the address bar.
 */
export function useShellNavigation({
  onLeaveEditableRoute,
  onRouteSelected,
}: {
  // Edit mode ends when the new page cannot be edited.
  onLeaveEditableRoute: () => void;
  // A page chosen from the navigation closes the open device.
  onRouteSelected: () => void;
}) {
  const navigate = useNavigate();
  const routerLocation = useLocation();
  const canUseBrowserRouteNavigation = useMemo(shouldUseBrowserRouteNavigation, []);
  const [isProfileOpen, setIsProfileOpen] = useState(resolveProfileFromLocation);
  const [profileInitialSection, setProfileInitialSection] = useState<ProfileSectionId>('members');
  const [isConsumptionView, setIsConsumptionView] = useState(resolveConsumptionFromLocation);
  const [isConsumptionDetailView, setIsConsumptionDetailView] = useState(resolveConsumptionDetailFromLocation);
  const [isAutomationView, setIsAutomationView] = useState(resolveAutomationFromLocation);
  const [isAppGalleryView, setIsAppGalleryView] = useState(resolveAppGalleryFromLocation);
  const [isRoomsView, setIsRoomsView] = useState(resolveRoomsFromLocation);
  const [isMediaView, setIsMediaView] = useState(resolveMediaFromLocation);
  const [isEquipmentView, setIsEquipmentView] = useState(resolveEquipmentFromLocation);
  const [isSecurityView, setIsSecurityView] = useState(resolveSecurityFromLocation);
  const [isSecurityCamerasView, setIsSecurityCamerasView] = useState(resolveSecurityCamerasFromLocation);
  const [isSettingsView, setIsSettingsView] = useState(resolveSettingsFromLocation);
  const [isEditAvailableForRoute, setIsEditAvailableForRoute] = useState(resolveEditAvailabilityFromLocation);
  const [internalNavigationRoute, setInternalNavigationRoute] = useState(() =>
    typeof window === 'undefined' || !canUseBrowserRouteNavigation ? '/home' : window.location.href,
  );
  // The room a Home room header asked Rooms to show.
  const [requestedRoomId, setRequestedRoomId] = useState<string | null>(null);
  const profileReturnRouteRef = useRef('/home');

  const browserRoute = `${routerLocation.pathname}${routerLocation.search}${routerLocation.hash}`;
  const currentNavigationRoute = canUseBrowserRouteNavigation ? browserRoute : internalNavigationRoute;

  const applyRouteFlags = (flags: DashboardRouteFlags) => {
    setIsConsumptionView(flags.isConsumption);
    setIsConsumptionDetailView(flags.isConsumptionDetail);
    setIsAutomationView(flags.isAutomation);
    setIsAppGalleryView(flags.isAppGallery);
    setIsRoomsView(flags.isRooms);
    setIsMediaView(flags.isMedia);
    setIsEquipmentView(flags.isEquipment);
    setIsSecurityView(flags.isSecurity);
    setIsSecurityCamerasView(flags.isSecurityCameras);
    setIsSettingsView(flags.isSettings);
    setIsProfileOpen(flags.isProfile);
    if (flags.isProfile) {
      setProfileInitialSection((currentSection) =>
        currentSection === 'movements' || currentSection === 'members' || currentSection === 'security'
          ? currentSection
          : 'members',
      );
    }
    setIsEditAvailableForRoute(flags.isEditAvailable);
  };

  useEffect(() => {
    applyRouteFlags(resolveDashboardRouteFlags(currentNavigationRoute, canUseBrowserRouteNavigation));
    // The route is the only input; the setters are stable.
  }, [canUseBrowserRouteNavigation, currentNavigationRoute]);

  // Error reports name the page they happened on.
  useEffect(() => setClientLogRoute(currentNavigationRoute), [currentNavigationRoute]);

  const handleSidebarPathClick = (entry: { id: string; path: string }) => {
    const target = resolveApplicationRoutePath(entry.id, entry.path);
    if (!target || typeof window === 'undefined') {
      return;
    }
    const normalized = target;

    if (!isExternalNavigationTarget(normalized)) {
      const normalizedRouteForNavigate = normalized.startsWith('#')
        ? `${routerLocation.pathname}${routerLocation.search}${normalized}`
        : normalized.startsWith('?')
          ? `${routerLocation.pathname}${normalized}`
          : normalized;

      if (canUseBrowserRouteNavigation) {
        if (normalizedRouteForNavigate !== browserRoute) {
          navigate(normalizedRouteForNavigate);
        }
      } else {
        setInternalNavigationRoute(normalizedRouteForNavigate);
      }

      const flags = resolveDashboardRouteFlags(normalizedRouteForNavigate, canUseBrowserRouteNavigation);
      applyRouteFlags(flags);
      onRouteSelected();
      if (!flags.isEditAvailable) {
        onLeaveEditableRoute();
      }
      return;
    }

    const currentAbsoluteRoute = `${window.location.origin}${browserRoute}`;
    if (normalized === currentAbsoluteRoute) {
      return;
    }
    window.location.assign(normalized);
  };

  const navigateWithinDashboard = (path: string) => {
    prefetchDashboardWorkspace(path);
    if (canUseBrowserRouteNavigation) {
      if (path !== browserRoute) {
        navigate(path);
      }
      return;
    }
    setInternalNavigationRoute(path);
  };

  const openProfileRoute = (section: ProfileSectionId = 'members') => {
    const currentRoute = currentNavigationRoute;
    if (!isProfileNavigationTarget(currentRoute) && !isSettingsNavigationTarget(currentRoute)) {
      profileReturnRouteRef.current = currentRoute || '/home';
    } else if (currentRoute.split(/[?#]/, 1)[0]!.replace(/\/+$/, '') === '/settings') {
      profileReturnRouteRef.current = '/settings';
    }
    setProfileInitialSection(section);
    setIsProfileOpen(true);
    navigateWithinDashboard('/profile');
  };

  const openSettingsRoute = () => {
    setIsProfileOpen(false);
    navigateWithinDashboard('/settings');
  };

  const closeProfileRoute = () => {
    setIsProfileOpen(false);
    setProfileInitialSection('members');
    if (isProfileNavigationTarget(currentNavigationRoute)) {
      navigateWithinDashboard(profileReturnRouteRef.current || '/home');
    }
  };

  // TV is a tab of Media (/media?tab=tv), so the phone keeps its tab bar there.
  const isTvView = isMediaView && isTvNavigationTarget(currentNavigationRoute);
  // Radio and the music library are Media tabs too (/media?tab=radio, ?tab=library).
  const isRadioView = isMediaView && isRadioNavigationTarget(currentNavigationRoute);
  const isMusicLibraryView = isMediaView && isLibraryNavigationTarget(currentNavigationRoute);
  // Podcasts are the same library, opened on its podcasts (/media?tab=podcasts).
  const isPodcastsView = isMediaView && isPodcastsNavigationTarget(currentNavigationRoute);
  const isSecurityImmersiveView = isSecurityView && isSecurityCamerasView;
  const isConsumptionImmersiveView = isConsumptionView && isConsumptionDetailView;
  const isAppGalleryImmersiveView = isAppGalleryView && isNestedDashboardNavigationTarget(currentNavigationRoute);
  const isImmersiveView = isSecurityImmersiveView || isConsumptionImmersiveView || isAppGalleryImmersiveView;
  const isDashboardCanvasView =
    !isConsumptionView &&
    !isAutomationView &&
    !isAppGalleryView &&
    !isRoomsView &&
    !isMediaView &&
    !isEquipmentView &&
    !isSecurityView &&
    !isSettingsView;
  const isHomeView = isDashboardCanvasView && !isProfileOpen;
  const isNestedDashboardPage = isNestedDashboardNavigationTarget(currentNavigationRoute);
  const settingsPath = currentNavigationRoute.split(/[?#]/, 1)[0]!.replace(/\/+$/, '');
  const settingsManagementSection: SettingsManagementSectionId | null =
    settingsPath === '/settings/access'
      ? 'members'
      : settingsPath === '/settings/connections'
        ? 'ha'
        : settingsPath === '/settings/panel'
          ? 'panel'
          : settingsPath === '/settings/data'
            ? 'config'
            : null;

  return {
    navigate,
    routerLocation,
    canUseBrowserRouteNavigation,
    internalNavigationRoute,
    setInternalNavigationRoute,
    currentNavigationRoute,
    isProfileOpen,
    profileInitialSection,
    isConsumptionView,
    isConsumptionDetailView,
    setIsConsumptionDetailView,
    isAutomationView,
    isAppGalleryView,
    isRoomsView,
    isMediaView,
    isEquipmentView,
    isSecurityView,
    isSettingsView,
    isEditAvailableForRoute,
    isTvView,
    isRadioView,
    isMusicLibraryView,
    isPodcastsView,
    isImmersiveView,
    isHomeView,
    isNestedDashboardPage,
    settingsManagementSection,
    requestedRoomId,
    setRequestedRoomId,
    handleSidebarPathClick,
    navigateWithinDashboard,
    openProfileRoute,
    openSettingsRoute,
    closeProfileRoute,
  };
}

export type ShellNavigation = ReturnType<typeof useShellNavigation>;
