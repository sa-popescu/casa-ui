// The setup wizard's translation function for the current language, read
// from the wizard's own catalog (src/i18n/onboardingTranslations.ts). The
// function changes only when the language does, so the effects that use it
// run again on a language change and not on every render.
import { useCallback } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { translateOnboarding, type OnboardingTranslationKey } from '../../i18n/onboardingTranslations';

export type OnboardingTranslator = (
  key: OnboardingTranslationKey,
  parameters?: Record<string, string | number>,
) => string;

export function useOnboardingTranslator(): OnboardingTranslator {
  const { locale } = useI18n();
  return useCallback(
    (key: OnboardingTranslationKey, parameters?: Record<string, string | number>) =>
      translateOnboarding(locale, key, parameters),
    [locale],
  );
}
