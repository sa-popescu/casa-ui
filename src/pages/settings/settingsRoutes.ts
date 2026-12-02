// The addresses the Settings page draws and how any other address is read.
// No React here, so the routing rules can be tested without rendering a page.

import { EQUIPMENT_ROUTE, THIS_DEVICE_ROUTE, screenRoute } from '../../compact/equipment/equipmentRoute';
import { isHaSettingsPath } from './homeAssistant/haSettingsRoutes';
import { isServicesPath } from './services/servicesRoutes';
import { settingsCategoryOfRoute } from './settingsCategories';

// Every address this page draws. The System page used to be the fallback for
// anything else under /settings, so a mistyped or outdated link opened the
// power and update actions; an unknown address now opens the Settings hub.
// That is also where the retired pages lead: /settings/home (its rows are on
// the hub), /settings/dashboard (counters and a link to Home) and
// /settings/security (one button to the Security page, now a hub row).
// The browsers with Casa UI open used to be listed at CASA_DEVICES_ROUTE (one
// of them at CASA_DEVICES_ROUTE/<its id>) and wall tablet mode at
// /settings/tablet. Both moved to the Dispozitive page; the old addresses,
// still in bookmarks and in screens' saved last page, lead there.
export const CASA_DEVICES_ROUTE = '/settings/casa-devices';

const SETTINGS_PAGE_PATHS = new Set([
  '/support',
  '/settings',
  '/settings/devices',
  '/settings/entities',
  '/settings/attention',
  '/settings/modes',
  '/settings/appearance',
  '/settings/language',
  '/settings/advanced',
  '/settings/data/history',
  '/settings/access',
  '/settings/connections',
  '/settings/panel',
  '/settings/data',
  '/settings/system',
  '/settings/notifications',
  '/settings/tablet',
  '/settings/health',
  CASA_DEVICES_ROUTE,
]);

export function resolveSettingsPagePath(navigationRoute: string | undefined) {
  const path = navigationRoute?.split(/[?#]/, 1)[0]!.replace(/\/+$/, '') || '/settings';
  if (
    SETTINGS_PAGE_PATHS.has(path) ||
    path.startsWith('/settings/devices/') ||
    path.startsWith(`${CASA_DEVICES_ROUTE}/`) ||
    // Home Assistant's own settings: /settings/ha, its pages and the pages it opens.
    isHaSettingsPath(path) ||
    // Accounts and services: /settings/services and each provider's page.
    isServicesPath(path) ||
    // One category of the hub: /settings/section/<id>.
    settingsCategoryOfRoute(path) !== null
  ) {
    return path;
  }
  return '/settings';
}

/** Where an old address of a page that moved out of Settings leads now, or null. */
export function movedOutOfSettingsTarget(settingsPath: string): string | null {
  if (settingsPath === '/settings/tablet') {
    return THIS_DEVICE_ROUTE;
  }
  if (settingsPath === CASA_DEVICES_ROUTE) {
    return EQUIPMENT_ROUTE;
  }
  if (settingsPath.startsWith(`${CASA_DEVICES_ROUTE}/`)) {
    return screenRoute(settingsPath.slice(CASA_DEVICES_ROUTE.length + 1));
  }
  return null;
}

/** The device id at the end of /settings/devices/<id>, decoded when it can be. */
export function settingsDeviceId(settingsPath: string): string {
  const encodedDeviceId = settingsPath.slice('/settings/devices/'.length);
  let deviceId = encodedDeviceId;
  try {
    deviceId = decodeURIComponent(encodedDeviceId);
  } catch {
    deviceId = encodedDeviceId;
  }
  return deviceId;
}
