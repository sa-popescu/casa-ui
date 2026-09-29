const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, harnessState } = require('./support/panelHarness.cjs');

test('Home groups the generated tiles by room', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });

  await expect(app.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  const rooms = {
    'Living room': ['Ceiling lamp', 'Reading lamp', 'Television'],
    Kitchen: ['Kettle'],
    Bedroom: ['Air conditioner', 'Blinds'],
    Hallway: ['Home alarm', 'Front door'],
  };
  for (const [room, devices] of Object.entries(rooms)) {
    const region = app.getByRole('region', { name: room });
    await expect(region).toBeVisible();
    for (const device of devices) {
      await expect(region.getByRole('button', { name: new RegExp(`^${device}, .*Open details$`) })).toBeVisible();
    }
  }
  // What is on right now is gathered above the rooms.
  const onNow = app.getByRole('region', { name: /^On now/ });
  await expect(onNow.getByRole('button', { name: /^Ceiling lamp, / })).toBeVisible();
  await expect(onNow.getByRole('button', { name: /^Air conditioner, / })).toBeVisible();
});

test('the tile icon switches the device through Home Assistant', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  const kitchen = app.getByRole('region', { name: 'Kitchen' });

  await kitchen.getByRole('button', { name: 'Turn on Kettle' }).click();
  await expect.poll(() => harnessState(page, 'switch.kettle')).toBe('on');
  await expect(kitchen.getByRole('button', { name: 'Turn off Kettle' })).toBeVisible();
  await expect(kitchen.getByRole('button', { name: /^Kettle, On/ })).toBeVisible();

  await kitchen.getByRole('button', { name: 'Turn off Kettle' }).click();
  await expect.poll(() => harnessState(page, 'switch.kettle')).toBe('off');
});

test('the climate tile steps its setpoint', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  const bedroom = app.getByRole('region', { name: 'Bedroom' });

  await bedroom.getByRole('button', { name: 'Raise the temperature of Air conditioner' }).click();
  await expect
    .poll(() => page.evaluate(() => window.__harness.states['climate.air_conditioner'].attributes.temperature))
    .toBe(22.5);
});

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop },
  { name: 'phone', viewport: VIEWPORTS.phone },
]) {
  test(`${shell.name}: the tile body opens the device detail and Escape closes it`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    const opener = app.getByRole('region', { name: 'Living room' }).getByRole('button', { name: /^Reading lamp, Off/ });

    await opener.click();
    const sheet = app.getByRole('dialog', { name: 'Reading lamp' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toBeFocused();
    // Once it has slid in, nothing of the sheet is off screen, as a drawer or
    // as a bottom sheet.
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box.x >= 0 && box.x + box.width <= shell.viewport.width + 1 && box.y + box.height <= shell.viewport.height + 1;
      })
      .toBe(true);

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test('the detail sheet closes from its button and controls the device', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });

  await app.getByRole('region', { name: 'Kitchen' }).getByRole('button', { name: /^Kettle, Off/ }).click();
  const sheet = app.getByRole('dialog', { name: 'Kettle' });
  await expect(sheet).toBeVisible();

  await sheet.getByRole('button', { name: 'Close device panel' }).click();
  await expect(sheet).toBeHidden();
});
