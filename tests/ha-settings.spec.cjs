const { test, expect } = require('@playwright/test');
const { VIEWPORTS, openPanel, navigate, openSetting, hasNoHorizontalOverflow } = require('./support/panelHarness.cjs');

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
    // What does not work is on the hub itself, above the categories.
    await expect(main.getByRole('button', { name: /^Integrations\s*1 not working/ })).toBeVisible();
    await main.getByRole('button', { name: /^Integrations and devices/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Integrations and devices' })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Add-ons/ })).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-1-hub`);

    // The integrations: the one that does not work comes first.
    await main.getByRole('button', { name: /^Integrations\s*1 not working/ }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
    const first = main.getByRole('listitem').first();
    await expect(first).toContainText('Tuya');
    await first.getByRole('button').first().click();
    await expect(first).toContainText('The cloud did not answer');
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-2-integrations`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await openSetting(app, 'Repairs');
    await expect(main.getByText('The Zigbee coordinator firmware is old')).toBeVisible();
    await shot(page, `${shell.name}-3-repairs`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await openSetting(app, 'Home Assistant notifications');
    await expect(main.getByText('Login attempt failed')).toBeVisible();
    await main.getByRole('button', { name: 'Dismiss all' }).click();
    await expect(main.getByText('No notifications.')).toBeVisible();
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await openSetting(app, 'Errors and warnings');
    await expect(main.getByText('Error fetching tuya data: The cloud did not answer')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-4-log`);
    await app.getByTestId('nested-page-header').getByRole('button').first().click();

    await openSetting(app, 'Backups');
    await expect(main.getByText('Before the Zigbee update')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-5-backups`);
    // Back to the category the page is in, then the hub.
    await app.getByTestId('nested-page-header').getByRole('button').first().click();
    await expect(app.getByRole('heading', { level: 1, name: 'System and maintenance' })).toBeVisible();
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
    await openSetting(app, 'Add-ons');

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

test("the house's scenes, scripts, helpers, zones, people and general settings are managed inside Casa UI", async ({ page }) => {
  // A scene, a script and a phone, on top of the fixture.
  await page.route('**/tests/fixtures/sample-home.json', async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    const extra = [
      { entity_id: 'scene.movie_night', state: '2026-11-30T20:00:00+00:00', attributes: { friendly_name: 'Movie night', id: '1700000000001' } },
      { entity_id: 'script.good_morning', state: 'off', attributes: { friendly_name: 'Good morning', id: 'good_morning', last_triggered: null } },
      { entity_id: 'device_tracker.sam_phone', state: 'home', attributes: { friendly_name: "Sam's phone" } },
    ].map((state) => ({ ...state, last_changed: '2026-12-01T08:00:00+00:00', last_updated: '2026-12-01T08:00:00+00:00', context: { id: 'x' } }));
    await route.fulfill({ response, json: { ...snapshot, get_states: [...snapshot.get_states, ...extra] } });
  });
  const app = await openPanel(page);
  await navigate(app, 'Settings');
  const main = app.getByRole('main');
  const header = app.getByTestId('nested-page-header');
  const back = () => header.getByRole('button').first().click();
  await openSetting(app, 'Scenes');
  await expect(main.getByText('Movie night')).toBeVisible();
  await main.getByRole('button', { name: 'Run' }).click();
  await expect(main.getByText('Movie night is on.')).toBeVisible();
  await main.getByRole('button', { name: 'Edit' }).click();
  await expect(app.locator('iframe[src="/config/scene/edit/1700000000001"]')).toHaveCount(1);
  await back();
  await expect(app.getByRole('heading', { level: 1, name: 'Scenes' })).toBeVisible();
  await back();

  await openSetting(app, 'Helpers');
  await expect(main.getByText('Guests over')).toBeVisible();
  await main.getByRole('button', { name: 'New helper' }).click();
  await main.getByRole('button', { name: 'Switch', exact: true }).click();
  await main.getByLabel('Name *').fill('Night light');
  await main.getByRole('button', { name: 'Create' }).click();
  await expect(main.getByText('Night light was created.')).toBeVisible();
  await expect(main.getByRole('button', { name: /^Night light/ })).toBeVisible();
  await main.getByRole('button', { name: /^Laundry/ }).click();
  await main.getByLabel('Duration').fill('0:45:00');
  await main.getByRole('button', { name: 'Save' }).click();
  await expect(main.getByText('Laundry was saved.')).toBeVisible();
  expect(await hasNoHorizontalOverflow(page)).toBe(true);
  await shot(page, 'desktop-10-helpers');
  await back();

  await openSetting(app, 'Zones');
  await main.getByRole('button', { name: 'New zone' }).click();
  await main.getByLabel('Name *').fill('Gym');
  await main.getByLabel('Latitude *').fill('44.45');
  await main.getByRole('button', { name: 'Create' }).click();
  await expect(main.getByText('Check “Longitude”.')).toBeVisible();
  await main.getByLabel('Longitude *').fill('26.08');
  await main.getByRole('button', { name: 'Create' }).click();
  await expect(main.getByText('Gym was created.')).toBeVisible();
  await back();

  await openSetting(app, 'People', /^People\s*People and accounts/);
  await main.getByRole('button', { name: /^Sam/ }).click();
  await main.getByRole('button', { name: "Sam's phone" }).click();
  await main.getByRole('button', { name: 'Save' }).click();
  await expect(main.getByText('Sam was saved.')).toBeVisible();
  await expect(main.getByText(/1 tracker/)).toBeVisible();
  await shot(page, 'desktop-11-people');
  await back();

  await openSetting(app, 'General');
  await expect(main.getByLabel('Name of the home *')).toHaveValue('Acasă');
  await main.getByLabel('Name of the home *').fill('Casa Popescu');
  await main.getByRole('button', { name: 'Save' }).click();
  await expect(main.getByText('The general settings were saved.')).toBeVisible();
  expect(await hasNoHorizontalOverflow(page)).toBe(true);
  await shot(page, 'desktop-12-general');
});

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
]) {
  test(`${shell.name}: integrations are added, accounts managed and backups restored inside Casa UI`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });
    const main = app.getByRole('main');
    const header = app.getByTestId('nested-page-header');
    const back = () => header.getByRole('button').first().click();
    // Adding an integration: the device Home Assistant found, then Hue step by step.
    await openSetting(app, 'Integrations', /^Integrations\s*Integrations and devices/);
    await main.getByRole('button', { name: 'Add an integration' }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Add an integration' })).toBeVisible();
    await expect(main.getByText('Home Assistant found 1 device to set up')).toBeVisible();
    await expect(main.getByText('Shelly Plus 1PM (hallway)')).toBeVisible();
    await main.getByPlaceholder('Search by brand or name').fill('hue');
    await expect(main.getByRole('button', { name: 'Zigbee Home Automation' })).toHaveCount(0);
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-13-add-integration`);
    await main.getByRole('button', { name: 'Philips Hue' }).click();
    await main.getByRole('button', { name: 'Type the bridge address' }).click();
    await expect(main.getByLabel('Host *')).toHaveValue('192.168.1.40');
    await main.getByLabel('Host *').fill('bad');
    await main.getByRole('button', { name: 'Next' }).click();
    await expect(main.getByText('Failed to connect')).toBeVisible();
    await main.getByLabel('Host *').fill('192.168.1.41');
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-14-flow-form`);
    await main.getByRole('button', { name: 'Next' }).click();
    await expect(main.getByText('Philips Hue (192.168.1.41) was added.')).toBeVisible();
    await main.getByRole('button', { name: 'Done' }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
    await expect(main.getByText('Philips Hue (192.168.1.41)')).toBeVisible();
    await main.getByRole('button', { name: 'Add an integration' }).click();
    await main.getByRole('button', { name: 'Ignore' }).click();
    await expect(main.getByText('Shelly Plus 1PM (hallway) will no longer be offered.')).toBeVisible();
    await back();
    await back();

    // The accounts.
    await openSetting(app, 'Users');
    await expect(main.getByText('2 accounts.')).toBeVisible();
    await main.getByRole('button', { name: 'New user' }).click();
    await main.getByLabel('Name *', { exact: true }).fill('Ana Maria');
    await expect(main.getByLabel('Username *')).toHaveValue('anamaria');
    await main.getByLabel('Password *').fill('secret-1');
    await main.getByRole('button', { name: 'Create' }).click();
    await expect(main.getByText('Ana Maria can sign in now.')).toBeVisible();
    await main.getByRole('button', { name: /^Sam/ }).click();
    await main.getByRole('switch', { name: 'Can sign in' }).click();
    await expect(main.getByText('Sam was saved.')).toBeVisible();
    await expect(main.getByRole('button', { name: /^Sam.*switched off/ })).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-15-users`);
    await back();

    // Restoring a backup, with its password.
    await openSetting(app, 'Backups');
    const newest = main.getByRole('listitem').first();
    await newest.getByRole('button', { name: 'Restore' }).click();
    await newest.getByText('Home Assistant only').click();
    await newest.getByLabel("The backup’s password").fill('wrong');
    await newest.getByRole('button', { name: 'Restore now' }).click();
    await app.getByRole('dialog').getByRole('button', { name: 'Restore now' }).click();
    await expect(main.getByText("The backup’s password is not right.")).toBeVisible();
    await newest.getByLabel("The backup’s password").fill('right');
    await newest.getByRole('button', { name: 'Restore now' }).click();
    await app.getByRole('dialog').getByRole('button', { name: 'Restore now' }).click();
    await expect(main.getByText('Restoring. Home Assistant restarts; Casa UI reconnects by itself.')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-16-restore`);
  });
}

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
]) {
  test(`${shell.name}: energy, network, voice and the developer tools are inside Casa UI`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });
    const main = app.getByRole('main');
    const header = app.getByTestId('nested-page-header');
    const back = () => header.getByRole('button').first().click();
    // Energy: a device followed, another added, then removed.
    await openSetting(app, 'Energy');
    await expect(main.getByText('2 sources, 1 device followed.')).toBeVisible();
    await expect(main.getByText('Grid', { exact: true })).toBeVisible();
    await main.getByLabel('Add').selectOption({ label: 'Washing machine' });
    await main.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(main.getByText('Washing machine is now followed.')).toBeVisible();
    await expect(main.getByText('2 sources, 2 devices followed.')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-17-energy`);
    await main.getByRole('listitem').filter({ hasText: 'Kettle' }).getByRole('button', { name: 'Remove' }).click();
    await expect(main.getByText('Kettle is no longer followed.')).toBeVisible();
    await back();

    // Network: a wrong address is refused, a right one saved.
    await openSetting(app, 'Network');
    await expect(main.getByLabel('At home')).toHaveValue('http://192.168.1.10:8123');
    await main.getByLabel('From outside').fill('casa.example.org/path');
    await main.getByRole('button', { name: 'Save' }).click();
    await expect(main.getByText('An address starts with http:// or https://', { exact: false })).toBeVisible();
    await main.getByLabel('From outside').fill('https://casa.example.org/');
    await main.getByRole('button', { name: 'Save' }).click();
    await expect(main.getByText('Saved.')).toBeVisible();
    await expect(main.getByLabel('From outside')).toHaveValue('https://casa.example.org');
    await expect(main.getByText('192.168.1.10/24 · fe80::1/64')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-18-network`);
    await back();

    // Voice: another default assistant, and the bedroom reachable by voice.
    await openSetting(app, 'Voice');
    await expect(main.getByText('2 assistants, 2 entities reachable by voice.')).toBeVisible();
    await main.getByRole('button', { name: 'Make default' }).click();
    await expect(main.getByText('Cloud answers by default now.')).toBeVisible();
    await main.getByRole('switch', { name: 'Bedroom' }).click();
    await expect(main.getByText('2 assistants, 3 entities reachable by voice.')).toBeVisible();
    await main.getByPlaceholder('Search entities').fill('light');
    await main.getByRole('button', { name: 'Turn off all 2' }).click();
    await expect(main.getByText('2 assistants, 1 entity reachable by voice.')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-19-voice`);
    await back();

    // The developer tools.
    await openSetting(app, 'Developer tools');
    await expect(main.getByRole('tab', { name: 'States', selected: true })).toBeVisible();
    await expect(main.getByText(/^\d+ of \d+$/)).toBeVisible();
    await main.getByRole('tab', { name: 'Template' }).click();
    await main.getByRole('button', { name: 'Render' }).click();
    await expect(main.getByText('above_horizon')).toBeVisible();
    await main.getByRole('tab', { name: 'Actions' }).click();
    await main.getByLabel('Action (domain.action)').fill('lighton');
    await main.getByRole('button', { name: 'Run' }).click();
    await expect(main.getByText('Write the action as domain.action', { exact: false })).toBeVisible();
    await main.getByLabel('Action (domain.action)').fill('weather.get_forecasts');
    await main.getByLabel('Data').fill('entity_id: weather.home\ntype: daily');
    await main.getByRole('button', { name: 'Run' }).click();
    await expect(main.getByText('weather.get_forecasts ran.')).toBeVisible();
    await expect(main.getByText('"forecast": []')).toBeVisible();
    await main.getByRole('tab', { name: 'Server' }).click();
    await main.getByRole('button', { name: 'Check configuration' }).click();
    await expect(main.getByText('The configuration is valid.')).toBeVisible();
    await main.getByRole('button', { name: 'Restart' }).click();
    await app.getByRole('dialog').getByRole('button', { name: 'Restart' }).click();
    await expect(main.getByText('Home Assistant is restarting.')).toBeVisible();
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-20-devtools`);
  });
}

for (const shell of [
  { name: 'desktop', viewport: VIEWPORTS.desktop, phone: false },
  { name: 'phone', viewport: VIEWPORTS.phone, phone: true },
]) {
  test(`${shell.name}: the supervisor's AI is asked from the log, answers a question and its fix is undone`, async ({ page }) => {
    const app = await openPanel(page, { viewport: shell.viewport });
    await navigate(app, 'Settings', { phone: shell.phone });
    const main = app.getByRole('main');

    // "Fix with AI" on the log hands every problem to the AI and opens its page.
    await openSetting(app, 'Errors and warnings');
    await main.getByRole('button', { name: 'Fix with AI' }).click();
    await expect(app.getByRole('heading', { level: 1, name: 'Supervisor' })).toBeVisible();
    await expect(main.getByText('Look at the errors in the log now and fix them.')).toBeVisible();
    await expect(main.getByText(/^• Tuya kept timing out; I reloaded it\.\n• Device 0x4a21/)).toBeVisible({ timeout: 15_000 });

    // A question in the owner's words.
    const box = main.getByRole('textbox', { name: 'Talk to the AI assistant' });
    await box.fill('Why is Tuya down?');
    await main.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(main.getByText('Why is Tuya down?')).toBeVisible();
    await expect(box).toHaveValue('');
    await expect(main.getByText(/^Tuya cannot reach its cloud/)).toBeVisible({ timeout: 15_000 });
    expect(await hasNoHorizontalOverflow(page)).toBe(true);
    await shot(page, `${shell.name}-supervisor-chat`);

    // Each answer can take its change back.
    await main.getByRole('button', { name: 'Undo the change' }).first().click();
    await expect(main.getByText('Undone: Tuya kept timing out; I reloaded it.').first()).toBeVisible();
    await expect(main.getByRole('button', { name: 'Undo the change' })).toHaveCount(1);

    await main.getByRole('button', { name: 'Clear the conversation' }).click();
    await expect(main.getByText('Why is Tuya down?')).toHaveCount(0);
  });
}

test("a member is not offered Home Assistant's settings", async ({ page }) => {
  const app = await openPanel(page, { user: { is_admin: false, is_owner: false } });
  await navigate(app, 'Settings');
  await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(app.getByRole('main').getByRole('button', { name: /^Home Assistant\b(?! connection)/ })).toHaveCount(0);
});
