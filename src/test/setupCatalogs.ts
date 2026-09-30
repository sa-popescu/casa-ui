// Unit tests render text synchronously, so every language is registered before
// each test file instead of being downloaded on demand as main.tsx does.
import { registerCatalog } from '../i18n/catalogStore';
import { SUPPORTED_LOCALES } from '../i18n/I18nProvider';
import { TRANSLATIONS } from '../i18n/translations';

for (const locale of SUPPORTED_LOCALES) {
  registerCatalog(locale, TRANSLATIONS[locale]);
}
