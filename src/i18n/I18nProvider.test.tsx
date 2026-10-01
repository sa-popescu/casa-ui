import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  formatMessage,
  I18nProvider,
  LANGUAGE_STORAGE_KEY,
  normalizeAppLocale,
  selectPluralForm,
  translateForLocale,
  useI18n,
} from './I18nProvider';

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider>{children}</I18nProvider>
);

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  document.documentElement.lang = 'it';
  delete document.documentElement.dataset.casauiLocale;
});

describe('I18nProvider', () => {
  it('normalizes supported Home Assistant and browser locale formats', () => {
    expect(normalizeAppLocale('it-IT')).toBe('it');
    expect(normalizeAppLocale('en_GB')).toBe('en');
    expect(normalizeAppLocale({ language: 'fr-FR' })).toBe('fr');
    expect(normalizeAppLocale('de-DE')).toBeNull();
  });

  it('uses the Home Assistant locale until the user makes a device-local choice', () => {
    const { result } = renderHook(() => useI18n(), { wrapper });

    act(() => result.current.setHomeAssistantLocale({ language: 'fr-FR' }));
    expect(result.current.locale).toBe('fr');
    expect(result.current.t('profile.title')).toBe('Profil');

    act(() => result.current.setLocale('en'));
    expect(result.current.locale).toBe('en');
    expect(result.current.t('profile.title')).toBe('Profile');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    act(() => result.current.setHomeAssistantLocale('it-IT'));
    expect(result.current.locale).toBe('en');
  });
});

describe('selectPluralForm', () => {
  it('puts Romanian counts that need "de" in the other form', () => {
    // "de" goes before the noun from 20 up, unless the last two digits are 01-19.
    const cases: Array<[number, string]> = [
      [0, 'few'], [1, 'one'], [2, 'few'], [19, 'few'], [20, 'other'], [21, 'other'],
      [99, 'other'], [100, 'other'], [101, 'few'], [119, 'few'], [120, 'other'], [1000, 'other'],
      [1.5, 'few'],
    ];
    for (const [count, form] of cases) {
      expect(selectPluralForm('ro', count), `ro ${count}`).toBe(form);
    }
  });

  it('folds the forms other languages use into one and other', () => {
    expect(selectPluralForm('en', 1)).toBe('one');
    expect(selectPluralForm('en', 20)).toBe('other');
    expect(selectPluralForm('it', 1_000_000)).toBe('other');
    expect(selectPluralForm('fr', 0)).toBe('one');
    expect(selectPluralForm('fr', 2)).toBe('other');
    expect(selectPluralForm('ro', Number.NaN)).toBe('other');
  });
});

describe('formatMessage plural expressions', () => {
  const stations = '{count, plural, one {# post} few {# posturi} other {# de posturi}}';

  it('picks the Romanian wording by number', () => {
    expect(formatMessage('ro', stations, { count: 1 })).toBe('1 post');
    expect(formatMessage('ro', stations, { count: 2 })).toBe('2 posturi');
    expect(formatMessage('ro', stations, { count: 19 })).toBe('19 posturi');
    expect(formatMessage('ro', stations, { count: 20 })).toBe('20 de posturi');
    expect(formatMessage('ro', stations, { count: 101 })).toBe('101 posturi');
    expect(formatMessage('ro', stations, { count: 120 })).toBe('120 de posturi');
  });

  it('keeps surrounding text and placeholders inside branches', () => {
    const message = 'În {room}: {count, plural, one {un card} other {# carduri în {room}}}.';
    expect(formatMessage('ro', message, { room: 'Birou', count: 1 })).toBe('În Birou: un card.');
    expect(formatMessage('ro', message, { room: 'Birou', count: 3 })).toBe('În Birou: 3 carduri în Birou.');
  });

  it('prefers an exact selector and falls back to other', () => {
    const message = '{count, plural, =0 {nimic} one {un rezultat} other {# rezultate}}';
    expect(formatMessage('ro', message, { count: 0 })).toBe('nimic');
    // No few branch: 5 falls back to other.
    expect(formatMessage('ro', message, { count: 5 })).toBe('5 rezultate');
  });

  it('resolves several expressions in one message', () => {
    const message = '{rooms, plural, one {# cameră} few {# camere} other {# de camere}} și {cards, plural, one {# card} few {# carduri} other {# de carduri}}';
    expect(formatMessage('ro', message, { rooms: 1, cards: 25 })).toBe('1 cameră și 25 de carduri');
  });

  it('leaves the message as written when the parameter or the syntax is missing', () => {
    expect(formatMessage('ro', stations, { other: 3 })).toBe(stations);
    expect(formatMessage('ro', stations)).toBe(stations);
    const broken = '{count, plural, one {# post} few {# posturi}';
    expect(formatMessage('ro', broken, { count: 2 })).toBe(broken);
  });

  it('still fills ordinary placeholders', () => {
    expect(formatMessage('en', '{name} has {count} items', { name: 'Hall', count: 2 })).toBe('Hall has 2 items');
  });

  it('is used by catalog lookups', () => {
    expect(translateForLocale('ro', 'compact.radio.count', { count: 1 })).toBe('1 post');
    expect(translateForLocale('ro', 'compact.radio.count', { count: 7 })).toBe('7 posturi');
    expect(translateForLocale('ro', 'compact.radio.count', { count: 20 })).toBe('20 de posturi');
    expect(translateForLocale('en', 'compact.radio.count', { count: 20 })).toBe('20 stations');
  });
});
