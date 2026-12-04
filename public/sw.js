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

// While Home Assistant starts (after a restart of it or of HAOS) the address
// answers for a while with its bare "404: Not Found" (Casa UI is not loaded
// yet) or with the tunnel's 502/503/530. The app is not shown then: it
// cannot reach Casa UI's own commands. Instead the page below says that the
// home is starting and asks again every few seconds; once the server answers
// with the app, it opens by itself. The probe skips this worker (PROBE header).
const PROBE = 'X-CasaUI-Probe';
const WAITING_STATUSES = new Set([404, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

function waitingPage(reason) {
  const html = `<!doctype html>
<html lang="ro">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#000000">
<meta name="color-scheme" content="dark light">
<title>Casa UI</title>
<style>
  :root { color-scheme: dark light; }
  html, body { margin: 0; height: 100%; background: #000; color: #f5f5f7;
    font: 16px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; }
  main { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 14px; padding: env(safe-area-inset-top) 24px env(safe-area-inset-bottom); box-sizing: border-box; text-align: center; }
  img { width: 72px; height: 72px; border-radius: 18px; }
  h1 { font-size: 20px; font-weight: 600; margin: 6px 0 0; }
  p { margin: 0; color: #a1a1a6; max-width: 320px; }
  .dots { display: flex; gap: 6px; margin-top: 6px; }
  .dots span { width: 7px; height: 7px; border-radius: 50%; background: #a1a1a6; animation: pulse 1.2s infinite ease-in-out; }
  .dots span:nth-child(2) { animation-delay: .2s; } .dots span:nth-child(3) { animation-delay: .4s; }
  @keyframes pulse { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
  button { margin-top: 10px; background: #1c1c1e; color: #f5f5f7; border: 0; border-radius: 12px; padding: 10px 18px; font: inherit; }
</style>
</head>
<body>
<main>
  <img src="${ICON}" alt="" onerror="this.remove()">
  <h1>Casa pornește…</h1>
  <p id="detail">${reason === 'offline' ? 'Serverul casei nu răspunde acum.' : 'Home Assistant repornește.'} Aplicația se deschide singură când e gata.</p>
  <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
  <button type="button" onclick="location.reload()">Încearcă acum</button>
</main>
<script>
  (function () {
    var delay = 2000;
    function check() {
      fetch(location.href, { cache: 'no-store', credentials: 'same-origin', headers: { '${PROBE}': '1' } })
        .then(function (response) { if (response.ok) location.reload(); else later(); })
        .catch(later);
    }
    function later() { delay = Math.min(delay + 1000, 6000); setTimeout(check, delay); }
    setTimeout(check, delay);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
  })();
</script>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3' },
  });
}

async function fromNetworkFirst(request) {
  const cache = await caches.open(CACHE);
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const kept = await cache.match(PAGE);
    if (kept) return kept;
    return waitingPage('offline');
  }
  if (response.ok) {
    await cache.put(PAGE, response.clone());
    return response;
  }
  if (WAITING_STATUSES.has(response.status)) return waitingPage('starting');
  return response;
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
  if (request.headers.has(PROBE)) return;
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
