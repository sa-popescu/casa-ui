# Updates and rollback

Updated: 2026-10-01 (release 1.0.0)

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

## Data kept by earlier releases

Releases before 1.0 were only ever installed from source. If you ran one, two
things may still be around, and neither needs anything from you:

- before 0.1.0-beta.28 the shared documents lived in Home Assistant's frontend
  system data (`.storage/frontend.system_data`). The integration imports them
  once into `.storage/casaui_*` and never reads those keys again. The keys keep
  the copy they last held; `shared_store.py` names them (`LEGACY_*_KEY`), and an
  administrator can clear one from the browser console of Home Assistant with
  `await document.querySelector("home-assistant").hass.callWS({ type: "frontend/set_system_data", key: "<key>", value: null })`.
  Keep them if you might roll back to beta.27 or earlier, which reads only them;
- 1.0 renamed a few keys and schema names. The browser keys move on each
  device the first time 1.0 runs there (`src/services/legacyStorageMigration.ts`),
  the dashboard reset marker in the frontend system data moves once at start,
  and the schema names inside the stored layout and its archive change with
  the first change saved under 1.0 (reading never rewrites the files). A
  rollback to an earlier release before anything was saved works as before,
  minus the moved browser preferences (language, an unfinished edit). After
  a change was saved, an earlier release refuses the stored layout as damaged,
  so going back then means restoring the Home Assistant backup made before
  the update.

## Emergency recovery

If Casa UI does not open:

- use the standard Home Assistant dashboard;
- temporarily disable or remove the Casa UI integration;
- reinstall a known release from HACS and restart Home Assistant;
- record the installed version, browser, operating system, and `casaui` log messages;
- never share tokens, PINs, or complete storage files in support tickets.
