# Migrating an existing Domus UI install to Casa UI

The fork renamed the Home Assistant domain from `domusos` to `casaui`. Home
Assistant keys a config entry by its domain, so the old entry cannot be carried
over: it has to be removed and Casa UI added in its place.

Run these once, on the host that currently has Domus UI installed.

## 1. Take the old integration out of HACS

HACS still tracks `Mattia2399/DomusUI` and will re-download it over the top of
anything placed in `custom_components/domusos/`. Remove it first.

In Home Assistant: **HACS → Integrations → Domus UI → ⋮ → Remove**. Confirm the
removal of the repository, not just the update.

## 2. Remove the old config entry

**Settings → Devices and services → Domus UI → ⋮ → Delete**.

This removes the sidebar panel at `/domusos`. It does not touch the shared
dashboard document stored in Home Assistant.

## 3. Delete what is left on disk

```bash
ssh haos 'rm -rf /config/custom_components/domusos'
```

## 4. Install Casa UI

From the project on the laptop:

```bash
npm run build
npm run deploy
ssh haos 'ha core restart'
```

The deploy script writes `/config/custom_components/casaui/` and backs up
anything already there into `/config` first.

## 5. Add the integration

**Settings → Devices and services → Add integration → Casa UI**. It creates a
single entry and registers the panel at `/casaui`.

## What carries over, and what does not

The shared house document, the dashboard layout, the revision history and the
app configurations are stored under keys that the rename did not change:

- `premium-home.shared-house.v1`
- `premium-home.dashboard-revisions.v1`
- `premium-home.dashboard-reset.v1`
- `domusos.app-configurations.v1`

They were deliberately left alone, so the layout you had is still in Home
Assistant and Casa UI reads it. The last key still carries the old prefix; it is
an internal identifier that nothing displays, and renaming it would orphan the
stored app configuration for no benefit.

Since 0.1.0-beta.28 the Casa UI integration keeps the layout, the revision
history and the app configurations in its own `.storage/casaui_*` files. It
imports each from its frontend system data key once, when its file does not
exist yet, and releases after 0.1.0-beta.31 no longer read those keys after
that import. Only `premium-home.dashboard-reset.v1` is still used where it is.
See `docs/update-and-rollback.md` for removing the old keys by hand.

What does not carry over is anything the browser held on its own: the language
choice, the appearance and background preference, and the device confirmation
passkey. Those are per-device by design and are set again on first use.

## Rolling back

The deploy script leaves a timestamped archive in `/config`. To go back:

```bash
ssh haos 'ls /config/casaui-backup-*.tar.gz'
ssh haos 'rm -rf /config/custom_components/casaui && tar -xzf /config/<backup>.tar.gz -C /config/custom_components'
ssh haos 'ha core restart'
```

Going back to upstream Domus UI instead means reinstalling it through HACS and
adding its config entry again.
