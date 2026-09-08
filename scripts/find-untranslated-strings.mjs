// Reports string literals in src/ that still look like Italian interface copy.
//
// The older scripts/check-i18n-scope.mjs only covers a handful of directories
// and a short word list, so it missed whole files. This walks every source file
// and matches against Italian function words as well as UI vocabulary, which
// catches sentences that contain no accented characters.
//
// Usage: node scripts/find-untranslated-strings.mjs [--all]
//   --all also lists files that are out of the shipped application scope
//         (the dev-only grid playground and the marketing landing page).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const includeEverything = process.argv.includes('--all');

const ITALIAN = new RegExp(
  '[\\u00e0\\u00e8\\u00e9\\u00ec\\u00f2\\u00f9\\u00c0\\u00c8\\u00c9\\u00cc\\u00d2\\u00d9]' +
    '|\\b(?:della|delle|degli|dello|dei|nella|nelle|nello|questo|questa|questi|queste|' +
    'sono|essere|viene|vengono|puoi|devi|hai|con|per|dal|dalla|sul|sulla|anche|ancora|' +
    'oppure|quando|dove|come|senza|verso|dopo|prima|sempre|solo|tutto|tutti|tutte|' +
    'nessun|nessuna|alcun|Aggiungi|Annulla|Apri|Chiudi|Conferma|Elimina|Imposta|' +
    'Modifica|Rimuovi|Ripristina|Salva|Scegli|Seleziona|Visualizza|Sconosciuta|' +
    'Sconosciuto|Oggi|Ieri|Domani|Giorno|Notte|Critica|Bassa|Buona|Stanze|Sicurezza|' +
    'Consumi|Automazioni|Impostazioni|Dispositivo|Dispositivi|Telecamera|Serratura|' +
    'Sensore|Sensori|Allarme|Luce|Luci|Accendi|Spegni|inserito|attivato|avviato|' +
    'aggiornato|Trascrizione|Anteprima|Prossimamente|oggi|domani|ieri|giorno|giorni|prossimo|prossima|prossimi|ultima|ultimo|attiva|attivo|spenta|spento|zona|zone|ciclo|cicli|avvio|durata|' +
    'minuti|programma|Lun|Mar|Mer|Gio|Ven|Sab|Dom|Errore|errore|Carica|Inserito|' +
    'Disinserito|Connessa|Disconnessa)\\b',
  'u',
);

// Skipped on purpose: dev-only playground and the standalone marketing page.
const OUT_OF_SCOPE = [/GridTestView\.tsx$/, /[\\/]landing[\\/]/, /BetaLandingPage\.tsx$/];

const findings = [];

function isCodeIdentifier(value) {
  return /^[\w.\-/@:#]+$/.test(value) || /^[\d\s.,:%-]+$/.test(value);
}

/**
 * Strips arguments that are already going through a translator, so a lookup key
 * is not mistaken for untranslated copy. `bt('…')` in the builder sidebar takes
 * the Italian source string as its key and resolves it through
 * src/i18n/builderDetailCopy.ts; scripts/check-builder-detail-copy.mjs is what
 * verifies those.
 */
function stripTranslatedArguments(line) {
  return line.replace(/\b(?:t|bt|rt|translate|translateBuilderDetail)\(\s*(['"])(?:(?!\1)[^\\]|\\.)*\1/g, '');
}

function scanLine(filePath, line, lineNumber) {
  // Match single-quoted, double-quoted and backtick literals of a useful length.
  const literals = stripTranslatedArguments(line).match(/'[^'\n]{4,160}'|"[^"\n]{4,160}"|`[^`\n]{4,160}`/g) ?? [];
  for (const literal of literals) {
    const body = literal.slice(1, -1);
    if (isCodeIdentifier(body)) continue;
    if (!ITALIAN.test(body)) continue;
    findings.push({ filePath, lineNumber, body });
  }
}

function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      visit(fullPath);
      continue;
    }
    if (!/\.[tj]sx?$/.test(entry.name)) continue;
    if (/\.test\.[tj]sx?$/.test(entry.name)) continue;
    if (fullPath.includes(`${path.sep}i18n${path.sep}`)) continue;
    if (!includeEverything && OUT_OF_SCOPE.some((rule) => rule.test(fullPath))) continue;
    fs.readFileSync(fullPath, 'utf8')
      .split(/\r?\n/)
      .forEach((line, index) => scanLine(fullPath, line, index + 1));
  }
}

visit(path.join(projectRoot, 'src'));

const byFile = new Map();
for (const finding of findings) {
  const relative = path.relative(projectRoot, finding.filePath);
  if (!byFile.has(relative)) byFile.set(relative, []);
  byFile.get(relative).push(finding);
}

const ordered = [...byFile.entries()].sort((a, b) => b[1].length - a[1].length);
console.log(`${findings.length} suspected Italian literal(s) across ${ordered.length} file(s).`);
for (const [file, entries] of ordered) {
  console.log(`\n${file} (${entries.length})`);
  for (const entry of entries.slice(0, 12)) {
    console.log(`  ${entry.lineNumber}: ${entry.body}`);
  }
  if (entries.length > 12) console.log(`  … ${entries.length - 12} more`);
}

process.exitCode = findings.length > 0 ? 1 : 0;
