# Updates and rollback

Updated: 2026-11-30 (release 1.13.0)

## Before updating

1. Download a dashboard backup from Casa UI.
2. Create a Home Assistant backup.
3. Read the new release notes in `CHANGELOG.md`.
4. Confirm that the GitHub Release contains `casaui.zip` and `SHA256SUMS`.
5. Remember that backups and synchronization exclude tokens, PINs, codes, and passkeys.

## Update from Casa UI

From 1.13.0, an administrator updates Casa UI from Settings:

1. When a newer release has been found, a card at the top of Settings shows
   it. Tap Update; it is downloaded and installed.
2. The card then asks to restart Home Assistant. Tap the button; Casa UI
   reloads itself once Home Assistant is back.
3. Other screens (wall tablets, phones) show a Reload button in Settings
   until they are reloaded or reopened.

From Home Assistant 2026.11, HACS is part of Home Assistant as the
Marketplace (Settings, Marketplace), and what HACS installed moves there by
itself, Casa UI included. The Marketplace looks for new releases of a
repository added from a link every 48 hours, so a release can take up to two
days to appear. Its update also shows under Settings, Updates.

## Update through HACS or the Marketplace

1. Open HACS (from Home Assistant 2026.11: Settings, Updates) and select Casa UI.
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

Releases before 1.0 were only ever installed from source. From 1.0 to 1.8
Casa UI took over, once, what they had saved; since 1.9.0 it reads none of
it. If you ran one of them, this may still be around:

- before 0.1.0-beta.28 the shared documents lived in Home Assistant's frontend
  system data (`.storage/frontend.system_data`), under the keys
  `premium-home.shared-house.v1`, `premium-home.dashboard-revisions.v1` and
  `casaui.app-configurations.v1`. 1.0 to 1.8 imported them into
  `.storage/casaui_*`. The keys keep the copy they last held and nothing reads
  them; an administrator can clear one from the browser console of Home
  Assistant with
  `await document.querySelector("home-assistant").hass.callWS({ type: "frontend/set_system_data", key: "<key>", value: null })`;
- 1.0 renamed a few browser keys, schema names and the key of the dashboard
  reset marker, and 1.0 to 1.8 moved what was under the old names (the
  schema names inside a stored document only with its next saved change).
  An install that goes straight from a release before 1.0 to 1.9.0 or later
  does not get its dashboard back: from 0.1.0-beta.27 or earlier it starts
  empty, and from beta.28 on the stored layout and its archive are reported
  as damaged. Install 1.8.0 first, open Casa UI once on each device and save
  one change to the dashboard, then update.

A rollback from 1.9.0 to 1.8.0 works as usual: both read the same files.

A rollback from 1.10.0 to 1.9.0 also works, with two things to know. The
appliance settings are version 5 in 1.10.0 (actions, the household's status
lines, consumables); 1.9.0 shows them and changes nothing in them, so
hiding an appliance, a kind or "Edit page" wait until 1.10.0 is back. The
consumables' replacement dates stay in `.storage/casaui_consumables`, which
1.9.0 does not read, and the "Casa UI consumables" sensor is reported as no
longer provided until 1.10.0 is back.

A rollback from 1.11.0 to 1.10.0 works as usual: both read the same files.
1.11.0 stopped reading what releases before 1.0 left in a browser (the old
layout versions, background key and passkey key) and deleted none of it, so
1.10.0 reads it again where a browser still holds it.

A rollback from 1.11.1 to 1.11.0 works as usual: the integration and the
stored files are the same in both.

## Emergency recovery

If Casa UI does not open:

- use the standard Home Assistant dashboard;
- temporarily disable or remove the Casa UI integration;
- reinstall a known release from HACS and restart Home Assistant;
- record the installed version, browser, operating system, and `casaui` log messages;
- never share tokens, PINs, or complete storage files in support tickets.
