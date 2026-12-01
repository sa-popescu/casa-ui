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

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
]) {
  test(`${shell.name}: the add-ons are managed inside Casa UI`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });
    const main = app.getByRole('main');
    const header = app.getByTestId('nested-page-header');
    await main.getByRole('button', { name: /^Home Assistant/ }).click();
    await main.getByRole('button', { name: /^Add-ons/ }).click();

    await expect(app.getByRole('heading', { level: 1, name: 'Add-ons' })).toBeVisible();
    // The one with an update comes first.
    await expect(main.getByRole('listitem').first()).toContainText('Mosquitto broker');
    await expect(main.getByRole('listitem').first()).toContainText('Update to 6.5.1');
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-6-addons`);

    await main.getByRole('button', { name: /^Mosquitto broker/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Mosquitto broker' })).toBeVisible();
    await main.getByRole('switch', { name: 'Restart it if it stops' }).click();
    await expect(main.getByRole('switch', { name: 'Restart it if it stops' })).toHaveAttribute('aria-checked', 'false');
    // A configuration the Supervisor refuses says why.
    const config = main.getByRole('textbox');
    await config.fill('{"require_certificate": false}');
    await main.getByRole('button', { name: 'Save' }).click();
    await expect(main.getByText(/Missing option 'logins'/)).toBeVisible();
    await config.fill('{"logins": [], "require_certificate": true}');
    await main.getByRole('button', { name: 'Save' }).click();
    await expect(main.getByText('Configuration saved. Restart the add-on to apply it.')).toBeVisible();
    await main.getByRole('button', { name: 'Show the log' }).click();
    await expect(main.getByText(/Listening on port 1883/)).toBeVisible();
    await main.getByRole('button', { name: 'Update', exact: true }).click();
    await expect(main.getByText(/Mosquitto broker is updating in the background/)).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-7-addon`);
    await header.getByRole('button').first().click();

    // Its web interface opens inside Casa UI.
    await main.getByRole('button', { name: /^Studio Code Server/ }).click();
    await main.getByRole('button', { name: 'Open its interface' }).click();
    await expect(app.locator('iframe[src="/api/hassio_ingress/dev-harness/"]')).toHaveCount(1);
    await header.getByRole('button').first().click();
    await expect(app.getByRole('heading', { level: 1, name: 'Studio Code Server' })).toBeVisible();
    await header.getByRole('button').first().click();

    await main.getByRole('button', { name: /^Add-on store/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Add-on store' })).toBeVisible();
    await main.getByRole('searchbox').fill('z-wave');
    await expect(main.getByRole('listitem')).toHaveCount(1);
    await main.getByRole('button', { name: 'Install' }).click();
    await expect(main.getByText(/Z-Wave JS is installing in the background/)).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-8-store`);
    await header.getByRole('button').first().click();
    await expect(app.getByRole('heading', { level: 1, name: 'Add-ons' })).toBeVisible();
  });
}

test("a member is not offered Home Assistant's settings", async ({ page }) => {
  const app = await openPanel(page, { user: { is_admin: false, is_owner: false } });
  await navigate(app, 'Settings');
  await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(app.getByRole('main').getByRole('button', { name: /^Home Assistant\b(?! connection)/ })).toHaveCount(0);
});
