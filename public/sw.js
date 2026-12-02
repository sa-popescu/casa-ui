// Casa UI's offline copy, for the installed app at /casaui_app/ only.
//
// The app's files are kept so it starts without a network: the page itself
// is asked from the server first (a new release is picked up at once) and
// taken from the copy when the server cannot be reached; the content-hashed
// files under assets/ never change, so the copy answers them. Nothing else
// is touched: Home Assistant's API, its sign-in, its sockets and any other
// address go to the network as if this worker did not exist, and nothing
// with a session in it is ever stored.
const CACHE = 'casaui-app-v1';
const MAX_ENTRIES = 400;
const SCOPE_PATH = new URL('./', self.location.href).pathname;
const PAGE = SCOPE_PATH;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(PAGE, { cache: 'reload' })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('casaui-app-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  // Oldest first: the order entries were added in.
  for (const request of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
    if (new URL(request.url).pathname !== PAGE) await cache.delete(request);
  }
}

async function fromNetworkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(PAGE, response.clone());
    return response;
  } catch (error) {
    const kept = await cache.match(PAGE);
    if (kept) return kept;
    throw error;
  }
}

async function fromCacheFirst(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') {
    await cache.put(request, response.clone());
    trim(cache).catch(() => undefined);
  }
  return response;
}

async function fromNetworkThenCopy(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const kept = await cache.match(request);
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE_PATH)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fromNetworkFirst(request));
    return;
  }
  const inside = url.pathname.slice(SCOPE_PATH.length);
  if (inside.startsWith('assets/') && !inside.startsWith('assets/vendor/')) {
    event.respondWith(fromCacheFirst(request));
    return;
  }
  if (inside === 'sw.js') return;
  event.respondWith(fromNetworkThenCopy(request));
});

// ── Casa UI's own notifications ─────────────────────────────────────────────
//
// Home Assistant sends them through the browser's push service (Web Push,
// custom_components/casaui/webpush.py), so they carry Casa UI's name and icon.
// A message is { type: 'show', title, body, tag, url, silent?, requireInteraction? }
// or { type: 'clear', tag }. A tap opens the notification's own page in the
// app: an open window is brought forward and told what to open, otherwise
// the app starts on url (/casaui_app/?deschide=notificare-<id>).
const ICON = `${SCOPE_PATH}icons/icon-192.png`;

function readPush(event) {
  try {
    const message = event.data ? event.data.json() : null;
    return message && typeof message === 'object' ? message : null;
  } catch {
    return null;
  }
}

function inScope(url) {
  try {
    const parsed = new URL(url, self.location.origin);
    return parsed.origin === self.location.origin && parsed.pathname.startsWith(SCOPE_PATH) ? parsed : null;
  } catch {
    return null;
  }
}

self.addEventListener('push', (event) => {
  const message = readPush(event);
  if (message && message.type === 'clear') {
    event.waitUntil(
      self.registration
        .getNotifications(message.tag ? { tag: String(message.tag) } : undefined)
        .then((shown) => shown.forEach((notification) => notification.close())),
    );
    return;
  }
  // A push always shows something (iOS stops delivering to an app that does not).
  const title = message && typeof message.title === 'string' && message.title ? message.title : 'Casa UI';
  const url = message && inScope(message.url) ? inScope(message.url).href : SCOPE_PATH;
  const tag = message && typeof message.tag === 'string' && message.tag ? message.tag : undefined;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: message && typeof message.body === 'string' ? message.body : '',
      icon: ICON,
      badge: ICON,
      tag,
      renotify: Boolean(tag),
      silent: Boolean(message && message.silent),
      requireInteraction: Boolean(message && message.requireInteraction),
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = inScope(event.notification.data && event.notification.data.url) || new URL(SCOPE_PATH, self.location.origin);
  const target = url.searchParams.get('deschide');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => inScope(client.url));
      if (open) {
        if (target) open.postMessage({ type: 'casaui-open', target });
        return open.focus();
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
