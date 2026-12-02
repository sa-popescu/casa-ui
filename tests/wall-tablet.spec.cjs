const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, harnessState, navigate } = require('./support/panelHarness.cjs');

// Wall tablet mode (Settings, For me): the screensaver after the idle delay,
// its quick buttons, the long press that guards edit mode, and the last known
// home kept through an outage and a reload. The browser clock is installed so
// the one-minute idle delay passes in an instant.

const LANDSCAPE = { width: 1280, height: 800 };
const SETTINGS_KEY = 'casaui.wallTablet.v1';

function tabletSettings(patch = {}) {
  return {
    enabled: true,
    idleMinutes: 1,
    nightMode: 'off',
    nightStart: '23:00',
    nightEnd: '07:00',
    motionEntityId: null,
    showWeather: true,
    showIndoor: true,
    showAttention: true,
    showBabyButton: false,
    quickEntityIds: ['light.ceiling_lamp'],
    largeTiles: true,
    ...patch,
  };
}

// The harness and the dashboard in its iframe share this origin's storage.
async function presetTabletMode(page, settings) {
  await page.addInitScript(
    ([key, value]) => {
      if (window.parent === window) window.localStorage.setItem(key, value);
    },
    [SETTINGS_KEY, JSON.stringify(settings)],
  );
}

// Home Assistant's own websocket drops: the panel reports it to the dashboard.
// The panel element has no hass getter, so the last hass it was given is read
// from its field; the states stay what they were.
async function dropHomeAssistant(page) {
  await page.evaluate(() => {
    const { panel } = window.__harness;
    panel.hass = { ...panel._hass, connected: false };
  });
}

test('This device (Devices, reached from Settings) turns wall tablet mode on', async ({ page }) => {
  const app = await openPanel(page, { viewport: LANDSCAPE });
  await navigate(app, 'Settings');
  await app.getByRole('button', { name: /^Look and this device/ }).click();
  await app.getByRole('button', { name: /^This device/ }).click();
  await expect(app.getByTestId('this-device-page')).toBeVisible();

  const settingsPage = app.getByTestId('wall-tablet-settings');
  await expect(settingsPage).toBeVisible();
  const toggle = settingsPage.getByRole('switch', { name: 'Wall tablet' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await settingsPage.getByRole('radio', { name: '5 minutes' }).click();

  const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? '{}'), SETTINGS_KEY);
  expect(stored).toMatchObject({ enabled: true, idleMinutes: 5 });

  // The bigger tiles apply at once.
  await expect(app.locator('.cx-app')).toHaveAttribute('data-tablet-tiles', 'large');
});

test('Home asks for a long press before editing while the mode is on', async ({ page }) => {
  await presetTabletMode(page, tabletSettings());
  const app = await openPanel(page, { viewport: LANDSCAPE });
  const edit = app.getByTestId('compact-home').getByRole('button', { name: 'Edit', exact: true });

  // A tap only explains.
  await edit.click();
  await expect(app.getByText('Hold the button for a second to start editing.').first()).toBeVisible();
  await expect(app.getByRole('toolbar', { name: /edit/i })).toHaveCount(0);

  // A long press starts editing.
  const box = await edit.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1_000);
  await page.mouse.up();
  await expect(app.getByRole('button', { name: 'Done' })).toBeVisible();
});

test('the screensaver comes after the idle delay, runs a quick button and wakes on a tap', async ({ page }) => {
  await page.clock.install();
  await presetTabletMode(page, tabletSettings());
  const app = await openPanel(page, { viewport: LANDSCAPE });
  await expect(app.getByRole('region', { name: 'Kitchen' })).toBeVisible();

  await page.clock.fastForward('01:05');
  const screensaver = app.getByRole('dialog', { name: 'Screensaver' });
  await expect(screensaver).toBeVisible();
  await expect(screensaver.locator('time')).toHaveText(/\d{1,2}:\d{2}/);
  await expect(screensaver).toContainText('outside');
  await expect(screensaver).toContainText('Tap the screen to continue');

  // A quick button works without waking the screen.
  const before = await harnessState(page, 'light.ceiling_lamp');
  await screensaver.getByRole('button', { name: /Ceiling lamp$/ }).click();
  await expect.poll(() => harnessState(page, 'light.ceiling_lamp')).not.toBe(before);
  await expect(screensaver).toBeVisible();

  // A tap anywhere else brings the page back as it was.
  await screensaver.click({ position: { x: 20, y: 20 } });
  await expect(screensaver).toBeHidden();
  await expect(app.getByRole('region', { name: 'Kitchen' })).toBeVisible();
});

test('during an outage the last states stay, marked with their age, with the switches off', async ({ page }) => {
  await presetTabletMode(page, tabletSettings());
  const app = await openPanel(page, { viewport: LANDSCAPE });
  const kitchen = app.getByRole('region', { name: 'Kitchen' });
  await expect(kitchen.getByRole('button', { name: 'Turn on Kettle' })).toBeVisible();

  await dropHomeAssistant(page);
  // The connection banner carries the age of what is on screen.
  await expect(app.getByRole('alert')).toContainText('Data from less than a minute ago', { timeout: 15_000 });
  await expect(kitchen.getByRole('button', { name: /^Kettle, Off/ })).toBeVisible();
  await expect(kitchen.getByRole('button', { name: 'Turn on Kettle' })).toHaveCount(0);
});

test('a reload without Home Assistant shows the last known home at once, marked as old', async ({ page }) => {
  await presetTabletMode(page, tabletSettings());
  const app = await openPanel(page, { viewport: LANDSCAPE });
  await expect(app.getByRole('region', { name: 'Kitchen' })).toBeVisible();
  // The first snapshot is taken a few seconds after Home Assistant answers.
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('casaui.lastKnownHome.v1') !== null), { timeout: 15_000 })
    .toBe(true);

  // The dashboard on its own, with no Home Assistant to answer.
  await page.goto('/');
  await expect(page.getByTestId('compact-home')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('stale-data-marker')).toContainText(/Data from/);
  const kitchen = page.getByRole('region', { name: 'Kitchen' });
  await expect(kitchen.getByRole('button', { name: /^Kettle, Off/ })).toBeVisible();
  await expect(kitchen.getByRole('button', { name: 'Turn on Kettle' })).toHaveCount(0);
});

test('phone: the screensaver fits and wakes on a key', async ({ page }) => {
  await page.clock.install();
  await presetTabletMode(page, tabletSettings({ quickEntityIds: [] }));
  const app = await openPanel(page, { viewport: VIEWPORTS.phone });
  await page.clock.fastForward('01:05');
  const screensaver = app.getByRole('dialog', { name: 'Screensaver' });
  await expect(screensaver).toBeVisible();
  await page.keyboard.press('Space');
  await expect(screensaver).toBeHidden();
});
