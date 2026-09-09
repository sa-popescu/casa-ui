// Reports string literals in src/ that still look like Italian interface copy.
//
// The older scripts/check-i18n-scope.mjs only covers a handful of directories
// and a short word list, so it missed whole files. This walks every source file
// and matches against Italian function words as well as UI vocabulary, which
// catches sentences that contain no accented characters.
//
// Usage: node scripts/find-untranslated-strings.mjs [--all]
//   --all  also lists files that are out of the shipped application scope
//          (the dev-only grid playground).
//   --deep also matches against scripts/italian-lexicon.json, ~1500 words
//          derived from the project's own it catalogs. Finds far more than the
//          hand-written list, including whole families of canonical lookup
//          labels that are Italian on purpose, so its findings need triage
//          before it can gate. Default off until that triage is done.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The hand-written list below only ever contained what its author thought of,
// which is how 'Preferiti' and 'Indietro' both shipped. This lexicon is derived
// from the project's own `it` catalog blocks by scripts/build-italian-lexicon.mjs
// and covers about 1500 words, so it grows with the project instead of drifting.
// Rebuild it whenever the Italian catalog changes.

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const includeEverything = process.argv.includes('--all');
const useLexicon = process.argv.includes('--deep');

const lexiconPath = path.join(projectRoot, 'scripts', 'italian-lexicon.json');
const LEXICON = fs.existsSync(lexiconPath)
  ? new Set(JSON.parse(fs.readFileSync(lexiconPath, 'utf8')))
  : new Set();

/**
 * True when a literal contains a word only the Italian catalogs use.
 *
 * Restricted to literals that begin with a capital, which is what separates
 * interface copy from data. Rendered copy is capitalised: 'Indietro',
 * 'Preferiti', 'Spento'. The lowercase Italian in this codebase is almost
 * always the other thing — a fragment matched against entity ids and states
 * that Home Assistant itself produces in the user's language, such as
 * `includes('movimento')` or an entity-id token like 'clima'. Those must stay
 * Italian, so firing on them would train everyone to ignore this script.
 */
function usesItalianLexicon(value) {
  if (!useLexicon) return false;
  if (!/^[A-ZÀ-Þ]/.test(value.trim())) return false;
  for (const word of value.toLowerCase().split(/[^a-zà-ÿ']+/)) {
    if (word.length >= 4 && LEXICON.has(word)) return true;
  }
  return false;
}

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
    'aggiornato|Trascrizione|Anteprima|Prossimamente|oggi|domani|ieri|giorno|giorni|prossimo|prossima|prossimi|ultima|ultimo|attiva|attivo|spenta|spento|ciclo|cicli|avvio|durata|' +
    'minuti|programma|Lun|Mar|Mer|Gio|Ven|Sab|Dom|Errore|errore|Carica|Inserito|' +
    'Disinserito|Connessa|Disconnessa)\\b',
  'u',
);

// Skipped on purpose: dev-only playground.
const OUT_OF_SCOPE = [/GridTestView\.tsx$/];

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

/**
 * A line carrying this marker is Italian on purpose. Two cases justify it:
 * a heuristic matched against text Home Assistant itself produces, and a
 * builder source string that src/i18n/builderDetailCopy.ts translates by
 * lookup. Add the marker with a comment saying which.
 */
const IGNORE_MARKER = 'i18n-audit-ignore';

function scanLine(filePath, line, lineNumber) {
  if (line.includes(IGNORE_MARKER)) return;
  // Match single-quoted, double-quoted and backtick literals of a useful length.
  const literals = stripTranslatedArguments(line).match(/'[^'\n]{4,160}'|"[^"\n]{4,160}"|`[^`\n]{4,160}`/g) ?? [];
  for (const literal of literals) {
    const body = literal.slice(1, -1);
    // Check Italian before the identifier shortcut: a single word such as
    // 'Preferiti' looks exactly like an identifier and was slipping through.
    if (!ITALIAN.test(body) && !usesItalianLexicon(body) && isCodeIdentifier(body)) continue;
    // A template literal that only wraps an expression in units or markup is
    // not copy: `${minutes}m`, `${share}%`, a Tailwind class list.
    if (/^\$\{[^}]*\}[\s%°a-zA-Z]{0,4}$/.test(body)) continue;
    if (!ITALIAN.test(body) && !usesItalianLexicon(body)) continue;
    findings.push({ filePath, lineNumber, body });
  }
}

/** Files whose Italian is a lookup key, verified by another script. */
const VERIFIED_ELSEWHERE = [
  // Every bt('…') source string is checked by scripts/check-builder-detail-copy.mjs.
  /RightSidebarManager\.tsx$/,
];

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
    if (!includeEverything && VERIFIED_ELSEWHERE.some((rule) => rule.test(fullPath))) continue;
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
