/**
 * The Dispozitive page: the screens running Casa UI and the appliances of the
 * house. Its own path, /equipment, because saved menus of old releases used
 * /devices for an app that is gone. Kept apart from the page so the
 * shell can import it without pulling the lazily loaded page into the main
 * bundle.
 *
 *   /equipment                      the screens (tablets, phones, laptops)
 *   /equipment?tab=appliances       the appliances, by room
 *   /equipment/screen/<device id>   one screen
 *   /equipment/appliance/<id>       one appliance (a Home Assistant device id)
 *   /equipment/this-device          this browser as a screen, and wall tablet mode
 *   /equipment/this-device/scene-test?weather=storm   the weather scene test (rain, storm, snow)
 *   /equipment/types                the kinds of appliance (profiles), for administrators
 *   /equipment/types/<id>           one profile; /equipment/types/new?from=<id> a copy to start from
 *
 * Works for browser routes and for the hash routes of embedded installs.
 */

export const EQUIPMENT_ROUTE = '/equipment';
export const APPLIANCES_ROUTE = '/equipment?tab=appliances';
export const THIS_DEVICE_ROUTE = '/equipment/this-device';
export const PROFILES_ROUTE = '/equipment/types';

const SCENE_TEST_WEATHERS = ['rain', 'storm', 'snow'] as const;
export type SceneTestRouteWeather = (typeof SCENE_TEST_WEATHERS)[number];

export function sceneTestRoute(weather: SceneTestRouteWeather) {
  return `${THIS_DEVICE_ROUTE}/scene-test?weather=${weather}`;
}

export function screenRoute(deviceId: string) {
  return `${EQUIPMENT_ROUTE}/screen/${encodeURIComponent(deviceId)}`;
}

export function applianceRoute(applianceId: string) {
  return `${EQUIPMENT_ROUTE}/appliance/${encodeURIComponent(applianceId)}`;
}

export function profileRoute(profileId: string) {
  return `${PROFILES_ROUTE}/${encodeURIComponent(profileId)}`;
}

export function newProfileRoute(copyOf: string) {
  return `${PROFILES_ROUTE}/new?from=${encodeURIComponent(copyOf)}`;
}

export type EquipmentView =
  | { kind: 'screens' }
  | { kind: 'appliances' }
  | { kind: 'screen'; deviceId: string }
  | { kind: 'appliance'; applianceId: string }
  | { kind: 'thisDevice' }
  | { kind: 'sceneTest'; weather: SceneTestRouteWeather }
  | { kind: 'profiles' }
  | { kind: 'profile'; profileId: string; copyOf?: string };

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function viewOf(url: URL): EquipmentView | null {
  const segments = url.pathname.split('/').filter(Boolean);
  const index = segments.findIndex((segment) => segment.toLowerCase() === 'equipment');
  if (index < 0) return null;
  const [section, id] = segments.slice(index + 1);
  const kind = section?.toLowerCase();
  if (kind === 'screen' && id) return { kind: 'screen', deviceId: decode(id) };
  if (kind === 'appliance' && id) return { kind: 'appliance', applianceId: decode(id) };
  if (kind === 'this-device') {
    const weather = url.searchParams.get('weather');
    if (id?.toLowerCase() === 'scene-test') {
      return { kind: 'sceneTest', weather: (SCENE_TEST_WEATHERS as readonly string[]).includes(weather ?? '') ? (weather as SceneTestRouteWeather) : 'storm' };
    }
    return { kind: 'thisDevice' };
  }
  if (kind === 'types') {
    if (!id) return { kind: 'profiles' };
    const copyOf = url.searchParams.get('from');
    return copyOf ? { kind: 'profile', profileId: decode(id), copyOf } : { kind: 'profile', profileId: decode(id) };
  }
  return url.searchParams.get('tab')?.toLowerCase() === 'appliances' ? { kind: 'appliances' } : { kind: 'screens' };
}

/** Which part of the page a route opens, or null for a route elsewhere. */
export function parseEquipmentRoute(route: string): EquipmentView | null {
  const value = route.trim();
  if (!value) return null;
  try {
    const url = new URL(value, 'http://dashboard.local');
    const fromPath = viewOf(url);
    if (fromPath) return fromPath;
    const hash = url.hash.replace(/^#/, '');
    return hash ? viewOf(new URL(hash.startsWith('/') ? hash : `/${hash}`, 'http://dashboard.local')) : null;
  } catch {
    return null;
  }
}

export function isEquipmentNavigationTarget(route: string) {
  return parseEquipmentRoute(route) !== null;
}
