const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, hasNoHorizontalOverflow } = require('./support/panelHarness.cjs');

// Home Assistant's own settings inside Casa UI, against the harness's invented
// installation (dev-harness.html, haAdmin). SHOTS=<dir> also saves a picture
// of each page, to look at.
const SHOTS = process.env.SHOTS;

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
]) {
  test(`${shell.name}: Home Assistant's settings open from Settings and lead back`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });
    const main = app.getByRole('main');
    await main.getByRole('button', { name: /^Home Assistant/ }).click();

    await expect(app.getByRole('heading', { level: 1, name: 'Home Assistant' })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Integrations.*1 not working/ })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Add-ons/ })).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-1-hub`);

    // The integrations: the one that does not work comes first.
    await main.getByRole('button', { name: /^Integrations/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
    const first = main.getByRole('listitem').first();
    await expect(first).toContainText('Tuya');
    await first.getByRole('button').first().click();
    await expect(first).toContainText('The cloud did not answer');
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-2-integrations`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await main.getByRole('button', { name: /^Repairs/ }).click();
    await expect(main.getByText('The Zigbee coordinator firmware is old')).toBeVisible();
    await shot(page, `${shell.name}-3-repairs`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await main.getByRole('button', { name: /^Notifications/ }).click();
    await expect(main.getByText('Login attempt failed')).toBeVisible();
    await main.getByRole('button', { name: 'Dismiss all' }).click();
    await expect(main.getByText('No notifications.')).toBeVisible();
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await main.getByRole('button', { name: /^Errors and warnings/ }).click();
    await expect(main.getByText('Error fetching tuya data: The cloud did not answer')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-4-log`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await main.getByRole('button', { name: /^Backups/ }).click();
    await expect(main.getByText('Before the Zigbee update')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-5-backups`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();
    await app.getByTestId('nested-page-header').getByRole('button').first().click();
    await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });
}

test("a member is not offered Home Assistant's settings", async ({ page }) => {
  const app = await openPanel(page, { user: { is_admin: false, is_owner: false } });
  await navigate(app, 'Settings');
  await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(app.getByRole('main').getByRole('button', { name: /^Home Assistant\b(?! connection)/ })).toHaveCount(0);
});
