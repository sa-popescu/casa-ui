// Modules served by scripts/localeCatalogsPlugin.ts from the language files
// in src/i18n/locales: the list of languages, one module per language, and
// the few messages the entry chunk keeps.

declare module 'virtual:casa-locale/index' {
  export const LOCALE_CODES: readonly string[];
  export const LOCALE_LOADERS: Readonly<Record<string, () => Promise<{ default: import('../i18n/translations').LocaleCatalog }>>>;
}

declare module 'virtual:casa-locale/boot' {
  const messages: import('../i18n/catalogStore').FallbackMessages;
  export default messages;
}

declare module 'virtual:casa-locale/*' {
  const catalog: import('../i18n/translations').LocaleCatalog;
  export default catalog;
}
