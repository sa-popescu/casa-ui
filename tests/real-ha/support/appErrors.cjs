// Collects what Casa UI reports as broken in the browser while a test runs:
//
//   - console.error calls, uncaught errors, unhandled promise rejections and
//     Content Security Policy violations inside the app frame (hooked by an
//     init script in that frame only, so Home Assistant's own frontend is
//     left out);
//   - HTTP answers of 400 and above, and failed requests, for anything the
//     app or the bridge loaded (any frame below the top one, plus every
//     /casaui_static/ and /api/casaui/ URL);
//   - console errors of the bridge module (ha-dashboard-builder-panel.js).
//
// URLs are reported by path only: a query can carry a signature or a token.

const { APP_FRAME_ID } = require('./target.cjs');

// Findings that are expected where the suite runs and say nothing about Casa
// UI. Each needs its reason.
const KNOWN_BENIGN = [
  {
    // The demo media players' artwork lives on third-party sites (YouTube, an
    // old Facebook Graph URL); Home Assistant's proxy answers 500 when it
    // cannot fetch it. A 4xx there (a wrong token, say) still fails.
    pattern: /^HTTP 5\d\d GET \/api\/media_player_proxy\//,
    reason: 'demo artwork Home Assistant cannot fetch from the internet',
  },
  {
    // The baby monitor entry shows only when its two player files are served;
    // the app asks with HEAD, and a 404 is how it learns there is no baby
    // camera on this Home Assistant.
    pattern: /^HTTP 404 HEAD \/(?:webrtc\/webrtc-camera\.js|local\/bebe-live-card\.js)$/,
    reason: 'baby monitor availability probe on a Home Assistant without the baby camera',
  },
];

/** Runs in every frame before its scripts; acts only in the app frame. */
function installAppErrorHooks(frameId) {
  let isApp = false;
  try {
    isApp = Boolean(window.frameElement) && window.frameElement.id === frameId;
  } catch {
    isApp = false;
  }
  if (!isApp) return;
  const report = (kind, text) => {
    try {
      window.__casaE2eReportError(kind, String(text).slice(0, 2000));
    } catch {
      // The binding is always there before the app runs; nothing to do if not.
    }
  };
  const describe = (value) => {
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  };
  const withoutQuery = (url) => String(url ?? '').split('?')[0];
  const originalError = console.error;
  console.error = function reportingConsoleError(...args) {
    report('console.error', args.map(describe).join(' '));
    return originalError.apply(this, args);
  };
  window.addEventListener('error', (event) => {
    report('uncaught error', `${event.message} (${withoutQuery(event.filename)}:${event.lineno})`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    report('unhandled rejection', describe(event.reason));
  });
  document.addEventListener('securitypolicyviolation', (event) => {
    report('CSP violation', `${event.effectiveDirective} blocked ${withoutQuery(event.blockedURI)}`);
  });
}

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return String(url).split('?')[0];
  }
}

function isFromCasaUi(page, request) {
  const path = pathOf(request.url());
  if (path.startsWith('/casaui_static/') || path.startsWith('/api/casaui/')) return true;
  let frame;
  try {
    frame = request.frame();
  } catch {
    // A service worker's request (Home Assistant's frontend has one).
    return false;
  }
  return frame !== page.mainFrame();
}

/** Starts watching `page`; answers the list the findings are added to. Call before the page loads. */
async function watchAppErrors(page) {
  const errors = [];
  await page.exposeBinding('__casaE2eReportError', (_source, kind, text) => {
    errors.push(`${kind}: ${text}`);
  });
  await page.addInitScript(installAppErrorHooks, APP_FRAME_ID);
  page.on('response', (response) => {
    if (response.status() < 400 || !isFromCasaUi(page, response.request())) return;
    errors.push(`HTTP ${response.status()} ${response.request().method()} ${pathOf(response.url())}`);
  });
  page.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? 'failed';
    // A navigation or a fetch the app cancelled on purpose.
    if (reason.includes('ERR_ABORTED') || !isFromCasaUi(page, request)) return;
    errors.push(`request failed (${reason}) ${request.method()} ${pathOf(request.url())}`);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error' || !message.location().url.includes('ha-dashboard-builder-panel.js')) return;
    errors.push(`bridge console.error: ${message.text()}`);
  });
  return errors;
}

/** The findings not explained by KNOWN_BENIGN. */
function unexpectedErrors(errors) {
  return errors.filter((entry) => !KNOWN_BENIGN.some(({ pattern }) => pattern.test(entry)));
}

module.exports = {
  KNOWN_BENIGN,
  watchAppErrors,
  unexpectedErrors,
};
