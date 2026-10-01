# Updates and rollback

Updated: 2026-10-01

## Before updating

1. Download a dashboard backup from Casa UI.
2. Create a Home Assistant backup.
3. Read the new release notes in `CHANGELOG.md`.
4. Confirm that the GitHub Release contains `casaui.zip` and `SHA256SUMS`.
5. Remember that backups and synchronization exclude tokens, PINs, codes, and passkeys.

## Update through HACS

1. Open HACS and select Casa UI.
2. Install the offered release.
3. Restart Home Assistant when requested.
4. Hard-refresh the browser or fully reopen the Home Assistant app.
5. Check the version in Settings, then verify Home, Rooms, and Security.

HACS updates the integration, bridge, and frontend together. Do not manually overwrite individual files: mixing files from different releases can cause a black page or incompatible bridge protocols.

## Post-update checks

- The panel opens and finishes loading.
- The Home Assistant connection and role are correct.
- The layout is unchanged on desktop, tablet, and mobile.
- Home and Rooms navigation works.
- A non-critical card can be edited and saved.
- A Light or Switch command works.
- A new backup can be downloaded.
- No blocking errors appear in the browser console or Home Assistant logs.

## Roll back the integration

1. Open Casa UI in HACS.
2. From the download menu, select one of the available previous releases.
3. Reinstall it and restart Home Assistant.
4. Hard-refresh the browser.
5. If the newer version changed the shared configuration, restore a layout version or the backup created before updating.

HACS rollback and layout restore are separate operations: the first changes application code, while the second changes dashboard configuration.

## Old frontend system data keys

Since 0.1.0-beta.28 the Casa UI integration keeps the shared documents in its own files, `.storage/casaui_shared_house`, `.storage/casaui_dashboard_revisions` and `.storage/casaui_app_configurations`. Before that they lived in Home Assistant's frontend system data (`.storage/frontend.system_data`) under three keys:

- `premium-home.shared-house.v1` (the layout with the security and rooms settings)
- `premium-home.dashboard-revisions.v1` (the archive of earlier layouts)
- `casaui.app-configurations.v1` (the app configurations)

Up to 0.1.0-beta.31 the integration copied every change back to those keys, so older tabs and a rollback kept working. Later releases do not: the integration reads a key only once, to import it when its `.storage/casaui_*` file does not exist yet, and never writes to it. The dashboard no longer reads or writes them at all, and says the Casa UI integration is missing when Home Assistant does not answer its commands.

The keys are left in place, holding the copy of the last change made under 0.1.0-beta.31, because they are your data. Nothing reads them after the import, so an administrator can remove them by hand once the new release works. One way is the browser console of Home Assistant, signed in as an administrator, for each key:

```js
await document.querySelector("home-assistant").hass.callWS({ type: "frontend/set_system_data", key: "premium-home.shared-house.v1", value: null });
```

Leave `premium-home.dashboard-reset.v1` alone: it is the dashboard reset marker, which Casa UI still keeps in the frontend system data.

Before removing them, keep in mind what they are still good for:

- a rollback to 0.1.0-beta.28 up to beta.31 works either way, since those releases load their own `.storage/casaui_*` files and only copy them onto the old keys;
- a rollback to 0.1.0-beta.27 or earlier has no integration store and reads only these keys. It shows the layout as it was at the last change made under beta.31, or starts from an empty setup once the keys are removed. Download a dashboard backup first if you might need that.

## Emergency recovery

If Casa UI does not open:

- use the standard Home Assistant dashboard;
- temporarily disable or remove the Casa UI integration;
- reinstall a known release from HACS and restart Home Assistant;
- record the installed version, browser, operating system, and `casaui` log messages;
- never share tokens, PINs, or complete storage files in support tickets.
