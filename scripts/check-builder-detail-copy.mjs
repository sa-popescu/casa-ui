// Reports Italian builder strings that reach translateBuilderDetail without a
// matching entry in src/i18n/builderDetailCopy.ts, which would render as
// Italian in every other language.
//
// Usage: node scripts/check-builder-detail-copy.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const copySource = fs.readFileSync(path.join(projectRoot, 'src/i18n/builderDetailCopy.ts'), 'utf8');

const LOCALES = ['en', 'fr', 'ro'];

function keysForLocale(locale) {
  const start = copySource.indexOf(`  ${locale}: {`);
  if (start === -1) throw new Error(`locale block "${locale}" not found`);
  // The block ends at the next top-level locale key or the closing brace.
  const rest = copySource.slice(start + 1);
  const nextBlock = rest.search(/\n {2}[a-z]{2}: \{/);
  const end = nextBlock === -1 ? rest.indexOf('\n} as const;') : nextBlock;
  const block = rest.slice(0, end);

  const keys = new Set();
  // Quoted source strings: "Some Italian text": "…"
  for (const match of block.matchAll(/"((?:[^"\\]|\\.)*)":/g)) keys.add(match[1]);
  // Bare identifiers used as keys: Giornaliero: "Daily"
  for (const match of block.matchAll(/^ {4}([A-Za-zÀ-ÿ][\wÀ-ÿ]*):/gm)) {
    keys.add(match[1]);
  }
  return keys;
}

const byLocale = Object.fromEntries(LOCALES.map((locale) => [locale, keysForLocale(locale)]));

/** Turns a source-code literal back into the string the program actually holds. */
function unescapeLiteral(value) {
  return value.replace(/\\(.)/g, '$1');
}

// Collect every literal handed to the bt() / translateBuilderDetail() helpers.
const consumers = ['src/components/dashboard/RightSidebarManager.tsx'];
const requested = new Map();

for (const relative of consumers) {
  const source = fs.readFileSync(path.join(projectRoot, relative), 'utf8');
  source.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(/\bbt\(\s*'((?:[^'\\]|\\.)*)'\s*\)/g)) {
      requested.set(unescapeLiteral(match[1]), `${relative}:${index + 1}`);
    }
    for (const match of line.matchAll(/\bbt\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) {
      requested.set(unescapeLiteral(match[1]), `${relative}:${index + 1}`);
    }
  });
}

console.log(
  `builderDetailCopy covers ${byLocale.en.size} source strings; ` +
    `${requested.size} direct bt(...) literals found.`,
);

let problems = 0;
for (const locale of LOCALES) {
  const missing = [...requested].filter(([value]) => !byLocale[locale].has(value));
  if (missing.length) {
    problems += missing.length;
    console.error(`\n${locale}: ${missing.length} untranslated builder string(s)`);
    for (const [value, where] of missing.slice(0, 20)) {
      console.error(`  ${where}: ${value}`);
    }
  }
}

// The three locale blocks must also agree with each other.
for (const locale of LOCALES.slice(1)) {
  const missing = [...byLocale.en].filter((key) => !byLocale[locale].has(key));
  if (missing.length) {
    problems += missing.length;
    console.error(`\n${locale} block is missing ${missing.length} key(s) that en defines:`);
    for (const key of missing.slice(0, 20)) console.error(`  ${key}`);
  }
}

if (problems === 0) console.log('Every builder detail string is translated in en, fr and ro.');
process.exitCode = problems > 0 ? 1 : 0;
