// Modules served by localeCatalogsPlugin in vite.config.ts from the catalogs in
// src/i18n: one per language, plus the few messages the entry chunk keeps.

declare module 'virtual:casa-locale/boot' {
  const messages: import('../i18n/catalogStore').FallbackMessages;
  export default messages;
}

declare module 'virtual:casa-locale/*' {
  const catalog: import('../i18n/translations').LocaleCatalog;
  export default catalog;
}
