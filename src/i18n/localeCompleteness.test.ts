import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES, languageDisplayName, translateForLocale, type AppLocale } from './I18nProvider';
import type { TranslationKey } from './translations';
import { LOCALE_FILES } from '../test/localeFiles';
import { must } from '../test/must';

const REFERENCE_LOCALE: AppLocale = 'en';
// The languages Casa UI ships fully translated. A language file outside this
// list may lack keys (they show in English) but must still be well formed.
const COMPLETE_LOCALES: readonly AppLocale[] = ['en', 'fr', 'it', 'ro'];
const reference = must(LOCALE_FILES[REFERENCE_LOCALE], 'the reference language file');
const referenceKeys = Object.keys(reference) as TranslationKey[];
const fileOf = (locale: AppLocale) => must(LOCALE_FILES[locale], `the ${locale} language file`);

// A plural expression, '{count, plural, one {…} other {…}}', uses its parameter
// just like '{count}' does, so both count as that placeholder. Each name is
// listed once: a locale may repeat a value in its branches or not at all.
function placeholdersIn(message: string) {
  const names = new Set<string>();
  for (const match of message.matchAll(/\{([a-zA-Z0-9_]+)(?:\}|,\s*plural,)/g)) names.add(must(match[1], 'a placeholder name'));
  return [...names].sort();
}

describe('the language files', () => {
  it('are the languages the app offers, the complete ones among them', () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual(Object.keys(LOCALE_FILES).sort());
    COMPLETE_LOCALES.forEach((locale) => expect(SUPPORTED_LOCALES).toContain(locale));
  });

  it('have a reference worth checking against', () => {
    expect(referenceKeys.length).toBeGreaterThan(2000);
  });

  it('keep their keys sorted, so a change shows as a small difference', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const keys = Object.keys(fileOf(locale));
      expect(keys, `${locale}.json is not sorted`).toEqual([...keys].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)));
    }
  });

  it.each(COMPLETE_LOCALES)('define every key in %s', (locale) => {
    const catalog = fileOf(locale);
    const missing = referenceKeys.filter((key) => typeof catalog[key] !== 'string');
    expect(missing, `${locale} is missing ${missing.length} key(s)`).toEqual([]);
  });

  it.each([...SUPPORTED_LOCALES])('define no key outside the reference in %s', (locale) => {
    const known = new Set<string>(referenceKeys);
    const extra = Object.keys(fileOf(locale)).filter((key) => !known.has(key));
    expect(extra, `${locale} defines ${extra.length} unexpected key(s)`).toEqual([]);
  });

  it.each([...SUPPORTED_LOCALES])('have no blank message in %s', (locale) => {
    const blank = Object.entries(fileOf(locale)).filter(([, message]) => message.trim().length === 0).map(([key]) => key);
    expect(blank, `${locale} has ${blank.length} blank message(s)`).toEqual([]);
  });

  it.each([...SUPPORTED_LOCALES])('keep the same interpolation placeholders in %s', (locale) => {
    const mismatched = Object.entries(fileOf(locale)).filter(([key, message]) => {
      const expected = reference[key];
      return expected !== undefined && placeholdersIn(expected).join(',') !== placeholdersIn(message).join(',');
    });
    expect(
      mismatched.slice(0, 20).map(([key]) => key),
      `${locale} changed the placeholders of ${mismatched.length} message(s)`,
    ).toEqual([]);
  });
});

describe('the catalogs the app receives', () => {
  it('name every language in every language', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const named of SUPPORTED_LOCALES) {
        const label = languageDisplayName(named, (key) => translateForLocale(locale, key));
        expect(label, `${locale} has no name for ${named}`).not.toBe(`language.name.${named}`);
        expect(label.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('names a language the catalogue has no word for as the language names itself', () => {
    expect(languageDisplayName('de', (key) => key)).toBe('Deutsch');
    expect(languageDisplayName('ro', (key) => (key === 'language.name.ro' ? 'Romanian' : key))).toBe('Romanian');
  });

  it('return the key itself for a text that exists nowhere', () => {
    // A key that exists nowhere must come back unchanged rather than as
    // "undefined", so a missing entry is obvious instead of silently blank.
    const unknown = 'this.key.does.not.exist' as TranslationKey;
    for (const locale of SUPPORTED_LOCALES) {
      expect(translateForLocale(locale, unknown)).toBe(unknown);
    }
  });

  it('interpolate parameters for every language', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const rendered = translateForLocale(locale, 'navigation.open', { label: 'Casa' });
      expect(rendered).toContain('Casa');
      expect(rendered).not.toContain('{label}');
    }
  });
});
