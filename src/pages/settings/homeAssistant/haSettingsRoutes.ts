// The addresses of the Home Assistant pages inside Casa UI's Settings, and the
// Home Assistant pages that open inside Casa UI. No React here, so the rules
// can be tested without rendering a page.

import type { TranslationKey } from '../../../i18n/translations';

export const HA_SETTINGS_ROUTE = '/settings/ha';

export const HA_SETTINGS_PAGES = ['integrations', 'repairs', 'notifications', 'log', 'backups', 'ebloc', 'addons', 'addon-store'] as const;
export type HaSettingsPage = (typeof HA_SETTINGS_PAGES)[number];

export function haSettingsPageRoute(page: HaSettingsPage) {
  return `${HA_SETTINGS_ROUTE}/${page}`;
}

const ADDON_SLUG = /^[a-z0-9_-]{1,64}$/;
const ADDONS_PREFIX = `${HA_SETTINGS_ROUTE}/addons/`;

/** One add-on's page, or (open) its web interface inside Casa UI. */
export function haAddonRoute(slug: string, open = false) {
  return `${ADDONS_PREFIX}${slug}${open ? '/open' : ''}`;
}

/**
 * The Home Assistant pages Casa UI does not draw itself, opened inside Casa UI
 * with a way back. A fixed list, not any address: the frame can only ever show
 * one of these, never Casa UI inside itself or a page outside Home Assistant.
 */
export type HaEmbeddedPage = {
  key: string;
  path: string;
  titleKey: TranslationKey;
  /** Only where the Supervisor runs (Home Assistant OS or Supervised). */
  needsSupervisor?: boolean;
  /** Opened from another page (a repair's steps), not listed on the hub. */
  unlisted?: boolean;
};

export const HA_EMBEDDED_PAGES: readonly HaEmbeddedPage[] = [
  { key: 'add-integration', path: '/config/integrations/dashboard', titleKey: 'haSettings.embed.addIntegration' },
  { key: 'addons', path: '/config/apps', titleKey: 'haSettings.embed.addons', needsSupervisor: true, unlisted: true },
  { key: 'automations', path: '/config/automation/dashboard', titleKey: 'haSettings.embed.automations' },
  { key: 'scenes', path: '/config/scene/dashboard', titleKey: 'haSettings.embed.scenes' },
  { key: 'scripts', path: '/config/script/dashboard', titleKey: 'haSettings.embed.scripts' },
  { key: 'helpers', path: '/config/helpers', titleKey: 'haSettings.embed.helpers' },
  { key: 'people', path: '/config/person', titleKey: 'haSettings.embed.people' },
  { key: 'zones', path: '/config/zone', titleKey: 'haSettings.embed.zones' },
  { key: 'energy', path: '/config/energy', titleKey: 'haSettings.embed.energy' },
  { key: 'voice', path: '/config/voice-assistants', titleKey: 'haSettings.embed.voice' },
  { key: 'dashboards', path: '/config/lovelace/dashboards', titleKey: 'haSettings.embed.dashboards' },
  { key: 'general', path: '/config/general', titleKey: 'haSettings.embed.general' },
  { key: 'network', path: '/config/network', titleKey: 'haSettings.embed.network' },
  { key: 'full-log', path: '/config/logs', titleKey: 'haSettings.embed.fullLog' },
  { key: 'developer-tools', path: '/developer-tools/state', titleKey: 'haSettings.embed.developerTools' },
  { key: 'repairs', path: '/config/repairs', titleKey: 'haSettings.embed.repairs', unlisted: true },
  { key: 'backups', path: '/config/backup/backups', titleKey: 'haSettings.embed.backups', unlisted: true },
  { key: 'all', path: '/config/dashboard', titleKey: 'haSettings.embed.all' },
];

const EMBED_PREFIX = `${HA_SETTINGS_ROUTE}/open/`;

export function haEmbeddedPageRoute(key: string) {
  return `${EMBED_PREFIX}${key}`;
}

export type HaSettingsLocation =
  | { kind: 'hub' }
  | { kind: 'page'; page: HaSettingsPage }
  | { kind: 'embed'; page: HaEmbeddedPage }
  | { kind: 'addon'; slug: string; open: boolean }
  | null;

/** What a /settings/ha address shows, or null for an address that is not one. */
export function resolveHaSettingsLocation(path: string): HaSettingsLocation {
  if (path === HA_SETTINGS_ROUTE) return { kind: 'hub' };
  if (path.startsWith(EMBED_PREFIX)) {
    const page = HA_EMBEDDED_PAGES.find((candidate) => candidate.key === path.slice(EMBED_PREFIX.length));
    return page ? { kind: 'embed', page } : null;
  }
  if (path.startsWith(ADDONS_PREFIX)) {
    const [slug, rest, ...extra] = path.slice(ADDONS_PREFIX.length).split('/');
    if (!slug || !ADDON_SLUG.test(slug) || extra.length > 0 || (rest !== undefined && rest !== 'open')) return null;
    return { kind: 'addon', slug, open: rest === 'open' };
  }
  if (path.startsWith(`${HA_SETTINGS_ROUTE}/`)) {
    const page = path.slice(HA_SETTINGS_ROUTE.length + 1);
    return (HA_SETTINGS_PAGES as readonly string[]).includes(page) ? { kind: 'page', page: page as HaSettingsPage } : null;
  }
  return null;
}

export function isHaSettingsPath(path: string) {
  return resolveHaSettingsLocation(path) !== null;
}
