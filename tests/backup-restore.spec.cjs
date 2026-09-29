const { test, expect } = require('@playwright/test');

const MARKER_KEY = 'ha.dashboard.e2e.backup-marker';
const STALE_KEY = 'ha.dashboard.e2e.stale';
const WIDGET_SECRETS_KEY = 'ha.dashboard.secrets.widgetCodes.v2';

// The backup service runs in a real browser against real Storage, loaded from
// the dev server; the page on screen does not matter.
test('backup moves a workspace between isolated browsers without exporting secrets', async ({ browser, page }) => {
  await page.goto('/');
  const origin = new URL(page.url()).origin;

  await page.evaluate(({ markerKey, secretsKey }) => {
    localStorage.setItem(markerKey, 'layout-from-browser-a');
    localStorage.setItem(
      secretsKey,
      JSON.stringify({ widgets: { alarm: { haCode: '1234', localCode: '5678' } } }),
    );
    localStorage.setItem('hass_auth_tokens', JSON.stringify({
      access_token: 'oauth-access-secret',
      refresh_token: 'oauth-refresh-secret',
    }));
  }, {
    markerKey: MARKER_KEY,
    secretsKey: WIDGET_SECRETS_KEY,
  });

  const backupText = await page.evaluate(async () => {
    const backupService = await import('/src/services/configBackup.ts');
    return backupService.serializeDashboardBackup(
      backupService.createDashboardBackupPayload(localStorage),
    );
  });
  const backup = JSON.parse(backupText);

  expect(backup.entries[MARKER_KEY]).toBe('layout-from-browser-a');
  expect(backupText).not.toContain('1234');
  expect(backupText).not.toContain('5678');
  expect(backupText).not.toContain('oauth-access-secret');
  expect(backupText).not.toContain('oauth-refresh-secret');

  const targetContext = await browser.newContext();
  const targetPage = await targetContext.newPage();
  await targetPage.goto(`${origin}/`);
  await targetPage.evaluate(({ staleKey }) => {
    localStorage.setItem(staleKey, 'remove-me');
    localStorage.setItem('third.party.keep', 'untouched');
  }, { staleKey: STALE_KEY });

  const restoredCount = await targetPage.evaluate(async (serializedBackup) => {
    const backupService = await import('/src/services/configBackup.ts');
    const payload = backupService.parseDashboardBackup(serializedBackup);
    return backupService.restoreDashboardBackup(payload, localStorage);
  }, backupText);
  expect(restoredCount).toBeGreaterThan(0);

  const restoredStorage = await targetPage.evaluate(({ markerKey, staleKey, secretsKey }) => ({
    marker: localStorage.getItem(markerKey),
    stale: localStorage.getItem(staleKey),
    unrelated: localStorage.getItem('third.party.keep'),
    secrets: localStorage.getItem(secretsKey),
    oauth: localStorage.getItem('hass_auth_tokens'),
  }), {
    markerKey: MARKER_KEY,
    staleKey: STALE_KEY,
    secretsKey: WIDGET_SECRETS_KEY,
  });

  expect(restoredStorage).toEqual({
    marker: 'layout-from-browser-a',
    stale: null,
    unrelated: 'untouched',
    secrets: null,
    oauth: null,
  });

  await targetContext.close();
});
