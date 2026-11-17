# Installing from source

For developers, and for anyone who wants to run a build of their own: build
the app on your computer and install it on the Home Assistant host over SSH,
with a backup before and a health check after. Most people should install a
release instead, see [Installation](installation.md).

A HACS install and a source install write the same folder,
`/config/custom_components/casaui/`. Pick one: HACS will replace a source
install the next time it updates Casa UI.

## Requirements

- Home Assistant 2026.3 or newer;
- an account with Owner or Administrator permissions;
- SSH access to the host (for example the Advanced SSH & Web Terminal add-on),
  reachable by a name in your `~/.ssh/config`. The scripts use the name `haos`
  unless you pass another one;
- Node.js 22.22 or newer on the machine that builds the frontend.

## Install

From a checkout of this project:

```bash
npm ci
npm run build
npm run deploy          # copies to the host named "haos" in ~/.ssh/config
ssh haos 'ha core restart'
```

`npm ci` installs exactly what `package-lock.json` names and never rewrites it.

`scripts/deploy-to-homeassistant.sh` writes
`/config/custom_components/casaui/` and archives whatever was already there into
`/config` first, so a rollback is one extraction away. It unpacks the new files
beside the install and swaps them in with a rename, so Home Assistant never
serves a half-copied frontend. Pass a different SSH host as the first argument.
The restart above is only needed for the first install; see Updating for later
deploys.

Then:

1. Go to Settings, Devices and services, Add integration.
2. Search for Casa UI and confirm.
3. Open Casa UI from the sidebar.

The integration registers the panel and serves the frontend itself. You do not need to edit `configuration.yaml`, create a token, or copy files to `/config/www`.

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
     (`ssh haos 'ha core restart'`), because on some hosts a Core restart
     leaves the Zigbee dongle hung for a while. No health check runs, since Core still runs the old Python;
     after your restart, `npm run deploy -- --dry-run` checks what is installed;
   - with `npm run deploy -- --build --restart` it restarts Core itself, waits for
     the API, for ZHA when the host has it (up to 8 minutes, printing
     progress) and for Casa UI, then runs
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
  `locale-xx-*.js` language chunks), the panel bridge, and the two
  `?v=` URLs the panels open;
- the read-only websocket commands the release defines answer:
  `casaui/radio/stations`, `casaui/tv/session`, `casaui/config/get` for each of
  the three documents, and `casaui/client_log/list`. A command Core does not know
  means Core has not loaded this release's Python. A stored document the
  release refuses (`casaui/config/get` answering `invalid_format`) fails the
  check too, since no screen could read it. Commands that change data are
  never called, so a new read-only command has to be added to `READ_ONLY_CALLS`
  in the script to be checked;
- `ha core logs` holds no new ERROR from Casa UI since the deploy started, meaning
  one from a `custom_components.casaui` logger, a traceback through its code, or
  a setup failure. Browser error reports (`custom_components.casaui.frontend`)
  are counted apart and do not fail the check, because open pages may still run
  the previous version. The script reads the last 10000 lines; when
  Supervisor breaks that read off (it can, at a damaged journal entry), it
  tries 5000, 2000, 1000 and 500 lines in turn and says so, and also when the
  lines it read begin after the deploy started.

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

After a deploy that passed its health check the script keeps the ten newest
backups and removes the older ones; a failed deploy removes none. Failed
versions (`casaui-failed-*`, about 2.5 MB each) are never removed, so prune
those by hand now and then.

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

See [Installation](installation.md#troubleshooting).

## Building

```bash
npm ci
npm run verify          # typecheck, locale parity, unit tests, build, budget, audit
npm run build
```

`npm run verify` is the gate to pass before deploying. The build emits `dist/`,
including `ha-dashboard-builder-panel.js`, which Vite extracts verbatim from the
fenced block in [the panel bridge document](home-assistant-panel-bridge.md).
Edit that document rather than the built file.
