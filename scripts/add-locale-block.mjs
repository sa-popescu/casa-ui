// Splices a new locale block into an src/i18n module that uses the
// `export const catalog = { it: {...}, en: {...}, fr: {...} } as const;` shape.
//
// Usage: node scripts/add-locale-block.mjs <module.ts> <translations.json> [locale]
//
// The JSON file must be a flat object of translation key -> translated string.
// The block is inserted right before the module's terminating `} as const;`.
import fs from 'node:fs';
import path from 'node:path';

const [modulePath, jsonPath, localeArg] = process.argv.slice(2);
const locale = localeArg ?? 'ro';

if (!modulePath || !jsonPath) {
  console.error('Usage: node scripts/add-locale-block.mjs <module.ts> <translations.json> [locale]');
  process.exit(1);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

let payload;
try {
  payload = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
} catch (error) {
  fail(`Could not read ${jsonPath}: ${error.message}`);
}

if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
  fail('The translations file must contain a flat JSON object.');
}

let source;
try {
  source = fs.readFileSync(modulePath, 'utf8');
} catch (error) {
  fail(`Could not read ${modulePath}: ${error.message}`);
}

if (new RegExp(`^\\s{2}${locale}:\\s*\\{`, 'm').test(source)) {
  fail(`${path.basename(modulePath)} already declares a "${locale}" block. Remove it before re-running.`);
}

const anchor = source.lastIndexOf('\n} as const;');
if (anchor === -1) {
  fail(`Could not find the terminating "} as const;" in ${path.basename(modulePath)}.`);
}

// Single-quoted TypeScript string literals: escape backslashes and single quotes only.
const quote = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const entries = Object.entries(payload)
  .map(([key, value]) => `    ${quote(key)}: ${quote(value)},`)
  .join('\n');

const block = `\n  ${locale}: {\n${entries}\n  },`;
const updated = source.slice(0, anchor) + block + source.slice(anchor);

fs.writeFileSync(modulePath, updated, 'utf8');
console.log(
  `Added ${Object.keys(payload).length} "${locale}" entries to ${path.relative(process.cwd(), modulePath)}.`,
);
