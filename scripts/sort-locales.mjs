// Rewrites every language file in src/i18n/locales with its keys sorted and
// the usual layout (two spaces, one key per line), so a change shows as a
// small difference. Run it after adding keys by hand:
//   node scripts/sort-locales.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const localesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n', 'locales');
const byCodeUnit = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

for (const name of fs.readdirSync(localesDir).filter((entry) => /^[a-z]{2,3}\.json$/.test(entry))) {
  const file = path.join(localesDir, name);
  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`${name}: not valid JSON, left as it is (${error.message})`);
    process.exitCode = 1;
    continue;
  }
  const sorted = Object.fromEntries(Object.keys(catalog).sort(byCodeUnit).map((key) => [key, catalog[key]]));
  const text = `${JSON.stringify(sorted, null, 2)}\n`;
  if (text !== fs.readFileSync(file, 'utf8')) {
    fs.writeFileSync(file, text);
    console.log(`${name}: sorted`);
  }
}
