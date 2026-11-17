const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, appFrame } = require('./support/panelHarness.cjs');

// Preferences stored before the dashboard loads. The harness page and the
// dashboard frame share an origin, so the top frame writes them for both.
function storePreferences(page, preferences) {
  return page.addInitScript((stored) => {
    if (window !== window.top) return;
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
  }, preferences);
}

async function readAppearance(page) {
  const frame = await appFrame(page);
  return frame.evaluate(() => ({
    appClass: document.querySelector('.cx-app')?.className ?? '',
    rootAppearance: document.documentElement.dataset.dashboardAppearance ?? null,
    theme: localStorage.getItem('ha.dashboard.theme'),
    background: localStorage.getItem('ha.dashboard.background'),
    wallpaper: localStorage.getItem('ha.dashboard.wallpaper'),
  }));
}

test('Auto follows the device appearance', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await storePreferences(page, { 'ha.dashboard.theme': 'auto' });
  await openPanel(page, { viewport: VIEWPORTS.desktop });

  await expect.poll(async () => (await readAppearance(page)).appClass).toContain('dashboard-theme-light');
  expect((await readAppearance(page)).rootAppearance).toBe('light');

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(async () => (await readAppearance(page)).appClass).toContain('dashboard-theme-dark');
  expect((await readAppearance(page)).rootAppearance).toBe('dark');
  await expect.poll(async () => (await readAppearance(page)).background).toBe('neutral');
});

// Releases before 1.0 kept the background under ha.dashboard.wallpaper and
// had Total White, which implied Light. Since 1.11 neither is read: the
// background is Neutral and the appearance stays what the device asks for.
test('a Total White left by a release before 1.0 shows Neutral in the device appearance', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await storePreferences(page, { 'ha.dashboard.theme': 'auto', 'ha.dashboard.wallpaper': 'total-white' });
  await openPanel(page, { viewport: VIEWPORTS.desktop });

  await expect.poll(async () => (await readAppearance(page)).appClass).toContain('dashboard-theme-dark');
  await expect.poll(async () => (await readAppearance(page)).background).toBe('neutral');
  expect((await readAppearance(page)).theme).toBe('auto');
  // Left where it is, read by nothing.
  expect((await readAppearance(page)).wallpaper).toBe('total-white');
});

test('Rooms content surfaces follow the resolved appearance through semantic tokens', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await storePreferences(page, { 'ha.dashboard.theme': 'auto' });
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  await navigate(app, 'Rooms');

  const surface = app.locator('.rooms-surface').first();
  await expect(surface).toBeVisible();
  const lightBorder = await surface.evaluate((element) => getComputedStyle(element).borderColor);

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(async () => (await readAppearance(page)).rootAppearance).toBe('dark');
  await expect.poll(() => surface.evaluate((element) => getComputedStyle(element).borderColor)).not.toBe(lightBorder);
});

test('tiles and the device detail follow the resolved appearance', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await storePreferences(page, { 'ha.dashboard.theme': 'auto' });
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });

  const kitchen = app.getByRole('region', { name: 'Kitchen' });
  const tileName = kitchen.locator('.cx-tile__name').first();
  const lightText = await tileName.evaluate((element) => getComputedStyle(element).color);

  await kitchen.getByRole('button', { name: /^Kettle, / }).click();
  const sheet = app.getByRole('dialog', { name: 'Kettle' });
  await expect(sheet).toBeVisible();
  const lightSurface = await sheet.evaluate((element) => getComputedStyle(element).backgroundColor);

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => sheet.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(lightSurface);
  await expect.poll(() => tileName.evaluate((element) => getComputedStyle(element).color)).not.toBe(lightText);
});

// ── Quarantined ────────────────────────────────────────────────────────────
// The tests below target the pre-compact dashboard (Demo mode, .dashboard-shell,
// the canvas Builder). They are kept, skipped, until they are deleted.

function installCompletedDemo(page, preferences = {}) {
  return page.addInitScript((stored) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('ha.dashboard.setupJourney.v2', JSON.stringify({
      version: 2,
      phase: 'done',
      mode: 'demo',
      updatedAt: Date.now(),
    }));
    localStorage.setItem('ha.dashboard.runtimeMode.v1', 'demo');
    localStorage.setItem('ha.dashboard.onboarding.welcome.v1', 'done');
    localStorage.setItem('ha.dashboard.onboarding.context.v1', 'done');
    if (stored.theme) localStorage.setItem('ha.dashboard.theme', stored.theme);
    if (stored.background) localStorage.setItem('ha.dashboard.wallpaper', stored.background);
  }, preferences);
}

test('dashboard cards resolve their own semantic text without global Light overrides', async ({ page }) => {
  test.skip(true, 'Replaced: Home draws compact tiles instead of sensor cards, covered by "tiles and the device detail follow the resolved appearance".');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: 'light' });
  await installCompletedDemo(page, { theme: 'auto' });
  await page.goto('/home');

  const title = page.locator('.sensor-card__title').first();
  await expect(title).toBeVisible();
  const lightText = await title.evaluate((element) => getComputedStyle(element).color);
  await expect.poll(() => page.evaluate(() => {
    const styles = Array.from(document.styleSheets).flatMap((sheet) => {
      try {
        return Array.from(sheet.cssRules, (rule) => rule.cssText);
      } catch {
        return [];
      }
    });
    return styles.some((rule) => rule.includes('.dashboard-theme-light [class*='));
  })).toBe(false);

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => title.evaluate((element) => getComputedStyle(element).color)).not.toBe(lightText);
});
