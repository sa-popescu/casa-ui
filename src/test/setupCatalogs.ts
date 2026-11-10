// Unit tests render text synchronously, so every language is registered before
// each test file instead of being downloaded on demand as main.tsx does.
import { LOCALE_CODES, LOCALE_LOADERS } from 'virtual:casa-locale/index';
import { registerCatalog } from '../i18n/catalogStore';

for (const locale of LOCALE_CODES) {
  registerCatalog(locale, (await LOCALE_LOADERS[locale]!()).default);
}
