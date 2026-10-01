import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { MotionConfig } from 'framer-motion';
import bootMessages from 'virtual:casa-locale/boot';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { NotificationProvider } from './context/NotificationProvider';
import { loadCatalog, registerFallbackMessages, setCatalogLoader } from './i18n/catalogStore';
import { I18nProvider, readStartupLocales, type AppLocale } from './i18n/I18nProvider';
import type { LocaleCatalog } from './i18n/translations';
import { startSafeAreaInsetSync } from './utils/safeAreaInsets';
import { installClientLogCollector } from './services/clientLog';
import { migrateLegacyBrowserStorage } from './services/legacyStorageMigration';
import 'maplibre-gl/dist/maplibre-gl.css';
import './assets/index.css';

// First, so even a failure while starting up is reported to Home Assistant
// once a connection is up (see services/clientLog.ts).
installClientLogCollector();

// Before anything reads storage: values kept under the key names of releases
// before 1.0 move to their current keys, once per device.
migrateLegacyBrowserStorage();

// Each language is its own chunk; see localeCatalogsPlugin in vite.config.ts.
const CATALOG_MODULES: Record<AppLocale, () => Promise<{ default: LocaleCatalog }>> = {
  it: () => import('virtual:casa-locale/it'),
  en: () => import('virtual:casa-locale/en'),
  fr: () => import('virtual:casa-locale/fr'),
  ro: () => import('virtual:casa-locale/ro'),
};

setCatalogLoader(async (locale) => (await CATALOG_MODULES[locale]()).default);
// The error screen's strings, so it has words even if no catalog arrives.
registerFallbackMessages(bootMessages);

// The first render waits for the starting language, so nothing is ever drawn
// with raw keys; until then the page keeps its plain background, as it does
// while this script downloads.
const startupLocales = readStartupLocales();
const initialCatalog = loadCatalog(startupLocales.initial);
if (startupLocales.likelyNext) {
  // A head start only: I18nProvider asks again, and reports a failure, if
  // Home Assistant does switch to it.
  loadCatalog(startupLocales.likelyNext).catch(() => undefined);
}

// Mirrors the host document's safe-area insets into the `--app-safe-*` tokens.
// Needed because `env()` is always 0 inside the Home Assistant panel iframe.
startSafeAreaInsetSync();

const root = createRoot(document.getElementById('root')!);

/**
 * Hands a failed catalog download to the error boundary. After a deployment a
 * tab can hold an entry chunk whose language files are gone; the boundary
 * treats that as a stale build and reloads once, like a failed lazy route.
 */
function CatalogLoadFailure({ error }: { error: unknown }): never {
  throw error;
}

initialCatalog.then(
  () => {
    root.render(
      <StrictMode>
        <BrowserRouter>
          <MotionConfig reducedMotion="user">
            <ErrorBoundary>
              <I18nProvider>
                <NotificationProvider>
                  <App />
                </NotificationProvider>
              </I18nProvider>
            </ErrorBoundary>
          </MotionConfig>
        </BrowserRouter>
      </StrictMode>,
    );
  },
  (error: unknown) => {
    root.render(
      <StrictMode>
        <ErrorBoundary>
          <CatalogLoadFailure error={error} />
        </ErrorBoundary>
      </StrictMode>,
    );
  },
);
