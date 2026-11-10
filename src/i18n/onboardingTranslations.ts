import { translateForLocale, type AppLocale } from './I18nProvider';
import type { KeysUnder, TranslationKey } from './translations';

/**
 * The setup wizard's texts: the keys under "setupWizard." in the language
 * files, asked for by their short name ('welcome.title').
 */
const PREFIX = 'setupWizard.';

export type OnboardingTranslationKey = KeysUnder<typeof PREFIX>;

export function translateOnboarding(
  locale: AppLocale,
  key: OnboardingTranslationKey,
  parameters?: Record<string, string | number>,
) {
  return translateForLocale(locale, `${PREFIX}${key}` as TranslationKey, parameters);
}
