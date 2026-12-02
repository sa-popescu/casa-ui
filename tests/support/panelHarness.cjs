// Shared helpers for the specs that run Casa UI inside the dev harness.
//
// dev-harness.html plays Home Assistant: it runs the real panel bridge from
// docs/home-assistant-panel-bridge.md with a fake `hass` that answers from a
// snapshot. The suite uses the committed, invented home in
// tests/fixtures/sample-home.json, so it needs no Home Assistant and no
// personal data. On load the dashboard generates Home from that home's areas.

const { expect } = require('@playwright/test');

const FIXTURE_PATH = '/tests/fixtures/sample-home.json';

const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  desktop: { width: 1440, height: 900 },
};

// The first visit makes Vite transform the whole app; later ones are quick.
const FIRST_LOAD_TIMEOUT = 90_000;

/**
 * Opens the harness and waits for Home.
 * Returns the frame locator of the dashboard inside the panel.
 *
 * `user` replaces the fixture's Home Assistant user (an owner by default), for
 * the permission checks. Only an owner or admin generates Home, so for anyone
 * else the helper waits for the empty Home instead of the rooms.
 */
async function openPanel(page, { viewport = VIEWPORTS.desktop, appearance, language = 'en', user } = {}) {
  await page.setViewportSize(viewport);
  if (user) {
    await page.route(`**${FIXTURE_PATH}`, async (route) => {
      const response = await route.fetch();
      const snapshot = await response.json();
      await route.fulfill({ response, json: { ...snapshot, user: { ...snapshot.user, ...user } } });
    });
  }
  const params = new URLSearchParams({ fixture: FIXTURE_PATH, language });
  if (appearance) params.set('appearance', appearance);
  await page.goto(`/dev-harness.html?${params}`);
  const app = page.frameLocator('#ha-dashboard-frame');
  await expect(app.getByTestId('compact-home')).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  const canGenerateHome = !user || user.is_owner || user.is_admin;
  if (canGenerateHome) {
    // Home is generated from the fixture's areas once the registries are read.
    await expect(app.getByRole('region', { name: 'Living room' })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  }
  return app;
}

/** The dashboard's Frame, for evaluate() inside the app document. */
async function appFrame(page) {
  const handle = await page.locator('#ha-dashboard-frame').elementHandle();
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error('The dashboard frame is not attached');
  return frame;
}

/** The harness's copy of an entity, as Home Assistant holds it. */
function harnessState(page, entityId) {
  return page.evaluate((id) => window.__harness.states[id]?.state ?? null, entityId);
}

/**
 * Goes to a destination the way a person would at this width: the sidebar
 * (labelled or rail) on tablets and desktops, the tab bar or its More sheet
 * on phones.
 */
async function navigate(app, label, { phone = false } = {}) {
  if (!phone) {
    await app.getByTestId('compact-sidebar').getByRole('button', { name: label, exact: true }).click();
    return;
  }
  const tabBar = app.getByTestId('compact-tabbar');
  const tab = tabBar.getByRole('button', { name: label, exact: true });
  if (await tab.count()) {
    await tab.click();
    return;
  }
  // "More" carries a count in its name when something inside it wants attention.
  await tabBar.getByRole('button', { name: /^More/ }).click();
  await app.getByRole('dialog', { name: 'More' }).getByRole('button', { name: label, exact: true }).click();
}

/** True when nothing on the page scrolls sideways. */
async function hasNoHorizontalOverflow(page) {
  const frame = await appFrame(page);
  return frame.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

/**
 * Unfolds a room on a phone's Home, where each room is one row until tapped.
 * On wider screens the room is never folded and nothing is clicked.
 * Returns the room's region.
 */
async function unfoldRoom(app, name) {
  const region = app.getByRole('region', { name });
  const toggle = region.locator('.cx-room-fold__toggle');
  if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  return region;
}

/**
 * Opens a setting the way a person who knows its name would: back to the
 * Settings hub, its name in the search, then the result whose accessible name
 * matches `name` (its title, then the category it is in).
 */
async function openSetting(app, query, name = new RegExp(`^${query}`)) {
  const hub = app.getByRole('heading', { level: 1, name: 'Settings' });
  const header = app.getByTestId('nested-page-header');
  for (let step = 0; step < 4; step += 1) {
    await expect(hub.or(header)).toBeVisible();
    if (await hub.isVisible()) break;
    const title = await header.getByRole('heading', { level: 1 }).textContent();
    await header.getByRole('button').first().click();
    // The page it left is gone before the next look.
    await expect(app.getByRole('heading', { level: 1, name: title ?? '', exact: true })).toHaveCount(0);
  }
  await expect(hub).toBeVisible();
  await app.getByRole('searchbox', { name: 'Search settings' }).fill(query);
  await app.getByRole('main').getByRole('button', { name }).first().click();
}

module.exports = {
  openSetting,
  FIXTURE_PATH,
  VIEWPORTS,
  FIRST_LOAD_TIMEOUT,
  openPanel,
  appFrame,
  harnessState,
  navigate,
  hasNoHorizontalOverflow,
  unfoldRoom,
};
