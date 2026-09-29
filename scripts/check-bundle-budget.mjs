import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const DIST_DIR = path.resolve('dist/assets');

const scriptBudget = { warning: 2_500_000, blocking: 2_900_000 };
const budgets = {
  '.js': scriptBudget,
  // MapLibre ships as ES modules kept under their own names (assets/vendor/maplibre).
  '.mjs': scriptBudget,
  '.css': { warning: 550_000, blocking: 700_000 },
};

// The total covers every lazy route plus the complete IT/EN/FR/RO catalogs.
// Per-chunk limits stay strict; the multilingual payload is allowed globally.
//
// All four catalogs currently ship inside the entry chunk, which is roughly
// 285 kB of raw JavaScript per language. Splitting them so a session loads only
// its active language would cut the entry chunk by more than half and let these
// numbers come back down; see docs/roadmap.md.
//
// The limit also makes room for Shaka Player (about 0.5 MB, the DASH build),
// which the TV page fetches only when a channel starts playing.
const totalBudget = { warning: 5_400_000, blocking: 6_600_000 };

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
  const extension = path.extname(file.name);
  const budget = budgets[extension];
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
  ? 'Bundle budget met, with warnings. Plan the reduction described in docs/roadmap.md.'
  : 'Bundle budget met.');
