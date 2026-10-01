// Renames the integration and repackages it as a local custom component.
//
// Usage:
//   node scripts/rebrand.mjs --domain casaui --name "Casa UI" --repo sa-popescu/casa-ui
//
// The rename is scripted rather than hand-applied so the identity can be changed
// again with one command. It touches the Home Assistant domain, the panel path,
// the static asset path, the package name and every documentation link.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readArgument(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

const OLD_DOMAIN = readArgument('--from', 'casaui');
const OLD_NAME = readArgument('--from-name', 'Casa UI');
const OLD_REPO = readArgument('--from-repo', 'sa-popescu/casa-ui');

const DOMAIN = readArgument('--domain');
const NAME = readArgument('--name');
const REPO = readArgument('--repo');

if (!DOMAIN || !NAME || !REPO) {
  console.error('Usage: node scripts/rebrand.mjs --domain <domain> --name "<Display Name>" --repo <owner/repo>');
  process.exit(1);
}
if (!/^[a-z][a-z0-9_]*$/.test(DOMAIN)) {
  console.error('The Home Assistant domain must be lowercase letters, digits and underscores.');
  process.exit(1);
}

const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'release-artifacts', '.i18n-work']);
const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml',
  '.html', '.css', '.py', '.sh', '.txt',
]);

const replacements = [
  [new RegExp(OLD_REPO.replace('/', '\\/'), 'g'), REPO],
  [new RegExp(`\\b${OLD_DOMAIN}_static\\b`, 'g'), `${DOMAIN}_static`],
  [new RegExp(`\\b${OLD_DOMAIN}\\b`, 'g'), DOMAIN],
  [new RegExp(OLD_NAME.replace(/ /g, '\\s'), 'g'), NAME],
];

function collect(directory, found = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (SKIP_DIRECTORIES.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      collect(fullPath, found);
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name))) {
      found.push(fullPath);
    }
  }
  return found;
}

let changedFiles = 0;
let changedLines = 0;

for (const filePath of collect(projectRoot)) {
  const original = fs.readFileSync(filePath, 'utf8');
  let updated = original;
  for (const [pattern, value] of replacements) {
    updated = updated.replace(pattern, value);
  }
  if (updated !== original) {
    fs.writeFileSync(filePath, updated, 'utf8');
    changedFiles += 1;
    changedLines += original
      .split(/\r?\n/)
      .filter((line, index) => line !== updated.split(/\r?\n/)[index]).length;
  }
}

// The integration directory carries the domain as its name.
const oldComponentDirectory = path.join(projectRoot, 'custom_components', OLD_DOMAIN);
const newComponentDirectory = path.join(projectRoot, 'custom_components', DOMAIN);
if (fs.existsSync(oldComponentDirectory) && oldComponentDirectory !== newComponentDirectory) {
  fs.renameSync(oldComponentDirectory, newComponentDirectory);
  console.log(`Renamed custom_components/${OLD_DOMAIN} to custom_components/${DOMAIN}.`);
}

console.log(`Rewrote ${changedLines} line(s) across ${changedFiles} file(s).`);
console.log(`Domain: ${DOMAIN}\nName: ${NAME}\nRepository: ${REPO}`);
