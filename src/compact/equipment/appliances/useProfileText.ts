import { useCallback } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { ProfileText } from '../profiles/profileTypes';

/**
 * A profile's words in the language on screen: a catalogue key through the
 * catalogue; the household's own words in that language, else in English,
 * else in whichever language they were written, else the fallback (the name
 * Home Assistant gives).
 */
export function useProfileText() {
  const { t, locale } = useI18n();
  return useCallback(
    (text: ProfileText, fallback = '') => {
      if ('key' in text) return t(text.key);
      return text.text[locale] ?? text.text.en ?? Object.values(text.text).find((value) => Boolean(value)) ?? fallback;
    },
    [locale, t],
  );
}
