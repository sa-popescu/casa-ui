import { isRecord } from '../utils/values';

/**
 * Home Assistant's add-ons and their store, from Casa UI's Settings
 * (custom_components/casaui/ha_addons.py). Administrators only, and only where
 * the Supervisor runs. Part of HA_ADMIN_MESSAGE_TYPES, so the panel bridge
 * passes them only in exactly these shapes (isValidHaAddonMessage here, the
 * same checks in the parent's isValidHaAdminMessage).
 */

export const HA_ADDONS_TYPE = 'casaui/ha/addons';
export const HA_ADDON_TYPE = 'casaui/ha/addon';
export const HA_ADDON_ACTION_TYPE = 'casaui/ha/addon_action';
export const HA_ADDON_SET_TYPE = 'casaui/ha/addon_set';
export const HA_ADDON_OPTIONS_TYPE = 'casaui/ha/addon_options';
export const HA_ADDON_LOGS_TYPE = 'casaui/ha/addon_logs';
export const HA_ADDON_INGRESS_TYPE = 'casaui/ha/addon_ingress';
export const HA_STORE_TYPE = 'casaui/ha/store';
export const HA_STORE_INSTALL_TYPE = 'casaui/ha/store_install';

export const HA_ADDON_MESSAGE_TYPES = [
  HA_ADDONS_TYPE,
  HA_ADDON_TYPE,
  HA_ADDON_ACTION_TYPE,
  HA_ADDON_SET_TYPE,
  HA_ADDON_OPTIONS_TYPE,
  HA_ADDON_LOGS_TYPE,
  HA_ADDON_INGRESS_TYPE,
  HA_STORE_TYPE,
  HA_STORE_INSTALL_TYPE,
] as const;

export const HA_ADDON_ACTIONS = ['start', 'stop', 'restart', 'update', 'uninstall'] as const;
export type HaAddonAction = (typeof HA_ADDON_ACTIONS)[number];

export const HA_ADDON_SLUG = /^[a-z0-9_-]{1,64}$/;
export const HA_ADDON_OPTIONS_MAX_CHARS = 64_000;
const SLUG_ONLY_TYPES: ReadonlySet<string> = new Set([HA_ADDON_TYPE, HA_ADDON_LOGS_TYPE, HA_ADDON_INGRESS_TYPE, HA_STORE_INSTALL_TYPE]);
const SET_KEYS = ['boot', 'watchdog', 'auto_update'] as const;

/** Every key is one of required or optional, and every required key is there. */
function within(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  return (
    Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message)
  );
}

function optionsSize(options: unknown): number | null {
  if (!isRecord(options)) return null;
  try {
    return JSON.stringify(options).length;
  } catch {
    return null;
  }
}

/** Exactly the documented shape of each add-on command; false for any other type. */
export function isValidHaAddonMessage(message: Record<string, unknown>): boolean {
  const { type } = message;
  if (type === HA_ADDONS_TYPE || type === HA_STORE_TYPE) return within(message, ['type']);
  const slugOk = typeof message.slug === 'string' && HA_ADDON_SLUG.test(message.slug);
  if (typeof type === 'string' && SLUG_ONLY_TYPES.has(type)) return within(message, ['type', 'slug']) && slugOk;
  switch (type) {
    case HA_ADDON_ACTION_TYPE:
      return (
        within(message, ['type', 'slug', 'action'], ['backup']) &&
        slugOk &&
        (HA_ADDON_ACTIONS as readonly unknown[]).includes(message.action) &&
        (!('backup' in message) || (message.action === 'update' && typeof message.backup === 'boolean'))
      );
    case HA_ADDON_SET_TYPE:
      return (
        within(message, ['type', 'slug'], SET_KEYS) &&
        slugOk &&
        SET_KEYS.some((key) => key in message) &&
        (!('boot' in message) || message.boot === 'auto' || message.boot === 'manual') &&
        (!('watchdog' in message) || typeof message.watchdog === 'boolean') &&
        (!('auto_update' in message) || typeof message.auto_update === 'boolean')
      );
    case HA_ADDON_OPTIONS_TYPE: {
      const size = optionsSize(message.options);
      return within(message, ['type', 'slug', 'options']) && slugOk && size !== null && size <= HA_ADDON_OPTIONS_MAX_CHARS;
    }
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

export type HaAddonRow = {
  slug: string;
  name: string;
  description: string;
  state: string | null;
  version: string | null;
  versionLatest: string | null;
  updateAvailable: boolean;
  hasIcon: boolean;
  repository: string | null;
};

function parseRow(row: unknown): HaAddonRow | null {
  if (!isRecord(row)) return null;
  const slug = str(row.slug);
  if (!slug || !HA_ADDON_SLUG.test(slug)) return null;
  return {
    slug,
    name: str(row.name) ?? slug,
    description: str(row.description) ?? '',
    state: str(row.state),
    version: str(row.version),
    versionLatest: str(row.version_latest),
    updateAvailable: row.update_available === true,
    hasIcon: row.icon === true,
    repository: str(row.repository),
  };
}

export type HaAddonListing = { available: boolean; addons: HaAddonRow[] };

export function parseHaAddons(value: unknown): HaAddonListing | null {
  if (!isRecord(value) || !Array.isArray(value.addons)) return null;
  return {
    available: value.available !== false,
    addons: value.addons.map(parseRow).filter((row): row is HaAddonRow => row !== null),
  };
}

export type HaAddonSchemaField = { name: string; type: string; optional: boolean };

export type HaAddonDetail = HaAddonRow & {
  boot: 'auto' | 'manual' | null;
  watchdog: boolean;
  autoUpdate: boolean;
  ingress: boolean;
  url: string | null;
  longDescription: string | null;
  options: Record<string, unknown>;
  systemManaged: boolean;
};

export function parseHaAddon(value: unknown): HaAddonDetail | null {
  const row = parseRow(value);
  if (!row || !isRecord(value)) return null;
  const url = str(value.url);
  return {
    ...row,
    boot: value.boot === 'auto' || value.boot === 'manual' ? value.boot : null,
    watchdog: value.watchdog === true,
    autoUpdate: value.auto_update === true,
    ingress: value.ingress === true,
    url: url && /^https:\/\//.test(url) ? url : null,
    longDescription: str(value.long_description),
    options: isRecord(value.options) ? value.options : {},
    systemManaged: value.system_managed === true,
  };
}

export type HaStoreAddon = HaAddonRow & { installed: boolean; installable: boolean };
export type HaStoreRepository = { slug: string; name: string; url: string | null };
export type HaStoreListing = { available: boolean; addons: HaStoreAddon[]; repositories: HaStoreRepository[] };

export function parseHaStore(value: unknown): HaStoreListing | null {
  if (!isRecord(value) || !Array.isArray(value.addons)) return null;
  const addons: HaStoreAddon[] = [];
  for (const item of value.addons) {
    const row = parseRow(item);
    if (!row || !isRecord(item)) continue;
    addons.push({ ...row, installed: item.installed === true, installable: item.available !== false });
  }
  const repositories: HaStoreRepository[] = [];
  for (const item of Array.isArray(value.repositories) ? value.repositories : []) {
    if (!isRecord(item)) continue;
    const slug = str(item.slug);
    if (!slug) continue;
    repositories.push({ slug, name: str(item.name) ?? slug, url: str(item.url) });
  }
  return { available: value.available !== false, addons, repositories };
}

export type HaAddonLog = { log: string; truncated: boolean };

export function parseHaAddonLog(value: unknown): HaAddonLog | null {
  if (!isRecord(value) || typeof value.log !== 'string') return null;
  return { log: value.log, truncated: value.truncated === true };
}

export type HaAddonIngress = { session: string; url: string };

/** Kept only when the address is an ingress path of this Home Assistant. */
export function parseHaAddonIngress(value: unknown): HaAddonIngress | null {
  if (!isRecord(value)) return null;
  const session = str(value.session);
  const url = str(value.url);
  if (!session || !/^[A-Za-z0-9_.-]{1,512}$/.test(session)) return null;
  if (!url || !/^\/api\/hassio_ingress\/[A-Za-z0-9_-]+\/?$/.test(url)) return null;
  return { session, url };
}

/** The add-on's icon, served by Home Assistant without a sign-in. */
export function haAddonIconPath(slug: string) {
  return `/api/hassio/addons/${encodeURIComponent(slug)}/icon`;
}

/**
 * The cookie Home Assistant's own frontend sets before it opens an add-on's
 * web interface: the Supervisor's ingress proxy accepts the session from it.
 */
export function ingressCookie(session: string, secure: boolean) {
  return `ingress_session=${session};path=/api/hassio_ingress/;SameSite=Strict${secure ? ';Secure' : ''}`;
}
