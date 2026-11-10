import { useCallback } from 'react';
import { translateForLocale, useI18n } from './I18nProvider';
import type { KeysUnder, TranslationKey } from './translations';

/**
 * The Rooms page's texts: the keys under "roomsPage." in the language files,
 * asked for by their short name ('noRooms').
 */
const PREFIX = 'roomsPage.';

export type RoomsTranslationKey = KeysUnder<typeof PREFIX>;

export function useRoomsTranslations() {
  const { locale } = useI18n();
  return useCallback(
    (key: RoomsTranslationKey, parameters?: Record<string, string | number>) =>
      translateForLocale(locale, `${PREFIX}${key}` as TranslationKey, parameters),
    [locale],
  );
}

export type RoomsTranslator = ReturnType<typeof useRoomsTranslations>;
