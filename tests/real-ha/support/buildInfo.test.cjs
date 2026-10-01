// node --test tests/real-ha/support/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { bridgeSourceFromDocs, cacheKeyFor, distCacheKey, readBridgeFromDocs, releaseVersions, sameText } = require('./buildInfo.cjs');

test('the bridge is the first js block, trimmed, with one final newline', () => {
  const markdown = '# Bridge\r\n\r\n```js\r\n\r\nconst a = 1;\r\n\r\n```\r\n\r\n```js\r\nnot this\r\n```\r\n';
  assert.equal(bridgeSourceFromDocs(markdown), 'const a = 1;\n');
  assert.throws(() => bridgeSourceFromDocs('no code here'), /no ```js block/);
});

test('the documented bridge defines the panel element', () => {
  const bridge = readBridgeFromDocs();
  assert.match(bridge, /customElements\.define\("ha-dashboard-builder-panel"/);
});

test('the cache key is the version and 12 hex digits of SHA-256 over index.html then the bridge', () => {
  const index = Buffer.from('<html></html>');
  const bridge = Buffer.from('bridge');
  const expected = createHash('sha256').update(Buffer.concat([index, bridge])).digest('hex').slice(0, 12);
  assert.equal(cacheKeyFor('1.2.3', [index, bridge]), `1.2.3-${expected}`);

  const directory = mkdtempSync(path.join(os.tmpdir(), 'casaui-build-info-'));
  try {
    writeFileSync(path.join(directory, 'index.html'), index);
    writeFileSync(path.join(directory, 'ha-dashboard-builder-panel.js'), bridge);
    assert.equal(distCacheKey('1.2.3', directory), `1.2.3-${expected}`);
    rmSync(path.join(directory, 'index.html'));
    assert.throws(() => distCacheKey('1.2.3', directory), /index\.html is missing/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('release versions come from package.json and manifest.json', () => {
  const { packageVersion, manifestVersion } = releaseVersions();
  assert.match(packageVersion, /^\d+\.\d+\.\d+/);
  assert.match(manifestVersion, /^\d+\.\d+\.\d+/);
});

test('text comparison ignores line endings only', () => {
  assert.equal(sameText('a\r\nb\n', 'a\nb\n'), true);
  assert.equal(sameText('a\nb', 'a\nb\n'), false);
});
