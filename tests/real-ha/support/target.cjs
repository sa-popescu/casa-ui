// Where the real Home Assistant suite runs, and the few things that differ
// between the two places:
//
//   real (default)   the Home Assistant provision.cjs prepared, at
//                    CASAUI_E2E_HA_URL (http://localhost:8123 in CI);
//   harness          dev-harness.html on the Vite dev server, with
//                    CASAUI_E2E_TARGET=harness. It runs the same specs without
//                    Docker, to check the specs themselves; what needs the real
//                    integration (the TV relay, the store, the HA log) is
//                    skipped there.
//
// In both, the app is the iframe #ha-dashboard-frame that the panel bridge
// creates. In Home Assistant the bridge itself runs in the iframe Home
// Assistant makes for an embedded custom panel, inside <ha-panel-custom>.

const { expect } = require('@playwright/test');
const { connectWebSocket, haJson, haOrigin, haRequest, hassTokensEntry, refreshAccessToken } = require('./haApi.cjs');
const { haBaseUrl, readAuth, readSetup } = require('./stateFiles.cjs');

const TARGET_KIND = process.env.CASAUI_E2E_TARGET === 'harness' ? 'harness' : 'real';
const HARNESS_PORT = Number(process.env.PORT || 3000);
const APP_FRAME_ID = 'ha-dashboard-frame';
// Home Assistant's frontend, then the panel, then Casa UI and its first
// generated Home: generous on a cold CI runner.
const FIRST_LOAD_TIMEOUT = 90_000;
const IN_ACTIONS = process.env.GITHUB_ACTIONS === 'true';

// The invented home of dev-harness.html (tests/fixtures/sample-home.json):
// its rooms, how many tiles each has at least, and a device alone in its room.
const HARNESS_SCENARIO = Object.freeze({
  rooms: [
    { name: 'Living room', minTiles: 3 },
    { name: 'Kitchen', minTiles: 1 },
    { name: 'Bedroom', minTiles: 2 },
    { name: 'Hallway', minTiles: 2 },
  ],
  toggle: { entityId: 'switch.kettle', roomName: 'Kitchen' },
});

function targetKind() {
  return TARGET_KIND;
}

function targetBaseUrl() {
  return TARGET_KIND === 'harness' ? `http://127.0.0.1:${HARNESS_PORT}` : haOrigin(haBaseUrl());
}

/**
 * Casa UI's own marks of a finished first run, as dev-harness.html sets them:
 * the suite checks the installed app, not its onboarding.
 */
function appSetupDoneEntries() {
  return {
    'ha.dashboard.setupJourney.v2': JSON.stringify({ version: 2, phase: 'done', mode: 'real', updatedAt: Date.now() }),
    'ha.dashboard.runtimeMode.v1': 'real',
    'ha.dashboard.onboarding.welcome.v1': 'done',
    'ha.dashboard.onboarding.context.v1': 'done',
  };
}

/**
 * Runs in the browser before Home Assistant's frontend: signs it in with the
 * given tokens (localStorage.hassTokens) and marks Casa UI's setup as done.
 * Only in the top document of Home Assistant's origin; the frames below it
 * share that storage.
 */
function seedHomeAssistantStorage({ origin, hassTokens, appEntries }) {
  if (window.location.origin !== origin || window !== window.top) return;
  try {
    window.localStorage.setItem('hassTokens', JSON.stringify(hassTokens));
    for (const [key, value] of Object.entries(appEntries)) window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: Home Assistant then shows its login form and the
    // test fails waiting for Casa UI, with a screenshot of that form.
  }
}

/**
 * The stored tokens normally sign the frontend in. Should a Home Assistant
 * release read them differently, it shows its login form instead; the owner
 * then signs in there (the browser is en-US, so is the form), and the run
 * says so in its log.
 */
async function signInIfAsked(page, auth) {
  const loginPage = page.locator('ha-authorize');
  const panel = page.locator('ha-panel-custom iframe');
  await expect(loginPage.or(panel), 'Home Assistant shows the panel or its login form').toBeVisible({
    timeout: FIRST_LOAD_TIMEOUT,
  });
  if (!(await loginPage.isVisible())) return;
  console.warn('The injected hassTokens did not sign Home Assistant in; using the login form (see seedHomeAssistantStorage).');
  await page.getByLabel('Username').fill(auth.username);
  await page.getByLabel('Password').fill(auth.password);
  await page.getByRole('button', { name: /log in/i }).click();
}

function createRealTarget() {
  const setup = readSetup();
  const auth = readAuth();
  const baseUrl = setup.baseUrl;
  const token = auth.longLivedToken;

  return {
    kind: 'real',
    isRealHa: true,
    baseUrl,
    haVersion: setup.haVersion,
    scenario: {
      rooms: setup.rooms.map((room) => ({ name: room.name, minTiles: room.minTiles })),
      toggle: setup.toggle,
    },

    /** Opens /casaui signed in as the owner; answers the app's FrameLocator once Home is on screen. */
    async openCasaUi(page) {
      const tokens = await refreshAccessToken(baseUrl, auth.refreshToken, auth.clientId);
      // Masked in case a report ever prints it; it dies with the CI job's Home Assistant.
      if (IN_ACTIONS) console.log(`::add-mask::${tokens.access_token}`);
      await page.addInitScript(seedHomeAssistantStorage, {
        origin: baseUrl,
        hassTokens: hassTokensEntry({
          baseUrl,
          accessToken: tokens.access_token,
          refreshToken: auth.refreshToken,
          expiresIn: tokens.expires_in,
        }),
        appEntries: appSetupDoneEntries(),
      });
      await page.goto('/casaui');
      await signInIfAsked(page, auth);
      const app = page.frameLocator('ha-panel-custom iframe').frameLocator(`#${APP_FRAME_ID}`);
      await expect(app.getByTestId('compact-home'), 'Casa UI inside the Home Assistant panel').toBeVisible({
        timeout: FIRST_LOAD_TIMEOUT,
      });
      return app;
    },

    /** The app iframe element, for its src. */
    appFrameElement(page) {
      return page.frameLocator('ha-panel-custom iframe').locator(`#${APP_FRAME_ID}`);
    },

    /** The entity's state as Home Assistant holds it (REST). */
    async entityState(_page, entityId) {
      const state = await haJson(baseUrl, `/api/states/${encodeURIComponent(entityId)}`, { token });
      return state.state;
    },

    /** A REST GET with the owner's long-lived token. */
    api(path) {
      return haJson(baseUrl, path, { token });
    },

    /** A file Home Assistant serves without authentication, as text. */
    async fetchText(path) {
      const answer = await haRequest(baseUrl, path);
      if (!answer.ok) throw new Error(`GET ${path} answered HTTP ${answer.status}`);
      return typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    },

    /** Home Assistant's websocket API as the owner. Close it when done. */
    connect() {
      return connectWebSocket(baseUrl, token);
    },
  };
}

function createHarnessTarget() {
  return {
    kind: 'harness',
    isRealHa: false,
    baseUrl: targetBaseUrl(),
    haVersion: null,
    scenario: HARNESS_SCENARIO,

    async openCasaUi(page) {
      // The harness passes `language` as Home Assistant's locale.
      const params = new URLSearchParams({ fixture: '/tests/fixtures/sample-home.json', language: 'ro' });
      await page.goto(`/dev-harness.html?${params}`);
      const app = page.frameLocator(`#${APP_FRAME_ID}`);
      await expect(app.getByTestId('compact-home'), 'Casa UI inside the dev harness').toBeVisible({
        timeout: FIRST_LOAD_TIMEOUT,
      });
      return app;
    },

    appFrameElement(page) {
      return page.locator(`#${APP_FRAME_ID}`);
    },

    entityState(page, entityId) {
      return page.evaluate((id) => window.__harness.states[id]?.state ?? null, entityId);
    },
  };
}

function createTarget() {
  return TARGET_KIND === 'harness' ? createHarnessTarget() : createRealTarget();
}

/** The app's Frame (for evaluate), found by its iframe's id at any depth. */
async function appFrame(page) {
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const element = await frame.frameElement().catch(() => null);
    if (element && (await element.getAttribute('id')) === APP_FRAME_ID) return frame;
  }
  throw new Error(`The Casa UI frame (#${APP_FRAME_ID}) is not on the page`);
}

/**
 * Sends websocket commands the way the app does: as ha-panel-call-api
 * messages from the app frame to the panel bridge, which checks them against
 * its allow-list and passes them to Home Assistant. Answers a short summary
 * of each result (never a whole document).
 */
async function callThroughBridge(page, messages, { timeoutMs = 15_000 } = {}) {
  const frame = await appFrame(page);
  return frame.evaluate(
    async ({ messages: list, timeoutMs: limit }) => {
      const summarize = (result) => {
        if (!result || typeof result !== 'object') return result ?? null;
        return {
          document: result.document,
          hasValue: 'value' in result ? result.value !== null : undefined,
          revision: result.revision,
          available: result.available,
          reason: result.reason,
          stationCount: Array.isArray(result.stations) ? result.stations.length : undefined,
        };
      };
      const answers = [];
      for (const message of list) {
        // The bridge's REQUEST_ID shape: ha-panel-call-api-<10+ digits>-<[a-z0-9]+>.
        const requestId = `ha-panel-call-api-${Date.now()}-e2e${Math.random().toString(36).slice(2, 10)}`;
        const answer = await new Promise((resolve) => {
          const onMessage = (event) => {
            const data = event.data;
            if (event.source !== window.parent || !data || data.type !== 'ha-panel-call-api-result') return;
            if (data.requestId !== requestId) return;
            clearTimeout(timer);
            window.removeEventListener('message', onMessage);
            resolve({ ok: data.ok === true, error: data.error ?? null, result: summarize(data.result) });
          };
          const timer = setTimeout(() => {
            window.removeEventListener('message', onMessage);
            resolve({ timedOut: true });
          }, limit);
          window.addEventListener('message', onMessage);
          window.parent.postMessage({ type: 'ha-panel-call-api', requestId, message }, window.location.origin);
        });
        answers.push({ type: message.type, document: message.document, ...answer });
      }
      return answers;
    },
    { messages, timeoutMs },
  );
}

module.exports = {
  APP_FRAME_ID,
  FIRST_LOAD_TIMEOUT,
  HARNESS_SCENARIO,
  targetKind,
  targetBaseUrl,
  createTarget,
  appFrame,
  callThroughBridge,
};
