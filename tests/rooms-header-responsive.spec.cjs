const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, hasNoHorizontalOverflow } = require('./support/panelHarness.cjs');

// Since the compact redesign the Rooms header scrolls away with the page; it
// no longer pins itself and shrinks, so what is left to hold is the room
// switcher and the bounds. A phone and a tablet held upright get the room's
// name in large between the rooms before and after it; the name opens every
// room. A wide screen keeps the row of room chips.
for (const shell of [
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
  { name: 'tablet', viewport: VIEWPORTS.tablet, phone: false },
]) {
  test(`Rooms header switches rooms in place at ${shell.viewport.width}px`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Rooms', { phone: shell.phone });

    const header = app.getByTestId('rooms-page-header');
    const title = header.locator('h1');
    const switcher = app.getByTestId('room-switcher');

    await expect(header).toBeVisible();
    await expect(title).toHaveText('Living room');

    await switcher.getByRole('button', { name: 'Next room: Kitchen' }).click();
    await expect(title).toHaveText('Kitchen');
    await switcher.getByRole('button', { name: 'Room: Kitchen. Choose another room' }).click();
    await app.getByRole('dialog', { name: 'Rooms' }).getByRole('button', { name: 'Living room', exact: true }).click();
    await expect(title).toHaveText('Living room');
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
  });
}

test('Rooms header keeps the row of room chips on a wide screen', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  await navigate(app, 'Rooms');

  const title = app.getByTestId('rooms-page-header').locator('h1');
  const titleScroller = app.getByTestId('rooms-title-scroller');
  await titleScroller.getByRole('button', { name: 'Kitchen', exact: true }).click();
  await expect(title).toHaveText('Kitchen');

  // The chip row scrolls sideways with a finger instead of trapping it.
  const touchAction = await titleScroller.evaluate((element) => getComputedStyle(element).touchAction);
  expect(touchAction).toBe('auto');
});
