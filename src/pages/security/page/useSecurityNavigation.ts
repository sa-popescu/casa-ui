/**
 * Which of the Security page's views is on screen (the overview, all cameras
 * or all sensors), kept in step with the address or, inside a host that
 * routes by itself, with the route it passes down.
 */
import { useEffect, useState } from 'react';
import {
  SECURITY_CAMERAS_PATH,
  SECURITY_OVERVIEW_PATH,
  SECURITY_SENSORS_PATH,
  isSecurityCamerasNavigationTarget,
  isSecuritySensorsNavigationTarget,
  resolveSecurityCamerasFromLocation,
  resolveSecuritySensorsFromLocation,
} from './securityRoutes';

export function useSecurityNavigation({
  suppressBrowserNavigation,
  navigationRoute,
  effectiveSecurityEditMode,
}: {
  suppressBrowserNavigation: boolean;
  navigationRoute: string;
  effectiveSecurityEditMode: boolean;
}) {
  const [isCameraDirectoryView, setIsCameraDirectoryView] = useState(() => resolveSecurityCamerasFromLocation());
  const [isSensorDirectoryView, setIsSensorDirectoryView] = useState(() => resolveSecuritySensorsFromLocation());

  useEffect(() => {
    if (typeof window === 'undefined' || suppressBrowserNavigation) return undefined;
    const syncFromLocation = () => {
      setIsCameraDirectoryView(resolveSecurityCamerasFromLocation());
      setIsSensorDirectoryView(resolveSecuritySensorsFromLocation());
    };
    syncFromLocation();
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, [suppressBrowserNavigation]);

  useEffect(() => {
    if (!suppressBrowserNavigation || !navigationRoute) return;
    setIsCameraDirectoryView(isSecurityCamerasNavigationTarget(navigationRoute));
    setIsSensorDirectoryView(isSecuritySensorsNavigationTarget(navigationRoute));
  }, [navigationRoute, suppressBrowserNavigation]);

  const navigateSecurityPage = (targetPath: string) => {
    const normalizedTarget = `${targetPath}`.trim();
    if (!normalizedTarget) return;
    if (suppressBrowserNavigation || typeof window === 'undefined') {
      setIsCameraDirectoryView(isSecurityCamerasNavigationTarget(normalizedTarget));
      setIsSensorDirectoryView(isSecuritySensorsNavigationTarget(normalizedTarget));
      return;
    }
    const currentRoute = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentRoute !== normalizedTarget) {
      window.history.pushState({}, '', normalizedTarget);
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
    setIsCameraDirectoryView(isSecurityCamerasNavigationTarget(normalizedTarget));
    setIsSensorDirectoryView(isSecuritySensorsNavigationTarget(normalizedTarget));
  };

  const openAllCamerasPage = () => {
    if (effectiveSecurityEditMode) return;
    navigateSecurityPage(SECURITY_CAMERAS_PATH);
  };
  const openAllSensorsPage = () => {
    if (effectiveSecurityEditMode) return;
    navigateSecurityPage(SECURITY_SENSORS_PATH);
  };
  const openSecurityOverviewPage = () => navigateSecurityPage(SECURITY_OVERVIEW_PATH);
  const isSecurityDirectoryView = isCameraDirectoryView || isSensorDirectoryView;

  return {
    isCameraDirectoryView,
    isSensorDirectoryView,
    isSecurityDirectoryView,
    openAllCamerasPage,
    openAllSensorsPage,
    openSecurityOverviewPage,
  };
}
