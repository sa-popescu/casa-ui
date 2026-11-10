// Checks the language files in src/i18n/locales against the reference, en.json:
// no key outside the reference, no empty text, keys sorted, and, for the
// languages Casa UI ships complete, no key missing. A language outside that
// list may lack keys (the app shows those in English); they are counted.
// Usage: node scripts/check-locale-parity.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = path.join(projectRoot, 'src', 'i18n', 'locales');
const REFERENCE = 'en';
// Keep in step with COMPLETE_LOCALES in src/i18n/localeCompleteness.test.ts.
const COMPLETE_LOCALES = ['en', 'fr', 'it', 'ro'];

const codes = fs
  .readdirSync(localesDir)
  .map((name) => /^([a-z]{2,3})\.json$/.exec(name)?.[1])
  .filter(Boolean)
  .sort();

const problems = [];
const notes = [];
const catalogs = new Map();
for (const code of codes) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(localesDir, `${code}.json`), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object of key and text');
    catalogs.set(code, parsed);
  } catch (error) {
    problems.push(`${code}.json: ${error.message}`);
  }
}

const reference = catalogs.get(REFERENCE);
if (!reference) problems.push(`${REFERENCE}.json, the reference, is missing or unreadable`);
for (const code of COMPLETE_LOCALES) {
  if (!codes.includes(code)) problems.push(`${code}.json is missing: Casa UI ships this language complete`);
}

const list = (keys) => `${keys.slice(0, 12).join(', ')}${keys.length > 12 ? ', …' : ''}`;
const byCodeUnit = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

if (reference) {
  const referenceKeys = Object.keys(reference);
  for (const [code, catalog] of catalogs) {
    const keys = Object.keys(catalog);
    const present = new Set(keys);
    const missing = referenceKeys.filter((key) => !present.has(key));
    const extra = keys.filter((key) => !Object.hasOwn(reference, key));
    const notText = keys.filter((key) => typeof catalog[key] !== 'string');
    const empty = keys.filter((key) => typeof catalog[key] === 'string' && catalog[key].trim() === '');
    const sorted = [...keys].sort(byCodeUnit);
    if (missing.length) {
      const line = `${code}.json: ${missing.length} missing keys → ${list(missing)}`;
      if (COMPLETE_LOCALES.includes(code)) problems.push(line);
      else notes.push(`${line} (shown in English)`);
    }
    if (extra.length) problems.push(`${code}.json: ${extra.length} keys the reference does not have → ${list(extra)}`);
    if (notText.length) problems.push(`${code}.json: ${notText.length} values that are not text → ${list(notText)}`);
    if (empty.length) problems.push(`${code}.json: ${empty.length} empty texts → ${list(empty)}`);
    if (keys.some((key, index) => key !== sorted[index])) problems.push(`${code}.json: keys are not sorted (run node scripts/sort-locales.mjs)`);
  }
}

notes.forEach((note) => console.log(note));
if (problems.length) {
  console.error(`Locale parity failed with ${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`Locale parity OK: ${codes.length} language file(s), ${reference ? Object.keys(reference).length : 0} keys each in ${COMPLETE_LOCALES.join(', ')}.`);
}
