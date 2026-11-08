import { useEffect, useState } from 'react';

export type DeviceAppearance = 'dark' | 'light';

function readDeviceAppearance(): DeviceAppearance {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/**
 * The system's light or dark appearance, followed live and mirrored on the
 * document (class, data attribute, color-scheme) for the screens shown before
 * the dashboard's own theme applies: the setup wizard and the loading screen.
 * Kept apart from OnboardingGlass so the loading screen does not pull the
 * wizard into the first download.
 */
export function useDeviceAppearance() {
  const [appearance, setAppearance] = useState<DeviceAppearance>(readDeviceAppearance);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
    const handleChange = (event: MediaQueryListEvent) => setAppearance(event.matches ? 'light' : 'dark');
    setAppearance(mediaQuery.matches ? 'light' : 'dark');
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dashboard-theme-light', appearance === 'light');
    root.classList.toggle('dashboard-theme-dark', appearance === 'dark');
    root.dataset.dashboardAppearance = appearance;
    root.style.colorScheme = appearance;
  }, [appearance]);

  return appearance;
}
