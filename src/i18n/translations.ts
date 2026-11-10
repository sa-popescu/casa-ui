import type english from './locales/en.json';

/**
 * The interface texts live in src/i18n/locales, one JSON file per language,
 * each a flat list of key and text. English is the reference: its keys are
 * the keys, checked at compile time wherever a text is asked for. A new
 * language is a new file there (copy en.json, translate, done); what a file
 * lacks is shown in English. See docs/translations.md.
 */
export type TranslationKey = keyof typeof english;

/**
 * One language as the app receives it at run time. The app never imports a
 * language file directly: scripts/localeCatalogsPlugin.ts serves each as its
 * own chunk, so a session downloads only the language it shows.
 */
export type LocaleCatalog = Readonly<Record<TranslationKey, string>>;

/** The part of the keys under a prefix, without it: `KeysUnder<'roomsPage.'>`. */
export type KeysUnder<Prefix extends string> = TranslationKey extends infer Key ? (Key extends `${Prefix}${infer Rest}` ? Rest : never) : never;
