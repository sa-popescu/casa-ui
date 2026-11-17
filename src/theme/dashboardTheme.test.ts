import { describe, expect, it } from 'vitest';
import {
  normalizeDashboardBackground,
  resolveDashboardThemePreferences,
} from './dashboardTheme';

describe('dashboard theme contract', () => {
  it('keeps appearance and visual background as independent axes', () => {
    expect(resolveDashboardThemePreferences('auto', 'sunset-amber')).toEqual({
      appearanceMode: 'auto',
      background: 'sunset-amber',
    });
  });

  it('rejects removed and unknown backgrounds', () => {
    expect(normalizeDashboardBackground('total-white')).toBeNull();
    expect(normalizeDashboardBackground('custom-css')).toBeNull();
  });

  it('shows a removed background as the neutral one, with the appearance as stored', () => {
    expect(resolveDashboardThemePreferences('auto', 'total-white')).toEqual({
      appearanceMode: 'auto',
      background: 'neutral',
    });
    expect(resolveDashboardThemePreferences('dark', 'total-white')).toEqual({
      appearanceMode: 'dark',
      background: 'neutral',
    });
  });
});
