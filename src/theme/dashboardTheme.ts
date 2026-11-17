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
};

/**
 * The stored appearance and background, each on its own axis. An unknown
 * background (the Total White and Total Black of releases before 1.0
 * among them) is the neutral one.
 */
export function resolveDashboardThemePreferences(
  storedAppearance: unknown,
  storedBackground: unknown,
): DashboardThemePreferences {
  return {
    appearanceMode: normalizeDashboardAppearanceMode(storedAppearance),
    background: normalizeDashboardBackground(storedBackground) ?? 'neutral',
  };
}
