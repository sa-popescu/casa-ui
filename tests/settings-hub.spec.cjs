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
    // What wants attention now, then the categories, administration included.
    for (const group of ['Now', 'All settings']) {
      await expect(main.getByRole('heading', { level: 2, name: group })).toBeVisible();
    }
    for (const section of [/^Home/, /^Integrations and devices/, /^People and accounts/, /^System and maintenance/, /^Advanced/]) {
      await expect(main.getByRole('button', { name: section })).toBeVisible();
    }
    expect(await hasNoHorizontalOverflow(page)).toBe(true);

    await main.getByRole('button', { name: /^System and maintenance/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'System and maintenance' })).toBeVisible();
    await main.getByRole('button', { name: /^System\s/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
    await expect(hubHeading).toBeHidden();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);

    // The nested page's header leads back to its category, then the hub.
    const header = app.getByTestId('nested-page-header');
    await header.getByRole('button').first().click();
    await expect(app.getByRole('heading', { level: 1, name: 'System and maintenance' })).toBeVisible();
    await header.getByRole('button').first().click();
    await expect(hubHeading).toBeVisible();
  });

  test(`${shell.name}: the Settings search finds an integration and opens it`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });
    const main = app.getByRole('main');
    await app.getByRole('searchbox', { name: 'Search settings' }).fill('tuya');
    await expect(main.getByRole('heading', { level: 2, name: 'Integrations' })).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await main.getByRole('button', { name: /^Tuya/ }).first().click();
    await expect(app.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
    // Opened on it, unfolded.
    await expect(main.getByText('The cloud did not answer')).toBeVisible();
  });
}
