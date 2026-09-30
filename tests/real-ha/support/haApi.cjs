// A small Home Assistant client for the real Home Assistant suite: the REST
// API through fetch and the websocket API through Node's built-in WebSocket
// (Node 22 and later, see .nvmrc), so the suite needs nothing beyond
// Playwright.
//
// Tokens pass through here but are never put in an error message: errors
// name the method, the path and Home Assistant's answer only.

const DEFAULT_TIMEOUT_MS = 15_000;

/** The origin of a Home Assistant URL: "http://localhost:8123/" -> "http://localhost:8123". */
function haOrigin(baseUrl) {
  return new URL(baseUrl).origin;
}

/**
 * The client id Home Assistant's own frontend uses on that origin. Tokens
 * created for it can be refreshed by the frontend, so the browser can be
 * handed the same refresh token.
 */
function frontendClientId(baseUrl) {
  return `${haOrigin(baseUrl)}/`;
}

/** ws:// or wss:// URL of the websocket API. */
function websocketUrl(baseUrl) {
  const url = new URL('/api/websocket', haOrigin(baseUrl));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

class HaHttpError extends Error {
  constructor(method, path, status, body) {
    const detail = typeof body === 'string' ? body : JSON.stringify(body);
    super(`${method} ${path} answered HTTP ${status}: ${String(detail ?? '').slice(0, 500)}`);
    this.name = 'HaHttpError';
    this.status = status;
    this.body = body;
  }
}

/**
 * One REST request. Answers { status, ok, body } whatever the status; the
 * body is parsed as JSON when it is JSON.
 */
async function haRequest(baseUrl, path, { method = 'GET', token, json, form, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const headers = {};
  let body;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  const response = await fetch(new URL(path, haOrigin(baseUrl)), {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON (an HTML error page, plain text): kept as text.
  }
  return { status: response.status, ok: response.ok, body: parsed };
}

/** A REST request that must succeed; answers the parsed body. */
async function haJson(baseUrl, path, options = {}) {
  const answer = await haRequest(baseUrl, path, options);
  if (!answer.ok) throw new HaHttpError(options.method ?? 'GET', path, answer.status, answer.body);
  return answer.body;
}

/** Exchanges an authorization code (from onboarding) for tokens. */
function exchangeAuthorizationCode(baseUrl, code, clientId = frontendClientId(baseUrl)) {
  return haJson(baseUrl, '/auth/token', {
    method: 'POST',
    form: { grant_type: 'authorization_code', code, client_id: clientId },
  });
}

/** A new access token for a refresh token. */
function refreshAccessToken(baseUrl, refreshToken, clientId = frontendClientId(baseUrl)) {
  return haJson(baseUrl, '/auth/token', {
    method: 'POST',
    form: { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId },
  });
}

/**
 * The value Home Assistant's frontend keeps in localStorage.hassTokens. With
 * it in place before the page loads, the frontend starts signed in instead of
 * showing the login form. The shape is home-assistant-js-websocket's AuthData.
 */
function hassTokensEntry({ baseUrl, accessToken, refreshToken, expiresIn, now = Date.now() }) {
  return {
    hassUrl: haOrigin(baseUrl),
    clientId: frontendClientId(baseUrl),
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'Bearer',
    expires_in: expiresIn,
    expires: now + expiresIn * 1000,
  };
}

/**
 * Opens an authenticated websocket connection.
 *
 * `send` answers { success, result, error } without throwing when Home
 * Assistant answers with an error, so a test can tell "Unknown command."
 * (the command is not registered) from a refusal the command itself made.
 * `call` throws on an error answer.
 */
async function connectWebSocket(baseUrl, accessToken, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const WebSocketImplementation = globalThis.WebSocket;
  if (typeof WebSocketImplementation !== 'function') {
    throw new Error('This Node has no built-in WebSocket. Run the real Home Assistant suite with Node 22 or later (.nvmrc).');
  }
  const url = websocketUrl(baseUrl);
  const socket = new WebSocketImplementation(url);
  const pending = new Map();
  let nextId = 1;
  let haVersion = null;
  let closed = false;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`No websocket authentication from ${url} within ${timeoutMs} ms`));
      socket.close();
    }, timeoutMs);
    const onAuthMessage = (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.type === 'auth_required') {
        haVersion = message.ha_version ?? null;
        socket.send(JSON.stringify({ type: 'auth', access_token: accessToken }));
      } else if (message.type === 'auth_ok') {
        clearTimeout(timer);
        socket.removeEventListener('message', onAuthMessage);
        resolve();
      } else if (message.type === 'auth_invalid') {
        clearTimeout(timer);
        reject(new Error(`Home Assistant refused the websocket token: ${message.message ?? 'auth_invalid'}`));
        socket.close();
      }
    };
    socket.addEventListener('message', onAuthMessage);
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error(`The websocket ${url} could not be opened`));
    });
  });

  socket.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    // Only command results are used; nothing here subscribes to events.
    if (message.type !== 'result') return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    entry.resolve({ success: message.success === true, result: message.result ?? null, error: message.error ?? null });
  });
  socket.addEventListener('close', () => {
    closed = true;
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`The websocket closed before command ${id} (${entry.type}) was answered`));
    }
    pending.clear();
  });

  const send = (message, { timeoutMs: commandTimeoutMs = DEFAULT_TIMEOUT_MS } = {}) =>
    new Promise((resolve, reject) => {
      if (closed) {
        reject(new Error(`The websocket is closed; ${message.type} was not sent`));
        return;
      }
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${message.type} was not answered within ${commandTimeoutMs} ms`));
      }, commandTimeoutMs);
      pending.set(id, { resolve, reject, timer, type: message.type });
      socket.send(JSON.stringify({ ...message, id }));
    });

  return {
    haVersion,
    send,
    async call(message, options) {
      const answer = await send(message, options);
      if (!answer.success) {
        throw new Error(`${message.type} failed: ${answer.error?.code ?? 'error'}: ${answer.error?.message ?? ''}`);
      }
      return answer.result;
    },
    close() {
      closed = true;
      socket.close();
    },
  };
}

/** Polls `probe` until it answers something truthy, or throws `describe()` after the timeout. */
async function waitFor(probe, { timeoutMs, intervalMs = 1000, describe }) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
      lastError = null;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      const reason = lastError ? ` (last error: ${lastError.message})` : '';
      throw new Error(`${describe()}${reason}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  HaHttpError,
  haOrigin,
  frontendClientId,
  websocketUrl,
  haRequest,
  haJson,
  exchangeAuthorizationCode,
  refreshAccessToken,
  hassTokensEntry,
  connectWebSocket,
  waitFor,
};
