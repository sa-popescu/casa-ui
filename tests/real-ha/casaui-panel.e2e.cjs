// Casa UI inside a real Home Assistant: the integration, the panel bridge and
// the app together, installed the way the house has them.
//
// The Home Assistant is the one .github/workflows/real-ha-e2e.yml starts and
// provision.cjs prepares: the demo integration, Romanian as the server
// language, three rooms of demo devices, the owner signed in. With
// CASAUI_E2E_TARGET=harness the same specs run against dev-harness.html, and
// what needs the real integration is skipped (see support/target.cjs).
//
// The tests share one Home Assistant and run in order: the first visit
// generates Home, the later ones find it saved.

const { test, expect } = require('./support/fixtures.cjs');
const { appFrame, callThroughBridge } = require('./support/target.cjs');
const {
  distCacheKey,
  readBridgeFromDocs,
  readDistText,
  releaseVersions,
  sameText,
} = require('./support/buildInfo.cjs');

// The copy the specs read. The browser runs in en-US (playwright.config.cjs),
// so Romanian on screen means the app followed Home Assistant's language.
const RO = {
  homeTitle: 'Acasă',
  mediaTitle: 'Media',
  settingsTitle: 'Setări',
  tvNotInstalled: 'Add-on-ul DigiTV nu e instalat în Home Assistant.',
};
const SHARED_DOCUMENTS = ['shared_house', 'dashboard_revisions', 'app_configurations'];
// Home is generated once the registries are read, then saved to the store.
const GENERATION_TIMEOUT = 60_000;
// What casaui/radio/stations answers without Music Assistant (radio.py).
const RADIO_UNAVAILABLE = 'Music Assistant is not set up or not running.';

test.describe.configure({ mode: 'serial' });

test('the integration is loaded and serves this build', async ({ target }) => {
  test.skip(!target.isRealHa, 'Needs a real Home Assistant');
  const { packageVersion, manifestVersion } = releaseVersions();
  expect(manifestVersion, 'manifest.json and package.json name the same release').toBe(packageVersion);

  const entries = await target.api('/api/config/config_entries/entry?domain=casaui');
  expect(entries.map((entry) => entry.state), 'the Casa UI config entry').toEqual(['loaded']);

  // The bridge module the panel loads is the one documented in
  // docs/home-assistant-panel-bridge.md, and the app is this build.
  const bridge = await target.fetchText('/casaui_static/ha-dashboard-builder-panel.js');
  expect(sameText(bridge, readBridgeFromDocs()), 'the served panel bridge matches the docs').toBe(true);
  const index = await target.fetchText('/casaui_static/index.html');
  expect(sameText(index, readDistText('index.html')), 'the served index.html is dist/index.html').toBe(true);
});

test('Home is generated from the demo devices, in the language of Home Assistant', async ({ page, target }) => {
  const app = await target.openCasaUi(page);
  const frame = await appFrame(page);

  expect(await frame.evaluate(() => document.documentElement.lang), 'the app language').toBe('ro');
  await expect(app.getByRole('heading', { level: 1, name: RO.homeTitle })).toBeVisible();

  for (const room of target.scenario.rooms) {
    const region = app.getByRole('region', { name: room.name, exact: true });
    await expect(region, `the ${room.name} room on Home`).toBeVisible({ timeout: GENERATION_TIMEOUT });
    await expect
      .poll(() => region.locator('.cx-tile').count(), { message: `tiles in ${room.name}` })
      .toBeGreaterThanOrEqual(room.minTiles);
  }

  if (!target.isRealHa) return;

  // The panel opened this very build: its URL carries the integration's
  // cache key, derived from dist/index.html and the bridge.
  const { manifestVersion } = releaseVersions();
  await expect(target.appFrameElement(page)).toHaveAttribute(
    'src',
    new RegExp(`/casaui_static/index\\.html\\?v=${distCacheKey(manifestVersion).replace(/\./g, '\\.')}$`),
  );

  // The generated Home went through casaui/config/set into the integration's store.
  const socket = await target.connect();
  try {
    await expect
      .poll(async () => (await socket.call({ type: 'casaui/config/get', document: 'shared_house' })).revision, {
        message: 'revision of the shared_house document',
        timeout: GENERATION_TIMEOUT,
      })
      .toBeGreaterThanOrEqual(1);
  } finally {
    socket.close();
  }
});

test('a tile switches its light in Home Assistant and opens the detail', async ({ page, target }) => {
  const app = await target.openCasaUi(page);
  const { toggle } = target.scenario;
  const room = app.getByRole('region', { name: toggle.roomName, exact: true });
  const tile = room.locator('.cx-tile:has(.cx-tile__icon[aria-pressed])').first();
  const toggleButton = tile.locator('.cx-tile__icon');
  await expect(toggleButton, `the switchable tile in ${toggle.roomName}`).toBeVisible({ timeout: GENERATION_TIMEOUT });

  const initial = await target.entityState(page, toggle.entityId);
  const switched = initial === 'on' ? 'off' : 'on';
  for (const expected of [switched, initial]) {
    await toggleButton.click();
    await expect
      .poll(() => target.entityState(page, toggle.entityId), {
        message: `${toggle.entityId} in Home Assistant`,
        timeout: 15_000,
      })
      .toBe(expected);
    // The new state came back through the bridge to the tile.
    await expect(toggleButton).toHaveAttribute('aria-pressed', String(expected === 'on'));
  }

  await tile.locator('.cx-tile__body').click();
  const detail = app.getByTestId('compact-device-detail');
  await expect(detail).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
});

test('Rooms, Media and Settings open from the navigation', async ({ page, target }) => {
  const app = await target.openCasaUi(page);
  const sidebar = app.getByTestId('compact-sidebar');

  await sidebar.locator('[data-nav-id="rooms"]').click();
  await expect(app.getByTestId('rooms-page-header')).toBeVisible();

  await sidebar.locator('[data-nav-id="media"]').click();
  await expect(app.getByRole('heading', { level: 1, name: RO.mediaTitle })).toBeVisible();

  await sidebar.locator('[data-nav-id="settings"]').click();
  await expect(app.getByRole('heading', { level: 1, name: RO.settingsTitle })).toBeVisible();
});

test('TV says the DigiTV add-on is not installed', async ({ page, target }) => {
  test.skip(!target.isRealHa, 'The harness has no TV relay');
  const app = await target.openCasaUi(page);

  await app.getByTestId('compact-sidebar').locator('[data-nav-id="tv"]').click();
  await expect(app.getByTestId('tv-page')).toBeVisible();
  await expect(app.getByText(RO.tvNotInstalled)).toBeVisible();
});

test('the panel bridge passes the casaui commands the app sends', async ({ page, target }) => {
  await target.openCasaUi(page);
  const answers = await callThroughBridge(page, [
    { type: 'casaui/radio/stations' },
    { type: 'casaui/tv/session' },
    ...SHARED_DOCUMENTS.map((document) => ({ type: 'casaui/config/get', document })),
    // The account's sidebar choice, read on every start (useAccountSidebarPreference).
    { type: 'frontend/get_user_data', key: 'casaui_shell' },
  ]);
  const label = (answer) => [answer.type, answer.document].filter(Boolean).join(' ');

  for (const answer of answers) {
    expect(answer.timedOut, `${label(answer)}: answered`).toBeFalsy();
    if (!answer.ok) {
      expect(answer.error, `${label(answer)}: allowed by the bridge`).not.toMatch(/not allowed/);
      expect(answer.error, `${label(answer)}: registered in Home Assistant`).not.toBe('Unknown command.');
    }
  }
  for (const answer of answers.filter((entry) => entry.type === 'casaui/config/get')) {
    expect(answer, `${label(answer)}: read`).toMatchObject({ ok: true, result: { document: answer.document } });
  }
  const sidebarPreference = answers.find((answer) => answer.type === 'frontend/get_user_data');
  expect(sidebarPreference, 'frontend/get_user_data casaui_shell: read').toMatchObject({ ok: true });

  if (!target.isRealHa) return;
  const [radio, tv] = answers;
  // Radio needs Music Assistant, which this Home Assistant does not have.
  if (!radio.ok) expect(radio.error).toBe(RADIO_UNAVAILABLE);
  expect(tv).toMatchObject({ ok: true, result: { available: false, reason: 'not_installed' } });
});

test("the casaui websocket commands answer on Home Assistant's own websocket", async ({ target }) => {
  test.skip(!target.isRealHa, 'Needs a real Home Assistant');
  const socket = await target.connect();
  try {
    const stations = await socket.send({ type: 'casaui/radio/stations' });
    if (stations.success) expect(Array.isArray(stations.result.stations)).toBe(true);
    else expect(stations.error?.code, 'casaui/radio/stations without Music Assistant').toBe('radio_unavailable');

    // The schema is checked before Music Assistant is looked for.
    const favorite = await socket.send({ type: 'casaui/radio/favorite', uri: 'library://radio/1', favorite: true });
    expect(favorite.error?.code, 'casaui/radio/favorite without Music Assistant').toBe('radio_unavailable');

    expect(await socket.call({ type: 'casaui/tv/session' })).toEqual({ available: false, reason: 'not_installed' });

    for (const document of SHARED_DOCUMENTS) {
      const snapshot = await socket.call({ type: 'casaui/config/get', document });
      expect(Object.keys(snapshot).sort(), `casaui/config/get ${document}`).toEqual(
        ['document', 'fingerprint', 'revision', 'updated_at', 'value'].sort(),
      );
      expect(snapshot.document).toBe(document);
    }

    // A write based on a fingerprint the store never had is a conflict, and
    // changes nothing: compare-and-set is wired without touching the house.
    const before = await socket.call({ type: 'casaui/config/get', document: 'shared_house' });
    const outcome = await socket.call({
      type: 'casaui/config/set',
      document: 'shared_house',
      value: null,
      expected_fingerprint: '0'.repeat(64),
    });
    expect(outcome.status).toBe('conflict');
    const after = await socket.call({ type: 'casaui/config/get', document: 'shared_house' });
    expect(after.fingerprint).toBe(before.fingerprint);
  } finally {
    socket.close();
  }
});
