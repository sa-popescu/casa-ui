// A counted label in the current language, such as "5 camere" on a hub row.

import { useMemo } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';

export type PluralLabel = (base: string, count: number) => string;

// "1 cameră", "5 camere", "20 de camere": Romanian needs the three forms
// Intl.PluralRules names one, few and other.
export function usePluralLabel(): PluralLabel {
  const { t, locale } = useI18n();
  const rules = useMemo(() => new Intl.PluralRules(locale), [locale]);
  return (base: string, count: number) => {
    const form = rules.select(count);
    const suffix = form === 'one' || form === 'few' ? form : 'other';
    return t(`${base}.${suffix}` as TranslationKey, { count });
  };
}
