// Reports texts that look like they were never translated: an Italian string
// sitting in en.json, fr.json or ro.json (Casa UI's first texts were Italian).
//
// scripts/check-locale-parity.mjs proves every locale exposes the same KEYS.
// This checks the VALUES, which is the gap that lets Italian reach an English
// or Romanian screen even though every parity check passes.
//
// Usage: node scripts/check-locale-values.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = path.join(projectRoot, 'src', 'i18n', 'locales');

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

function readLocale(code) {
  try {
    return JSON.parse(fs.readFileSync(path.join(localesDir, `${code}.json`), 'utf8'));
  } catch {
    return null;
  }
}

const italian = readLocale('it');
const catalogs = Object.fromEntries(TARGET_LOCALES.map((locale) => [locale, readLocale(locale)]));
const findings = [];
let checked = 0;

for (const locale of TARGET_LOCALES) {
  const block = catalogs[locale];
  if (!block) continue;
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
        (other) => other !== locale && catalogs[other] && catalogs[other][key] !== message,
      );
      // Single words and short phrases are usually invariant on purpose:
      // "Bypass", "App Launcher", and Romanian words that genuinely match
      // the Italian. A sentence of three words or more that is byte for
      // byte the Italian is a real miss.
      const wordCount = message.trim().split(/\s+/).length;
      if (anotherLocaleDiffers && wordCount >= 3) findings.push({ locale, key, message, sameAsItalian });
      continue;
    }
    // The word list only discriminates for languages far enough from Italian.
    if (locale === 'ro') continue;
    if (!ITALIAN_ONLY.test(message)) continue;
    findings.push({ locale, key, message, sameAsItalian });
  }
}

console.log(`Checked ${checked} translated value(s) in ${TARGET_LOCALES.map((locale) => `${locale}.json`).join(', ')}.`);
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
  }
  process.exitCode = 1;
}
