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
`/config` first, so a rollback is one extraction away. It unpacks the new files
beside the install and swaps them in with a rename, so Home Assistant never
serves a half-copied frontend. Pass a different SSH host as the first argument.
The restart above is only needed for the first install; see Updating for later
deploys.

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
3. If you want to know what the deploy will do first, run
   `npm run deploy -- --build --dry-run`. It builds and stages as usual, copies
   the archive to the host's `/tmp`, says whether the deploy would reload Casa UI
   or need a Core restart, and runs the health check below against the version
   installed now. Nothing is installed, reloaded or restarted.
4. Run `npm run deploy -- --build` (or `npm run build && npm run deploy`) and
   follow what it prints. When only the frontend changed (a version bump alone
   counts as that), it reloads the Casa UI config entry through the Supervisor
   API and Core keeps running. When any `*.py` file or `manifest.json` changed,
   Core has to restart:
   - without `--restart` the script says so and leaves the restart to you
     (`ssh haos 'ha core restart'`), because a Core restart often hangs the
     Zigbee dongle. No health check runs, since Core still runs the old Python;
     after your restart, `npm run deploy -- --dry-run` checks what is installed;
   - with `npm run deploy -- --build --restart` it restarts Core itself, waits for
     the API, for ZHA (up to 8 minutes, printing progress: the recovery
     automation resets a hung dongle after 2 minutes) and for Casa UI, then runs
     the health check. If ZHA is still down after 8 minutes it warns and carries
     on, since that is not Casa UI's to fix.
5. Refresh open Casa UI pages, or fully close and reopen the Home Assistant app.
   The panels load `index.html?v=<version>-<hash of the deployed files>` and
   `index.html` is served with `Cache-Control: no-cache`, so no hard refresh or
   version bump is needed to get the new build.

See [Updates and rollback](update-and-rollback.md) for the complete procedure.

## What the deploy checks

Once the new version runs, the script checks it from the host and prints PASS or
FAIL for each part:

- the Casa UI config entry is `loaded`;
- the `casaui` panel, and `bebe` when it is registered, carries the new version
  and cache key: module and app URLs end in `?v=<version>-<hash>`, with the hash
  of `index.html` and the panel bridge computed the way the integration does;
- `index.html` is served with `Cache-Control: no-cache`, and every frontend file
  answers 200 from `http://homeassistant:8123` (Core itself, not the
  Supervisor's proxy) with the right `Content-Type` and the installed bytes.
  That covers every file in the directory, what `index.html` references, every
  chunk listed in Vite's `.vite/manifest.json` (lazy pages and the
  `locale-xx-*.js` language chunks), MapLibre, the panel bridge, and the two
  `?v=` URLs the panels open;
- the read-only websocket commands the release defines answer:
  `casaui/radio/stations`, `casaui/tv/session`, `casaui/config/get` for each of
  the three documents, and `casaui/client_log/list`. A command Core does not know
  means Core has not loaded this release's Python. Commands that change data are
  never called, so a new read-only command has to be added to `READ_ONLY_CALLS`
  in the script to be checked;
- `ha core logs` holds no new ERROR from Casa UI since the deploy started, meaning
  one from a `custom_components.casaui` logger, a traceback through its code, or
  a setup failure. Browser error reports (`custom_components.casaui.frontend`)
  are counted apart and do not fail the check, because open pages may still run
  the previous version.

When the check fails, the script rolls back on its own (see below). One deploy
runs at a time on the host; a second one stops before touching anything.

The exit status says how it ended:

| Status | Meaning |
| --- | --- |
| 0 | installed and healthy; or installed with a Core restart left to you, a first install, or no config entry yet; with `--dry-run`, the installed version passed |
| 1 | stopped before installing anything, so the host is unchanged (build missing, copy failed, API unreachable, another deploy running) |
| 2 | wrong arguments |
| 3 | `--dry-run` only: the installed version fails the health check |
| 4 | the new version failed the check and was rolled back; the previous one passes again |
| 5 | rolled back, but the previous version fails too, so Home Assistant or the check is more likely at fault than the release |
| 6 | stopped in an unexpected state after installing, or the rollback did not complete: read the messages and restore the named backup by hand |
| 255 | ssh could not reach the host, or the connection dropped |

## Rolling back

A failed health check rolls back by itself. The backup this run made is swapped
back in with the same two renames as the install, Casa UI is reloaded (after a
`--restart` deploy, Core is restarted a second time instead, and the script says
why), and the check runs again on the restored version. The failed version is
kept, with the check's report as `health-check.txt`, in
`/config/casaui-failed-<date>.tar.gz`, and the script prints that path.

To roll back by hand, use one of the timestamped archives the deploy leaves in
`/config`:

```bash
ssh haos 'ls /config/casaui-backup-*.tar.gz'
ssh haos 'rm -rf /config/custom_components/casaui && tar -xzf /config/<backup>.tar.gz -C /config/custom_components'
ssh haos 'ha core restart'
```

The script never deletes old backups or failed versions (about 2.5 MB each), so
prune them by hand now and then.

To try the rollback without touching the install, point the script at a copy.
Home Assistant does not load it, so the script never reloads Casa UI or restarts
Core for it, but the health check still asks the real Home Assistant, so a build
that differs from what is installed fails and gets rolled back:

```bash
ssh haos 'mkdir -p /tmp/casaui-test && cp -a /config/custom_components/casaui /tmp/casaui-test/'
CASAUI_DEPLOY_TARGET=/tmp/casaui-test/casaui bash scripts/deploy-to-homeassistant.sh --restart
```

Run the script with `bash` directly for this. Through npm on Windows the variable
arrives rewritten as a Windows path (`C:/Users/...`), which the script refuses.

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
