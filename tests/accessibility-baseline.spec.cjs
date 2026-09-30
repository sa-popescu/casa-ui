const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, appFrame } = require('./support/panelHarness.cjs');

test('document, skip link and visible controls expose an accessible baseline', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.desktop });
  const frame = await appFrame(page);

  // The document language follows the language Home Assistant passes in.
  await expect.poll(() => frame.evaluate(() => document.documentElement.lang)).toBe('en');

  const skipLink = app.getByRole('link', { name: 'Skip to content' });
  await expect(skipLink).toBeAttached();
  await frame.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await app.locator('body').focus();
  await page.keyboard.press('Tab');
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(app.locator('#dashboard-main-content')).toBeFocused();

  const unnamedControls = await frame.locator(
    'button, a[href], input, select, textarea, [role="button"], [role="switch"], [role="radio"]',
  ).evaluateAll((nodes) =>
    nodes.flatMap((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (
        style.display === 'none'
        || style.visibility === 'hidden'
        || box.width === 0
        || box.height === 0
      ) {
        return [];
      }
      const labelledBy = element.getAttribute('aria-labelledby');
      const hasLabelledBy = labelledBy
        ? labelledBy.split(/\s+/).some((id) => document.getElementById(id)?.textContent?.trim())
        : false;
      const hasNativeLabel = 'labels' in element
        && Array.from(element.labels ?? []).some((label) => label.textContent?.trim());
      const hasImageAlt = Boolean(element.querySelector('img[alt]:not([alt=""])'));
      const hasName = Boolean(
        element.getAttribute('aria-label')?.trim()
        || hasLabelledBy
        || hasNativeLabel
        || element.textContent?.trim()
        || element.getAttribute('title')?.trim()
        || element.getAttribute('placeholder')?.trim()
        || hasImageAlt
      );
      return hasName
        ? []
        : [`${element.tagName.toLowerCase()}#${element.id}.${element.className}`];
    }),
  );

  expect(unnamedControls).toEqual([]);
});

test('phone controls keep 44 px touch targets and sheets hand focus back', async ({ page }) => {
  const app = await openPanel(page, { viewport: VIEWPORTS.phone });

  const tabBar = app.getByRole('navigation', { name: 'Main navigation' });
  const more = tabBar.getByRole('button', { name: /^More/ });
  const activity = app.getByRole('button', { name: /^Open activity/ });

  // Every control in the Home header and the tab bar, whichever they are.
  const headerControls = app.getByTestId('compact-home').locator('.cx-page__header button');
  const controls = [...(await headerControls.all()), ...(await tabBar.getByRole('button').all())];
  expect(controls.length).toBeGreaterThanOrEqual(5);
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    const name = (await control.getAttribute('aria-label')) ?? (await control.textContent());
    expect(box?.width ?? 0, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0, `${name} height`).toBeGreaterThanOrEqual(44);
  }

  // Sheets take focus on open and give it back on Escape.
  await more.click();
  const moreSheet = app.getByRole('dialog', { name: 'More' });
  await expect(moreSheet).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(moreSheet).toBeHidden();
  await expect(more).toBeFocused();

  await activity.click();
  const inbox = app.getByRole('dialog', { name: 'Activity' });
  await expect(inbox).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(inbox).toBeHidden();
  // Closing the inbox marks the notifications seen in it as read, which
  // changes its count and the button's name with it, so the check is that
  // focus went back to the header button that opened it.
  const frame = await appFrame(page);
  await expect
    .poll(() => frame.evaluate(() => {
      const active = document.activeElement;
      return active?.tagName === 'BUTTON' && Boolean(active.closest('.cx-page__header'))
        ? (active.getAttribute('aria-label') ?? '')
        : null;
    }))
    .toMatch(/activity/i);
});

test('reduced motion disables long-running decorative animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPanel(page, { viewport: VIEWPORTS.phone });
  const frame = await appFrame(page);

  await expect.poll(() => frame.evaluate(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  )).toBe(true);

  const longRunningAnimations = await frame.evaluate(() =>
    document.getAnimations().filter((animation) => {
      const timing = animation.effect?.getComputedTiming();
      return timing && (timing.iterations === Infinity || timing.duration > 1);
    }).length,
  );
  expect(longRunningAnimations).toBe(0);
});
