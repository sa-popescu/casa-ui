// What makes the page at APP_URL_PATH an installable app: its own manifest
// (name, icons, scope /casaui_app/), the icon iOS puts on the home screen,
// and a service worker that keeps the app's files for starting offline.
// Inside Home Assistant's panel none of this runs: there the parent page
// owns the manifest (see the panel bridge).
import { resolveRuntimeMode } from '../services/runtimeMode';

export const APP_MANIFEST_FILE = 'app.webmanifest';
export const APP_SERVICE_WORKER_FILE = 'sw.js';
export const APP_TOUCH_ICON_FILE = 'icons/apple-touch-icon.png';

function addLink(rel: string, href: string) {
  if (document.head.querySelector(`link[rel="${rel}"]`)) return;
  const link = document.createElement('link');
  link.rel = rel;
  link.href = href;
  document.head.appendChild(link);
}

export function installAppShell() {
  if (typeof window === 'undefined' || resolveRuntimeMode() !== 'standalone') return;
  // Relative to the page, which is always /casaui_app/ (the server adds the slash).
  addLink('manifest', `./${APP_MANIFEST_FILE}`);
  addLink('apple-touch-icon', `./${APP_TOUCH_ICON_FILE}`);
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener(
      'load',
      () => {
        navigator.serviceWorker
          .register(`./${APP_SERVICE_WORKER_FILE}`, { scope: './' })
          .catch((error: unknown) => console.warn('[CasaUI:app] The offline copy is not available:', error));
      },
      { once: true },
    );
  }
}
