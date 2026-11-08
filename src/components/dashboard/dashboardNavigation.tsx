import {
  BarChart3,
  DoorOpen,
  HelpCircle,
  Home,
  LayoutGrid,
  Lightbulb,
  MonitorSmartphone,
  Music2,
  Rocket,
  Settings,
  ShieldCheck,
  Thermometer,
  type LucideIcon,
} from 'lucide-react';
import {
  getApplicationRoute,
  type ApplicationRouteId,
  type SidebarQuickPath,
  type SidebarQuickPathIconKey,
} from '../../navigation/applicationRoutes';
import {
  isPathActiveForCurrentLocation,
  isPathActiveForLocation,
} from '../../utils/navigationPathMatch';
import type { TranslationKey } from '../../i18n/translations';

/**
 * Every destination the navigation surfaces can offer, in the order they are
 * always shown. The order is fixed on purpose: entries appear and disappear as
 * the home gains and loses entities, and a bar that reshuffles under the thumb
 * is worse than one that is occasionally short.
 */
// Devices (the screens and the appliances) comes right after Rooms, so the
// phone's tab bar keeps it next to Home and Rooms.
export const PRIMARY_DASHBOARD_ROUTE_IDS = ['home', 'rooms', 'equipment', 'media', 'security', 'consumi'] as const;
export const TOOL_DASHBOARD_ROUTE_IDS = ['automation', 'appgallery'] as const;

/** Present whatever the home contains: the dashboard and the rooms it has. */
export const ALWAYS_AVAILABLE_ROUTE_IDS = ['home', 'rooms'] as const;

/**
 * Five is the practical maximum on a phone. Settings takes the last slot, so
 * four route entries reach the bar and anything beyond that stays in the
 * sidebar rather than shrinking every target below the touch minimum.
 */
export const BOTTOM_BAR_ENTRY_LIMIT = 5;

export type HomeNavigationCapabilities = {
  /** At least one `media_player` entity. */
  hasMediaPlayer: boolean;
  /** At least one `alarm_control_panel` or `camera` entity. */
  hasSecuritySurface: boolean;
  /** An energy, power, gas or water sensor, or an e-bloc entity. */
  hasConsumptionSource: boolean;
};

/**
 * What a caller that has not measured the home yet should assume. Showing an
 * entry that turns out to be empty is recoverable; hiding one that has content
 * behind it is not, because the user has no way to ask for it.
 */
export const ALL_NAVIGATION_CAPABILITIES: HomeNavigationCapabilities = {
  hasMediaPlayer: true,
  hasSecuritySurface: true,
  hasConsumptionSource: true,
};

export type NavigationEntitySignal = {
  entityId: string;
  /** From the entity registry or the state attributes, when Home Assistant reports one. */
  deviceClass?: string;
  /** The integration behind the entity, from the entity registry. */
  platform?: string;
};

const CONSUMPTION_DEVICE_CLASSES = new Set(['energy', 'power', 'gas', 'water']);

/** Matches the Romanian building-utilities integration in either spelling. */
const EBLOC_PATTERN = /e[-_ ]?bloc/;

function entityDomain(entityId: string) {
  return entityId.trim().toLowerCase().split('.', 1)[0];
}

/**
 * Reads the home once and reports which optional destinations have something
 * behind them. Pure, because the alternative is discovering by eye that a tab
 * is missing on somebody else's installation.
 */
export function resolveHomeNavigationCapabilities(
  signals: Iterable<NavigationEntitySignal>,
): HomeNavigationCapabilities {
  const capabilities: HomeNavigationCapabilities = {
    hasMediaPlayer: false,
    hasSecuritySurface: false,
    hasConsumptionSource: false,
  };

  for (const signal of signals) {
    const entityId = signal.entityId?.trim().toLowerCase() ?? '';
    if (!entityId) continue;
    const domain = entityDomain(entityId);

    if (domain === 'media_player') {
      capabilities.hasMediaPlayer = true;
    }

    if (domain === 'alarm_control_panel' || domain === 'camera') {
      capabilities.hasSecuritySurface = true;
    }

    const platform = signal.platform?.trim().toLowerCase() ?? '';
    if (EBLOC_PATTERN.test(entityId) || EBLOC_PATTERN.test(platform)) {
      capabilities.hasConsumptionSource = true;
    }

    // A device class only means consumption on a measuring sensor. The same
    // word on a `number` entity is a setpoint, not a reading.
    if (domain === 'sensor') {
      const deviceClass = signal.deviceClass?.trim().toLowerCase() ?? '';
      if (CONSUMPTION_DEVICE_CLASSES.has(deviceClass)) {
        capabilities.hasConsumptionSource = true;
      }
    }

    if (
      capabilities.hasMediaPlayer &&
      capabilities.hasSecuritySurface &&
      capabilities.hasConsumptionSource
    ) {
      break;
    }
  }

  return capabilities;
}

function isRouteAvailable(routeId: ApplicationRouteId, capabilities: HomeNavigationCapabilities) {
  if (routeId === 'media') return capabilities.hasMediaPlayer;
  if (routeId === 'security') return capabilities.hasSecuritySurface;
  if (routeId === 'consumi') return capabilities.hasConsumptionSource;
  return true;
}

/** The destinations this home can actually reach, in the canonical order. */
export function resolveAvailableNavigationRouteIds(
  capabilities: HomeNavigationCapabilities = ALL_NAVIGATION_CAPABILITIES,
): ApplicationRouteId[] {
  return PRIMARY_DASHBOARD_ROUTE_IDS.filter((routeId) => isRouteAvailable(routeId, capabilities));
}

/** The subset of those that fits the bottom bar next to Settings. */
export function resolveBottomBarNavigationRouteIds(
  capabilities: HomeNavigationCapabilities = ALL_NAVIGATION_CAPABILITIES,
): ApplicationRouteId[] {
  return resolveAvailableNavigationRouteIds(capabilities).slice(0, BOTTOM_BAR_ENTRY_LIMIT - 1);
}

const DASHBOARD_NAVIGATION_LABELS: Partial<Record<ApplicationRouteId, string>> = {
  home: 'Dashboard',
};

const DASHBOARD_NAVIGATION_TRANSLATION_KEYS: Record<ApplicationRouteId, TranslationKey> = {
  appgallery: 'navigation.appGallery',
  home: 'navigation.dashboard',
  rooms: 'navigation.rooms',
  equipment: 'navigation.equipment',
  automation: 'navigation.automations',
  security: 'navigation.security',
  consumi: 'navigation.consumption',
  media: 'navigation.media',
};

const DASHBOARD_NAVIGATION_ICONS: Record<SidebarQuickPathIconKey, LucideIcon> = {
  dashboard: LayoutGrid,
  devices: MonitorSmartphone,
  settings: Settings,
  automation: Rocket,
  security: ShieldCheck,
  help: HelpCircle,
  home: Home,
  rooms: DoorOpen,
  chart: BarChart3,
  light: Lightbulb,
  climate: Thermometer,
  media: Music2,
};

export function normalizeDashboardNavigationPath(path: string) {
  const normalized = path.trim().toLowerCase();
  if (!normalized) return '/';
  return normalized.length > 1 && normalized.endsWith('/')
    ? normalized.slice(0, -1)
    : normalized;
}

export function resolveDashboardNavigationEntries(
  quickPaths: SidebarQuickPath[],
  routeIds: readonly ApplicationRouteId[],
  translate?: (key: TranslationKey) => string,
) {
  const configuredByPath = new Map(
    quickPaths.map((entry) => [normalizeDashboardNavigationPath(entry.path), entry] as const),
  );

  return routeIds.map((routeId) => {
    const fallback = getApplicationRoute(routeId);
    const configured = configuredByPath.get(normalizeDashboardNavigationPath(fallback.path));
    return {
      ...(configured ?? fallback),
      label: translate
        ? translate(DASHBOARD_NAVIGATION_TRANSLATION_KEYS[routeId])
        : configured?.label ?? DASHBOARD_NAVIGATION_LABELS[routeId] ?? fallback.label,
    };
  });
}

export function isPrimaryDashboardNavigationEntry(entry: SidebarQuickPath) {
  const primaryPaths = PRIMARY_DASHBOARD_ROUTE_IDS.map((routeId) =>
    normalizeDashboardNavigationPath(getApplicationRoute(routeId).path),
  );
  return primaryPaths.includes(normalizeDashboardNavigationPath(entry.path));
}

export function isDashboardNavigationEntryActive({
  entry,
  isEditMode,
  selectedPathId,
  activeRoute,
}: {
  entry: SidebarQuickPath;
  isEditMode: boolean;
  selectedPathId?: string | null;
  activeRoute?: string;
}) {
  if (isEditMode) return selectedPathId === entry.id;
  return activeRoute
    ? isPathActiveForLocation(entry.path, activeRoute)
    : isPathActiveForCurrentLocation(entry.path);
}

export function getDashboardNavigationIcon(icon: SidebarQuickPathIconKey) {
  return DASHBOARD_NAVIGATION_ICONS[icon] ?? LayoutGrid;
}
