// Verifies that every locale block inside src/i18n modules exposes the same keys.
// Usage: node scripts/check-locale-parity.mjs [file...]
// With no arguments it checks every module in src/i18n.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = path.join(projectRoot, 'src', 'i18n');
const EXPECTED_LOCALES = ['it', 'en', 'fr', 'ro'];

function listModules() {
  return fs
    .readdirSync(i18nDir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'I18nProvider.ts')
    .map((name) => path.join(i18nDir, name));
}

async function loadModule(filePath) {
  const outFile = path.join(
    projectRoot,
    'node_modules',
    '.cache',
    'locale-parity',
    `${path.basename(filePath, '.ts')}.mjs`,
  );
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  try {
    await build({
      entryPoints: [filePath],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: outFile,
      logLevel: 'silent',
      external: ['react', 'react-dom', 'react/jsx-runtime'],
    });
  } catch (error) {
    throw new Error(`Could not bundle ${path.relative(projectRoot, filePath)}: ${error.message}`);
  }
  return import(`${new URL(`file://${outFile.replace(/\\/g, '/')}`)}?t=${Date.now()}`);
}

function collectCatalogs(moduleNamespace) {
  // A catalog holder is any exported object whose direct children are locale keys.
  const holders = [];
  for (const [exportName, value] of Object.entries(moduleNamespace)) {
    if (!value || typeof value !== 'object') continue;
    const keys = Object.keys(value);
    if (!keys.includes('it') || !keys.includes('en')) continue;
    if (typeof value.it !== 'object' || typeof value.en !== 'object') continue;
    holders.push([exportName, value]);
  }
  return holders;
}

const targets = process.argv.slice(2).length
  ? process.argv.slice(2).map((entry) => path.resolve(projectRoot, entry))
  : listModules();

const problems = [];
let checkedCatalogs = 0;

for (const filePath of targets) {
  let moduleNamespace;
  try {
    moduleNamespace = await loadModule(filePath);
  } catch (error) {
    problems.push(error.message);
    continue;
  }

  const relative = path.relative(projectRoot, filePath);
  for (const [exportName, catalog] of collectCatalogs(moduleNamespace)) {
    checkedCatalogs += 1;
    const reference = Object.keys(catalog.it);
    for (const locale of EXPECTED_LOCALES) {
      const block = catalog[locale];
      if (!block) {
        problems.push(`${relative} · ${exportName}: locale "${locale}" is missing entirely`);
        continue;
      }
      const present = new Set(Object.keys(block));
      const missing = reference.filter((key) => !present.has(key));
      const extra = [...present].filter((key) => !reference.includes(key));
      const empty = reference.filter((key) => present.has(key) && String(block[key]).trim() === '');
      if (missing.length) {
        problems.push(`${relative} · ${exportName}.${locale}: ${missing.length} missing keys → ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ', …' : ''}`);
      }
      if (extra.length) {
        problems.push(`${relative} · ${exportName}.${locale}: ${extra.length} unexpected keys → ${extra.slice(0, 12).join(', ')}${extra.length > 12 ? ', …' : ''}`);
      }
      if (empty.length) {
        problems.push(`${relative} · ${exportName}.${locale}: ${empty.length} empty values → ${empty.slice(0, 12).join(', ')}`);
      }
    }
  }
}

if (problems.length) {
  console.error(`Locale parity failed with ${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`Locale parity OK across ${checkedCatalogs} catalog(s) in ${targets.length} module(s).`);
}
