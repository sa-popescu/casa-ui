import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  findMessage,
  getActiveCatalogLocale,
  getCatalogRevision,
  hasCatalog,
  loadCatalog,
  setActiveCatalogLocale,
  subscribeToCatalogs,
} from './catalogStore';
import { LOCALE_CODES } from 'virtual:casa-locale/index';
import type { TranslationKey } from './translations';

/**
 * The languages of the interface: one per file in src/i18n/locales, found at
 * build time, so adding a language needs no change here.
 */
export const SUPPORTED_LOCALES: readonly string[] = LOCALE_CODES;
/** A language code, such as "en" or "ro": one of SUPPORTED_LOCALES. */
export type AppLocale = string;

/**
 * Locale used when neither the user, Home Assistant nor the browser expresses a
 * usable preference. English is the neutral default: every catalog is complete
 * in English, so it never leaks another language into the interface.
 */
export const DEFAULT_LOCALE: AppLocale = 'en';

/**
 * Order in which catalogs are consulted when a key is missing from the active
 * locale: English, the reference. (The build already fills a language's
 * missing keys from English, so this only matters for a catalog registered
 * by hand.) Only catalogs this page has loaded take part (see catalogStore.ts).
 */
const FALLBACK_LOCALES: readonly AppLocale[] = ['en'];

export const LANGUAGE_STORAGE_KEY = 'casaui.language.v1';

/**
 * The language Home Assistant asked for last time. Without a device choice the
 * app starts in it (before the browser's), so the installed app opens in the
 * user's Home Assistant language even before it connects. Device-local, never
 * backed up.
 */
export const HOME_ASSISTANT_LANGUAGE_HINT_KEY = 'casaui.language.homeAssistantHint.v1';

export type TranslationParameters = Record<string, string | number>;

type I18nContextValue = {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  setHomeAssistantLocale: (locale: unknown) => void;
  t: (key: TranslationKey, parameters?: TranslationParameters) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function normalizeAppLocale(value: unknown): AppLocale | null {
  const candidate =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && typeof (value as { language?: unknown }).language === 'string'
        ? (value as { language: string }).language
        : '';
  const language = candidate.trim().toLowerCase().split(/[-_]/, 1)[0];
  return SUPPORTED_LOCALES.includes(language as AppLocale) ? (language as AppLocale) : null;
}

/**
 * A language's name for the language picker: the interface's own word for it
 * when the catalogue has one ("language.name.<code>"), else the name the
 * language gives itself, from the browser ("Deutsch"), else the code.
 */
export function languageDisplayName(code: AppLocale, t: (key: TranslationKey) => string) {
  const key = `language.name.${code}` as TranslationKey;
  const named = t(key);
  if (named !== key) return named;
  try {
    const own = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    if (own && own !== code) return own.charAt(0).toLocaleUpperCase(code) + own.slice(1);
  } catch {
    // An engine without display names, or a code it does not know: the code itself.
  }
  return code;
}

export function detectBrowserLocale(): AppLocale {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE;
  const candidates = [...(navigator.languages ?? []), navigator.language];
  for (const candidate of candidates) {
    const locale = normalizeAppLocale(candidate);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}

/**
 * The locale the interface is showing, for code outside React (services and
 * plain model functions) that cannot call useI18n(). I18nProvider mirrors its
 * locale onto <html data-casaui-locale>, so this follows the user's choice;
 * before the provider has rendered it answers the neutral default.
 */
export function readDocumentLocale(): AppLocale {
  if (typeof document === 'undefined') return DEFAULT_LOCALE;
  return normalizeAppLocale(document.documentElement.dataset.casauiLocale) ?? DEFAULT_LOCALE;
}

/**
 * Reads the device-local language choice. Storage access can throw when the
 * dashboard runs inside a restricted iframe or with site data blocked, so a
 * failure degrades to "no explicit preference" instead of breaking the app.
 */
function readStoredLocale(key = LANGUAGE_STORAGE_KEY): AppLocale | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeAppLocale(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function rememberHomeAssistantLocale(locale: AppLocale) {
  try {
    if (window.localStorage.getItem(HOME_ASSISTANT_LANGUAGE_HINT_KEY) !== locale) {
      window.localStorage.setItem(HOME_ASSISTANT_LANGUAGE_HINT_KEY, locale);
    }
  } catch {
    // Only a download hint; losing it costs a later language switch a moment.
  }
}

/**
 * The languages to fetch before the first render: `initial` is exactly the one
 * I18nProvider will start in (the device choice, else Home Assistant's from
 * last time, else the browser's). `likelyNext` stays for main.tsx, now always
 * null.
 */
export function readStartupLocales(): { initial: AppLocale; likelyNext: AppLocale | null } {
  const initial = readStoredLocale() ?? readStoredLocale(HOME_ASSISTANT_LANGUAGE_HINT_KEY) ?? detectBrowserLocale();
  return { initial, likelyNext: null };
}

/**
 * The plural forms the catalogs distinguish. Intl.PluralRules can also answer
 * 'zero', 'two' or 'many' for some languages; none of the shipped locales needs
 * its own wording for those, so they fold into 'other'.
 *
 * Romanian is why 'few' exists: 1 post, 2-19 posturi, 20 de posturi, 101
 * posturi, 120 de posturi. The noun takes "de" from 20 up unless the last two
 * digits are 01-19, and CLDR encodes exactly that as 'few' versus 'other'.
 */
export type PluralForm = 'one' | 'few' | 'other';

const pluralRulesCache = new Map<AppLocale, Intl.PluralRules>();

function pluralRulesFor(locale: AppLocale) {
  let rules = pluralRulesCache.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRulesCache.set(locale, rules);
  }
  return rules;
}

export function selectPluralForm(locale: AppLocale, count: number): PluralForm {
  if (!Number.isFinite(count)) return 'other';
  const form = pluralRulesFor(locale).select(count);
  return form === 'one' || form === 'few' ? form : 'other';
}

function hasOwn(parameters: TranslationParameters, key: string) {
  return Object.prototype.hasOwnProperty.call(parameters, key);
}

const PLURAL_OPENING = /\{([a-zA-Z0-9_]+),\s*plural,/g;

/**
 * Reads the branches of a plural expression, starting right after
 * "{name, plural,". Returns null when the expression is malformed, so the
 * message is shown as written instead of being half rewritten.
 */
function readPluralBranches(message: string, start: number) {
  const branches = new Map<string, string>();
  let index = start;
  const skipSpaces = () => {
    while (index < message.length && /\s/.test(message.charAt(index))) index += 1;
  };
  while (index < message.length) {
    skipSpaces();
    if (message[index] === '}') return { branches, end: index + 1 };
    const selector = /^(?:=\d+|[a-z]+)/.exec(message.slice(index));
    if (!selector) return null;
    index += selector[0].length;
    skipSpaces();
    if (message[index] !== '{') return null;
    const bodyStart = index + 1;
    let depth = 1;
    index += 1;
    while (index < message.length && depth > 0) {
      if (message[index] === '{') depth += 1;
      else if (message[index] === '}') depth -= 1;
      index += 1;
    }
    if (depth !== 0) return null;
    branches.set(selector[0], message.slice(bodyStart, index - 1));
  }
  return null;
}

/**
 * Resolves plural expressions, a small subset of the ICU message syntax:
 *
 *   '{count, plural, one {# post} few {# posturi} other {# de posturi}}'
 *
 * The branch is picked by an exact "=N" selector first, then by
 * selectPluralForm, then 'other'. Inside the branch "#" becomes the number and
 * ordinary {placeholders} keep working. Pass the count as a number: a string
 * that is already formatted may not parse back into the right value. A missing
 * parameter leaves the expression untouched, like a missing placeholder.
 */
function resolvePlurals(locale: AppLocale, message: string, parameters: TranslationParameters) {
  if (!message.includes('plural,')) return message;
  let result = '';
  let cursor = 0;
  for (const match of message.matchAll(PLURAL_OPENING)) {
    const opening = match.index ?? 0;
    if (opening < cursor) continue;
    const name = match[1];
    if (name === undefined || !hasOwn(parameters, name)) continue;
    const parsed = readPluralBranches(message, opening + match[0].length);
    if (!parsed) continue;
    const raw = parameters[name];
    const count = typeof raw === 'number' ? raw : Number(raw);
    const branch =
      parsed.branches.get(`=${count}`) ??
      parsed.branches.get(selectPluralForm(locale, count)) ??
      parsed.branches.get('other');
    if (branch === undefined) continue;
    result += message.slice(cursor, opening) + branch.replace(/#/g, () => String(raw));
    cursor = parsed.end;
  }
  return result + message.slice(cursor);
}

/**
 * Fills a catalog message with its parameters, exactly as t() does.
 */
export function formatMessage(locale: AppLocale, message: string, parameters?: TranslationParameters) {
  if (!parameters) return message;
  return resolvePlurals(locale, message, parameters).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) =>
    hasOwn(parameters, key) ? String(parameters[key]) : match,
  );
}

function resolveMessage(locale: AppLocale, key: TranslationKey): string {
  return findMessage(key, [locale, getActiveCatalogLocale(), ...FALLBACK_LOCALES]) ?? key;
}

/**
 * Synchronous, and safe outside React: it reads the catalogs already loaded. A
 * locale this page has not loaded (a DEFAULT_LOCALE default parameter while the
 * user reads Romanian, say) resolves in the language on screen instead.
 */
export function translateForLocale(
  locale: AppLocale,
  key: TranslationKey,
  parameters?: TranslationParameters,
) {
  return formatMessage(locale, resolveMessage(locale, key), parameters);
}

/**
 * Intl formatters are costly to build and the UI formats the same few shapes
 * (a temperature, a percentage, a clock time) on every Home Assistant update,
 * so each locale and options pair builds its formatter once. The cache is
 * emptied if it ever grows past a bound, which only unusual callers reach.
 */
const FORMATTER_CACHE_LIMIT = 256;
const numberFormatters = new Map<string, Intl.NumberFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function cachedFormatter<T>(cache: Map<string, T>, locale: string, options: object | undefined, create: () => T): T {
  const key = options ? `${locale}|${JSON.stringify(options)}` : locale;
  let formatter = cache.get(key);
  if (!formatter) {
    if (cache.size >= FORMATTER_CACHE_LIMIT) cache.clear();
    formatter = create();
    cache.set(key, formatter);
  }
  return formatter;
}

export function formatNumberForLocale(locale: string, value: number, options?: Intl.NumberFormatOptions) {
  return cachedFormatter(numberFormatters, locale, options, () => new Intl.NumberFormat(locale, options)).format(value);
}

export function formatDateForLocale(locale: string, value: Date | number, options?: Intl.DateTimeFormatOptions) {
  return cachedFormatter(dateFormatters, locale, options, () => new Intl.DateTimeFormat(locale, options)).format(value);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [explicitLocale, setExplicitLocale] = useState<AppLocale | null>(() => readStoredLocale());
  // Home Assistant's language from last time, until it says again: the
  // installed app's sign-in and first screen open in it, not the phone's.
  const [homeAssistantLocale, setHomeAssistantLocaleState] = useState<AppLocale | null>(() =>
    readStoredLocale(HOME_ASSISTANT_LANGUAGE_HINT_KEY),
  );
  const [browserLocale] = useState(detectBrowserLocale);
  const requestedLocale = explicitLocale ?? homeAssistantLocale ?? browserLocale;

  // A language is shown only once its catalog is here: until then the previous
  // one stays on screen, so a switch never flashes raw keys.
  useSyncExternalStore(subscribeToCatalogs, getCatalogRevision, getCatalogRevision);
  const [shownLocale, setShownLocale] = useState(requestedLocale);
  const locale = hasCatalog(requestedLocale) || !hasCatalog(shownLocale) ? requestedLocale : shownLocale;
  if (locale !== shownLocale) setShownLocale(locale);

  useEffect(() => {
    if (hasCatalog(requestedLocale)) return;
    loadCatalog(requestedLocale).catch((error: unknown) => {
      // The current language stays; asking again retries the download.
      console.error(`Casa UI could not load the "${requestedLocale}" language.`, error);
    });
  }, [requestedLocale]);

  useEffect(() => {
    if (homeAssistantLocale) rememberHomeAssistantLocale(homeAssistantLocale);
  }, [homeAssistantLocale]);

  const setLocale = useCallback((nextLocale: AppLocale) => {
    if (!SUPPORTED_LOCALES.includes(nextLocale)) return;
    setExplicitLocale(nextLocale);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLocale);
    } catch {
      // The choice still applies to this session even if it cannot be persisted.
    }
  }, []);

  const setHomeAssistantLocale = useCallback((candidate: unknown) => {
    setHomeAssistantLocaleState(normalizeAppLocale(candidate));
  }, []);

  useEffect(() => {
    setActiveCatalogLocale(locale);
    if (typeof document === 'undefined') return;
    document.documentElement.lang = locale;
    document.documentElement.dataset.casauiLocale = locale;
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => ({
    locale,
    setLocale,
    setHomeAssistantLocale,
    t: (key, parameters) => translateForLocale(locale, key, parameters),
    formatNumber: (number, options) => formatNumberForLocale(locale, number, options),
    formatDate: (date, options) => formatDateForLocale(locale, date, options),
  }), [locale, setHomeAssistantLocale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

const fallbackI18nContext: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  setHomeAssistantLocale: () => undefined,
  t: (key, parameters) => translateForLocale(DEFAULT_LOCALE, key, parameters),
  formatNumber: (value, options) => formatNumberForLocale(DEFAULT_LOCALE, value, options),
  formatDate: (value, options) => formatDateForLocale(DEFAULT_LOCALE, value, options),
};

export function useI18n() {
  const value = useContext(I18nContext);
  return value ?? fallbackI18nContext;
}
