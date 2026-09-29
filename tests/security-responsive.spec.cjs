const { test, expect } = require('@playwright/test');
const { openPanel, navigate, appFrame } = require('./support/panelHarness.cjs');

for (const viewport of [
  { width: 320, height: 700 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
]) {
  test(`Security stays inside ${viewport.width}px and keeps controls touch friendly`, async ({ page }) => {
    const app = await openPanel(page, { viewport });
    await navigate(app, 'Security', { phone: viewport.width < 768 });

    await expect(app.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    const hub = app.locator('section').filter({ hasText: 'Security hub' }).first();
    await expect(hub).toBeVisible();

    const frame = await appFrame(page);
    const measurements = await frame.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      minButtonHeight: Math.min(
        ...Array.from(document.querySelectorAll('main button'))
          .filter((button) => button.getClientRects().length > 0)
          .map((button) => button.getBoundingClientRect().height)
          .filter((height) => height > 0),
      ),
    }));

    expect(measurements.documentWidth).toBeLessThanOrEqual(measurements.viewportWidth + 1);
    expect(measurements.minButtonHeight).toBeGreaterThanOrEqual(31);

    const hubBox = await hub.boundingBox();
    expect(hubBox).not.toBeNull();
    expect(hubBox.x).toBeGreaterThanOrEqual(-1);
    expect(hubBox.x + hubBox.width).toBeLessThanOrEqual(viewport.width + 1);
  });
}
