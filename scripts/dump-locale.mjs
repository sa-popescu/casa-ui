// Dumps one locale block of an src/i18n module to JSON, so translators can work
// from a flat key -> string map instead of editing dense TypeScript literals.
//
// Usage: node scripts/dump-locale.mjs <module.ts> <locale> [outfile.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [moduleArg, locale = 'en', outFileArg] = process.argv.slice(2);

if (!moduleArg) {
  console.error('Usage: node scripts/dump-locale.mjs <module.ts> <locale> [outfile.json]');
  process.exit(1);
}

const modulePath = path.resolve(projectRoot, moduleArg);
const bundlePath = path.join(
  projectRoot,
  'node_modules',
  '.cache',
  'locale-dump',
  `${path.basename(modulePath, '.ts')}.mjs`,
);

fs.mkdirSync(path.dirname(bundlePath), { recursive: true });

try {
  await build({
    entryPoints: [modulePath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: bundlePath,
    logLevel: 'silent',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
  });
} catch (error) {
  console.error(`Could not bundle ${moduleArg}: ${error.message}`);
  process.exit(1);
}

const namespace = await import(`${new URL(`file://${bundlePath.replace(/\\/g, '/')}`)}?t=${Date.now()}`);

const collected = {};
for (const [exportName, value] of Object.entries(namespace)) {
  if (!value || typeof value !== 'object') continue;
  const block = value[locale];
  if (!block || typeof block !== 'object') continue;
  collected[exportName] = block;
}

const exportNames = Object.keys(collected);
if (exportNames.length === 0) {
  console.error(`No exported catalog in ${moduleArg} carries a "${locale}" block.`);
  process.exit(1);
}

const output = exportNames.length === 1 ? collected[exportNames[0]] : collected;
const json = `${JSON.stringify(output, null, 2)}\n`;

if (outFileArg) {
  const outFile = path.resolve(projectRoot, outFileArg);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, json, 'utf8');
  const count = exportNames.length === 1 ? Object.keys(output).length : exportNames.length;
  console.log(`Wrote ${count} entries from ${exportNames.join(', ')} to ${path.relative(projectRoot, outFile)}.`);
} else {
  process.stdout.write(json);
}
