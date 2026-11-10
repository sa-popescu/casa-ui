import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePath, type Plugin } from 'vite';

/**
 * Serves the interface languages, written one JSON file per language under
 * src/i18n/locales (en.json is the reference: its keys are the keys):
 *
 *   virtual:casa-locale/index     the language codes found in that folder and
 *                                 a loader for each;
 *   virtual:casa-locale/<code>    one language, imported on demand, so each
 *                                 becomes its own chunk. A key the file lacks
 *                                 takes the English text, so a language that
 *                                 is only partly translated still works;
 *   virtual:casa-locale/boot      the error screen strings of every language,
 *                                 small enough to stay in the entry chunk.
 *
 * A new language is a new file: nothing else names the languages. The same
 * plugin runs under Vitest, so tests read the very files the app ships.
 */

const LOCALE_MODULE_PREFIX = 'virtual:casa-locale/';
const RESOLVED_LOCALE_MODULE_PREFIX = '\0casa-ui/locale-';
const BOOT_MESSAGE_KEY_PREFIX = 'error.';
export const REFERENCE_LOCALE = 'en';
export const LOCALES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/i18n/locales');
// A language code as BCP 47 writes the primary subtag: "en", "ro", "fil".
const LOCALE_FILE = /^([a-z]{2,3})\.json$/;

type Catalog = Record<string, string>;

export function listLocaleCodes(directory = LOCALES_DIR): string[] {
  return readdirSync(directory)
    .map((name) => LOCALE_FILE.exec(name)?.[1])
    .filter((code): code is string => code !== undefined)
    .sort();
}

function readCatalog(code: string, directory: string): Catalog {
  const file = path.join(directory, `${code}.json`);
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${file} is not a JSON object of key and text.`);
  Object.entries(parsed).forEach(([key, value]) => {
    if (typeof value !== 'string') throw new Error(`${file}: "${key}" is not text.`);
  });
  return parsed as Catalog;
}

/** One language as the app receives it: the reference's keys, in this language where it has them. */
export function readMergedCatalog(code: string, directory = LOCALES_DIR): Catalog {
  const reference = readCatalog(REFERENCE_LOCALE, directory);
  if (code === REFERENCE_LOCALE) return reference;
  const own = readCatalog(code, directory);
  return Object.fromEntries(Object.entries(reference).map(([key, english]) => [key, own[key] ?? english]));
}

function bootMessages(codes: readonly string[]) {
  return Object.fromEntries(
    codes.map((code) => [code, Object.fromEntries(Object.entries(readMergedCatalog(code)).filter(([key]) => key.startsWith(BOOT_MESSAGE_KEY_PREFIX)))]),
  );
}

function indexModule(codes: readonly string[]) {
  const loaders = codes.map((code) => `  ${JSON.stringify(code)}: () => import(${JSON.stringify(LOCALE_MODULE_PREFIX + code)}),`).join('\n');
  return `export const LOCALE_CODES = ${JSON.stringify(codes)};\nexport const LOCALE_LOADERS = {\n${loaders}\n};\n`;
}

export function localeCatalogsPlugin(): Plugin {
  return {
    name: 'locale-catalogs',
    resolveId(id) {
      return id.startsWith(LOCALE_MODULE_PREFIX) ? RESOLVED_LOCALE_MODULE_PREFIX + id.slice(LOCALE_MODULE_PREFIX.length) : null;
    },
    load(id) {
      if (!id.startsWith(RESOLVED_LOCALE_MODULE_PREFIX)) return null;
      const name = id.slice(RESOLVED_LOCALE_MODULE_PREFIX.length);
      // An edited language file invalidates these modules in the dev server
      // (a new or removed file needs the dev server started again).
      const codes = listLocaleCodes();
      codes.forEach((code) => this.addWatchFile(normalizePath(path.join(LOCALES_DIR, `${code}.json`))));
      try {
        if (name === 'index') return { code: indexModule(codes), map: { mappings: '' } };
        if (name !== 'boot' && !codes.includes(name)) this.error(`There is no "${name}" language file in src/i18n/locales.`);
        const payload = name === 'boot' ? bootMessages(codes) : readMergedCatalog(name);
        // A JSON string parses faster than an object literal of this size. The
        // empty map spares the dev server an inline source map of the catalog.
        return { code: `export default JSON.parse(${JSON.stringify(JSON.stringify(payload))});\n`, map: { mappings: '' } };
      } catch (error) {
        this.error(`Could not read the language files: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };
}
