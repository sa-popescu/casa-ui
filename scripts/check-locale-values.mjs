// Reports catalog entries whose value looks like it was never translated: an
// Italian string sitting inside the en, fr or ro block.
//
// scripts/check-locale-parity.mjs proves every locale exposes the same KEYS.
// This checks the VALUES, which is the gap that lets Italian reach an English
// or Romanian screen even though every parity check passes.
//
// Usage: node scripts/check-locale-values.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = path.join(projectRoot, 'src', 'i18n');

// Romanian and Italian share a great deal of vocabulary, so a word list cannot
// separate them. For Romanian only a value identical to the Italian one counts
// as untranslated; for English and French the word list is meaningful.
const ITALIAN_ONLY = new RegExp(
  '\\b(?:della|delle|degli|dello|dei|nella|nelle|nello|questo|questa|questi|queste|' +
    'sono|essere|viene|vengono|puoi|devi|hai|dalla|sulla|anche|ancora|oppure|quando|' +
    'senza|dopo|sempre|tutto|tutti|tutte|nessun|nessuna|alcun|soltanto|adesso|' +
    'aggiungi|annulla|apri|chiudi|conferma|elimina|imposta|modifica|rimuovi|' +
    'ripristina|salva|scegli|seleziona|visualizza|sconosciut[oa]|impostazioni|' +
    'dispositiv[oi]|telecamera|serratura|sensor[ei]|allarme|luce|luci|accendi|' +
    'spegni|stanza|stanze|piano|piani|consumi|automazion[ei]|sicurezza|' +
    'disponibile|disponibili|riuscito|riuscita|salvataggio|caricamento|' +
    'aggiornamento|attualmente|necessari[oa]|richiesto|richiesta|inserisci|' +
    'seleziona|verifica|riprova|attendere|prossimamente)\\b',
  'iu',
);

const TARGET_LOCALES = ['en', 'fr', 'ro'];

async function loadModule(filePath) {
  const outFile = path.join(
    projectRoot, 'node_modules', '.cache', 'locale-values',
    `${path.basename(filePath, '.ts')}.mjs`,
  );
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await build({
    entryPoints: [filePath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: outFile,
    logLevel: 'silent',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
  });
  return import(`${new URL(`file://${outFile.replace(/\\/g, '/')}`)}?t=${Date.now()}`);
}

const modules = fs
  .readdirSync(i18nDir)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => path.join(i18nDir, name));

const findings = [];
let checked = 0;

for (const filePath of modules) {
  let namespace;
  try {
    namespace = await loadModule(filePath);
  } catch {
    continue;
  }
  const relative = path.relative(projectRoot, filePath);
  for (const [exportName, value] of Object.entries(namespace)) {
    if (!value || typeof value !== 'object') continue;
    for (const locale of TARGET_LOCALES) {
      const block = value[locale];
      if (!block || typeof block !== 'object') continue;
      const italian = value.it && typeof value.it === 'object' ? value.it : null;
      for (const [key, message] of Object.entries(block)) {
        if (typeof message !== 'string') continue;
        checked += 1;
        const sameAsItalian = italian ? italian[key] === message : false;
        // A value identical to the Italian is only suspicious when ANOTHER
        // locale managed to differ. When every locale agrees, the term is
        // invariant on purpose: a brand, a unit, a weekday initial, "Bypass".
        // Comparing against the other target locales is what separates
        // "nobody translated this" from "there is nothing to translate".
        if (sameAsItalian) {
          const anotherLocaleDiffers = TARGET_LOCALES.some(
            (other) => other !== locale && value[other] && value[other][key] !== message,
          );
          // Single words and short phrases are usually invariant on purpose:
          // "Bypass", "App Launcher", and Romanian words that genuinely match
          // the Italian. A sentence of three words or more that is byte for
          // byte the Italian is a real miss.
          const wordCount = message.trim().split(/\s+/).length;
          if (anotherLocaleDiffers && wordCount >= 3) {
            findings.push({ relative, exportName, locale, key, message, sameAsItalian });
          }
          continue;
        }
        // The word list only discriminates for languages far enough from Italian.
        if (locale === 'ro') continue;
        if (!ITALIAN_ONLY.test(message)) continue;
        findings.push({ relative, exportName, locale, key, message, sameAsItalian });
      }
    }
  }
}

console.log(`Checked ${checked} translated value(s) across ${modules.length} module(s).`);
if (findings.length === 0) {
  console.log('No untranslated Italian found in the en, fr or ro catalogs.');
  process.exitCode = 0;
} else {
  const identical = findings.filter((finding) => finding.sameAsItalian).length;
  console.error(
    `\n${findings.length} suspected untranslated value(s), ${identical} identical to the Italian:`,
  );
  for (const finding of findings) {
    const marker = finding.sameAsItalian ? ' [same as it]' : '';
    console.error(`  ${finding.locale} ${finding.key}${marker}\n    ${finding.message}`);
    console.error(`    ${finding.relative} · ${finding.exportName}`);
  }
  process.exitCode = 1;
}
