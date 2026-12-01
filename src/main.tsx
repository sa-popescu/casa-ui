import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import bootMessages from 'virtual:casa-locale/boot';
import { LOCALE_LOADERS } from 'virtual:casa-locale/index';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { MotionProvider } from './motion/MotionProvider';
import { NotificationProvider } from './context/NotificationProvider';
import { loadCatalog, registerFallbackMessages, setCatalogLoader } from './i18n/catalogStore';
import { I18nProvider, readStartupLocales } from './i18n/I18nProvider';
import { startSafeAreaInsetSync } from './utils/safeAreaInsets';
import { installClientLogCollector } from './services/clientLog';
import { routerBasename } from './services/runtimeMode';
import { installAppShell } from './standalone/appShell';
import { StandaloneGate } from './standalone/StandaloneGate';
import './assets/index.css';

// First, so even a failure while starting up is reported to Home Assistant
// once a connection is up (see services/clientLog.ts).
installClientLogCollector();
// The installed app's manifest and offline copy; nothing in the panel.
installAppShell();

// Each language file is its own chunk; see scripts/localeCatalogsPlugin.ts.
setCatalogLoader(async (locale) => {
  const load = LOCALE_LOADERS[locale];
  if (!load) throw new Error(`There is no "${locale}" language.`);
  return (await load()).default;
});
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
        <BrowserRouter basename={routerBasename() === '/' ? undefined : routerBasename()}>
          <MotionProvider>
            <ErrorBoundary>
              <I18nProvider>
                <NotificationProvider>
                  <StandaloneGate>
                    <App />
                  </StandaloneGate>
                </NotificationProvider>
              </I18nProvider>
            </ErrorBoundary>
          </MotionProvider>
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
