import type { LocaleCatalog } from '../i18n/translations';

/**
 * The language files exactly as written in src/i18n/locales, by language
 * code, for tests about the files themselves. (The app, and every other
 * test, gets them through scripts/localeCatalogsPlugin.ts, which fills what
 * a language lacks from English.)
 */
const files = import.meta.glob<Record<string, string>>('../i18n/locales/*.json', { eager: true, import: 'default' });

export const LOCALE_FILES: Readonly<Record<string, Record<string, string>>> = Object.fromEntries(
  Object.entries(files).map(([path, catalog]) => [path.replace(/^.*\/([a-z]+)\.json$/, '$1'), catalog]),
);

/** One language's file as a catalog, for tests that register languages by hand. */
export function localeFile(locale: string): LocaleCatalog {
  const catalog = LOCALE_FILES[locale];
  if (!catalog) throw new Error(`There is no "${locale}" language file.`);
  return catalog as LocaleCatalog;
}
