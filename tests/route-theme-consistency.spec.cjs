const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, appFrame } = require('./support/panelHarness.cjs');

const DESTINATIONS = [
  { label: 'Home', arrived: (app) => app.getByRole('region', { name: 'Living room' }) },
  { label: 'Rooms', arrived: (app) => app.getByTestId('rooms-page-header') },
  { label: 'Media', arrived: (app) => app.getByRole('heading', { level: 1, name: 'Media' }) },
  { label: 'Security', arrived: (app) => app.getByRole('heading', { level: 1, name: 'Security' }) },
  { label: 'Settings', arrived: (app) => app.getByRole('heading', { level: 1, name: 'Settings' }) },
];

// Reads the page's own colours, so an old page that kept a hard-coded surface
// shows up as the one dark page in Light (or the reverse).
async function readChrome(page) {
  const frame = await appFrame(page);
  return frame.evaluate(() => {
    const luminance = (color) => {
      const [r, g, b] = (color.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
      const channel = (value) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const appElement = document.querySelector('.cx-app');
    const title = Array.from(document.querySelectorAll('main h1')).find((heading) => heading.getClientRects().length > 0);
    // Home's title lies on the weather scene, and takes the scene's ink.
    const scene = document.querySelector('.cx-home-scene-slot .cx-weather-scene');
    return {
      appClass: appElement?.className ?? '',
      canvas: appElement ? luminance(getComputedStyle(appElement).backgroundColor) : null,
      title: title ? luminance(getComputedStyle(title).color) : null,
      sceneInk: scene?.getAttribute('data-ink') ?? null,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
}

function expectAppearance(chrome, appearance, label) {
  expect(chrome.appClass, label).toContain(`dashboard-theme-${appearance}`);
  expect(chrome.overflow, `${label} scrolls sideways`).toBe(false);
  // A title on the weather scene is light or dark by the scene's ink, not the appearance.
  const titleInk = chrome.sceneInk ?? (appearance === 'light' ? 'dark' : 'light');
  if (appearance === 'light') {
    expect(chrome.canvas, `${label} canvas`).toBeGreaterThan(0.6);
  } else {
    expect(chrome.canvas, `${label} canvas`).toBeLessThan(0.1);
  }
  if (chrome.title === null) return;
  if (titleInk === 'dark') expect(chrome.title, `${label} title`).toBeLessThan(0.2);
  else expect(chrome.title, `${label} title`).toBeGreaterThan(0.6);
}

// The Settings categories an owner can open, each a nested page.
const SETTINGS_SECTIONS = [
  /^Home/,
  /^Integrations and devices/,
  /^Automations and scenes/,
  /^Alerts and notifications/,
  /^People and accounts/,
  /^Look and this device/,
  /^System and maintenance/,
  /^Advanced/,
];

for (const appearance of ['light', 'dark']) {
  test(`${appearance}: every main page keeps the chosen appearance and the phone bounds`, async ({ page }) => {
    const app = await openPanel(page, { viewport: VIEWPORTS.phone, appearance });

    for (const destination of DESTINATIONS) {
      await navigate(app, destination.label, { phone: true });
      await expect(destination.arrived(app)).toBeVisible();
      expectAppearance(await readChrome(page), appearance, destination.label);
    }
  });

  test(`${appearance}: the nested Settings pages keep the chosen appearance and the phone bounds`, async ({ page }) => {
    const app = await openPanel(page, { viewport: VIEWPORTS.phone, appearance });
    await navigate(app, 'Settings', { phone: true });
    const hubHeading = app.getByRole('heading', { level: 1, name: 'Settings' });
    const nestedHeader = app.getByTestId('nested-page-header');

    for (const section of SETTINGS_SECTIONS) {
      await expect(hubHeading).toBeVisible();
      await app.getByRole('main').getByRole('button', { name: section }).click();
      await expect(nestedHeader).toBeVisible();
      expectAppearance(await readChrome(page), appearance, String(section));
      await nestedHeader.getByRole('button').first().click();
    }
  });
}
