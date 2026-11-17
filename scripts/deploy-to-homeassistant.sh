#!/usr/bin/env bash
# Installs a locally built Casa UI on a Home Assistant host, checks that it
# works, and puts the previous version back when it does not.
#
# This is how Casa UI is installed. The project is not distributed through
# HACS, so nothing else writes to this directory and no automatic update can
# overwrite it. The previous install is backed up into /config first; after a
# deploy that passed its health check only the ten newest backups are kept.
#
# The new files are unpacked beside the install and swapped in with two
# renames, so Home Assistant never serves a half-extracted copy. Then:
#   - only the frontend changed: the Casa UI config entry is reloaded through
#     the Supervisor API and Core keeps running. A Core restart often leaves
#     the Zigbee dongle hung, so restarts are kept for when they are needed.
#   - Python code or manifest.json changed: Core must restart to load it.
#     Without --restart the script says so and leaves the restart to you.
#     With --restart it restarts Core, then waits for the API, for Zigbee
#     (ZHA, up to 8 minutes: an automation resets a hung dongle) and for
#     Casa UI to be loaded.
#
# Once the new version runs (after the reload, or after the restart), a health
# check follows, run on the host itself:
#   - the Casa UI config entry is loaded;
#   - its panels are registered with the new version and cache key (module
#     and app URLs carry ?v=<version>-<hash>);
#   - index.html is served with Cache-Control: no-cache, and every frontend
#     file (the entry, the lazy and language chunks Vite's manifest lists,
#     the panel bridge, everything else in the directory) answers
#     200 from http://homeassistant:8123 with the right Content-Type and the
#     installed bytes;
#   - the read-only websocket commands the release defines answer
#     (casaui/radio/stations, casaui/tv/session, casaui/config/get, ...);
#   - the Core log (ha core logs) has no ERROR from Casa UI since the deploy
#     started.
# When it fails, the backup is swapped back in the same way, Casa UI is
# reloaded (or Core restarted again, saying why, when Core had loaded the new
# Python), the check runs on the restored version, and the script exits
# non-zero. The failed version is kept, with the check's report, as
# /config/casaui-failed-<date>.tar.gz.
#
# Usage:
#   scripts/deploy-to-homeassistant.sh [ssh-host] [--build] [--restart] [--dry-run]
#   npm run deploy -- [ssh-host] [--build] [--restart] [--dry-run]
#
#   --build    run `vite build` first; otherwise dist/ must already hold a build
#   --restart  when Python changed, restart Core, wait for it, then check
#   --dry-run  build and stage as usual, then only say what a deploy would do
#              and run the health check against the version installed now;
#              nothing is installed, reloaded or restarted
#
# The host defaults to "haos", an alias you define in ~/.ssh/config for the
# Home Assistant host (the Advanced SSH & Web Terminal add-on, for instance).
#
# Exit codes:
#   0    installed and healthy; or installed with a Core restart left to you
#        (Python changed, no --restart), a first install, or no config entry
#        yet; with --dry-run: the installed version passed the health check
#   1    stopped before installing anything: the host is unchanged
#   2    wrong arguments
#   3    --dry-run only: the installed version fails the health check
#   4    the new version failed the health check and was rolled back; the
#        previous version passes the check again
#   5    rolled back, but the previous version fails the check too, so Home
#        Assistant (or the check) is more likely at fault than the release
#   6    stopped in an unexpected state after installing, or the rollback did
#        not complete: read the messages and restore the named backup by hand
#   255  ssh could not reach the host, or the connection dropped
#
# For testing: CASAUI_DEPLOY_TARGET=/some/dir/casaui installs into that
# directory on the host instead, and keeps its backups beside it. Home
# Assistant does not load such a copy, so the script never reloads Casa UI or
# restarts Core for it, while the health check still asks the real Home
# Assistant. A copy that differs from the real install therefore fails the
# check, which is how the rollback can be tried without touching the install.

set -euo pipefail

usage() {
  sed -n '/^# Usage:/,/^# The host defaults/p' "${BASH_SOURCE[0]}" | sed -e '$d' -e 's/^# \{0,1\}//'
}

HOST="haos"
BUILD=false
RESTART=false
DRY_RUN=false
for argument in "$@"; do
  case "$argument" in
    --build) BUILD=true ;;
    --restart) RESTART=true ;;
    --dry-run) DRY_RUN=true ;;
    -h | --help)
      usage
      exit 0
      ;;
    -*)
      echo "Unknown option: $argument" >&2
      usage >&2
      exit 2
      ;;
    *) HOST="$argument" ;;
  esac
done

# Both reach the remote shell as words of one command line, so they are kept
# to characters that need no quoting there.
if [[ ! "$HOST" =~ ^[A-Za-z0-9._@:-]+$ ]]; then
  echo "The SSH host must be a plain host name or ~/.ssh/config alias (got: $HOST)." >&2
  exit 2
fi
REMOTE_DIR="${CASAUI_DEPLOY_TARGET:-/config/custom_components/casaui}"
if [[ ! "$REMOTE_DIR" =~ ^/[A-Za-z0-9._/-]+/casaui$ ]]; then
  echo "CASAUI_DEPLOY_TARGET must be an absolute path on the host ending in /casaui (got: $REMOTE_DIR)." >&2
  exit 2
fi

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="${TMPDIR:-/tmp}/casaui-deploy"
ARCHIVE="${TMPDIR:-/tmp}/casaui-deploy.tar.gz"
# Unique per run, so an upload never lands on an archive that another run is
# still unpacking.
RUN_ID="$(date +%Y%m%d-%H%M%S)-$$"
if [[ "$DRY_RUN" == true ]]; then
  MODE="dry-run"
  REMOTE_ARCHIVE="/tmp/casaui-dry-run-$RUN_ID.tar.gz"
else
  MODE="deploy"
  REMOTE_ARCHIVE="/tmp/casaui-deploy-$RUN_ID.tar.gz"
fi

cd "$PROJECT_ROOT"

if [[ "$BUILD" == true ]]; then
  echo "Building the frontend…"
  npx vite build
fi

if [[ ! -f dist/index.html ]]; then
  echo "dist/index.html is missing. Run 'npm run build' first, or pass --build." >&2
  exit 1
fi

if [[ ! -f dist/ha-dashboard-builder-panel.js ]]; then
  echo "dist/ha-dashboard-builder-panel.js is missing; the build did not emit the panel bridge." >&2
  exit 1
fi

echo "Staging the payload…"
rm -rf "$STAGE"
mkdir -p "$STAGE/casaui"

# The Python side of the integration.
cp custom_components/casaui/*.py "$STAGE/casaui/"
cp custom_components/casaui/manifest.json "$STAGE/casaui/"
cp custom_components/casaui/strings.json "$STAGE/casaui/"
# The descriptions of the casaui.* actions (house modes) in Home Assistant.
cp custom_components/casaui/services.yaml "$STAGE/casaui/"
mkdir -p "$STAGE/casaui/translations"
cp custom_components/casaui/translations/*.json "$STAGE/casaui/translations/"
if [[ -d custom_components/casaui/brand ]]; then
  mkdir -p "$STAGE/casaui/brand"
  cp custom_components/casaui/brand/* "$STAGE/casaui/brand/"
fi

# The built frontend, including the panel bridge vite emits from the docs and
# Vite's manifest (.vite/manifest.json), which the health check reads.
mkdir -p "$STAGE/casaui/frontend"
cp -r dist/. "$STAGE/casaui/frontend/"

echo "Creating the archive…"
rm -f "$ARCHIVE"
# Application control on the managed laptop refuses to run Git for Windows'
# own tar (/usr/bin/tar: Permission denied), so Windows' bsdtar is preferred
# when it exists. Both accept these flags, and Git Bash converts the paths.
TAR_BIN="tar"
if [[ -x /c/Windows/System32/tar.exe ]]; then
  TAR_BIN="/c/Windows/System32/tar.exe"
fi
"$TAR_BIN" -czf "$ARCHIVE" -C "$STAGE" casaui

echo "Copying to $HOST…"
# Streamed through ssh rather than scp: ssh is needed below anyway, so this is
# one binary fewer that the same application control could block.
if ! ssh "$HOST" "cat > $REMOTE_ARCHIVE" <"$ARCHIVE"; then
  echo "The archive could not be copied to $HOST; nothing was installed." >&2
  exit 1
fi

if [[ "$DRY_RUN" == true ]]; then
  echo "Checking $HOST (dry run)…"
else
  echo "Installing on $HOST…"
fi
# The remote script is quoted, so nothing in it is expanded on this side. It
# gets the install directory, the host name, the archive, the mode and
# whether it may restart Core as $1 to $5, and exits with the codes above.
remote_status=0
ssh "$HOST" bash -s -- "$REMOTE_DIR" "$HOST" "$REMOTE_ARCHIVE" "$MODE" "$RESTART" <<'REMOTE' || remote_status=$?
# Runs on the host. Everything below only defines functions until the last
# line starts main() with stdin from /dev/null: bash reads this script from
# ssh's stdin, and a command that reads stdin (ha, python3) would otherwise
# swallow the rest of the script.
set -euo pipefail

# The real install. Any other target is a test copy (CASAUI_DEPLOY_TARGET).
REAL_TARGET="/config/custom_components/casaui"

# If a run stopped between the two renames of a swap, the copy that was
# installed is in $WORK/previous and nowhere else: put it back before anything
# is removed.
clean_up() {
  if [ ! -d "$TARGET" ] && [ -d "$WORK/previous" ]; then
    mv "$WORK/previous" "$TARGET"
    echo "An interrupted swap was found; the copy installed before it was put back in $TARGET." >&2
  fi
  rm -rf "$WORK"
}

# Runs on every exit: cleans up, and turns an unexpected failure into the exit
# code that says whether the install was touched.
on_exit() {
  local status=$?
  set +e
  if [ "$MODE" = deploy ]; then
    clean_up
  fi
  rm -f "$ARCHIVE"
  if [ -n "$RUN_DIR" ]; then
    rm -rf "$RUN_DIR"
  fi
  if [ "$INSTALLED" = true ]; then
    case "$status" in
      0 | 4 | 5 | 6) ;;
      *)
        echo "The deploy stopped unexpectedly (status $status) after the new files were installed; they are still in place." >&2
        echo "If Casa UI is broken, restore the backup by hand: $BACKUP" >&2
        status=6
        ;;
    esac
  else
    case "$status" in
      0 | 1 | 3) ;;
      *) status=1 ;;
    esac
  fi
  exit "$status"
}

# One checksum over the Python side: every *.py and manifest.json. The
# release version lines are left out, because every release bumps them and
# the frontend reads the deployed version at setup anyway, so a version bump
# alone does not call for a restart.
python_fingerprint() {
  (
    cd "$1"
    find . -path ./frontend -prune -o -name __pycache__ -prune -o \
      -type f \( -name '*.py' -o -name manifest.json \) -print \
      | LC_ALL=C sort \
      | while IFS= read -r file; do
          printf '%s\n' "$file"
          sed -E '/^VERSION = "[^"]*"[[:space:]]*$/d; /^[[:space:]]*"version": "[^"]*",?[[:space:]]*$/d' "$file"
        done
  ) | sha256sum | cut -d ' ' -f 1
}

is_complete() {
  [ -f "$1/manifest.json" ] && [ -f "$1/frontend/index.html" ]
}

read_entry_id() {
  python3 -c '
import json
with open("/config/.storage/core.config_entries", encoding="utf-8") as storage:
    entries = json.load(storage)["data"]["entries"]
print(next((entry["entry_id"] for entry in entries if entry.get("domain") == "casaui"), ""))
'
}

manual_reload_hint() {
  echo "Reload it by hand: Settings > Devices and services > Casa UI > three dots > Reload," >&2
  echo "or restart Core if that fails: ssh $HOST_NAME 'ha core restart'" >&2
}

duration() {
  printf '%dm%02ds' $(($1 / 60)) $(($1 % 60))
}

helper() {
  python3 -u "$RUN_DIR/deploy_helper.py" "$@"
}

# Reloading, restarting and checking all go through the Supervisor API, so a
# deploy that could not use it is not started at all: it could not be checked,
# nor rolled back on its own.
preflight_api() {
  local reason
  if [ -z "${SUPERVISOR_TOKEN:-}" ]; then
    echo "SUPERVISOR_TOKEN is not set in this shell, so the Supervisor API cannot be used to reload and check Casa UI." >&2
    return 1
  fi
  if ! reason="$(helper api 2>&1)"; then
    echo "Home Assistant Core's API does not answer ($reason), so Casa UI could not be reloaded and checked." >&2
    return 1
  fi
}

# Reloads the Casa UI config entry. Returns non-zero, saying why, when it did
# not end up loaded.
reload_entry() {
  local api="http://supervisor/core/api/config/config_entries" response http_status state
  if [ "$TEST_TARGET" = true ]; then
    echo "  (test target: the real Casa UI config entry is not reloaded)"
    return 0
  fi
  if ! response="$(curl -sS -X POST -H "Authorization: Bearer $SUPERVISOR_TOKEN" \
    -w '\n%{http_code}' "$api/entry/$ENTRY_ID/reload")"; then
    echo "The reload request did not reach Home Assistant." >&2
    return 1
  fi
  http_status="${response##*$'\n'}"
  if [ "$http_status" != "200" ]; then
    echo "The reload answered HTTP $http_status: ${response%$'\n'*}" >&2
    return 1
  fi
  # The reload answers 200 even when setup then fails, so the entry's state
  # says whether Casa UI is running again.
  state="$(helper entry-state casaui 2>/dev/null || true)"
  if [ "$state" != "loaded" ]; then
    echo "Casa UI was reloaded but is not running (state: ${state:-unknown}); check the Home Assistant log." >&2
    return 1
  fi
}

# wait_for_core <seconds>: until Core's API answers.
wait_for_core() {
  local limit="$1" start elapsed next_report=30 reason
  start="$(date +%s)"
  while :; do
    if reason="$(helper api 2>&1)"; then
      echo "  Core's API answers ($(duration $(($(date +%s) - start))))."
      return 0
    fi
    elapsed=$(($(date +%s) - start))
    if [ "$elapsed" -ge "$limit" ]; then
      echo "  Core's API still does not answer after $(duration "$elapsed") ($reason)." >&2
      return 1
    fi
    if [ "$elapsed" -ge "$next_report" ]; then
      echo "  still waiting for Core's API after $(duration "$elapsed") ($reason)…"
      next_report=$((next_report + 30))
    fi
    sleep 5
  done
}

# wait_for_entry <domain> <label> <seconds>: until the domain's config entry
# is loaded. A domain without an entry on this host is not waited for.
wait_for_entry() {
  local domain="$1" label="$2" limit="$3" start elapsed next_report=30 state
  start="$(date +%s)"
  while :; do
    state="$(helper entry-state "$domain" 2>/dev/null)" || state="unreachable"
    elapsed=$(($(date +%s) - start))
    case "$state" in
      loaded)
        echo "  $label is loaded ($(duration "$elapsed"))."
        return 0
        ;;
      none)
        echo "  $label has no config entry on this host; not waiting for it."
        return 0
        ;;
    esac
    if [ "$elapsed" -ge "$limit" ]; then
      echo "  $label is still $state after $(duration "$elapsed")." >&2
      return 1
    fi
    if [ "$elapsed" -ge "$next_report" ]; then
      echo "  $label: $state after $(duration "$elapsed")…"
      next_report=$((next_report + 30))
    fi
    sleep 5
  done
}

# restart_core <why>: says why, restarts Core (never for a test target), then
# waits for its API, for ZHA and for Casa UI. Returns non-zero when Core or
# Casa UI did not come back in time. ZHA only warns: the recovery automation
# looks after the dongle, and it is not Casa UI's to fix.
restart_core() {
  local pid waited=0 status=0
  echo "$1"
  RESTARTED=true
  if [ "$TEST_TARGET" = true ]; then
    echo "  (test target: Core is not restarted; the waits below ask the running Core)"
  else
    # In the background, with a line every 30 seconds: ha core restart only
    # returns once Core is back, and a silent ssh session can be dropped.
    ha core restart --no-progress >"$RUN_DIR/restart.log" 2>&1 &
    pid=$!
    while kill -0 "$pid" 2>/dev/null; do
      sleep 5
      waited=$((waited + 5))
      if [ $((waited % 30)) -eq 0 ]; then
        echo "  Core is restarting ($(duration "$waited"))…"
      fi
    done
    wait "$pid" || status=$?
    sed 's/^/  /' "$RUN_DIR/restart.log"
    if [ "$status" -ne 0 ]; then
      echo "  ha core restart exited with status $status; waiting for Core anyway." >&2
    fi
  fi
  echo "Waiting for Home Assistant Core's API (up to 6 minutes)…"
  wait_for_core 360 || return 1
  echo "Waiting for Zigbee (ZHA) when the host has it, up to 8 minutes: some Zigbee dongles need a while, or a reset, after a Core restart…"
  if ! wait_for_entry zha ZHA 480; then
    echo "  ZHA did not come back in time. Going on with the Casa UI check." >&2
  fi
  echo "Waiting for Casa UI (up to 3 minutes)…"
  wait_for_entry casaui "Casa UI" 180
}

# run_health_check <since, epoch seconds> <report file>: checks the version in
# $TARGET, printing the report and saving it. Non-zero when a check fails.
# How many backups of earlier installs stay beside the config. Older ones are
# removed, but only after a deploy that passed its health check, so a failed
# deploy never costs a backup.
KEEP_BACKUPS=10

prune_backups() {
  local backups=() old index
  # A glob rather than find: /config is a symbolic link on Home Assistant OS,
  # which find does not enter. The names carry the date and time, so the glob
  # lists the oldest first.
  for old in "$KEEP_DIR"/casaui-backup-????????-??????.tar.gz; do
    if [ -f "$old" ]; then
      backups+=("$old")
    fi
  done
  for (( index = 0; index < ${#backups[@]} - KEEP_BACKUPS; index++ )); do
    if rm -f -- "${backups[$index]}"; then
      echo "Removed the old backup ${backups[$index]}"
    fi
  done
}

run_health_check() {
  helper health "$TARGET" "$1" 2>&1 | tee "$2"
}

rollback_failed() {
  echo "The rollback did not complete: $1." >&2
  echo "The failed version stays installed. Restore the previous one by hand from $BACKUP:" >&2
  echo "  ssh $HOST_NAME 'rm -rf $TARGET && tar -xzf $BACKUP -C $PARENT'" >&2
  exit 6
}

# Puts back the backup this run made, with the same two-rename swap as the
# install, activates it and checks it. Never returns: exits 4, 5 or 6.
roll_back() {
  local started
  started="$(date +%s)"
  echo
  echo "The new version failed the health check; rolling back to $BACKUP"

  rm -rf "$WORK/restore" "$WORK/failed"
  mkdir -p "$WORK/restore" || rollback_failed "$WORK/restore could not be created"
  if tar -xzf "$BACKUP" -C "$WORK/restore" && is_complete "$WORK/restore/casaui"; then
    :
  elif is_complete "$WORK/previous"; then
    echo "The backup could not be extracted; restoring the copy this run set aside, which is the same install." >&2
    rm -rf "$WORK/restore/casaui"
    mv "$WORK/previous" "$WORK/restore/casaui" || rollback_failed "the set-aside copy could not be moved"
  else
    rollback_failed "the backup could not be extracted"
  fi

  # The same swap as the install: the target is only absent between these
  # two renames, and clean_up puts the failed version back if the second one
  # does not happen.
  rm -rf "$WORK/previous"
  mv "$TARGET" "$WORK/previous" || rollback_failed "the failed version could not be moved aside"
  mv "$WORK/restore/casaui" "$TARGET" || rollback_failed "the previous version could not be moved into place"
  echo "The previous version is back in $TARGET."

  # The failed version is evidence, never dropped silently: archived with the
  # check's report (busybox tar takes a single -C, hence one directory), or
  # kept as a directory when the archive cannot be written.
  if mkdir -p "$WORK/failed" && mv "$WORK/previous" "$WORK/failed/casaui" &&
    cp "$RUN_DIR/health-check.txt" "$WORK/failed/health-check.txt" &&
    tar -czf "$FAILED" -C "$WORK/failed" casaui health-check.txt; then
    echo "The failed version and its health check report are kept in $FAILED"
  else
    rm -f "$FAILED"
    if [ -d "$WORK/previous" ]; then
      { mkdir -p "$WORK/failed" && mv "$WORK/previous" "$WORK/failed/casaui"; } || true
    fi
    if mv "$WORK/failed" "$KEEP_DIR/casaui-failed-$STAMP"; then
      echo "The failed version could not be archived; its files are kept in $KEEP_DIR/casaui-failed-$STAMP instead." >&2
    else
      echo "The failed version could not be archived nor kept; it is lost." >&2
    fi
  fi

  if [ "$RESTARTED" = true ] && [ "$(python_fingerprint "$TARGET")" != "$NEW_FINGERPRINT" ]; then
    restart_core "Restarting Home Assistant Core again, the second restart of this run: Core loaded the failed version's Python, and the restored Python only loads on a restart." || true
  else
    echo "Reloading the Casa UI config entry to serve the previous version."
    reload_entry || manual_reload_hint
  fi

  echo
  if run_health_check "$started" "$RUN_DIR/health-check-after-rollback.txt"; then
    echo "Rolled back: the previous version passes the health check."
    exit 4
  fi
  echo "The previous version fails the health check too, so Home Assistant (or the check) is more likely at fault than the release. It stays installed." >&2
  exit 5
}

deploy() {
  local started
  started="$(date +%s)"
  clean_up
  mkdir -p "$WORK"
  tar -xzf "$ARCHIVE" -C "$WORK"
  if ! is_complete "$WORK/casaui"; then
    echo "The archive does not hold a complete Casa UI; the install was not touched." >&2
    exit 1
  fi

  NEW_FINGERPRINT="$(python_fingerprint "$WORK/casaui")"
  OLD_FINGERPRINT=""
  if [ -d "$TARGET" ]; then
    OLD_FINGERPRINT="$(python_fingerprint "$TARGET")"
  fi
  # What running the new version takes, decided before anything changes.
  if [ -z "$OLD_FINGERPRINT" ]; then
    PLAN=first-install
  elif [ "$OLD_FINGERPRINT" = "$NEW_FINGERPRINT" ]; then
    PLAN=reload
  elif [ "$RESTART" = true ]; then
    PLAN=restart
  else
    PLAN=restart-by-hand
  fi

  ENTRY_ID=""
  if [ "$PLAN" = reload ] || [ "$PLAN" = restart ]; then
    if ! ENTRY_ID="$(read_entry_id)"; then
      echo "The config entries could not be read; nothing was installed." >&2
      exit 1
    fi
    if [ -n "$ENTRY_ID" ] && ! preflight_api; then
      echo "Nothing was installed." >&2
      exit 1
    fi
  fi

  if [ -d "$TARGET" ]; then
    echo "Backing up the current install to $BACKUP"
    tar -czf "$BACKUP" -C "$PARENT" casaui
  fi

  # The swap. The install is only absent for the instant between these two
  # renames, never while files are extracted, and clean_up puts the previous
  # one back if anything stops in between.
  if [ -d "$TARGET" ]; then
    mv "$TARGET" "$WORK/previous"
  fi
  mv "$WORK/casaui" "$TARGET"
  INSTALLED=true
  echo "Installed files:"
  find "$TARGET" -maxdepth 1 -mindepth 1 | sort

  echo
  case "$PLAN" in
    first-install)
      echo "First install: restart Home Assistant Core, then add Casa UI under"
      echo "Settings > Devices and services. This script does not restart Core:"
      echo "  ssh $HOST_NAME 'ha core restart'"
      exit 0
      ;;
    restart-by-hand)
      echo "Python code or manifest.json changed, so Home Assistant Core must restart"
      echo "to load it. Without --restart this script does not restart Core; when it suits you, run:"
      echo "  ssh $HOST_NAME 'ha core restart'"
      echo "No health check ran, since Core still runs the previous Python. After the restart,"
      echo "check it with: npm run deploy -- --dry-run"
      exit 0
      ;;
  esac
  if [ -z "$ENTRY_ID" ]; then
    echo "Casa UI has no config entry yet; add it under Settings > Devices and services."
    exit 0
  fi

  if [ "$PLAN" = reload ]; then
    echo "Only the frontend changed: reloading the Casa UI config entry instead of restarting Core."
    if reload_entry && [ "$TEST_TARGET" = false ]; then
      echo "Casa UI reloaded with the new frontend; no Core restart is needed."
    fi
  else
    restart_core "Python code or manifest.json changed and --restart was given: restarting Home Assistant Core to load it." || true
  fi

  # The check decides, whatever happened above: it also catches an entry
  # that did not reload and a Core that did not come back.
  echo
  if run_health_check "$started" "$RUN_DIR/health-check.txt"; then
    prune_backups
    echo "Refresh open Casa UI pages (or reopen the app) to load it."
    exit 0
  fi
  roll_back
}

dry_run() {
  local payload="$RUN_DIR/payload"
  mkdir -p "$payload"
  tar -xzf "$ARCHIVE" -C "$payload"
  if ! is_complete "$payload/casaui"; then
    echo "The archive does not hold a complete Casa UI." >&2
    exit 1
  fi
  echo "Dry run: nothing is installed, reloaded or restarted."
  echo "This build:     $(helper identity "$payload/casaui")"
  if [ ! -d "$TARGET" ]; then
    echo "Installed now:  nothing in $TARGET"
    echo "A deploy would be a first install: restart Core, then add Casa UI under Settings > Devices and services."
    exit 0
  fi
  echo "Installed now:  $(helper identity "$TARGET")"
  if [ "$(python_fingerprint "$payload/casaui")" != "$(python_fingerprint "$TARGET")" ]; then
    if [ "$RESTART" = true ]; then
      echo "A deploy would change Python code or manifest.json, so it would restart Core (--restart) and check the result."
    else
      echo "A deploy would change Python code or manifest.json, so Core would have to restart; with --restart the script does it and checks the result."
    fi
  else
    echo "A deploy would change the frontend at most: it would reload the Casa UI config entry, without a Core restart."
  fi
  echo
  if [ -z "${SUPERVISOR_TOKEN:-}" ]; then
    echo "SUPERVISOR_TOKEN is not set in this shell, so the installed version cannot be checked." >&2
    exit 3
  fi
  # No deploy started, so the log is read back an hour.
  if run_health_check "$(($(date +%s) - 3600))" "$RUN_DIR/health-check.txt"; then
    exit 0
  fi
  exit 3
}

# The Python half: Home Assistant API calls and the health check. Written to a
# file for each run, since the SSH add-on has no websocket client of its own.
helper_source() {
  cat <<'PY'
"""Casa UI deploy helper, run on the Home Assistant host by deploy-to-homeassistant.sh.

  api                        exit 0 when Core's API answers; else print why, exit 1
  entry-state <domain>       print the state of the domain's config entry ("none"
                             without one); exit 1 when the API cannot be asked
  identity <casaui dir>      print an install's version and frontend cache key
  health <casaui dir> <since epoch>
                             the health check; exit 0 when every check passes

The Supervisor token is read from SUPERVISOR_TOKEN and never printed.
"""

import base64
import hashlib
import json
import os
import re
import socket
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
CORE_API = "http://supervisor/core/api"
# The frontend is fetched from Core itself, the server browsers talk to: the
# Supervisor's proxy buffers whole responses and sets headers of its own.
FRONTEND_ORIGIN = "http://homeassistant:8123"
STATIC_URL_PATH = "/casaui_static"
# The cache key as custom_components/casaui/frontend_files.py derives it.
CACHE_KEY_FILES = ("index.html", "ha-dashboard-builder-panel.js")
CACHE_KEY_HEX_DIGITS = 12
PANEL_PATHS = ("casaui", "bebe")
TIMEOUT = 30
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

JAVASCRIPT = {"text/javascript", "application/javascript", "application/x-javascript"}
# A browser refuses a module script or a stylesheet served with another type,
# so these must match. Other known types are reported, but do not fail.
REQUIRED_TYPES = {
    ".html": {"text/html"},
    ".js": JAVASCRIPT,
    ".mjs": JAVASCRIPT,
    ".css": {"text/css"},
    ".json": {"application/json"},
}
EXPECTED_TYPES = {
    ".woff2": {"font/woff2"},
    ".woff": {"font/woff"},
    ".ttf": {"font/ttf", "font/sfnt"},
    ".svg": {"image/svg+xml"},
    ".png": {"image/png"},
    ".jpg": {"image/jpeg"},
    ".jpeg": {"image/jpeg"},
    ".webp": {"image/webp"},
    ".gif": {"image/gif"},
    ".avif": {"image/avif"},
    ".ico": {"image/x-icon", "image/vnd.microsoft.icon"},
    ".webmanifest": {"application/manifest+json", "application/json"},
    ".wasm": {"application/wasm"},
}

# Read-only websocket calls, each made when the installed release defines the
# command. Commands that change data are never called. A command Core does not
# know means Core has not loaded this release's Python.
READ_ONLY_CALLS = (
    {"type": "casaui/radio/stations"},
    {"type": "casaui/tv/session"},
    {"type": "casaui/config/get", "document": "shared_house"},
    {"type": "casaui/config/get", "document": "dashboard_revisions"},
    {"type": "casaui/config/get", "document": "app_configurations"},
    {"type": "casaui/client_log/list"},
    {"type": "casaui/device/list"},
    # When an entity last reported; sun.sun is there on almost every install.
    {"type": "casaui/entity/last_reported", "entity_ids": ["sun.sun"]},
    # The library's first albums, with the providers a catalogue search reaches.
    {"type": "casaui/music/browse", "kind": "albums", "page": 0, "limit": 1},
    # The providers' catalogues as well as the library: it only reads.
    {"type": "casaui/music/search", "query": "queen", "limit": 5, "catalog": True},
)
# Errors that mean the handler is missing or broke. Any other error code is a
# condition the handler reported itself (Music Assistant is down, and so on).
FAILED_CALL_CODES = {"unknown_command", "unknown_error", "home_assistant_error", "timeout"}
# Codes that are a failure for one command although its handler sent them
# itself. casaui/config/get answers invalid_format when the document the house
# has stored does not pass the installed release's check (a house with nothing
# stored yet answers with success). The app could not read that document on
# any screen, so such a release must not stay installed.
FAILED_CALL_CODES_BY_COMMAND = {"casaui/config/get": {"invalid_format"}}

LOG_LINES = 10000
# Shorter reads, tried in turn when the one above fails. Supervisor's log stream
# can break off with "unexpected EOF" at a damaged journal entry (on 2026-11-08,
# at one written on 6 November); a read that starts after that entry still
# reaches back to the start of a deploy that takes minutes, and the check says
# when it does not.
LOG_LINES_FALLBACK = (5000, 2000, 1000, 500)
# Core writes "2026-11-07 23:41:33.684+02:00 ERROR (MainThread) [logger] ...";
# older releases left the UTC offset out. The offset is dropped from the stamp:
# the shell this runs in keeps the host's time zone, as Core does, so the stamp
# compares with the local start of the deploy as it is. Without the optional
# offset no line matched, and the check passed on an empty log.
LOG_HEADER = re.compile(
    r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})? +(DEBUG|INFO|WARNING|ERROR|CRITICAL) +\([^)]*\) +\[([^\]]+)\]"
)
ANSI_ESCAPE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
# Browser error reports (casaui/client_log/report) are logged under this name.
# They come from whatever pages are open, often still on the previous version,
# so they are counted apart and do not fail the check.
BROWSER_REPORT_LOGGER = "custom_components.casaui.frontend"
# Where Home Assistant reports that an integration failed to set up.
SETUP_LOGGERS = ("homeassistant.config_entries", "homeassistant.setup", "homeassistant.loader")
SECRET_VALUES = re.compile(r"((?:access_token|token|authSig|signature|sig)=)[^&\s'\"]+", re.IGNORECASE)
BEARER = re.compile(r"(Bearer\s+)\S+", re.IGNORECASE)


def redact(text):
    return BEARER.sub(r"\1<redacted>", SECRET_VALUES.sub(r"\1<redacted>", text))


def describe(error):
    if isinstance(error, urllib.error.HTTPError):
        return f"HTTP {error.code}"
    if isinstance(error, urllib.error.URLError):
        return str(error.reason)
    return f"{type(error).__name__}: {error}" if str(error) else type(error).__name__


def core_get(path):
    request = urllib.request.Request(CORE_API + path, headers={"Authorization": f"Bearer {TOKEN}"})
    with OPENER.open(request, timeout=15) as response:
        return json.load(response)


def entry_states(domain):
    entries = core_get("/config/config_entries/entry?domain=" + urllib.parse.quote(domain))
    return [entry.get("state") or "unknown" for entry in entries if entry.get("domain") == domain]


def read_identity(install):
    """The version and cache key the integration registers for this install."""
    with open(os.path.join(install, "manifest.json"), encoding="utf-8") as manifest:
        version = json.load(manifest)["version"]
    digest = hashlib.sha256()
    for name in CACHE_KEY_FILES:
        with open(os.path.join(install, "frontend", name), "rb") as file:
            digest.update(file.read())
    return version, f"{version}-{digest.hexdigest()[:CACHE_KEY_HEX_DIGITS]}"


class WebSocket:
    """Just enough of a websocket client for Core's API, through the Supervisor."""

    def __init__(self):
        self._socket = socket.create_connection(("supervisor", 80), timeout=TIMEOUT)
        key = base64.b64encode(os.urandom(16)).decode()
        self._socket.sendall(
            (
                "GET /core/websocket HTTP/1.1\r\nHost: supervisor\r\nUpgrade: websocket\r\n"
                f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
            ).encode()
        )
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self._socket.recv(4096)
            if not chunk:
                raise ConnectionError("the websocket handshake was cut off")
            head += chunk
        head, self._buffer = head.split(b"\r\n\r\n", 1)
        status_line = head.split(b"\r\n", 1)[0].decode("latin-1")
        if status_line.split(" ")[1:2] != ["101"]:
            raise ConnectionError(f"the websocket handshake answered {status_line!r}")
        self._next_id = 1
        if self._receive().get("type") != "auth_required":
            raise ConnectionError("Home Assistant did not ask for authentication")
        self._send(0x1, json.dumps({"type": "auth", "access_token": TOKEN}).encode())
        if self._receive().get("type") != "auth_ok":
            raise ConnectionError("Home Assistant refused the Supervisor token")

    def _read(self, count):
        while len(self._buffer) < count:
            chunk = self._socket.recv(65536)
            if not chunk:
                raise ConnectionError("Home Assistant closed the websocket")
            self._buffer += chunk
        data, self._buffer = self._buffer[:count], self._buffer[count:]
        return data

    def _send(self, opcode, payload):
        header = bytearray([0x80 | opcode])
        if len(payload) < 126:
            header.append(0x80 | len(payload))
        elif len(payload) < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", len(payload))
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", len(payload))
        mask = os.urandom(4)
        masked = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
        self._socket.sendall(bytes(header) + mask + masked)

    def _receive(self):
        message = b""
        while True:
            first, second = self._read(2)
            length = second & 0x7F
            if length == 126:
                length = struct.unpack(">H", self._read(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self._read(8))[0]
            mask = self._read(4) if second & 0x80 else None
            payload = self._read(length)
            if mask:
                payload = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
            opcode = first & 0x0F
            if opcode == 0x8:
                raise ConnectionError("Home Assistant closed the websocket")
            if opcode == 0x9:
                self._send(0xA, payload)
                continue
            if opcode == 0xA:
                continue
            message += payload
            if first & 0x80:
                return json.loads(message)

    def call(self, message):
        """One command; answers the whole reply, {success, result} or {success, error}."""
        message = {**message, "id": self._next_id}
        self._next_id += 1
        self._send(0x1, json.dumps(message).encode())
        while True:
            reply = self._receive()
            if reply.get("id") == message["id"] and reply.get("type") == "result":
                return reply

    def close(self):
        try:
            self._send(0x8, b"")
            self._socket.close()
        except OSError:
            pass


class Report:
    def __init__(self):
        self.count = 0
        self.failed = []

    def add(self, passed, label, detail, notes=()):
        self.count += 1
        if not passed:
            self.failed.append(label)
        print(f"  {'PASS' if passed else 'FAIL'}  {label}: {detail}", flush=True)
        for note in notes:
            print(f"          {note}", flush=True)

    def finish(self):
        if self.failed:
            print(f"Health check FAILED: {', '.join(self.failed)}.", flush=True)
            return 1
        print(f"Health check passed ({self.count} checks).", flush=True)
        return 0


def check_entry(report):
    try:
        states = entry_states("casaui")
    except Exception as error:  # noqa: BLE001 - any failure is the answer
        report.add(False, "config entry", f"could not be read ({describe(error)})")
        return
    if not states:
        report.add(False, "config entry", "Casa UI has no config entry")
    elif all(state == "loaded" for state in states):
        report.add(True, "config entry", "loaded")
    else:
        report.add(False, "config entry", f"state {', '.join(states)}")


def check_panels(report, websocket, version, cache_key):
    try:
        panels = websocket.call({"type": "get_panels"}).get("result") or {}
    except Exception as error:  # noqa: BLE001
        report.add(False, "panels", f"get_panels failed ({describe(error)})")
        return
    def key_of(url):
        return urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get("v", ["no key"])[0]

    problems, registered = [], []
    for path in PANEL_PATHS:
        config = (panels.get(path) or {}).get("config") or {}
        module_url = str((config.get("_panel_custom") or {}).get("module_url") or "")
        if not module_url.startswith(STATIC_URL_PATH + "/"):
            # The baby monitor's panel is optional, and a panel at that path
            # that does not load Casa UI is not Casa UI's.
            if path == "casaui":
                problems.append("the casaui panel is not registered")
            continue
        registered.append(path)
        stale = {name: key_of(url) for name, url in (("module", module_url), ("app_url", str(config.get("app_url") or "")))}
        stale = {name: key for name, key in stale.items() if key != cache_key}
        if stale:
            problems.append(f"{path} {' and '.join(stale)} carry v={', '.join(sorted(set(stale.values())))}")
        if config.get("version") != version:
            problems.append(f"{path} reports version {config.get('version')}")
    if problems:
        report.add(False, "panels", f"{'; '.join(problems)} (expected v={cache_key}, version {version})",
                   ["Home Assistant has not picked up the installed files (a reload or Core restart is pending?)"])
    else:
        report.add(True, "panels", f"{' and '.join(registered)} registered with v={cache_key}")


def frontend_inventory(install):
    """What the frontend must serve: every file in it, what index.html
    references, and every file Vite's manifest lists."""
    frontend = os.path.join(install, "frontend")
    on_disk = {}
    for directory, subdirectories, files in os.walk(frontend):
        subdirectories[:] = sorted(name for name in subdirectories if not name.startswith("."))
        for name in files:
            if not name.startswith("."):
                path = os.path.join(directory, name)
                on_disk[os.path.relpath(path, frontend).replace(os.sep, "/")] = path
    with open(os.path.join(frontend, "index.html"), encoding="utf-8") as file:
        index = file.read()
    base = f"{FRONTEND_ORIGIN}{STATIC_URL_PATH}/index.html"
    referenced = set()
    for match in re.finditer(r"""\b(?:src|href)\s*=\s*["']([^"']+)["']""", index):
        reference = match.group(1)
        if re.match(r"^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|//|#)", reference):
            continue
        path = urllib.parse.urlsplit(urllib.parse.urljoin(base, reference)).path
        if path.startswith(STATIC_URL_PATH + "/"):
            referenced.add(urllib.parse.unquote(path[len(STATIC_URL_PATH) + 1:]))
    manifest_path = os.path.join(frontend, ".vite", "manifest.json")
    listed = set()
    has_manifest = os.path.isfile(manifest_path)
    if has_manifest:
        with open(manifest_path, encoding="utf-8") as file:
            manifest = json.load(file)
        for chunk in manifest.values():
            if not isinstance(chunk, dict):
                continue
            if isinstance(chunk.get("file"), str):
                listed.add(chunk["file"])
            for key in ("css", "assets"):
                listed.update(item for item in chunk.get(key) or [] if isinstance(item, str))
    return on_disk, referenced, listed, has_manifest


def fetch(path):
    """GET a path from Core's HTTP server: (status, headers, body)."""
    try:
        with OPENER.open(FRONTEND_ORIGIN + path, timeout=TIMEOUT) as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, b""


def check_frontend_files(report, install, cache_key):
    label = "frontend files"
    try:
        on_disk, referenced, listed, has_manifest = frontend_inventory(install)
    except (OSError, ValueError) as error:
        report.add(False, label, f"the installed frontend could not be read ({error})")
        return
    names = sorted(set(on_disk) | referenced | listed)
    urls = {name: f"{STATIC_URL_PATH}/{urllib.parse.quote(name)}" for name in names}
    # The two URLs the panels open.
    for name in CACHE_KEY_FILES:
        urls[f"{name}?v={cache_key}"] = f"{STATIC_URL_PATH}/{name}?v={urllib.parse.quote(cache_key)}"
    problems, notes = [], []
    for name, url in urls.items():
        file_name = name.partition("?")[0]
        extension = os.path.splitext(file_name)[1].lower()
        try:
            status, headers, body = fetch(url)
        except Exception as error:  # noqa: BLE001
            problems.append(f"{name}: {describe(error)}; the remaining files were not tried")
            break
        if status != 200:
            missing = "" if file_name in on_disk else " (not in the installed files)"
            problems.append(f"{name}: HTTP {status}{missing}")
            continue
        content_type = (headers.get("Content-Type") or "").partition(";")[0].strip().lower()
        if extension in REQUIRED_TYPES:
            if content_type not in REQUIRED_TYPES[extension]:
                problems.append(f"{name}: served as {content_type or 'no type'}")
        elif extension in EXPECTED_TYPES:
            if content_type not in EXPECTED_TYPES[extension]:
                notes.append(f"{name}: served as {content_type or 'no type'} (not fatal)")
        elif content_type == "text/html":
            problems.append(f"{name}: served as text/html")
        if file_name in on_disk:
            with open(on_disk[file_name], "rb") as file:
                if file.read() != body:
                    problems.append(f"{name}: the bytes served differ from the installed file")
        if file_name == "index.html" and "no-cache" not in (headers.get("Cache-Control") or "").lower():
            problems.append(f"{name}: Cache-Control is {headers.get('Cache-Control') or 'missing'}, not no-cache")
    languages = [name for name in names if re.fullmatch(r"assets/locale-[^/]+\.js", name)]
    vendor = [name for name in names if name.startswith("assets/vendor/")]
    parts = [
        f"{len(languages)} language chunks",
        *([f"{len(vendor)} files under assets/vendor"] if vendor else []),
        f"every file of Vite's manifest ({len(listed)})" if has_manifest else "no Vite manifest in this build",
        "the panel bridge",
        "index.html no-cache",
    ]
    if problems:
        shown = problems[:12] + ([f"... and {len(problems) - 12} more"] if len(problems) > 12 else [])
        report.add(False, label, f"{len(problems)} of {len(urls)} URLs failed", shown + notes)
    else:
        report.add(True, label, f"{len(urls)} URLs answered 200 with the right type and the installed bytes", ["; ".join(parts)] + notes)


def defined_commands(install):
    """The casaui/* websocket commands the installed Python defines."""
    sources = []
    for name in sorted(os.listdir(install)):
        if name.endswith(".py"):
            with open(os.path.join(install, name), encoding="utf-8") as file:
                sources.append(file.read())
    # A constant is looked up in its own module first: two modules may both
    # name one LIST_TYPE.
    assignment = r"""^([A-Z][A-Z0-9_]*)\s*=\s*["'](casaui/[\w/]+)["']"""
    own = [{match.group(1): match.group(2) for match in re.finditer(assignment, source, re.MULTILINE)} for source in sources]
    shared = {name: value for constants in own for name, value in constants.items()}
    commands = set()
    for source, constants in zip(sources, own):
        pattern = r"""vol\.Required\(\s*["']type["']\s*\)\s*:\s*(?:["'](casaui/[\w/]+)["']|([A-Z][A-Z0-9_]*))"""
        for match in re.finditer(pattern, source):
            command = match.group(1) or constants.get(match.group(2)) or shared.get(match.group(2))
            if command:
                commands.add(command)
    return commands


def summarize(call, result):
    kind = call["type"]
    if kind == "casaui/radio/stations":
        return f"{len(result.get('stations') or [])} stations"
    if kind == "casaui/tv/session":
        return "TV available" if result.get("available") else f"TV unavailable ({result.get('reason')})"
    if kind == "casaui/config/get":
        return f"revision {result.get('revision')}"
    if kind == "casaui/device/list":
        devices = result.get("devices") or []
        return f"{len(devices)} devices, {sum(1 for device in devices if device.get('online'))} online"
    if kind == "casaui/entity/last_reported":
        return f"{len(result.get('last_reported') or {})} of 1 entities with a last report"
    if kind == "casaui/music/browse":
        sources = ", ".join(str(name) for name in result.get("sources") or []) or "none"
        return f"library answered; catalogue sources: {sources}"
    if kind == "casaui/music/search":
        items = [item for key in ("artists", "albums", "tracks", "playlists", "radios", "podcasts") for item in result.get(key) or []]
        beyond = sum(1 for item in items if not str(item.get("uri", "")).startswith("library://"))
        return f"{len(items)} results for \"{call['query']}\", {beyond} from beyond the library"
    return "answered"


def check_websocket(report, websocket, install):
    label = "websocket commands"
    try:
        defined = defined_commands(install)
    except OSError as error:
        report.add(False, label, f"the installed Python could not be read ({error})")
        return
    calls = [call for call in READ_ONLY_CALLS if call["type"] in defined]
    answers, problems = [], []
    for call in calls:
        name = call["type"] + (f" {call['document']}" if "document" in call else "")
        try:
            reply = websocket.call(call)
        except Exception as error:  # noqa: BLE001
            problems.append(f"{name}: {describe(error)}")
            break
        if reply.get("success"):
            answers.append(f"{name}: {summarize(call, reply.get('result') or {})}")
            continue
        error = reply.get("error") or {}
        code = error.get("code")
        if code == "unknown_command":
            problems.append(f"{name}: unknown to Core, which has not loaded this release's Python")
        elif code in FAILED_CALL_CODES or code in FAILED_CALL_CODES_BY_COMMAND.get(call["type"], ()):
            problems.append(f"{name}: {code}: {redact(str(error.get('message')))}")
        else:
            answers.append(f"{name}: {code} (reported by Casa UI itself)")
    not_called = sorted(defined - {call["type"] for call in READ_ONLY_CALLS})
    notes = answers + ([f"not called, since they change data: {', '.join(not_called)}"] if not_called else [])
    if problems:
        report.add(False, label, "; ".join(problems), notes)
    else:
        report.add(True, label, f"{len(answers)} read-only calls answered", notes)


def is_casaui_error(logger, text):
    if logger == "custom_components.casaui" or logger.startswith("custom_components.casaui."):
        return True
    # A traceback through Casa UI's code, whichever logger reported it.
    if "custom_components/casaui/" in text:
        return True
    return logger.startswith(SETUP_LOGGERS) and re.search(r"\bcasaui\b", text) is not None


def read_core_log(line_count):
    """The last line_count lines of the Core log: (stdout bytes, None) or (None, why not)."""
    try:
        completed = subprocess.run(
            ["ha", "core", "logs", "--lines", str(line_count), "--no-progress"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=120,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as error:
        return None, describe(error)
    if completed.returncode != 0:
        # ha writes some failures ("unexpected EOF") to stdout, after the lines it got.
        message = completed.stderr.decode("utf-8", "replace").strip().splitlines()
        message = message or completed.stdout.decode("utf-8", "replace").strip().splitlines()[-1:]
        return None, f"ha exited {completed.returncode}: {redact(message[0]) if message else 'no message'}"
    return completed.stdout, None


def check_log(report, since_epoch):
    label = "Core log"
    since = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(since_epoch))
    read_notes = []
    for line_count in (LOG_LINES, *LOG_LINES_FALLBACK):
        output, failure = read_core_log(line_count)
        if output is not None:
            break
        read_notes.append(f"the last {line_count} lines could not be read ({failure})")
    else:
        report.add(False, label, f"could not be read ({failure})", read_notes[:-1])
        return
    entries, oldest = [], None
    for raw_line in output.decode("utf-8", "replace").splitlines():
        line = ANSI_ESCAPE.sub("", raw_line).rstrip()
        match = LOG_HEADER.match(line)
        if match:
            oldest = oldest or match.group(1)
            entries.append((match.group(1), match.group(2), match.group(3), [line]))
        elif entries:
            entries[-1][3].append(line)
    errors, browser_reports = [], 0
    for stamp, level, logger, lines in entries:
        if stamp < since or level not in ("ERROR", "CRITICAL"):
            continue
        if logger == BROWSER_REPORT_LOGGER:
            browser_reports += 1
        elif is_casaui_error(logger, "\n".join(lines)):
            errors.append(lines[0])
    notes = [redact(line)[:300] for line in errors[:5]]
    if len(errors) > 5:
        notes.append(f"... and {len(errors) - 5} more")
    notes.extend(read_notes)
    if oldest is None or oldest > since:
        notes.append(f"the last {line_count} lines begin after {since}; earlier lines were not read")
    if browser_reports:
        notes.append(f"{browser_reports} browser error report(s) since then, not counted: open pages may still run the previous version")
    if errors:
        report.add(False, label, f"{len(errors)} new Casa UI error(s) since {since}", notes)
    else:
        report.add(True, label, f"no new Casa UI errors since {since}", notes)


def command_api(arguments):
    if not TOKEN:
        print("SUPERVISOR_TOKEN is not set")
        return 1
    try:
        core_get("/")
    except Exception as error:  # noqa: BLE001
        print(describe(error))
        return 1
    return 0


def command_entry_state(arguments):
    try:
        states = entry_states(arguments[0])
    except Exception as error:  # noqa: BLE001
        print(describe(error), file=sys.stderr)
        return 1
    print(next((state for state in states if state != "loaded"), "loaded") if states else "none")
    return 0


def command_identity(arguments):
    try:
        version, cache_key = read_identity(arguments[0])
    except (OSError, ValueError, KeyError) as error:
        print(f"unreadable ({describe(error)})")
        return 1
    print(f"{version} (cache key {cache_key})")
    return 0


def command_health(arguments):
    install, since_epoch = arguments[0], int(arguments[1])
    report = Report()
    try:
        version, cache_key = read_identity(install)
    except (OSError, ValueError, KeyError) as error:
        print(f"Health check of {install}:", flush=True)
        report.add(False, "installed files", f"unreadable ({describe(error)})")
        return report.finish()
    print(f"Health check of {version} (cache key {cache_key}) in {install}:", flush=True)
    try:
        check_entry(report)
        websocket = None
        try:
            websocket = WebSocket()
        except Exception as error:  # noqa: BLE001
            report.add(False, "websocket", f"no connection to Core ({describe(error)}); panels and commands not checked")
        if websocket:
            check_panels(report, websocket, version, cache_key)
        check_frontend_files(report, install, cache_key)
        if websocket:
            check_websocket(report, websocket, install)
            websocket.close()
        check_log(report, since_epoch)
    except Exception as error:  # noqa: BLE001 - a broken check must not pass
        report.add(False, "health check", f"stopped by an unexpected error ({describe(error)})")
    return report.finish()


COMMANDS = {
    "api": command_api,
    "entry-state": command_entry_state,
    "identity": command_identity,
    "health": command_health,
}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        print(f"usage: deploy_helper.py {{{'|'.join(COMMANDS)}}} ...", file=sys.stderr)
        sys.exit(2)
    sys.exit(COMMANDS[sys.argv[1]](sys.argv[2:]))
PY
}

main() {
  TARGET="$1"
  HOST_NAME="$2"
  ARCHIVE="$3"
  MODE="$4"
  RESTART="$5"
  PARENT="$(dirname "$TARGET")"
  # Beside the install, on the same filesystem, so moving it into place is a
  # rename and not a copy. The leading dot keeps Home Assistant from reading
  # it as an integration.
  WORK="$PARENT/.casaui-deploy"
  STAMP="$(date +%Y%m%d-%H%M%S)"
  if [ "$TARGET" = "$REAL_TARGET" ]; then
    KEEP_DIR="/config"
    TEST_TARGET=false
  else
    KEEP_DIR="$PARENT"
    TEST_TARGET=true
  fi
  BACKUP="$KEEP_DIR/casaui-backup-$STAMP.tar.gz"
  FAILED="$KEEP_DIR/casaui-failed-$STAMP.tar.gz"
  INSTALLED=false
  RESTARTED=false
  RUN_DIR=""

  # One deploy at a time on this host: two would share $WORK.
  exec 9>/tmp/casaui-deploy.lock
  if ! flock -n 9; then
    echo "Another Casa UI deploy is running on this host; nothing was done. Try again when it has finished." >&2
    rm -f "$ARCHIVE"
    exit 1
  fi
  trap on_exit EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM

  RUN_DIR="$(mktemp -d /tmp/casaui-deploy-run.XXXXXX)"
  helper_source >"$RUN_DIR/deploy_helper.py"
  if [ "$TEST_TARGET" = true ]; then
    echo "Test target $TARGET: the real Casa UI is not reloaded, and Core is not restarted, for it."
  fi
  case "$MODE" in
    deploy) deploy ;;
    dry-run) dry_run ;;
    *)
      echo "Unknown mode: $MODE" >&2
      exit 1
      ;;
  esac
}

main "$@" </dev/null
REMOTE

case "$remote_status" in
  0) ;;
  1)
    echo
    echo "Nothing was installed on $HOST; see the messages above." >&2
    exit 1
    ;;
  3)
    echo
    echo "Dry run: the version installed on $HOST fails the health check; see above. Nothing was changed." >&2
    exit 3
    ;;
  4)
    echo
    echo "The new version failed its health check on $HOST and was rolled back; the previous version passes the check again." >&2
    exit 4
    ;;
  5)
    echo
    echo "The new version was rolled back on $HOST, but the previous version fails the health check too; see above." >&2
    exit 5
    ;;
  6)
    echo
    echo "The deploy on $HOST did not finish cleanly and needs a look by hand; see above." >&2
    exit 6
    ;;
  255)
    echo
    echo "ssh to $HOST failed, or the connection dropped (exit 255). If it dropped during the install, see what is installed with: npm run deploy -- --dry-run" >&2
    exit 255
    ;;
  *)
    echo
    echo "The deploy on $HOST stopped with an unexpected status ($remote_status); see the messages above." >&2
    exit "$remote_status"
    ;;
esac

echo
if [[ "$DRY_RUN" == true ]]; then
  echo "Dry run done: nothing was installed, reloaded or restarted."
else
  echo "Done. To roll back, extract the backup this script left in /config on the host."
fi
