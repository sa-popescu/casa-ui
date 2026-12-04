// The Settings hub as a handful of categories, phone settings style: each
// category one row on the hub, its own page listing what it holds. Casa UI's
// pages and Home Assistant's sit side by side in the category they belong to,
// so nobody has to know which of the two keeps a setting. No React here, so
// the permission rules and the way back can be tested without rendering.

import type { HaSettingsPage } from './homeAssistant/haSettingsRoutes';
import { HA_SETTINGS_ROUTE, resolveHaSettingsLocation } from './homeAssistant/haSettingsRoutes';
import { SERVICES_ROUTE } from './services/servicesRoutes';
import type { SettingsHubAccess, SettingsHubRowId } from './settingsHub';

export const SETTINGS_CATEGORY_IDS = [
  'home',
  'devices',
  'automations',
  'alerts',
  'people',
  'personal',
  'system',
  'advanced',
] as const;
export type SettingsCategoryId = (typeof SETTINGS_CATEGORY_IDS)[number];

/** One entry of a category: a Casa UI row, a Home Assistant page, or one of Home Assistant's own pages opened inside Casa UI. */
export type SettingsItem =
  | { kind: 'hub'; row: SettingsHubRowId }
  | { kind: 'ha'; page: HaSettingsPage }
  | { kind: 'haEmbed'; key: 'automations' | 'dashboards' | 'full-log' | 'all' }
  | { kind: 'link'; key: 'automationsPage'; path: string };

export type SettingsCategory = { id: SettingsCategoryId; items: SettingsItem[] };

export type SettingsCategoryAccess = SettingsHubAccess & {
  /** Home Assistant's own settings (an administrator with the integration's admin commands). */
  haAdmin: boolean;
  /** The Supervisor runs here (Home Assistant OS or Supervised), so add-ons exist. */
  addonsAvailable: boolean;
};

const SECTION_PREFIX = '/settings/section/';

export function settingsCategoryRoute(id: SettingsCategoryId) {
  return `${SECTION_PREFIX}${id}`;
}

/** The category a /settings/section/<id> address opens, or null. */
export function settingsCategoryOfRoute(path: string): SettingsCategoryId | null {
  if (!path.startsWith(SECTION_PREFIX)) return null;
  const id = path.slice(SECTION_PREFIX.length);
  return (SETTINGS_CATEGORY_IDS as readonly string[]).includes(id) ? (id as SettingsCategoryId) : null;
}

const hub = (row: SettingsHubRowId): SettingsItem => ({ kind: 'hub', row });
const ha = (page: HaSettingsPage): SettingsItem => ({ kind: 'ha', page });

/**
 * The categories and what each holds for this person. A category with nothing
 * in it for them is left out; the house's health stays above the categories,
 * on the hub itself.
 */
export function buildSettingsCategories(access: SettingsCategoryAccess): SettingsCategory[] {
  const admin = access.maintainSystem;
  const haAdmin = admin && access.haAdmin;
  const items: Record<SettingsCategoryId, SettingsItem[]> = {
    home: [],
    devices: [],
    automations: [],
    alerts: [],
    people: [],
    personal: [],
    system: [],
    advanced: [],
  };

  // The house: its rooms, its modes, its security, where it is and what it uses.
  if (access.manageRooms) {
    items.home.push(hub('rooms'));
    if (access.unassignedDeviceCount > 0) items.home.push(hub('deviceAreas'));
  }
  if (access.houseModes) items.home.push(hub('modes'));
  if (access.manageSecurity) items.home.push(hub('security'));
  if (haAdmin) items.home.push(ha('zones'), ha('energy'));

  // What is connected to the house, and the outside accounts it reads.
  if (haAdmin) items.devices.push(ha('integrations'));
  if (admin) items.devices.push(hub('devices'), hub('entities'), hub('applianceTypes'), hub('services'));
  if (haAdmin && access.addonsAvailable) items.devices.push(ha('addons'));

  // What the house does by itself.
  if (admin) items.automations.push({ kind: 'link', key: 'automationsPage', path: '/automations' });
  if (haAdmin) items.automations.push(ha('scenes'), ha('scripts'), ha('helpers'), { kind: 'haEmbed', key: 'automations' });

  // What the house tells people, and how.
  items.alerts.push(hub('attention'), hub('notifications'));
  if (haAdmin) items.alerts.push(ha('notifications'));

  // Who lives here and who may sign in.
  if (access.manageRooms) items.people.push(hub('people'));
  if (haAdmin) items.people.push(ha('people'), ha('users'));

  // This person and this screen.
  if (access.canChangeAppearance) items.personal.push(hub('appearance'));
  items.personal.push(hub('language'), hub('thisDevice'));
  if (access.panelAvailable) items.personal.push(hub('panel'));

  // Keeping the installation running. The connection stays for everyone:
  // without it nobody can be identified, and every capability above is off.
  items.system.push(hub('connection'), hub('system'));
  if (admin && access.hasUpdates) items.system.push(hub('updates'));
  if (haAdmin) items.system.push(ha('backups'));
  if (access.manageData) items.system.push(hub('data'));
  if (haAdmin) items.system.push(ha('supervisor'), ha('repairs'), ha('log'));

  // Home Assistant's own machinery, and Casa UI's developer settings.
  if (haAdmin) {
    items.advanced.push(
      ha('general'),
      ha('network'),
      ha('voice'),
      ha('developer-tools'),
      { kind: 'haEmbed', key: 'dashboards' },
      { kind: 'haEmbed', key: 'full-log' },
      { kind: 'haEmbed', key: 'all' },
    );
  }
  if (access.developerMode) items.advanced.push(hub('advanced'));

  return SETTINGS_CATEGORY_IDS.map((id) => ({ id, items: items[id] })).filter((category) => category.items.length > 0);
}

// The category each Casa UI page sits in, so its way back leads there.
const PAGE_CATEGORY: Record<string, SettingsCategoryId> = {
  '/settings/access': 'people',
  '/settings/modes': 'home',
  '/settings/attention': 'alerts',
  '/settings/notifications': 'alerts',
  '/settings/appearance': 'personal',
  '/settings/language': 'personal',
  '/settings/panel': 'personal',
  '/settings/connections': 'system',
  '/settings/system': 'system',
  '/settings/data': 'system',
  '/settings/devices': 'devices',
  '/settings/entities': 'devices',
  '/settings/advanced': 'advanced',
  [SERVICES_ROUTE]: 'devices',
};

const HA_PAGE_CATEGORY: Partial<Record<HaSettingsPage, SettingsCategoryId>> = {
  zones: 'home',
  energy: 'home',
  integrations: 'devices',
  addons: 'devices',
  scenes: 'automations',
  scripts: 'automations',
  helpers: 'automations',
  notifications: 'alerts',
  people: 'people',
  users: 'people',
  backups: 'system',
  repairs: 'system',
  log: 'system',
  supervisor: 'system',
  general: 'advanced',
  network: 'advanced',
  voice: 'advanced',
  'developer-tools': 'advanced',
};

const EMBED_CATEGORY: Record<string, SettingsCategoryId> = {
  automations: 'automations',
  dashboards: 'advanced',
  'full-log': 'advanced',
  all: 'advanced',
};

/** The category a Settings page belongs to, or null for the hub and the pages outside every category. */
export function settingsCategoryOfPage(path: string): SettingsCategoryId | null {
  if (PAGE_CATEGORY[path]) return PAGE_CATEGORY[path];
  const location = resolveHaSettingsLocation(path);
  if (location?.kind === 'page') return HA_PAGE_CATEGORY[location.page] ?? null;
  if (location?.kind === 'embed') return EMBED_CATEGORY[location.page.key] ?? null;
  return null;
}

/**
 * Where a page's way back leads. The pages were written for one long list and
 * lead back to it (/settings, or /settings/ha for Home Assistant's); now that
 * the list is in categories, back from a page goes to its category instead.
 */
export function settingsBackTarget(currentPath: string, requestedPath: string): string {
  if ((requestedPath !== '/settings' && requestedPath !== HA_SETTINGS_ROUTE) || requestedPath === currentPath) {
    return requestedPath;
  }
  const category = settingsCategoryOfPage(currentPath);
  return category ? settingsCategoryRoute(category) : requestedPath;
}
