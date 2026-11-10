// Whether Casa UI runs as an installed app or in a browser tab.

// Installed as an app (its own window, no browser bars) or a browser tab. A
// tab shown full screen is still a tab.
const INSTALLED_DISPLAY_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'];

export function isInstalledApp() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return INSTALLED_DISPLAY_MODES.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
}
