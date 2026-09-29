const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, hasNoHorizontalOverflow } = require('./support/panelHarness.cjs');

// Where each destination has arrived, by what a person sees first there.
const DESTINATIONS = [
  { label: 'Rooms', arrived: (app) => app.getByTestId('rooms-page-header') },
  { label: 'Media', arrived: (app) => app.getByRole('heading', { level: 1, name: 'Media' }) },
  { label: 'Security', arrived: (app) => app.getByRole('heading', { level: 1, name: 'Security' }) },
  { label: 'Settings', arrived: (app) => app.getByRole('heading', { level: 1, name: 'Settings' }) },
  { label: 'Home', arrived: (app) => app.getByRole('region', { name: 'Living room' }) },
];

const SHELLS = [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false, sidebarVariant: 'sidebar' },
  { name: 'tablet', viewport: VIEWPORTS.tablet, phone: false, sidebarVariant: 'rail' },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true, sidebarVariant: null },
];

for (const shell of SHELLS) {
  test(`${shell.name}: one navigation reaches every main page`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });

    // One navigation per screen size: the labelled sidebar, the icon rail or
    // the tab bar, never two at once.
    if (shell.phone) {
      await expect(app.getByTestId('compact-tabbar')).toBeVisible();
      await expect(app.getByTestId('compact-sidebar')).toHaveCount(0);
    } else {
      await expect(app.getByTestId('compact-sidebar')).toHaveAttribute('data-variant', shell.sidebarVariant);
      await expect(app.getByTestId('compact-tabbar')).toHaveCount(0);
    }
    expect(await hasNoHorizontalOverflow(page)).toBe(true);

    for (const destination of DESTINATIONS) {
      await navigate(app, destination.label, { phone: shell.phone });
      await expect(destination.arrived(app)).toBeVisible();
      expect(await hasNoHorizontalOverflow(page), `${destination.label} scrolls sideways`).toBe(true);
    }
  });
}

test('the current page is marked in the navigation', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  const sidebar = app.getByTestId('compact-sidebar');

  await expect(sidebar.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
  await navigate(app, 'Media');
  await expect(sidebar.getByRole('button', { name: 'Media', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('button', { name: 'Home', exact: true })).not.toHaveAttribute('aria-current', 'page');
});

test('the phone keeps four tabs and puts the rest behind More', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.phone });
  const tabBar = app.getByTestId('compact-tabbar');

  await expect(tabBar.getByRole('button')).toHaveCount(5);
  await tabBar.getByRole('button', { name: /^More/ }).click();
  const more = app.getByRole('dialog', { name: 'More' });
  await expect(more).toBeVisible();
  // Activity carries its count in the name ("Activity, 1 to look at").
  for (const name of ['Settings', /^Activity/, 'Open profile']) {
    await expect(more.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name })).toBeVisible();
  }
  await more.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(more).toBeHidden();
});
