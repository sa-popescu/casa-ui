/**
 * The account's look, kept in Home Assistant with the signed-in user so every
 * device and address shows Casa UI the same way: the theme, the background,
 * the look of Home (weather scene, drops, tiles) and the menu entries left out.
 *
 * Stored in the user's frontend data under Casa UI's own key, read and written
 * with `frontend/get_user_data` / `frontend/set_user_data` (the panel bridge
 * allows exactly this shape, see docs/home-assistant-panel-bridge.md). Each
 * device keeps its copy in its own storage as before, so it starts in the
 * account's look before it connects; the account's copy wins once read.
 *
 * Wall tablet settings stay on the tablet: they describe that screen.
 */
import { DASHBOARD_BACKGROUND_PRESETS } from '../theme/dashboardTheme';
import { ACTIVE_TILE_STYLES, DEFAULT_LOOK_PREFERENCES, WEATHER_SCENE_CHOICES, type LookPreferences } from './lookPreferences';
import { OPTIONAL_MENU_MODULES, type OptionalMenuModule } from './menuModules';

export const CASA_UI_PREFERENCES_USER_DATA_KEY = 'casaui_preferences';

export const ACCOUNT_THEMES = ['auto', 'light', 'dark'] as const;
export type AccountTheme = (typeof ACCOUNT_THEMES)[number];

export type AccountPreferences = {
  theme: AccountTheme;
  background: string;
  look: LookPreferences;
  hidden_menu: OptionalMenuModule[];
};

const BACKGROUND_IDS: readonly string[] = DASHBOARD_BACKGROUND_PRESETS.map((preset) => preset.id);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const own = Object.keys(value);
  return own.length === keys.length && own.every((key) => keys.includes(key));
}

/** Exactly the stored shape, every value one Casa UI offers; nothing else. */
export function isAccountPreferences(value: unknown): value is AccountPreferences {
  if (!isRecord(value) || !hasOnlyKeys(value, ['theme', 'background', 'look', 'hidden_menu'])) return false;
  const { theme, background, look, hidden_menu: hidden } = value;
  if (!(ACCOUNT_THEMES as readonly unknown[]).includes(theme)) return false;
  if (typeof background !== 'string' || !BACKGROUND_IDS.includes(background)) return false;
  if (!isRecord(look) || !hasOnlyKeys(look, ['weatherScene', 'weatherGlass', 'activeTiles'])) return false;
  if (!(WEATHER_SCENE_CHOICES as readonly unknown[]).includes(look.weatherScene)) return false;
  if (typeof look.weatherGlass !== 'boolean') return false;
  if (!(ACTIVE_TILE_STYLES as readonly unknown[]).includes(look.activeTiles)) return false;
  if (!Array.isArray(hidden) || hidden.length > OPTIONAL_MENU_MODULES.length) return false;
  if (new Set(hidden).size !== hidden.length) return false;
  return hidden.every((id) => (OPTIONAL_MENU_MODULES as readonly unknown[]).includes(id));
}

export function readAccountPreferencesMessage() {
  return { type: 'frontend/get_user_data', key: CASA_UI_PREFERENCES_USER_DATA_KEY };
}

export function writeAccountPreferencesMessage(value: AccountPreferences) {
  return { type: 'frontend/set_user_data', key: CASA_UI_PREFERENCES_USER_DATA_KEY, value };
}

/** The stored preferences out of a `frontend/get_user_data` answer; null when there are none (or not in this shape). */
export function parseAccountPreferencesResponse(response: unknown): AccountPreferences | null {
  const value = isRecord(response) ? response.value : null;
  return isAccountPreferences(value) ? value : null;
}

/** Same preferences, compared field by field (the menu as a set). */
export function sameAccountPreferences(a: AccountPreferences, b: AccountPreferences) {
  return (
    a.theme === b.theme &&
    a.background === b.background &&
    a.look.weatherScene === b.look.weatherScene &&
    a.look.weatherGlass === b.look.weatherGlass &&
    a.look.activeTiles === b.look.activeTiles &&
    a.hidden_menu.length === b.hidden_menu.length &&
    a.hidden_menu.every((id) => b.hidden_menu.includes(id))
  );
}

/** A device nobody has changed: its look says nothing worth keeping for the account. */
export function isUntouchedDevice(preferences: AccountPreferences, defaultBackground: string) {
  return sameAccountPreferences(preferences, {
    theme: 'auto',
    background: defaultBackground,
    look: { ...DEFAULT_LOOK_PREFERENCES },
    hidden_menu: [],
  });
}
