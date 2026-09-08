# Installation

Casa UI is installed by copying the integration onto the Home Assistant host.
It is not distributed through HACS, so nothing else writes to its directory and
no automatic update can overwrite local work. Earlier manual `/www` and
`panel_custom` installations are legacy and are not part of this path.

If the host previously ran the upstream Domus UI, follow
[Migrating an existing Domus UI install](migration-from-domus-ui.md) first: the
old integration has to be removed from HACS before Casa UI is installed, or HACS
will keep reinstating it.

## Requirements

- Home Assistant 2025.1.0 or newer;
- an account with Owner or Administrator permissions;
- SSH access to the host, reachable by name from your `~/.ssh/config`;
- Node.js on the machine that builds the frontend.

## Install

From a checkout of this project:

```bash
npm install
npm run build
npm run deploy          # copies to the host in ~/.ssh/config as "haos"
ssh haos 'ha core restart'
```

`scripts/deploy-to-homeassistant.sh` writes
`/config/custom_components/casaui/` and archives whatever was already there into
`/config` first, so a rollback is one extraction away. Pass a different SSH host
as the first argument.

Then:

1. Go to **Settings → Devices and services → Add integration**.
2. Search for **Casa UI** and confirm.
3. Open **Casa UI** from the sidebar and complete onboarding.

The integration registers the panel and serves the frontend itself. You do not need to edit `configuration.yaml`, create a token, or copy files to `/config/www`.

## First launch

1. The welcome screen with `Get started` must appear.
2. Casa UI discovers the home through the already authenticated Home Assistant session, because the panel is served from the same origin.
3. Even when the home is detected automatically, complete Analysis, Layout, and Organize.
4. At the end, choose whether to keep the suggested layout or start from an empty canvas.

## Updating

1. Create a Casa UI dashboard backup and a Home Assistant backup.
2. Pull or edit the project, then run `npm run verify` to confirm the build is sound.
3. Run `npm run build && npm run deploy`.
4. Restart Home Assistant.
5. Hard-refresh the browser, or fully close and reopen the Home Assistant app.

See [Updates and rollback](update-and-rollback.md) for the complete procedure.

## Rolling back

The deploy script leaves a timestamped archive in `/config`:

```bash
ssh haos 'ls /config/casaui-backup-*.tar.gz'
ssh haos 'rm -rf /config/custom_components/casaui && tar -xzf /config/<backup>.tar.gz -C /config/custom_components'
ssh haos 'ha core restart'
```

Rolling the integration back does not restore an older layout by itself. Restore
the dashboard backup separately if the layout also has to go back.

## Troubleshooting

### Casa UI does not appear in the integrations list

- Restart Home Assistant after deploying.
- Clear the browser cache.
- Confirm that `/config/custom_components/casaui/manifest.json` exists.
- Check Home Assistant logs for `casaui` errors.

### The panel is black or does not load

- Confirm that `/config/custom_components/casaui/frontend/index.html` exists. If it is missing, the build did not run before the deploy; run `npm run build` and deploy again.
- Hard-refresh the browser.
- Check the browser console for failed requests under `/casaui_static/`.

### Edit Mode is unavailable

- Confirm the account has Owner or Administrator permissions in Home Assistant.
- Confirm the panel is open through Home Assistant rather than a direct URL to the built files, since the panel bridge only works same-origin.

### The sidebar entry survives an uninstall

Home Assistant occasionally keeps a panel registered after a failed unload. Restart Home Assistant; the integration removes the panel unconditionally on unload.

## Building

```bash
npm install
npm run verify          # typecheck, locale parity, unit tests, build, budget, audit
npm run build
```

`npm run verify` is the gate to pass before deploying. The build emits `dist/`,
including `ha-dashboard-builder-panel.js`, which Vite extracts verbatim from the
fenced block in [the panel bridge document](home-assistant-panel-bridge.md).
Edit that document rather than the built file.
