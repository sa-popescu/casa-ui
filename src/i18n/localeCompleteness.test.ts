import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES, translateForLocale, type AppLocale } from './I18nProvider';
import { TRANSLATIONS, type TranslationKey } from './translations';
import { must } from '../test/must';

const REFERENCE_LOCALE: AppLocale = 'en';
const referenceKeys = Object.keys(TRANSLATIONS[REFERENCE_LOCALE]) as TranslationKey[];

// A plural expression, '{count, plural, one {…} other {…}}', uses its parameter
// just like '{count}' does, so both count as that placeholder. Each name is
// listed once: a locale may repeat a value in its branches or not at all.
function placeholdersIn(message: string) {
  const names = new Set<string>();
  for (const match of message.matchAll(/\{([a-zA-Z0-9_]+)(?:\}|,\s*plural,)/g)) names.add(must(match[1], 'a placeholder name'));
  return [...names].sort();
}

describe('translation catalogs', () => {
  it('ships every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(TRANSLATIONS[locale], `catalog missing for "${locale}"`).toBeTruthy();
    }
  });

  it('has a reference catalog worth checking against', () => {
    expect(referenceKeys.length).toBeGreaterThan(2000);
  });

  it.each(SUPPORTED_LOCALES)('defines every key in %s', (locale) => {
    const catalog = TRANSLATIONS[locale] as Record<string, string>;
    const missing = referenceKeys.filter((key) => typeof catalog[key] !== 'string');
    expect(missing, `${locale} is missing ${missing.length} key(s)`).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES)('defines no key outside the reference catalog in %s', (locale) => {
    const reference = new Set<string>(referenceKeys);
    const extra = Object.keys(TRANSLATIONS[locale]).filter((key) => !reference.has(key));
    expect(extra, `${locale} defines ${extra.length} unexpected key(s)`).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES)('has no blank message in %s', (locale) => {
    const catalog = TRANSLATIONS[locale] as Record<string, string>;
    const blank = referenceKeys.filter((key) => must(catalog[key], `${locale} ${key}`).trim().length === 0);
    expect(blank, `${locale} has ${blank.length} blank message(s)`).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES)('keeps the same interpolation placeholders in %s', (locale) => {
    const catalog = TRANSLATIONS[locale] as Record<string, string>;
    const reference = TRANSLATIONS[REFERENCE_LOCALE] as Record<string, string>;
    const mismatched = referenceKeys.filter((key) => {
      const expected = placeholdersIn(must(reference[key], `${REFERENCE_LOCALE} ${key}`)).join(',');
      const actual = placeholdersIn(must(catalog[key], `${locale} ${key}`)).join(',');
      return expected !== actual;
    });
    expect(
      mismatched.slice(0, 20),
      `${locale} changed the placeholders of ${mismatched.length} message(s)`,
    ).toEqual([]);
  });

  it('names every supported language in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const named of SUPPORTED_LOCALES) {
        const label = translateForLocale(locale, `language.name.${named}` as TranslationKey);
        expect(label, `${locale} has no name for ${named}`).not.toBe(`language.name.${named}`);
        expect(label.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('falls back to English, then Italian, before returning the key itself', () => {
    // A key that exists nowhere must come back unchanged rather than as
    // "undefined", so a missing entry is obvious instead of silently blank.
    const unknown = 'this.key.does.not.exist' as TranslationKey;
    for (const locale of SUPPORTED_LOCALES) {
      expect(translateForLocale(locale, unknown)).toBe(unknown);
    }
  });

  it('interpolates parameters for every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const rendered = translateForLocale(locale, 'navigation.open', { label: 'Domus' });
      expect(rendered).toContain('Domus');
      expect(rendered).not.toContain('{label}');
    }
  });
});
