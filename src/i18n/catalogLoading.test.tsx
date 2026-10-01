import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as CatalogStoreModule from './catalogStore';
import type * as I18nModule from './I18nProvider';
import type { AppLocale } from './I18nProvider';
import type * as TranslationsModule from './translations';
import type { LocaleCatalog } from './translations';
import { at } from '../test/must';

// The setup file registers every language; these tests need a store that
// starts empty, as it does in the browser, so they import fresh modules.
let store: typeof CatalogStoreModule;
let i18n: typeof I18nModule;
let translations: typeof TranslationsModule;

type Deferred = { resolve: (catalog: LocaleCatalog) => void; reject: (error: unknown) => void };
let requests: Array<{ locale: AppLocale } & Deferred>;

beforeEach(async () => {
  vi.resetModules();
  store = await import('./catalogStore');
  i18n = await import('./I18nProvider');
  translations = await import('./translations');
  requests = [];
  store.setCatalogLoader((locale) => new Promise<LocaleCatalog>((resolve, reject) => {
    requests.push({ locale, resolve, reject });
  }));
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(i18n.LANGUAGE_STORAGE_KEY);
  delete document.documentElement.dataset.domusLocale;
  vi.restoreAllMocks();
});

function renderI18n() {
  const { I18nProvider, useI18n } = i18n;
  const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
  return renderHook(() => useI18n(), { wrapper });
}

describe('loading one language at a time', () => {
  it('keeps the current language on screen until the next catalog arrives', async () => {
    window.localStorage.setItem(i18n.LANGUAGE_STORAGE_KEY, 'en');
    store.registerCatalog('en', translations.TRANSLATIONS.en);
    const { result } = renderI18n();
    expect(result.current.t('profile.title')).toBe('Profile');

    act(() => result.current.setLocale('fr'));
    expect(requests.map((request) => request.locale)).toEqual(['fr']);
    expect(result.current.locale).toBe('en');
    expect(result.current.t('profile.title')).toBe('Profile');

    await act(async () => at(requests, 0).resolve(translations.TRANSLATIONS.fr));
    expect(result.current.locale).toBe('fr');
    expect(result.current.t('profile.title')).toBe('Profil');
    expect(document.documentElement.dataset.domusLocale).toBe('fr');
  });

  it('stays on the current language when a download fails, and retries on the next request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.localStorage.setItem(i18n.LANGUAGE_STORAGE_KEY, 'en');
    store.registerCatalog('en', translations.TRANSLATIONS.en);
    const { result } = renderI18n();

    act(() => result.current.setLocale('ro'));
    await act(async () => at(requests, 0).reject(new Error('Failed to fetch dynamically imported module')));
    expect(result.current.locale).toBe('en');
    expect(console.error).toHaveBeenCalled();

    act(() => result.current.setLocale('en'));
    act(() => result.current.setLocale('ro'));
    expect(requests.map((request) => request.locale)).toEqual(['ro', 'ro']);
    await act(async () => at(requests, 1).resolve(translations.TRANSLATIONS.ro));
    expect(result.current.locale).toBe('ro');
  });

  it('shares one download between concurrent requests', async () => {
    const first = store.loadCatalog('it');
    const second = store.loadCatalog('it');
    expect(requests).toHaveLength(1);
    at(requests, 0).resolve(translations.TRANSLATIONS.it);
    await Promise.all([first, second]);
    expect(store.hasCatalog('it')).toBe(true);
    await store.loadCatalog('it');
    expect(requests).toHaveLength(1);
  });
});

describe('translating outside React', () => {
  it('answers a language this page never loaded in the language on screen', () => {
    store.registerCatalog('ro', translations.TRANSLATIONS.ro);
    store.setActiveCatalogLocale('ro');
    expect(i18n.translateForLocale('en', 'profile.title')).toBe(translations.TRANSLATIONS.ro['profile.title']);
  });

  it('uses the entry fallback messages when no catalog is loaded, then the key', () => {
    store.registerFallbackMessages({ en: { 'error.title': 'Something went wrong' }, fr: { 'error.title': 'Erreur' } });
    expect(i18n.translateForLocale('fr', 'error.title')).toBe('Erreur');
    expect(i18n.translateForLocale('ro', 'error.title')).toBe('Something went wrong');
    expect(i18n.translateForLocale('en', 'profile.title')).toBe('profile.title');
  });
});

describe('readStartupLocales', () => {
  it('starts in the device choice and hints nothing else', () => {
    window.localStorage.setItem(i18n.LANGUAGE_STORAGE_KEY, 'fr');
    window.localStorage.setItem('domusui.language.homeAssistantHint.v1', 'ro');
    expect(i18n.readStartupLocales()).toEqual({ initial: 'fr', likelyNext: null });
    window.localStorage.removeItem('domusui.language.homeAssistantHint.v1');
  });

  it('fetches the language Home Assistant chose last time alongside the browser one', async () => {
    store.registerCatalog('en', translations.TRANSLATIONS.en);
    store.registerCatalog('ro', translations.TRANSLATIONS.ro);
    const { result } = renderI18n();
    act(() => result.current.setHomeAssistantLocale('ro-RO'));
    expect(result.current.locale).toBe('ro');
    expect(i18n.readStartupLocales()).toEqual({ initial: 'en', likelyNext: 'ro' });
    window.localStorage.removeItem('domusui.language.homeAssistantHint.v1');
  });
});
