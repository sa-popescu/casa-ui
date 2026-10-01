const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, hasNoHorizontalOverflow } = require('./support/panelHarness.cjs');

// Since the compact redesign the Rooms header scrolls away with the page; it
// no longer pins itself and shrinks, so what is left to hold is the room
// switcher and the bounds.
for (const shell of [
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
  { name: 'tablet', viewport: VIEWPORTS.tablet, phone: false },
]) {
  test(`Rooms header switches rooms in place at ${shell.viewport.width}px`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Rooms', { phone: shell.phone });

    const header = app.getByTestId('rooms-page-header');
    const title = header.locator('h1');
    const titleScroller = app.getByTestId('rooms-title-scroller');

    await expect(header).toBeVisible();
    await expect(title).toHaveText('Living room');

    await titleScroller.getByRole('button', { name: 'Kitchen', exact: true }).click();
    await expect(title).toHaveText('Kitchen');
    await titleScroller.getByRole('button', { name: 'Living room', exact: true }).click();
    await expect(title).toHaveText('Living room');
    expect(await hasNoHorizontalOverflow(page)).toBe(true);

    // The chip row scrolls sideways with a finger instead of trapping it.
    const touchAction = await titleScroller.evaluate((element) => getComputedStyle(element).touchAction);
    expect(touchAction).toBe('auto');
  });
}
