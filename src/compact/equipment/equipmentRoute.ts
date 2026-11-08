/**
 * The Dispozitive page: the screens running Casa UI and the appliances of the
 * house. Its own path, /equipment, because /devices is an old alias of the
 * irrigation page that saved menus still use. Kept apart from the page so the
 * shell can import it without pulling the lazily loaded page into the main
 * bundle.
 *
 *   /equipment                      the screens (tablets, phones, laptops)
 *   /equipment?tab=appliances       the appliances, by room
 *   /equipment/screen/<device id>   one screen
 *   /equipment/appliance/<id>       one appliance (a Home Assistant device id)
 *   /equipment/this-device          this browser as a screen, and wall tablet mode
 *
 * Works for browser routes and for the hash routes of embedded installs.
 */

export const EQUIPMENT_ROUTE = '/equipment';
export const APPLIANCES_ROUTE = '/equipment?tab=appliances';
export const THIS_DEVICE_ROUTE = '/equipment/this-device';

export function screenRoute(deviceId: string) {
  return `${EQUIPMENT_ROUTE}/screen/${encodeURIComponent(deviceId)}`;
}

export function applianceRoute(applianceId: string) {
  return `${EQUIPMENT_ROUTE}/appliance/${encodeURIComponent(applianceId)}`;
}

export type EquipmentView =
  | { kind: 'screens' }
  | { kind: 'appliances' }
  | { kind: 'screen'; deviceId: string }
  | { kind: 'appliance'; applianceId: string }
  | { kind: 'thisDevice' };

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
  if (kind === 'this-device') return { kind: 'thisDevice' };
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
