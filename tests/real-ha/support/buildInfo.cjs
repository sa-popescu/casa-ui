// What the installed Casa UI should serve, worked out from this checkout:
// the release, the panel bridge and the cache key the panel puts in the app
// URL. The specs compare these with what Home Assistant actually serves.

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const DIST_DIRECTORY = path.join(REPO_ROOT, 'dist');
// custom_components/casaui/frontend_files.py: CACHE_KEY_FILES, CACHE_KEY_HEX_DIGITS.
const CACHE_KEY_FILES = ['index.html', 'ha-dashboard-builder-panel.js'];
const CACHE_KEY_HEX_DIGITS = 12;

function readJson(relativePath) {
  return JSON.parse(readFileSync(path.join(REPO_ROOT, relativePath), 'utf8'));
}

/** The release in package.json and in the integration's manifest.json. */
function releaseVersions() {
  return {
    packageVersion: readJson('package.json').version,
    manifestVersion: readJson('custom_components/casaui/manifest.json').version,
  };
}

/** The bridge as vite.config.ts emits it: the first ```js block of the doc, trimmed, one newline. */
function bridgeSourceFromDocs(markdown) {
  const match = String(markdown).match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('docs/home-assistant-panel-bridge.md has no ```js block');
  return `${match[1].trim()}\n`;
}

function readBridgeFromDocs() {
  return bridgeSourceFromDocs(readFileSync(path.join(REPO_ROOT, 'docs/home-assistant-panel-bridge.md'), 'utf8'));
}

/**
 * The ?v= key the integration gives the panel for these files:
 * "<version>-<first 12 hex digits of SHA-256 over index.html then the bridge>",
 * as read_frontend_build() in frontend_files.py computes it.
 */
function cacheKeyFor(version, fileContents) {
  const digest = createHash('sha256');
  for (const content of fileContents) digest.update(content);
  return `${version}-${digest.digest('hex').slice(0, CACHE_KEY_HEX_DIGITS)}`;
}

/** The cache key of the build in dist/ (npm run build). */
function distCacheKey(version, distDirectory = DIST_DIRECTORY) {
  const contents = CACHE_KEY_FILES.map((name) => {
    try {
      return readFileSync(path.join(distDirectory, name));
    } catch (error) {
      throw new Error(`${path.join(distDirectory, name)} is missing (${error.code}); run npm run build first.`);
    }
  });
  return cacheKeyFor(version, contents);
}

function readDistText(name, distDirectory = DIST_DIRECTORY) {
  return readFileSync(path.join(distDirectory, name), 'utf8');
}

/** Line endings aside, since a Windows checkout may carry CRLF. */
function sameText(left, right) {
  const normalize = (text) => String(text).replace(/\r\n/g, '\n');
  return normalize(left) === normalize(right);
}

module.exports = {
  REPO_ROOT,
  DIST_DIRECTORY,
  releaseVersions,
  bridgeSourceFromDocs,
  readBridgeFromDocs,
  cacheKeyFor,
  distCacheKey,
  readDistText,
  sameText,
};
