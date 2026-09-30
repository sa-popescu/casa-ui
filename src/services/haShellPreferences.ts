/**
 * The two Home Assistant frontend preferences that decide whether Casa UI is
 * "the interface" or "a page inside another interface".
 *
 * Both were verified against the Home Assistant 2026.9.1 install this project
 * runs on, not against documentation, because neither is a documented API.
 *
 * 1. Default panel. Home Assistant resolves the landing panel as
 *    `userData?.default_panel || systemData?.default_panel ||
 *     JSON.parse(localStorage.defaultPanel) || "home"`.
 *    `userData` is the value stored under the frontend user-data key `core`,
 *    so the preference is the `default_panel` FIELD of the `core` OBJECT, not a
 *    top-level `defaultPanel` key. It is read and written over the websocket
 *    with `frontend/get_user_data` / `frontend/set_user_data`, which is why
 *    this file only shapes the messages and leaves the transport to the panel
 *    bridge. Home Assistant's own profile page writes it exactly this way:
 *    `setUserData(connection, "core", {...hass.userData, default_panel: path})`.
 *
 * 2. Sidebar. The mode lives in `localStorage.dockedSidebar` as a JSON-encoded
 *    string, one of `docked`, `auto` or `always_hidden`, alongside
 *    `selectedTheme`, `selectedLanguage` and friends. Writing it is not enough:
 *    the running shell keeps the value on the `hass` object and only re-reads
 *    storage at boot. The shell listens for a `hass-dock-sidebar` event on the
 *    `<home-assistant>` element, and its handler both updates the live `hass`
 *    object and persists every stored key. Dispatching that event is therefore
 *    the correct driver, and it repaints without a reload.
 *
 * Casa UI renders in a same-origin iframe inside the `casaui` panel, which is
 * what makes the parent document reachable at all. Every access here is
 * guarded the same way `src/utils/safeAreaInsets.ts` guards its own: if the
 * parent is ever not same-origin, or storage throws, the feature reports itself
 * unavailable with a reason instead of throwing.
 */

import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

/** Frontend user-data key whose object carries `default_panel`. */
export const HA_FRONTEND_CORE_USER_DATA_KEY = 'core';

/** Web Storage key the Home Assistant frontend keeps the sidebar mode in. */
export const HA_SIDEBAR_STORAGE_KEY = 'dockedSidebar';

/** Legacy top-level fallback the frontend still reads if no user data exists. */
export const HA_LEGACY_DEFAULT_PANEL_STORAGE_KEY = 'defaultPanel';

/** `frontend_url_path` the `casaui` integration registers the panel under. */
export const CASA_UI_PANEL_URL_PATH = 'casaui';

/** Shape of a panel `url_path`, used to bound what may be written. */
export const HA_PANEL_URL_PATH_PATTERN = /^[a-z0-9_-]{1,64}$/i;

/** Shape of a field name inside the `core` user-data object. */
const HA_CORE_FIELD_NAME_PATTERN = /^[A-Za-z0-9_]{1,64}$/;

/** Upper bound on the serialized `core` object this app is willing to write. */
const HA_CORE_USER_DATA_MAX_BYTES = 8192;

/** Upper bound on the number of fields in the `core` object. */
const HA_CORE_USER_DATA_MAX_FIELDS = 32;

export const HA_SIDEBAR_MODES = ['docked', 'auto', 'always_hidden'] as const;
export type HaSidebarMode = (typeof HA_SIDEBAR_MODES)[number];

/** What the frontend falls back to when nothing is stored. */
export const HA_DEFAULT_SIDEBAR_MODE: HaSidebarMode = 'docked';

/** The mode that hides the sidebar outright, as used by HA's own profile row. */
export const HA_HIDDEN_SIDEBAR_MODE: HaSidebarMode = 'always_hidden';

/** Why a shell preference cannot be read or written right now. */
export type HaShellUnavailableReason =
  | 'not_embedded'
  | 'cross_origin'
  | 'storage_blocked'
  | 'shell_missing';

/**
 * Flat rather than a discriminated union: this project compiles without
 * `strictNullChecks`, where narrowing a union by a boolean discriminant does
 * not hold, so every consumer would have to cast. A flat shape with explicit
 * null members reads the same and type-checks under both settings.
 */
export type HaShellAccess = {
  available: boolean;
  hostWindow: Window | null;
  hostDocument: Document | null;
  reason: HaShellUnavailableReason | null;
};

function unavailableAccess(reason: HaShellUnavailableReason): HaShellAccess {
  return { available: false, hostWindow: null, hostDocument: null, reason };
}

let hasWarnedAboutHostAccess = false;

function warnOnce(message: string, error: unknown): void {
  if (hasWarnedAboutHostAccess) {
    return;
  }
  hasWarnedAboutHostAccess = true;
  console.warn(`[ha-shell] ${message}`, error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Walk up the frame chain and return the outermost window we are still allowed
 * to touch, mirroring `resolveHostDocument` in `src/utils/safeAreaInsets.ts`.
 * Returns a reason instead of a window when there is nothing to reach.
 */
export function resolveHaShellAccess(): HaShellAccess {
  if (typeof window === 'undefined') {
    return unavailableAccess('not_embedded');
  }

  try {
    let frame: Window = window;
    let host: Window | null = null;

    while (frame.parent && frame.parent !== frame) {
      // Touching `document` is what throws when an ancestor is cross-origin.
      const parentDocument = frame.parent.document;
      if (!parentDocument?.documentElement) {
        break;
      }
      host = frame.parent;
      frame = frame.parent;
    }

    if (!host) {
      return unavailableAccess('not_embedded');
    }

    const hostDocument = host.document;
    if (!hostDocument) {
      return unavailableAccess('cross_origin');
    }

    return { available: true, hostWindow: host, hostDocument, reason: null };
  } catch (error) {
    warnOnce('The host document is cross-origin, shell preferences are unavailable.', error);
    return unavailableAccess('cross_origin');
  }
}

/**
 * The Home Assistant shell element. Its `firstUpdated` installs the
 * `hass-dock-sidebar` listener, so it is the element the event must reach.
 */
export function resolveHaShellElement(hostDocument: Document): HTMLElement | null {
  try {
    return hostDocument.querySelector('home-assistant');
  } catch (error) {
    warnOnce('Could not query the Home Assistant shell element.', error);
    return null;
  }
}

export function isHaSidebarMode(value: unknown): value is HaSidebarMode {
  return typeof value === 'string' && (HA_SIDEBAR_MODES as readonly string[]).includes(value);
}

/**
 * Decode the stored value. The frontend JSON-encodes it, and still coerces the
 * pre-2021 boolean form (`true` meant docked, `false` meant auto) on read, so
 * this accepts the same inputs the frontend accepts.
 */
export function parseHaSidebarMode(raw: string | null): HaSidebarMode | null {
  if (raw === null) {
    return null;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    // A corrupt value is what the frontend also discards; treat it as unset.
    return null;
  }
  if (typeof decoded === 'boolean') {
    return decoded ? 'docked' : 'auto';
  }
  return isHaSidebarMode(decoded) ? decoded : null;
}

export function serializeHaSidebarMode(mode: HaSidebarMode): string {
  return JSON.stringify(mode);
}

export type HaSidebarModeRead = {
  available: boolean;
  mode: HaSidebarMode | null;
  isStored: boolean;
  reason: HaShellUnavailableReason | null;
};

/**
 * Read the mode the shell is actually using. The iframe is same-origin with
 * Home Assistant, so `localStorage` here is the same storage the shell wrote,
 * but we still require a reachable host: without one the origin is not Home
 * Assistant's and the value would be meaningless.
 */
export function readHaSidebarMode(): HaSidebarModeRead {
  const access = resolveHaShellAccess();
  if (!access.available || !access.hostDocument) {
    return { available: false, mode: null, isStored: false, reason: access.reason };
  }

  const storage = getSafeStorage('local');
  if (!storage) {
    return { available: false, mode: null, isStored: false, reason: 'storage_blocked' };
  }

  const stored = parseHaSidebarMode(safeGetItem(storage, HA_SIDEBAR_STORAGE_KEY));
  return {
    available: true,
    mode: stored ?? HA_DEFAULT_SIDEBAR_MODE,
    isStored: stored !== null,
    reason: null,
  };
}

export type HaSidebarModeWrite = {
  applied: boolean;
  requiresReload: boolean;
  reason: HaShellUnavailableReason | null;
};

/**
 * Ask the shell to change its sidebar mode.
 *
 * The event is the primary path: the shell's own handler updates the live
 * `hass` object (which repaints immediately) and then persists every stored
 * key, so no storage write is needed here. Storage is written directly only as
 * a fallback, when the shell element is missing — an older or heavily
 * customised frontend — and in that case the caller is told a reload is needed,
 * because nothing in the running page will have noticed.
 */
export function applyHaSidebarMode(mode: HaSidebarMode): HaSidebarModeWrite {
  const access = resolveHaShellAccess();
  if (!access.available || !access.hostDocument) {
    return { applied: false, requiresReload: false, reason: access.reason };
  }

  const shell = resolveHaShellElement(access.hostDocument);
  if (shell) {
    try {
      // Construct the event in the host realm when possible, so it is the same
      // CustomEvent the shell's own code would have seen.
      const hostRealm = access.hostWindow as (Window & { CustomEvent?: typeof CustomEvent }) | null;
      const EventConstructor = hostRealm?.CustomEvent ?? CustomEvent;
      shell.dispatchEvent(
        new EventConstructor('hass-dock-sidebar', {
          detail: { dock: mode },
          bubbles: true,
          composed: true,
        }),
      );
      return { applied: true, requiresReload: false, reason: null };
    } catch (error) {
      warnOnce('The Home Assistant shell refused the sidebar event.', error);
    }
  }

  // No shell to talk to. Persist so the next load is right, and say so.
  const storage = getSafeStorage('local');
  if (!storage) {
    return {
      applied: false,
      requiresReload: false,
      reason: shell ? 'storage_blocked' : 'shell_missing',
    };
  }
  if (!safeSetItem(storage, HA_SIDEBAR_STORAGE_KEY, serializeHaSidebarMode(mode))) {
    return { applied: false, requiresReload: false, reason: 'storage_blocked' };
  }
  return { applied: true, requiresReload: true, reason: null };
}

/**
 * The `url_path` Casa UI is being served under. Read from the host location so
 * a renamed panel still works, with the integration's own constant as the
 * fallback.
 */
export function resolveCasaUiPanelPath(): string {
  const access = resolveHaShellAccess();
  if (!access.available || !access.hostWindow) {
    return CASA_UI_PANEL_URL_PATH;
  }
  try {
    const [firstSegment] = access.hostWindow.location.pathname.split('/').filter(Boolean);
    if (firstSegment && HA_PANEL_URL_PATH_PATTERN.test(firstSegment)) {
      return firstSegment;
    }
  } catch (error) {
    warnOnce('Could not read the host location, falling back to the default panel path.', error);
  }
  return CASA_UI_PANEL_URL_PATH;
}

/**
 * Validator for the one user-data write this app may perform.
 *
 * `core` is a shared grab-bag: the live install carries `showAdvanced` and
 * `default_panel` in it, and the frontend also stores `apps_info_dismissed`,
 * `dashboard_favorite_card_types` and `showEntityIdPicker` there. Writing it
 * means reading it back and merging, so the sibling fields have to survive the
 * round trip. What is constrained instead is everything that bounds the blast
 * radius: of Home Assistant's own keys only `core` is writable, `default_panel` must look
 * like a panel `url_path`, field names must look like field names, and the
 * whole object is bounded in count and size. This app can therefore change the
 * default panel and cannot reach any other Home Assistant user-data key:
 * `theme`, `sidebar` and `language` all live under keys of their own and stay
 * unreachable. The only other key it writes is its own, `casaui_shell`, below.
 */
export function isHaFrontendCoreUserData(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false;
  }

  const fieldNames = Object.keys(value);
  if (fieldNames.length > HA_CORE_USER_DATA_MAX_FIELDS) {
    return false;
  }
  if (!fieldNames.every((name) => HA_CORE_FIELD_NAME_PATTERN.test(name))) {
    return false;
  }

  if ('default_panel' in value) {
    const defaultPanel = value.default_panel;
    const isClear = defaultPanel === null || defaultPanel === undefined;
    const isPanelPath =
      typeof defaultPanel === 'string' && HA_PANEL_URL_PATH_PATTERN.test(defaultPanel);
    if (!isClear && !isPanelPath) {
      return false;
    }
  }

  try {
    return JSON.stringify(value).length <= HA_CORE_USER_DATA_MAX_BYTES;
  } catch {
    // Circular or otherwise unserializable: it would never survive the socket.
    return false;
  }
}

/** Message that reads the `core` user-data object. */
export function buildHaCoreUserDataReadMessage(): Record<string, unknown> {
  return { type: 'frontend/get_user_data', key: HA_FRONTEND_CORE_USER_DATA_KEY };
}

/**
 * Merge a new default panel into an existing `core` object without disturbing
 * its other fields. Passing `null` clears the preference by omitting the field,
 * which is what Home Assistant's own profile page does.
 */
export function buildHaCoreUserDataWithDefaultPanel(
  currentCore: unknown,
  defaultPanel: string | null,
): Record<string, unknown> {
  const base = isRecord(currentCore) ? { ...currentCore } : {};
  if (defaultPanel === null) {
    delete base.default_panel;
    return base;
  }
  base.default_panel = defaultPanel;
  return base;
}

/** Message that writes the merged `core` user-data object. */
export function buildHaCoreUserDataWriteMessage(
  core: Record<string, unknown>,
): Record<string, unknown> {
  return {
    type: 'frontend/set_user_data',
    key: HA_FRONTEND_CORE_USER_DATA_KEY,
    value: core,
  };
}

/**
 * Pull `default_panel` out of a `frontend/get_user_data` response. Home
 * Assistant answers with `{ value: <the stored object> }`, and the object is
 * absent the first time a user has never saved a frontend preference.
 */
export function readDefaultPanelFromCoreResponse(response: unknown): {
  core: Record<string, unknown>;
  defaultPanel: string | null;
} {
  const container = isRecord(response) ? response : {};
  const core = isRecord(container.value) ? container.value : {};
  const defaultPanel = core.default_panel;
  return {
    core,
    defaultPanel:
      typeof defaultPanel === 'string' && HA_PANEL_URL_PATH_PATTERN.test(defaultPanel)
        ? defaultPanel
        : null,
  };
}

/**
 * Casa UI's own note of the sidebar mode in force before it hid the sidebar, so
 * that switching the preference back restores what the user actually had rather
 * than guessing. Home Assistant's own row always reverts to `auto`; this keeps
 * `docked` for someone who had a docked sidebar. Per device, like the
 * preference it describes.
 */
export const CASA_UI_SIDEBAR_RESTORE_STORAGE_KEY = 'casaui.sidebar-restore-mode.v1';

export function readRememberedSidebarMode(): HaSidebarMode | null {
  const stored = safeGetItem(getSafeStorage('local'), CASA_UI_SIDEBAR_RESTORE_STORAGE_KEY);
  return isHaSidebarMode(stored) ? stored : null;
}

export function rememberSidebarMode(mode: HaSidebarMode): boolean {
  return safeSetItem(getSafeStorage('local'), CASA_UI_SIDEBAR_RESTORE_STORAGE_KEY, mode);
}

export function forgetRememberedSidebarMode(): boolean {
  return safeRemoveItem(getSafeStorage('local'), CASA_UI_SIDEBAR_RESTORE_STORAGE_KEY);
}

/**
 * Casa UI's own frontend user-data key. Home Assistant keeps the sidebar mode
 * per browser; this key keeps the owner's choice on the account instead, so it
 * follows them to every device and each device applies it the next time Casa
 * UI opens there. It holds one boolean and nothing else.
 */
export const CASA_UI_SHELL_USER_DATA_KEY = 'casaui_shell';

/**
 * The only value Casa UI stores under its own key: exactly `{ hide_sidebar }`
 * with a boolean. The panel bridge (both sides) passes nothing else there.
 */
export function isCasaUiShellUserData(value: unknown): value is { hide_sidebar: boolean } {
  return (
    isRecord(value) &&
    Object.keys(value).length === 1 &&
    Object.prototype.hasOwnProperty.call(value, 'hide_sidebar') &&
    typeof value.hide_sidebar === 'boolean'
  );
}

/** Message that reads Casa UI's account preferences. */
export function buildCasaUiShellReadMessage(): Record<string, unknown> {
  return { type: 'frontend/get_user_data', key: CASA_UI_SHELL_USER_DATA_KEY };
}

/** Message that stores on the account whether the sidebar is hidden. */
export function buildCasaUiShellWriteMessage(hideSidebar: boolean): Record<string, unknown> {
  return {
    type: 'frontend/set_user_data',
    key: CASA_UI_SHELL_USER_DATA_KEY,
    value: { hide_sidebar: hideSidebar === true },
  };
}

/**
 * The account preference out of a `frontend/get_user_data` response, or null
 * when the user never set it, which leaves every device as it is.
 */
export function readHideSidebarFromShellResponse(response: unknown): boolean | null {
  const container = isRecord(response) ? response : {};
  const value = isRecord(container.value) ? container.value : {};
  return typeof value.hide_sidebar === 'boolean' ? value.hide_sidebar : null;
}

export type AccountSidebarModeInput = {
  accountHidden: boolean | null;
  currentMode: HaSidebarMode;
  rememberedMode: HaSidebarMode | null;
};

/**
 * The sidebar mode this device should switch to after reading the account
 * preference, or null to leave it alone.
 *
 * - no preference on the account: leave the device as it is
 * - hidden on the account: hide it here too, unless it already is
 * - shown on the account: restore the mode Casa UI noted before it hid the
 *   sidebar on this device. Without that note the sidebar was hidden through
 *   Home Assistant's own profile page, which is not Casa UI's to undo.
 */
export function resolveAccountSidebarMode({
  accountHidden,
  currentMode,
  rememberedMode,
}: AccountSidebarModeInput): HaSidebarMode | null {
  if (accountHidden === null) return null;
  if (accountHidden) {
    return currentMode === HA_HIDDEN_SIDEBAR_MODE ? null : HA_HIDDEN_SIDEBAR_MODE;
  }
  if (currentMode !== HA_HIDDEN_SIDEBAR_MODE || rememberedMode === null) return null;
  return rememberedMode;
}
