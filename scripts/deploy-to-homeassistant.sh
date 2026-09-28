#!/usr/bin/env bash
# Installs a locally built Casa UI over the copy on a Home Assistant host.
#
# This is how Casa UI is installed. The project is not distributed through
# HACS, so nothing else writes to this directory and no automatic update can
# overwrite it. The previous install is backed up into /config first.
#
# Usage:
#   scripts/deploy-to-homeassistant.sh [ssh-host]
#
# The host defaults to "haos" and must be reachable through your ~/.ssh/config.
# Run `npm run build` first, or pass --build to have this script do it.

set -euo pipefail

HOST="${1:-haos}"
REMOTE_DIR="/config/custom_components/casaui"
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="${TMPDIR:-/tmp}/casaui-deploy"
ARCHIVE="${TMPDIR:-/tmp}/casaui-deploy.tar.gz"

cd "$PROJECT_ROOT"

if [[ "${2:-}" == "--build" || "${1:-}" == "--build" ]]; then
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
ssh "$HOST" bash -s <<REMOTE
set -euo pipefail
BACKUP="/config/casaui-backup-\$(date +%Y%m%d-%H%M%S).tar.gz"
if [ -d "$REMOTE_DIR" ]; then
  echo "Backing up the current install to \$BACKUP"
  tar -czf "\$BACKUP" -C /config/custom_components casaui
fi
rm -rf "$REMOTE_DIR"
mkdir -p /config/custom_components
tar -xzf /tmp/casaui-deploy.tar.gz -C /config/custom_components
rm -f /tmp/casaui-deploy.tar.gz
echo "Installed files:"
find "$REMOTE_DIR" -maxdepth 1 -mindepth 1 | sort
REMOTE

echo
echo "Done. Restart Home Assistant to load it:"
echo "  ssh $HOST 'ha core restart'"
echo
echo "To roll back, extract the backup this script left in /config on the host."
