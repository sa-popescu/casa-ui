import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

// Usage: node scripts/check-bundle-budget.mjs [outDir]   (default: dist)
const OUT_DIR = path.resolve(process.argv[2] ?? 'dist');
const DIST_DIR = path.join(OUT_DIR, 'assets');
const MANIFEST_PATH = path.join(OUT_DIR, '.vite', 'manifest.json');

// Any single file. The largest is Shaka Player (about 0.70 MB, the build with
// DASH and HLS), fetched only when a TV channel starts playing; the next is
// the shell (below).
const scriptBudget = { warning: 800_000, blocking: 1_000_000 };
const budgets = {
  '.js': scriptBudget,
  // None today: MapLibre's three files were the last, through 1.10.
  '.mjs': scriptBudget,
  // The main stylesheet (Tailwind and the shared styles) is about 0.13 MB
  // (0.21 MB until MapLibre's stylesheet left it in 1.11).
  '.css': { warning: 300_000, blocking: 400_000 },
};

// The entry chunk: React, the router, the connection's first steps, and the
// lookup that fetches one language. Every start waits for it before anything
// is drawn. About 0.32 MB since the setup wizard, the animation features and
// the shell's own code load apart (it was 0.60 MB). A static import of a page
// or of a language catalog would put it back up; this limit stops that.
const ENTRY_CHUNK = /^index-[\w-]+\.js$/;
const entryBudget = { warning: 380_000, blocking: 450_000 };

// The cold start: what the browser fetches before Home can be drawn. The
// entry, the shell (the "Home" chunk of src/pages/Home.tsx: menu, routes, the
// screen agent, the radio) and the Home page ("CompactHome", which the entry
// starts loading together with the shell), with everything they import
// statically, JS and CSS, read from Vite's manifest. About 1.39 MB, 1.12 MB
// of it JavaScript; it was 1.87 MB before the split of 2026-11-08, when the
// details, the Activity inbox, the setup wizard and every animation feature
// came with it. One language chunk (about 0.33 MB) comes on top. The
// details, the Activity inbox and the
// animation features follow when the browser is idle; every other page when
// it is opened. The chunks are found by name among the entry's dynamic
// imports: Rollup names them after their module, and when one of them shares
// its module with others the manifest keys it by chunk, not by source path.
const STARTUP_CHUNK_NAMES = ['Home', 'CompactHome'];
const startupBudget = { warning: 1_550_000, blocking: 1_750_000 };

// One language, as a session downloads it: a chunk per file of
// src/i18n/locales (scripts/localeCatalogsPlugin.ts), about 0.33 MB each.
// Its own limit, so a language that grows is seen whichever it is.
const LOCALE_CHUNK = /^locale-[a-z]{2,3}-[\w-]+\.js$/;
const localeBudget = { warning: 350_000, blocking: 450_000 };

// Everything a session could download: every page, Shaka Player and one
// language, the largest. The other languages are left out of the
// sum: no screen fetches them, and counting them made every new language
// (or every new text, four times) look like growth of the app. About 4.0 MB
// since MapLibre left in 1.11 (it was 5.2 MB). The warning sits half a
// megabyte above that, so growth is seen long before the limit.
const totalBudget = { warning: 4_500_000, blocking: 6_200_000 };

const formatBytes = (bytes) => `${(bytes / 1_000_000).toFixed(2)} MB`;

const collectFiles = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectFiles(filePath);
    const metadata = await stat(filePath);
    return [{ name: path.relative(DIST_DIR, filePath), size: metadata.size }];
  }));
  return files.flat();
};

/** The files a cold start loads: the entry, the startup chunks and their static imports, with their CSS. */
const collectStartupFiles = (manifest) => {
  const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry);
  if (!entryKey) throw new Error("Vite's manifest has no entry chunk.");
  const roots = [entryKey];
  for (const name of STARTUP_CHUNK_NAMES) {
    const key = (manifest[entryKey].dynamicImports ?? []).find((candidate) => manifest[candidate]?.name === name);
    if (!key) throw new Error(`the entry does not load a chunk named ${name}; see STARTUP_CHUNK_NAMES.`);
    roots.push(key);
  }
  const files = new Set();
  const visited = new Set();
  const stack = roots;
  while (stack.length > 0) {
    const key = stack.pop();
    if (visited.has(key)) continue;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Vite's manifest has no entry for ${key}.`);
    files.add(chunk.file);
    for (const css of chunk.css ?? []) files.add(css);
    stack.push(...(chunk.imports ?? []));
  }
  return [...files];
};

let files;
let manifest;
try {
  files = await collectFiles(DIST_DIR);
  manifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
} catch (error) {
  console.error(`Bundle budget: could not read ${OUT_DIR} (assets and .vite/manifest.json). Run \`npm run build\` first.`);
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const measuredFiles = files
  .filter((file) => budgets[path.extname(file.name)])
  .sort((left, right) => right.size - left.size);

if (measuredFiles.length === 0) {
  console.error('Bundle budget: the build produced no JavaScript or CSS assets.');
  process.exit(1);
}

let hasBlockingFailure = false;
let hasWarning = false;

const judge = (size, budget) => {
  if (size > budget.blocking) {
    hasBlockingFailure = true;
    return 'FAIL';
  }
  if (size > budget.warning) {
    hasWarning = true;
    return 'WARN';
  }
  return 'OK';
};
const limits = (budget) => `(warning ${formatBytes(budget.warning)}, limit ${formatBytes(budget.blocking)})`;

console.log('Bundle budget (raw sizes):');
for (const file of measuredFiles) {
  const budget = ENTRY_CHUNK.test(file.name) ? entryBudget : LOCALE_CHUNK.test(file.name) ? localeBudget : budgets[path.extname(file.name)];
  console.log(`- [${judge(file.size, budget)}] ${file.name}: ${formatBytes(file.size)} ${limits(budget)}`);
}

const sizeByAsset = new Map(files.map((file) => [`assets/${file.name.split(path.sep).join('/')}`, file.size]));
let startupFiles;
try {
  startupFiles = collectStartupFiles(manifest);
} catch (error) {
  console.error(`Bundle budget: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
const missing = startupFiles.filter((file) => !sizeByAsset.has(file));
if (missing.length > 0) {
  console.error(`Bundle budget: the manifest names files the build does not have: ${missing.join(', ')}`);
  process.exit(1);
}
const startupSize = startupFiles.reduce((sum, file) => sum + sizeByAsset.get(file), 0);
console.log(
  `- [${judge(startupSize, startupBudget)}] Cold start (entry, shell, Home; ${startupFiles.length} files, one language on top): ` +
    `${formatBytes(startupSize)} ${limits(startupBudget)}`,
);

const localeFiles = measuredFiles.filter((file) => LOCALE_CHUNK.test(file.name));
if (localeFiles.length === 0) {
  console.error('Bundle budget: the build has no language chunk (locale-<code>-<hash>.js).');
  process.exit(1);
}
const largestLocale = localeFiles.reduce((largest, file) => (file.size > largest.size ? file : largest));
const totalSize = measuredFiles.filter((file) => !LOCALE_CHUNK.test(file.name)).reduce((sum, file) => sum + file.size, 0) + largestLocale.size;
console.log(
  `- [${judge(totalSize, totalBudget)}] Total JS + CSS with one language (the largest of ${localeFiles.length}, ${largestLocale.name}): ` +
    `${formatBytes(totalSize)} ${limits(totalBudget)}`,
);

if (hasBlockingFailure) {
  console.error('Bundle budget exceeded: the release is blocked.');
  process.exit(1);
}

console.log(hasWarning
  ? 'Bundle budget met, with warnings. See the bundle budget notes in docs/architecture.md.'
  : 'Bundle budget met.');
