const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, hasNoHorizontalOverflow } = require('./support/panelHarness.cjs');

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
]) {
  test(`${shell.name}: the Settings hub opens a section and comes back`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });

    const main = app.getByRole('main');
    const hubHeading = app.getByRole('heading', { level: 1, name: 'Settings' });
    await expect(hubHeading).toBeVisible();
    // An owner sees the three groups, administration included.
    for (const group of ['My home', 'For me', 'Administration']) {
      await expect(main.getByRole('heading', { level: 2, name: group })).toBeVisible();
    }
    for (const section of [/^Rooms and floors/, /^People and access/, /^(Home Assistant )?[Cc]onnection/, /^Devices/, /^System/]) {
      await expect(main.getByRole('button', { name: section })).toBeVisible();
    }
    expect(await hasNoHorizontalOverflow(page)).toBe(true);

    await main.getByRole('button', { name: /^System/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
    await expect(hubHeading).toBeHidden();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);

    // The nested page's header leads back to the hub.
    await app.getByTestId('nested-page-header').getByRole('button').first().click();
    await expect(hubHeading).toBeVisible();
  });
}
