import type { TranslationKey } from '../../../i18n/translations';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';

/** The screens of the house (Casa UI devices), split and described for the Ecrane tab. */

// Offline longer than this, a screen can be forgotten with the others at once.
export const STALE_SCREEN_MS = 7 * 86_400_000;

type Translate = (key: TranslationKey, parameters?: Record<string, string | number>) => string;

/** The connected screens (this one first) and the others, the most recently seen first. */
export function splitScreens(devices: readonly DeviceInfo[], thisDeviceId: string) {
  const online = devices
    .filter((device) => device.online)
    .sort((left, right) => Number(right.deviceId === thisDeviceId) - Number(left.deviceId === thisDeviceId) || left.name.localeCompare(right.name));
  const offline = devices
    .filter((device) => !device.online)
    .sort((left, right) => (right.seenAt ?? 0) - (left.seenAt ?? 0) || left.name.localeCompare(right.name));
  return { online, offline };
}

/**
 * Offline for over a week, as far as Home Assistant knows. A screen not seen
 * since Home Assistant last started has no date and is never forgotten in
 * bulk: it could be the kitchen tablet that did not come back after a restart.
 */
export function isStaleScreen(device: DeviceInfo, now: number) {
  return !device.online && device.seenAt !== null && now - device.seenAt > STALE_SCREEN_MS;
}

/** The Home Assistant device behind a screen's media player, if Home Assistant has one. */
function haDeviceIdOf(device: DeviceInfo, entities: readonly HaEntityRegistryEntry[]) {
  if (!device.entityId) return null;
  return entities.find((entry) => entry.entityId === device.entityId)?.deviceId ?? null;
}

/** The integration's "connected" sensor of a screen, whose history is its connection log. */
export function connectivityEntityOf(device: DeviceInfo, entities: readonly HaEntityRegistryEntry[]) {
  const haDeviceId = haDeviceIdOf(device, entities);
  if (!haDeviceId) return null;
  return (
    entities.find(
      (entry) =>
        entry.deviceId === haDeviceId &&
        entry.entityId.startsWith('binary_sensor.') &&
        entry.deviceClass === 'connectivity' &&
        !entry.disabledBy,
    )?.entityId ?? null
  );
}

/** The room a screen was put in, in Home Assistant. */
export function screenAreaId(
  device: DeviceInfo,
  entities: readonly HaEntityRegistryEntry[],
  devices: readonly HaDeviceRegistryEntry[],
) {
  const haDeviceId = haDeviceIdOf(device, entities);
  const entry = device.entityId ? entities.find((candidate) => candidate.entityId === device.entityId) : undefined;
  return entry?.areaId ?? (haDeviceId ? devices.find((candidate) => candidate.id === haDeviceId)?.areaId : undefined) ?? null;
}

/** "3 min", "6 h 41 min", "2 zile". */
export function formatSpan(ms: number, t: Translate) {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return t('equipment.span.lessThanMinute');
  if (minutes < 60) return t('equipment.span.minutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest > 0 ? t('equipment.span.hoursMinutes', { hours, minutes: rest }) : t('equipment.span.hours', { count: hours });
  }
  return t('equipment.span.days', { count: Math.floor(hours / 24) });
}

/** The page a screen shows, as the menu names it, for "On the Home page". */
export function pageKeyOf(page: string | null): TranslationKey | null {
  if (!page) return null;
  const path = page.split(/[?#]/, 1)[0]!.toLowerCase();
  const tab = /[?&]tab=([a-z]+)/i.exec(page)?.[1]?.toLowerCase();
  if (path.startsWith('/bebe')) return 'compact.nav.babyLive';
  if (path.startsWith('/media')) {
    if (tab === 'tv') return 'compact.tv.title';
    if (tab === 'radio') return 'compact.radio.title';
    return 'navigation.media';
  }
  if (path.startsWith('/rooms')) return 'navigation.rooms';
  if (path.startsWith('/equipment')) return 'navigation.equipment';
  if (path.startsWith('/security')) return 'navigation.security';
  if (path.startsWith('/consumi')) return 'navigation.consumption';
  if (path.startsWith('/settings') || path.startsWith('/profile')) return 'navigation.settings';
  if (path.startsWith('/automations')) return 'navigation.automations';
  if (path.startsWith('/appgallery')) return 'navigation.appGallery';
  if (path.startsWith('/home') || path === '/' || path === '') return 'compact.home.title';
  return null;
}
