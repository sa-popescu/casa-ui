// Touch targets and keyboard focus across the compact UI: every visible
// control on Home, in a device's detail, in the Activity inbox and on the
// Settings hub has a name and is at least 44 by 44 px (its own box, or the
// invisible layer compact.css centres on a smaller control), shows a focus
// indicator when the keyboard reaches it, and a closed sheet hands focus back
// to its opener.

const { test, expect } = require('@playwright/test');
const { FIXTURE_PATH, VIEWPORTS, openPanel, appFrame, navigate, unfoldRoom } = require('./support/panelHarness.cjs');

const MIN_TARGET = 44;
const CONTROLS = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  '[role="button"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Two alerts for the inbox: a window open for an hour and a low battery.
async function withAttentionItems(page) {
  await page.route(`**${FIXTURE_PATH}`, async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    const openedAt = new Date(Date.now() - 60 * 60_000).toISOString();
    const extra = [
      {
        entity_id: 'binary_sensor.kitchen_window',
        state: 'on',
        attributes: { friendly_name: 'Kitchen window', device_class: 'window' },
        last_changed: openedAt,
        last_updated: openedAt,
      },
      {
        entity_id: 'sensor.front_door_battery',
        state: '8',
        attributes: { friendly_name: 'Front door', device_class: 'battery', unit_of_measurement: '%' },
        last_changed: openedAt,
        last_updated: openedAt,
      },
    ];
    await route.fulfill({ response, json: { ...snapshot, get_states: [...snapshot.get_states, ...extra] } });
  });
}

/**
 * The visible controls without a name or smaller than 44 px, inside the open
 * dialog if there is one.
 */
async function targetProblems(page) {
  const frame = await appFrame(page);
  return frame.evaluate(({ selector, min }) => {
    const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
    const scope = dialogs.length > 0 ? dialogs[dialogs.length - 1] : document;
    const found = [];
    for (const element of scope.querySelectorAll(selector)) {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || box.width <= 1 || box.height <= 1) continue;
      if (element.closest('[aria-hidden="true"], [inert]')) continue;
      const labelledBy = element.getAttribute('aria-labelledby');
      const hasName = Boolean(
        element.getAttribute('aria-label')?.trim()
        || (labelledBy && labelledBy.split(/\s+/).some((id) => document.getElementById(id)?.textContent?.trim()))
        || ('labels' in element && [...(element.labels ?? [])].some((label) => label.textContent?.trim()))
        || element.textContent?.trim()
        || element.getAttribute('title')?.trim()
        || element.querySelector('img[alt]:not([alt=""])'),
      );
      if (!hasName) found.push(`no name: ${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`);
      // A positioned ::after or ::before can make the target larger than
      // the box drawn (compact.css, "Hit areas").
      let width = box.width;
      let height = box.height;
      for (const pseudo of ['::after', '::before']) {
        const layer = getComputedStyle(element, pseudo);
        if (layer.content === 'none' || layer.position !== 'absolute') continue;
        const offset = (value) => (value === 'auto' ? null : Number.parseFloat(value));
        const [top, right, bottom, left] = [layer.top, layer.right, layer.bottom, layer.left].map(offset);
        if (top !== null && bottom !== null) height = Math.max(height, box.height - top - bottom);
        if (left !== null && right !== null) width = Math.max(width, box.width - left - right);
      }
      if (width >= min - 0.5 && height >= min - 0.5) continue;
      const name = element.getAttribute('aria-label') || element.textContent?.trim().slice(0, 40) || element.tagName;
      found.push(`${name} (${Math.round(width)}×${Math.round(height)})`);
    }
    return found;
  }, { selector: CONTROLS, min: MIN_TARGET });
}

/**
 * Tabs through the page (or the open dialog) and returns the controls that
 * took focus without drawing an outline or a ring.
 */
async function controlsWithoutFocusRing(page, maxStops = 40) {
  const frame = await appFrame(page);
  const seen = new Set();
  const missing = [];
  for (let stop = 0; stop < maxStops; stop += 1) {
    await page.keyboard.press('Tab');
    const focused = await frame.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const style = getComputedStyle(element);
      const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
      const ring = Boolean(style.boxShadow) && style.boxShadow !== 'none';
      const name = element.getAttribute('aria-label') || element.textContent?.trim().slice(0, 40) || element.tagName;
      const index = [...document.querySelectorAll('*')].indexOf(element);
      return { key: `${index}`, name, visible: outline || ring };
    });
    if (!focused) continue;
    if (seen.has(focused.key)) break;
    seen.add(focused.key);
    if (!focused.visible) missing.push(focused.name);
  }
  expect(seen.size, 'the keyboard reaches some controls').toBeGreaterThan(0);
  return missing;
}

async function focusedLabel(page) {
  const frame = await appFrame(page);
  return frame.evaluate(() => {
    const element = document.activeElement;
    return element && element !== document.body ? element.getAttribute('aria-label') || element.textContent?.trim() || element.tagName : null;
  });
}

for (const shell of [
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
]) {
  test.describe(`${shell.name} targets and focus`, () => {
    test('Home and a device detail', async ({ page }) => {
      const app = await openPanel(page, { viewport: shell.viewport });

      expect(await targetProblems(page), 'Home').toEqual([]);
      expect(await controlsWithoutFocusRing(page, 60), 'Home focus').toEqual([]);

      for (const device of ['Air conditioner', 'Ceiling lamp']) {
        const room = await unfoldRoom(app, device === 'Air conditioner' ? 'Bedroom' : 'Living room');
        const opener = room.getByRole('button', { name: new RegExp(`^${device}, `) });
        await opener.click();
        const sheet = app.getByRole('dialog', { name: device });
        await expect(sheet).toBeVisible();
        expect(await targetProblems(page), `${device} detail`).toEqual([]);
        expect(await controlsWithoutFocusRing(page), `${device} detail focus`).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(sheet).toBeHidden();
        await expect(opener).toBeFocused();
      }
    });

    test('Activity inbox', async ({ page }) => {
      await withAttentionItems(page);
      const app = await openPanel(page, { viewport: shell.viewport });

      const opener = shell.phone
        ? app.getByTestId('activity-bell')
        : app.getByTestId('compact-sidebar').locator('[data-nav-id="activity"]');
      await opener.click();
      const inbox = app.getByRole('dialog', { name: 'Activity' });
      await expect(inbox).toBeVisible();
      await expect(inbox.getByRole('tab', { name: /^Attention/ })).toHaveAttribute('aria-selected', 'true');
      await expect(inbox.getByText(/Kitchen window/).first()).toBeVisible();

      expect(await targetProblems(page), 'Activity').toEqual([]);
      expect(await controlsWithoutFocusRing(page), 'Activity focus').toEqual([]);

      // The snooze choices appear under their alert; they are targets too.
      await inbox.getByRole('button', { name: 'Snooze' }).first().click();
      expect(await targetProblems(page), 'Activity with snooze choices').toEqual([]);

      await inbox.getByRole('tab', { name: 'History' }).click();
      expect(await targetProblems(page), 'History').toEqual([]);

      await page.keyboard.press('Escape');
      await expect(inbox).toBeHidden();
      await expect.poll(() => focusedLabel(page)).toMatch(/activity/i);
    });

    test('Settings hub', async ({ page }) => {
      const app = await openPanel(page, { viewport: shell.viewport });
      await navigate(app, 'Settings', { phone: shell.phone });
      await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

      expect(await targetProblems(page), 'Settings').toEqual([]);
      expect(await controlsWithoutFocusRing(page, 60), 'Settings focus').toEqual([]);
    });
  });
}
