import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

// Usage: node scripts/check-bundle-budget.mjs [outDir]   (default: dist)
const DIST_DIR = path.resolve(process.argv[2] ?? 'dist', 'assets');

// The largest chunk is the lazy Home workspace, about 0.89 MB.
const scriptBudget = { warning: 1_000_000, blocking: 1_300_000 };
const budgets = {
  '.js': scriptBudget,
  // MapLibre ships as ES modules kept under their own names (assets/vendor/maplibre).
  '.mjs': scriptBudget,
  '.css': { warning: 550_000, blocking: 700_000 },
};

// The entry chunk is what every session downloads before the first render,
// together with one language. It is about 0.59 MB now that each language is
// its own chunk (locale-<xx>-<hash>.js, about 0.24-0.26 MB each); it was 1.31 MB
// with the four catalogs inside. A catalog imported statically again would put
// them all back here, and this limit stops that. This is the limit to hold:
// it is paid at every cold start.
const ENTRY_CHUNK = /^index-[\w-]+\.js$/;
const entryBudget = { warning: 700_000, blocking: 900_000 };

// The total covers every lazy route, all four language chunks (a session
// fetches one, or two when Home Assistant's language differs from the
// browser's) and Shaka Player (about 0.7 MB, the build with DASH and HLS, for
// the clear streams where Widevine is missing), which the TV page fetches only
// when a channel starts playing. It is about 6.01 MB. The limit was raised
// from 6.0 MB when the devices' own pages in Settings crossed it: every page
// and every string in four languages counts here, while a session downloads
// only the pages it opens and one language.
const totalBudget = { warning: 6_200_000, blocking: 6_800_000 };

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

let files;
try {
  files = await collectFiles(DIST_DIR);
} catch (error) {
  console.error(`Bundle budget: could not read ${DIST_DIR}. Run \`npm run build\` first.`);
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

console.log('Bundle budget (raw sizes):');
for (const file of measuredFiles) {
  const budget = ENTRY_CHUNK.test(file.name) ? entryBudget : budgets[path.extname(file.name)];
  let status = 'OK';

  if (file.size > budget.blocking) {
    status = 'FAIL';
    hasBlockingFailure = true;
  } else if (file.size > budget.warning) {
    status = 'WARN';
    hasWarning = true;
  }

  console.log(`- [${status}] ${file.name}: ${formatBytes(file.size)} (warning ${formatBytes(budget.warning)}, limit ${formatBytes(budget.blocking)})`);
}

const totalSize = measuredFiles.reduce((sum, file) => sum + file.size, 0);
let totalStatus = 'OK';
if (totalSize > totalBudget.blocking) {
  totalStatus = 'FAIL';
  hasBlockingFailure = true;
} else if (totalSize > totalBudget.warning) {
  totalStatus = 'WARN';
  hasWarning = true;
}

console.log(`- [${totalStatus}] Total JS + CSS: ${formatBytes(totalSize)} (warning ${formatBytes(totalBudget.warning)}, limit ${formatBytes(totalBudget.blocking)})`);

if (hasBlockingFailure) {
  console.error('Bundle budget exceeded: the release is blocked.');
  process.exit(1);
}

console.log(hasWarning
  ? 'Bundle budget met, with warnings. See the bundle budget notes in docs/architecture.md.'
  : 'Bundle budget met.');
