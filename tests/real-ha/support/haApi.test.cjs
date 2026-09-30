// node --test tests/real-ha/support/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
  HaHttpError,
  frontendClientId,
  haJson,
  haOrigin,
  haRequest,
  hassTokensEntry,
  waitFor,
  websocketUrl,
} = require('./haApi.cjs');

test('URLs derived from the Home Assistant address', () => {
  assert.equal(haOrigin('http://localhost:8123/lovelace/0'), 'http://localhost:8123');
  assert.equal(frontendClientId('http://localhost:8123'), 'http://localhost:8123/');
  assert.equal(websocketUrl('http://localhost:8123/'), 'ws://localhost:8123/api/websocket');
  assert.equal(websocketUrl('https://ha.example.org'), 'wss://ha.example.org/api/websocket');
});

test('hassTokens has the shape the frontend reads, for its own client id', () => {
  const entry = hassTokensEntry({
    baseUrl: 'http://localhost:8123/',
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresIn: 1800,
    now: 1_000,
  });
  assert.deepEqual(entry, {
    hassUrl: 'http://localhost:8123',
    clientId: 'http://localhost:8123/',
    access_token: 'access',
    refresh_token: 'refresh',
    token_type: 'Bearer',
    expires_in: 1800,
    expires: 1_801_000,
  });
});

test('REST requests send the token, JSON and forms, and never put the token in an error', async (t) => {
  const seen = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      seen.push({ method: request.method, url: request.url, auth: request.headers.authorization, type: request.headers['content-type'], body });
      if (request.url === '/api/fail') {
        response.writeHead(401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ message: 'Unauthorized' }));
        return;
      }
      if (request.url === '/text') {
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.end('plain');
        return;
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  assert.deepEqual(await haJson(baseUrl, '/api/json', { method: 'POST', token: 'secret-token', json: { a: 1 } }), { ok: true });
  assert.deepEqual(await haJson(baseUrl, '/auth/token', { method: 'POST', form: { grant_type: 'refresh_token', client_id: 'x/' } }), { ok: true });
  assert.deepEqual(await haRequest(baseUrl, '/text'), { status: 200, ok: true, body: 'plain' });
  await assert.rejects(haJson(baseUrl, '/api/fail', { token: 'secret-token' }), (error) => {
    assert.ok(error instanceof HaHttpError);
    assert.equal(error.status, 401);
    assert.match(error.message, /GET \/api\/fail answered HTTP 401/);
    assert.doesNotMatch(error.message, /secret-token/);
    return true;
  });

  assert.equal(seen[0].auth, 'Bearer secret-token');
  assert.equal(seen[0].type, 'application/json');
  assert.equal(seen[0].body, '{"a":1}');
  assert.equal(seen[1].auth, undefined);
  assert.equal(seen[1].type, 'application/x-www-form-urlencoded');
  assert.equal(seen[1].body, 'grant_type=refresh_token&client_id=x%2F');
});

test('waitFor retries until a value, and reports the last error on timeout', async () => {
  let calls = 0;
  const value = await waitFor(
    async () => {
      calls += 1;
      if (calls < 3) throw new Error('not yet');
      return 'ready';
    },
    { timeoutMs: 2000, intervalMs: 10, describe: () => 'never' },
  );
  assert.equal(value, 'ready');

  await assert.rejects(
    waitFor(
      async () => {
        throw new Error('still starting');
      },
      { timeoutMs: 50, intervalMs: 10, describe: () => 'Home Assistant did not start' },
    ),
    /Home Assistant did not start \(last error: still starting\)/,
  );
});
