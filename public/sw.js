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
