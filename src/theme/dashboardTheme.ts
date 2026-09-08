export type DashboardAppearance = 'dark' | 'light';
export type DashboardAppearanceMode = DashboardAppearance | 'auto';

/**
 * Background presets. `label` is a product name where one exists, otherwise
 * `labelKey` names the catalog entry; `descriptionKey` always does. The page
 * that renders these resolves the keys, because a module constant cannot
 * translate itself.
 */
export const DASHBOARD_BACKGROUND_PRESETS = [
  {
    id: 'neutral',
    labelKey: 'platform.background.neutral.label',
    descriptionKey: 'platform.background.neutral.description',
  },
  {
    id: 'home-hub',
    labelKey: 'platform.background.homeHub.label',
    descriptionKey: 'platform.background.homeHub.description',
  },
  {
    id: 'ocean-mist',
    labelKey: 'platform.background.oceanMist.label',
    descriptionKey: 'platform.background.oceanMist.description',
  },
  {
    id: 'sunset-amber',
    labelKey: 'platform.background.sunsetAmber.label',
    descriptionKey: 'platform.background.sunsetAmber.description',
  },
  {
    id: 'forest-glass',
    labelKey: 'platform.background.forestGlass.label',
    descriptionKey: 'platform.background.forestGlass.description',
  },
] as const;

export type DashboardBackgroundPreset = (typeof DASHBOARD_BACKGROUND_PRESETS)[number]['id'];
export type LegacyDashboardBackgroundPreset = 'total-white' | 'total-black';

const DASHBOARD_BACKGROUND_IDS = new Set<string>(DASHBOARD_BACKGROUND_PRESETS.map((preset) => preset.id));

export function normalizeDashboardBackground(value: unknown): DashboardBackgroundPreset | null {
  return typeof value === 'string' && DASHBOARD_BACKGROUND_IDS.has(value)
    ? (value as DashboardBackgroundPreset)
    : null;
}

export function normalizeDashboardAppearanceMode(value: unknown): DashboardAppearanceMode {
  return value === 'auto' || value === 'light' || value === 'dark' ? value : 'auto';
}

export type DashboardThemePreferences = {
  appearanceMode: DashboardAppearanceMode;
  background: DashboardBackgroundPreset;
  migratedLegacyBackground: boolean;
};

/**
 * Converts the former Total White/Total Black wallpapers into the two-axis
 * model. An explicit Light/Dark selection remains authoritative; Auto adopts
 * the appearance that the removed wallpaper used to imply.
 */
export function resolveDashboardThemePreferences(
  storedAppearance: unknown,
  storedBackground: unknown,
): DashboardThemePreferences {
  const normalizedAppearance = normalizeDashboardAppearanceMode(storedAppearance);
  const legacyBackground = storedBackground === 'total-white' || storedBackground === 'total-black'
    ? storedBackground
    : null;

  if (legacyBackground) {
    return {
      appearanceMode:
        normalizedAppearance === 'light' || normalizedAppearance === 'dark'
          ? normalizedAppearance
          : legacyBackground === 'total-white'
            ? 'light'
            : 'dark',
      background: 'neutral',
      migratedLegacyBackground: true,
    };
  }

  return {
    appearanceMode: normalizedAppearance,
    background: normalizeDashboardBackground(storedBackground) ?? 'neutral',
    migratedLegacyBackground: false,
  };
}
