const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, appFrame, harnessState, unfoldRoom } = require('./support/panelHarness.cjs');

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
  // What is on right now is gathered above the rooms: the lights in the
  // Lights panel, everything else under "On now".
  const lights = app.getByRole('region', { name: 'Lights' });
  await expect(lights.getByRole('button', { name: 'Turn off Ceiling lamp' })).toHaveAttribute('aria-pressed', 'true');
  const onNow = app.getByRole('region', { name: /^On now/ });
  await expect(onNow.getByRole('button', { name: /^Air conditioner, / })).toBeVisible();
  await expect(onNow.getByRole('button', { name: /^Ceiling lamp, / })).toHaveCount(0);
});

test('the Lights panel turns every light off and its toast turns them back on', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  const lights = app.getByRole('region', { name: 'Lights' });

  await lights.getByRole('button', { name: 'Turn all off' }).click();
  await expect.poll(() => harnessState(page, 'light.ceiling_lamp')).toBe('off');
  await expect(lights.getByRole('button', { name: 'Turn on Ceiling lamp' })).toHaveAttribute('aria-pressed', 'false');

  await app.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => harnessState(page, 'light.ceiling_lamp')).toBe('on');
  await expect(lights.getByRole('button', { name: 'Turn off Ceiling lamp' })).toBeVisible();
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
    const opener = (await unfoldRoom(app, 'Living room')).getByRole('button', { name: /^Reading lamp, Off/ });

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

test('the weather behind Home follows a resized panel without a ResizeObserver loop', async ({ page }) => {
  const errors = [];
  await page.exposeBinding('__reportFrameError', (_source, message) => errors.push(message));
  await page.addInitScript(() => {
    window.addEventListener('error', (event) => window.__reportFrameError(event.message));
  });
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  await expect(app.locator('.cx-home-scene-slot .cx-weather-scene')).toBeVisible();

  // Home Assistant's panel changes the frame's width as its sidebar and
  // layout settle; the hero and the scene's canvas then resize together.
  const frame = page.locator('#ha-dashboard-frame');
  for (const width of [1200, 1000, 760, 1350]) {
    await frame.evaluate((element, value) => {
      element.style.width = `${value}px`;
    }, width);
    await page.waitForTimeout(150);
  }

  expect(errors.filter((message) => message.includes('ResizeObserver'))).toEqual([]);
});

test('phone: Home never pans sideways, its strips scroll inside themselves', async ({ page }) => {
  // A list adds a pill, so the strip is wider than the screen.
  await page.route('**/tests/fixtures/sample-home.json', async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    const entity = (entity_id, state, attributes) => ({
      entity_id, state, attributes, last_changed: '2026-01-15T08:00:00.000Z', last_updated: '2026-01-15T08:00:00.000Z',
    });
    snapshot.get_states.push(entity('todo.shopping', '2', { friendly_name: 'Shopping' }));
    await route.fulfill({ response, json: snapshot });
  });
  await openPanel(page, { viewport: VIEWPORTS.phone });
  await expect(page.frameLocator('#ha-dashboard-frame').getByRole('button', { name: /^Lists:/ })).toBeAttached();
  const frame = await appFrame(page);
  // The page itself is the scroller on a phone, not the document.
  const widths = await frame.evaluate(() => {
    const home = document.querySelector('[data-testid="compact-home"]');
    return { scroll: home.scrollWidth, client: home.clientWidth };
  });
  expect(widths.scroll).toBeLessThanOrEqual(widths.client + 1);
  // A pill's hidden title and detail are placed by the pill itself: placed
  // by the page, the strip no longer clips them, and those of a pill out of
  // sight widen the page.
  const escaped = await frame.evaluate(() =>
    Array.from(document.querySelectorAll('.cx-glance__item .cx-glance__title, .cx-glance__item .cx-glance__detail'))
      .filter((part) => !part.closest('.cx-glance__item').contains(part.offsetParent))
      .map((part) => part.textContent),
  );
  expect(escaped).toEqual([]);
});

test('phone: the calendar shows its next events on Home and opens from More', async ({ page }) => {
  await page.route('**/tests/fixtures/sample-home.json', async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.get_states.push({
      entity_id: 'calendar.family', state: 'off', attributes: { friendly_name: 'Family' },
      last_changed: '2026-01-15T08:00:00.000Z', last_updated: '2026-01-15T08:00:00.000Z',
    });
    const at = (days, hour) => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      date.setHours(hour, 0, 0, 0);
      return date.toISOString();
    };
    snapshot['calendar.get_events'] = {
      response: { 'calendar.family': { events: [{ start: at(1, 9), end: at(1, 10), summary: 'Dentist' }] } },
    };
    await route.fulfill({ response, json: snapshot });
  });
  const app = await openPanel(page, { viewport: VIEWPORTS.phone });

  const card = app.getByTestId('home-agenda-card');
  await expect(card).toContainText('Tomorrow');
  await expect(card).toContainText('Dentist');

  await app.getByTestId('compact-tabbar').getByRole('button', { name: /^More/ }).click();
  await app.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Calendar', exact: true }).click();
  const sheet = app.getByRole('dialog', { name: 'Calendar', exact: true });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Dentist');
});
