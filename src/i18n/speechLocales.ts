import type { AppLocale } from './I18nProvider';

/**
 * BCP 47 tags handed to the Web Speech API. The browser needs a region, so each
 * application locale maps to the variant its speakers are most likely to use.
 */
export const SPEECH_RECOGNITION_LANGUAGES: Record<AppLocale, string> = {
  it: 'it-IT',
  en: 'en-US',
  fr: 'fr-FR',
  ro: 'ro-RO',
};
