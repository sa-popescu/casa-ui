#!/usr/bin/env bash
# Installs a locally built Casa UI over the copy on a Home Assistant host.
#
# This is how Casa UI is installed. The project is not distributed through
# HACS, so nothing else writes to this directory and no automatic update can
# overwrite it. The previous install is backed up into /config first.
#
# The new files are unpacked beside the install and swapped in with two
# renames, so Home Assistant never serves a half-extracted copy. Then:
#   - only the frontend changed: the Casa UI config entry is reloaded through
#     the Supervisor API and Core keeps running. A Core restart often leaves
#     the Zigbee dongle hung, so restarts are kept for when they are needed.
#   - Python code or manifest.json changed: the script says a Core restart is
#     required and leaves it to you; it never restarts Core itself.
#
# Usage:
#   scripts/deploy-to-homeassistant.sh [ssh-host] [--build]
#
# The host defaults to "haos" and must be reachable through your ~/.ssh/config.
# Run `npm run build` first, or pass --build to have this script do it.

set -euo pipefail

HOST="haos"
BUILD=false
for argument in "$@"; do
  case "$argument" in
    --build) BUILD=true ;;
    *) HOST="$argument" ;;
  esac
done

REMOTE_DIR="/config/custom_components/casaui"
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="${TMPDIR:-/tmp}/casaui-deploy"
ARCHIVE="${TMPDIR:-/tmp}/casaui-deploy.tar.gz"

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
mkdir -p "$STAGE/casaui/translations"
cp custom_components/casaui/translations/*.json "$STAGE/casaui/translations/"
if [[ -d custom_components/casaui/brand ]]; then
  mkdir -p "$STAGE/casaui/brand"
  cp custom_components/casaui/brand/* "$STAGE/casaui/brand/"
fi

# The built frontend, including the panel bridge vite emits from the docs.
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
ssh "$HOST" 'cat > /tmp/casaui-deploy.tar.gz' < "$ARCHIVE"

echo "Installing on $HOST…"
# The remote script is quoted, so nothing in it is expanded on this side; it
# gets the install directory and the host name as $1 and $2. Its exit status:
# 0 installed (and reloaded, or a restart was announced), 3 installed but the
# reload did not happen, anything else the install itself failed.
remote_status=0
ssh "$HOST" bash -s -- "$REMOTE_DIR" "$HOST" <<'REMOTE' || remote_status=$?
set -euo pipefail
TARGET="$1"
HOST_NAME="$2"
PARENT="$(dirname "$TARGET")"
ARCHIVE="/tmp/casaui-deploy.tar.gz"
# Beside the install, on the same filesystem, so moving it into place is a
# rename and not a copy. The leading dot keeps Home Assistant from reading it
# as an integration.
WORK="$PARENT/.casaui-deploy"
BACKUP="/config/casaui-backup-$(date +%Y%m%d-%H%M%S).tar.gz"

# If a run stopped between the two renames, the install is in
# $WORK/previous and nowhere else: put it back before anything is removed.
clean_up() {
  if [ ! -d "$TARGET" ] && [ -d "$WORK/previous" ]; then
    mv "$WORK/previous" "$TARGET"
    echo "An interrupted deploy was found; the previous install was put back." >&2
  fi
  rm -rf "$WORK"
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

manual_reload_hint() {
  echo "Reload it by hand: Settings > Devices and services > Casa UI > three dots > Reload," >&2
  echo "or restart Core if that fails: ssh $HOST_NAME 'ha core restart'" >&2
}

clean_up
trap 'clean_up; rm -f "$ARCHIVE"' EXIT

mkdir -p "$WORK"
tar -xzf "$ARCHIVE" -C "$WORK"
if [ ! -f "$WORK/casaui/manifest.json" ] || [ ! -f "$WORK/casaui/frontend/index.html" ]; then
  echo "The archive does not hold a complete Casa UI; the install was not touched." >&2
  exit 1
fi

NEW_FINGERPRINT="$(python_fingerprint "$WORK/casaui")"
OLD_FINGERPRINT=""
if [ -d "$TARGET" ]; then
  OLD_FINGERPRINT="$(python_fingerprint "$TARGET")"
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
echo "Installed files:"
find "$TARGET" -maxdepth 1 -mindepth 1 | sort

echo
if [ -z "$OLD_FINGERPRINT" ]; then
  echo "First install: restart Home Assistant Core, then add Casa UI under"
  echo "Settings > Devices and services. This script does not restart Core:"
  echo "  ssh $HOST_NAME 'ha core restart'"
  exit 0
fi
if [ "$OLD_FINGERPRINT" != "$NEW_FINGERPRINT" ]; then
  echo "Python code or manifest.json changed, so Home Assistant Core must restart"
  echo "to load it. This script does not restart Core; when it suits you, run:"
  echo "  ssh $HOST_NAME 'ha core restart'"
  exit 0
fi

echo "Only the frontend changed: reloading the Casa UI config entry instead of restarting Core."
if ! ENTRY_ID="$(python3 -c '
import json
with open("/config/.storage/core.config_entries", encoding="utf-8") as storage:
    entries = json.load(storage)["data"]["entries"]
print(next((entry["entry_id"] for entry in entries if entry.get("domain") == "casaui"), ""))
')"; then
  echo "The config entries could not be read." >&2
  manual_reload_hint
  exit 3
fi
if [ -z "$ENTRY_ID" ]; then
  echo "Casa UI has no config entry yet; add it under Settings > Devices and services."
  exit 0
fi
if [ -z "${SUPERVISOR_TOKEN:-}" ]; then
  echo "SUPERVISOR_TOKEN is not set in this shell, so the Supervisor API cannot be used." >&2
  manual_reload_hint
  exit 3
fi

API="http://supervisor/core/api/config/config_entries"
if ! RESPONSE="$(curl -sS -X POST -H "Authorization: Bearer $SUPERVISOR_TOKEN" \
  -w '\n%{http_code}' "$API/entry/$ENTRY_ID/reload")"; then
  echo "The reload request did not reach Home Assistant." >&2
  manual_reload_hint
  exit 3
fi
HTTP_STATUS="${RESPONSE##*$'\n'}"
if [ "$HTTP_STATUS" != "200" ]; then
  echo "The reload answered HTTP $HTTP_STATUS: ${RESPONSE%$'\n'*}" >&2
  manual_reload_hint
  exit 3
fi

# The reload answers 200 even when setup then fails, so the entry's state
# says whether Casa UI is running again.
STATE="$(curl -sS -H "Authorization: Bearer $SUPERVISOR_TOKEN" "$API/entry?domain=casaui" \
  | python3 -c '
import json, sys
entries = json.load(sys.stdin)
print(next((entry.get("state", "") for entry in entries if entry.get("entry_id") == sys.argv[1]), ""))
' "$ENTRY_ID" || true)"
if [ "$STATE" != "loaded" ]; then
  echo "Casa UI was reloaded but is not running (state: ${STATE:-unknown}); check the Home Assistant log." >&2
  manual_reload_hint
  exit 3
fi
echo "Casa UI reloaded with the new frontend; no Core restart is needed."
echo "Refresh open Casa UI pages (or reopen the app) to load it."
REMOTE

case "$remote_status" in
  0) ;;
  3)
    echo
    echo "The new files are installed on $HOST, but Casa UI was not reloaded; see above." >&2
    exit 3
    ;;
  *)
    echo
    echo "The install on $HOST failed (exit $remote_status); see the messages above." >&2
    exit "$remote_status"
    ;;
esac

echo
echo "Done. To roll back, extract the backup this script left in /config on the host."
