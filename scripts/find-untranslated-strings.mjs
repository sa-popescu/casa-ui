// Reports string literals in src/ that still look like Italian interface copy.
//
// The older scripts/check-i18n-scope.mjs only covers a handful of directories
// and a short word list, so it missed whole files. This walks every source file
// and matches against Italian function words as well as UI vocabulary, which
// catches sentences that contain no accented characters.
//
// Beyond literals it also reports two leftovers that no word list can see: a
// sort or format call pinned to the Italian locale ('it-IT'), and the Italian
// "N/D" placeholder.
//
// Usage: node scripts/find-untranslated-strings.mjs [--all]
//   --all  also lists files that are out of the shipped application scope
//          (the dev-only grid playground) or waiting for a rewrite.
//   --deep is still accepted; the lexicon it used to switch on now always runs.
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

const lexiconPath = path.join(projectRoot, 'scripts', 'italian-lexicon.json');
const LEXICON = fs.existsSync(lexiconPath)
  ? new Set(JSON.parse(fs.readFileSync(lexiconPath, 'utf8')))
  : new Set();

function hasLexiconWord(text) {
  for (const word of text.toLowerCase().split(/[^a-zà-ÿ']+/)) {
    if (word.length >= 4 && LEXICON.has(word)) return true;
  }
  return false;
}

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
 *
 * The one lowercase shape that is always copy is a template that puts words
 * after a value, like `${count} posizioni rilevate`: matchers never contain
 * spaces between words, so a spaced phrase around an interpolation is checked
 * too.
 */
function usesItalianLexicon(literal) {
  const body = literal.slice(1, -1);
  if (/^[A-ZÀ-Þ]/.test(body.trim())) return hasLexiconWord(body);
  if (literal.startsWith('`') && body.includes('${')) {
    const words = body.replace(/\$\{[^}]*\}/g, ' ').trim().split(/\s+/).filter(Boolean);
    return words.length >= 2 && hasLexiconWord(words.join(' '));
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

/**
 * A sort or format call pinned to Italian: `a.localeCompare(b, 'it-IT')`,
 * `toLocaleTimeString('it-IT')`, `new Intl.NumberFormat('it')`. Names sorted
 * that way come out in Italian order for everyone. Display code takes the
 * active locale from useI18n() (or readDocumentLocale() outside React);
 * identifiers that need one fixed order on every device use a neutral locale
 * and say so in a comment.
 */
const FIXED_ITALIAN_LOCALE =
  /\b(?:localeCompare|toLocaleString|toLocaleDateString|toLocaleTimeString|NumberFormat|DateTimeFormat|Collator|PluralRules|RelativeTimeFormat|ListFormat)\s*\([^)]*(['"])it(?:-IT)?\1/;

/** Italian for "not available"; too short for the literal scan below. */
const ITALIAN_NOT_AVAILABLE = /(['"`])N\/D\1/i;

// Skipped on purpose (none at the moment; the dev-only grid playground is gone).
const OUT_OF_SCOPE = [];

/**
 * Files being retired or rewritten. They still get the word-list scan; the
 * stricter checks skip them until the rewrite lands. Remove an entry as soon
 * as its file is gone or rewritten, so it is held to the same rule as
 * everything else. The old side panel (ContextSidebar, settings/*Controls) and
 * MainBoard's share of it were removed on 2026-09-30, so none is pending.
 */
const PENDING_REWRITE = [];

/**
 * Italian that must not be changed here, each with its reason. Keep this list
 * short and specific: a file and the exact literal.
 */
const KNOWN_EXCEPTIONS = [
  {
    // The display name stored with a device passkey. Changing it changes what
    // new credentials carry, which is an authentication decision to take on
    // its own, not as part of a translation sweep.
    file: /[\\/]hooks[\\/]useDeviceAuth\.ts$/,
    literal: 'Utente Corrente',
  },
];

const findings = [];

function isCodeIdentifier(value) {
  return /^[\w.\-/@:#]+$/.test(value) || /^[\d\s.,:%-]+$/.test(value);
}

/**
 * Strips arguments that are already going through a translator, so a lookup key
 * is not mistaken for untranslated copy.
 */
function stripTranslatedArguments(line) {
  return line.replace(/\b(?:t|bt|rt|translate|translateBuilderDetail)\(\s*(['"])(?:(?!\1)[^\\]|\\.)*\1/g, '');
}

/**
 * A line carrying this marker is Italian on purpose: a heuristic matched
 * against text Home Assistant itself produces. Add the marker with a comment
 * saying so.
 */
const IGNORE_MARKER = 'i18n-audit-ignore';

function isKnownException(filePath, body) {
  return KNOWN_EXCEPTIONS.some((exception) => exception.file.test(filePath) && exception.literal === body);
}

function scanLine(filePath, line, lineNumber, strict) {
  if (line.includes(IGNORE_MARKER)) return;
  if (strict && FIXED_ITALIAN_LOCALE.test(line)) {
    findings.push({ filePath, lineNumber, body: 'fixed Italian locale; use the active one' });
  }
  if (strict && ITALIAN_NOT_AVAILABLE.test(line)) {
    findings.push({ filePath, lineNumber, body: "'N/D' placeholder; use a catalog entry or '—'" });
  }
  // Match single-quoted, double-quoted and backtick literals of a useful length.
  const literals = stripTranslatedArguments(line).match(/'[^'\n]{4,160}'|"[^"\n]{4,160}"|`[^`\n]{4,160}`/g) ?? [];
  for (const literal of literals) {
    const body = literal.slice(1, -1);
    const lexiconHit = strict && usesItalianLexicon(literal);
    // Check Italian before the identifier shortcut: a single word such as
    // 'Preferiti' looks exactly like an identifier and was slipping through.
    if (!ITALIAN.test(body) && !lexiconHit && isCodeIdentifier(body)) continue;
    // A template literal that only wraps an expression in units or markup is
    // not copy: `${minutes}m`, `${share}%`, a Tailwind class list.
    if (/^\$\{[^}]*\}[\s%°a-zA-Z]{0,4}$/.test(body)) continue;
    if (!ITALIAN.test(body) && !lexiconHit) continue;
    if (isKnownException(filePath, body)) continue;
    findings.push({ filePath, lineNumber, body });
  }
}

/** Files whose Italian is a lookup key, verified by another script (none now). */
const VERIFIED_ELSEWHERE = [];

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
    const strict = includeEverything || !PENDING_REWRITE.some((rule) => rule.test(fullPath));
    fs.readFileSync(fullPath, 'utf8')
      .split(/\r?\n/)
      .forEach((line, index) => scanLine(fullPath, line, index + 1, strict));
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
