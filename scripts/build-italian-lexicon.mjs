// Derives an Italian lexicon from the project's own `it` catalog blocks and
// writes it to scripts/italian-lexicon.json.
//
// Why this exists: scripts/find-untranslated-strings.mjs used a word list typed
// out by hand, and a hand-typed list is only as good as what its author
// happened to think of. It reported zero while 'Preferiti' rendered as a
// section title and 'Indietro' sat on every nested page header, because nobody
// had written those two words into the list.
//
// The project already contains thousands of Italian sentences: the `it` block
// of every catalog. Tokenising those gives a lexicon that grows with the
// project and needs no maintenance. Words that also occur in the en, fr or ro
// blocks are dropped, so shared vocabulary ("Bypass", "Podcast", "Total") never
// makes it in.
//
// Usage: node scripts/build-italian-lexicon.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = path.join(projectRoot, 'src', 'i18n');
const outFile = path.join(projectRoot, 'scripts', 'italian-lexicon.json');

async function loadModule(filePath) {
  const compiled = path.join(
    projectRoot, 'node_modules', '.cache', 'italian-lexicon',
    `${path.basename(filePath, '.ts')}.mjs`,
  );
  fs.mkdirSync(path.dirname(compiled), { recursive: true });
  await build({
    entryPoints: [filePath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: compiled,
    logLevel: 'silent',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
  });
  return import(`${new URL(`file://${compiled.replace(/\\/g, '/')}`)}?t=${Date.now()}`);
}

/** Splits a message into lowercase words, dropping placeholders and markup. */
function tokenise(message) {
  return message
    .replace(/\{[^}]*\}/g, ' ')
    .toLowerCase()
    .split(/[^a-zà-ÿ']+/u)
    .filter((word) => word.length >= 3);
}

const byLocale = { it: new Set(), en: new Set(), fr: new Set(), ro: new Set() };

for (const name of fs.readdirSync(i18nDir)) {
  if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue;
  let namespace;
  try {
    namespace = await loadModule(path.join(i18nDir, name));
  } catch {
    continue;
  }
  for (const value of Object.values(namespace)) {
    if (!value || typeof value !== 'object') continue;
    for (const locale of Object.keys(byLocale)) {
      const block = value[locale];
      if (!block || typeof block !== 'object') continue;
      for (const message of Object.values(block)) {
        if (typeof message !== 'string') continue;
        for (const word of tokenise(message)) byLocale[locale].add(word);
      }
    }
  }
}

// A word is Italian evidence only if no other shipped locale uses it too.
const lexicon = [...byLocale.it]
  .filter((word) => !byLocale.en.has(word) && !byLocale.fr.has(word) && !byLocale.ro.has(word))
  .sort();

fs.writeFileSync(outFile, `${JSON.stringify(lexicon, null, 0)}\n`, 'utf8');
console.log(
  `it ${byLocale.it.size} words, en ${byLocale.en.size}, fr ${byLocale.fr.size}, ro ${byLocale.ro.size}`,
);
console.log(`${lexicon.length} words are Italian-only; wrote ${path.relative(projectRoot, outFile)}`);
