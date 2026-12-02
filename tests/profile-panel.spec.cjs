const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate } = require('./support/panelHarness.cjs');

test('Profile is a personal desktop page without administrative settings', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  await app.getByTestId('compact-sidebar').getByRole('button', { name: 'Open profile' }).click();

  await expect(app.getByText('Preferences on this device')).toBeVisible();
  await expect(app.getByRole('button', { name: /Personal information.*Home Assistant account/ })).toBeVisible();
  await expect(app.getByRole('button', { name: /Activity and location/ })).toBeVisible();
  await expect(app.getByRole('button', { name: /Access and security/ })).toBeVisible();
  await expect(app.getByText('People and access')).toHaveCount(0);

  await app.getByRole('button', { name: /Activity and location/ }).click();
  await expect(app.getByRole('heading', { name: 'Activity and location' })).toBeVisible();
  await expect(app.getByText('Recent history')).toBeVisible();
});

test('Profile uses fullscreen drill-in navigation on mobile', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.phone });
  await app.getByRole('main').getByRole('button', { name: 'Open profile' }).click();

  await expect(app.getByText('Preferences on this device')).toBeVisible();
  const securityButton = app.getByRole('button', { name: /Access and security/ });
  await expect(securityButton).toBeVisible();
  await securityButton.click();

  await expect(app.getByRole('heading', { name: 'Access and security' })).toBeVisible();
  await expect(app.getByText('Device confirmation', { exact: true })).toBeVisible();

  await app.getByRole('button', { name: 'Back' }).first().click();
  await expect(app.getByText('Preferences on this device')).toBeVisible();
  await expect(app.getByRole('button', { name: /Access and security/ })).toBeVisible();
});

test('Settings stays useful for a household member while administration stays closed', async ({ page }) => {
  const app = await openPanel(page, {
    viewport: VIEWPORTS.desktop,
    user: { id: 'user-member', name: 'Sam Rivers', is_owner: false, is_admin: false },
  });
  await navigate(app, 'Settings');

  const main = app.getByRole('main');
  await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  for (const administrative of [/^People and accounts/, /^Integrations and devices/, /^Advanced/, /^Automations and scenes/]) {
    await expect(main.getByRole('button', { name: administrative })).toHaveCount(0);
  }
  await main.getByRole('button', { name: /^System and maintenance/ }).click();
  await expect(main.getByRole('button', { name: /^(Home Assistant )?[Cc]onnection/ })).toBeVisible();
  await expect(main.getByRole('button', { name: /^System\s/ })).toBeVisible();
  await expect(main.getByRole('button', { name: /^Casa UI configuration/ })).toHaveCount(0);

  await main.getByRole('button', { name: /^(Home Assistant )?[Cc]onnection/ }).click();
  await expect(app.getByRole('heading', { level: 1, name: /connection/i })).toBeVisible();
  await expect(app.getByRole('dialog')).toHaveCount(0);
});
