// Text helpers the Settings pages share: Home Assistant states and attributes
// may be anything, so they are read as trimmed strings, and the shapes of the
// translation and number formatting functions the models take as arguments.

import type { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { DashboardAppearanceMode } from '../../theme/dashboardTheme';

export type Translate = ReturnType<typeof useI18n>['t'];
export type FormatNumber = ReturnType<typeof useI18n>['formatNumber'];

export function normalizeText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeLower(value: unknown) {
  return normalizeText(value).toLowerCase();
}

export const APPEARANCE_LABEL_KEYS: Record<DashboardAppearanceMode, TranslationKey> = {
  auto: 'profile.appearance.system',
  light: 'profile.appearance.light',
  dark: 'profile.appearance.dark',
};
