import type { AppLocale } from './I18nProvider';
import type { LocaleCatalog, TranslationKey } from './translations';

/**
 * The interface catalogs that have arrived in this page, one per language.
 *
 * The build serves every language as its own chunk (localeCatalogsPlugin in
 * vite.config.ts), so a session downloads only the language it shows. main.tsx
 * registers the loader and loads the starting language before the first render;
 * I18nProvider loads the next one before switching to it. Lookups therefore
 * stay synchronous: they only ever read catalogs that are already here, which
 * is what lets services and plain model functions keep calling
 * translateForLocale outside React.
 *
 * Unit tests register every catalog up front (src/test/setupCatalogs.ts).
 */
export type FallbackMessages = Partial<Record<AppLocale, Partial<Record<TranslationKey, string>>>>;
type CatalogLoader = (locale: AppLocale) => Promise<LocaleCatalog>;

const catalogs = new Map<AppLocale, LocaleCatalog>();
const pendingLoads = new Map<AppLocale, Promise<void>>();
const listeners = new Set<() => void>();
let catalogLoader: CatalogLoader | null = null;
let fallbackMessages: FallbackMessages = {};
let activeLocale: AppLocale | null = null;
let revision = 0;

export function registerCatalog(locale: AppLocale, catalog: LocaleCatalog) {
  catalogs.set(locale, catalog);
  revision += 1;
  listeners.forEach((listener) => listener());
}

export function hasCatalog(locale: AppLocale) {
  return catalogs.has(locale);
}

export function setCatalogLoader(loader: CatalogLoader) {
  catalogLoader = loader;
}

/** The few messages kept in the entry chunk, used only when no catalog has the key. */
export function registerFallbackMessages(messages: FallbackMessages) {
  fallbackMessages = messages;
}

/** Set by I18nProvider: the language on screen, preferred when a requested one is not loaded. */
export function setActiveCatalogLocale(locale: AppLocale) {
  activeLocale = locale;
}

export function getActiveCatalogLocale() {
  return activeLocale;
}

/** Loads a language once; concurrent callers share the same request. */
export function loadCatalog(locale: AppLocale): Promise<void> {
  if (catalogs.has(locale)) return Promise.resolve();
  const pending = pendingLoads.get(locale);
  if (pending) return pending;
  if (!catalogLoader) return Promise.reject(new Error(`No loader is registered for the "${locale}" catalog.`));
  const load = catalogLoader(locale)
    .then((catalog) => registerCatalog(locale, catalog))
    // A failed load is forgotten so that a later request can try again.
    .finally(() => pendingLoads.delete(locale));
  pendingLoads.set(locale, load);
  return load;
}

export function subscribeToCatalogs(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Changes whenever a catalog arrives, for useSyncExternalStore. */
export function getCatalogRevision() {
  return revision;
}

/**
 * Finds a message in the loaded catalogs, trying the given locales in order and
 * then any other loaded catalog, so a caller asking for a language this page
 * never loaded gets the language on screen rather than a raw key. The entry's
 * fallback messages come last.
 */
export function findMessage(key: TranslationKey, preferredLocales: readonly (AppLocale | null)[]): string | undefined {
  const order = new Set<AppLocale>();
  preferredLocales.forEach((locale) => {
    if (locale) order.add(locale);
  });
  for (const locale of [...order, ...catalogs.keys()]) {
    const message = catalogs.get(locale)?.[key];
    if (typeof message === 'string') return message;
  }
  for (const locale of order) {
    const message = fallbackMessages[locale]?.[key];
    if (typeof message === 'string') return message;
  }
  return undefined;
}
