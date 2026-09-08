#!/usr/bin/env bash
# Installs a locally built Domus UI over the copy on a Home Assistant host.
#
# Intended for testing a build before it is released through HACS. HACS will
# overwrite this on its next update of the integration, which is the point: the
# host stays a normal HACS install and this is only a temporary override.
#
# Usage:
#   scripts/deploy-to-homeassistant.sh [ssh-host]
#
# The host defaults to "haos" and must be reachable through your ~/.ssh/config.
# Run `npm run build` first, or pass --build to have this script do it.

set -euo pipefail

HOST="${1:-haos}"
REMOTE_DIR="/config/custom_components/domusos"
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="${TMPDIR:-/tmp}/domusos-deploy"
ARCHIVE="${TMPDIR:-/tmp}/domusos-deploy.tar.gz"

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
mkdir -p "$STAGE/domusos"

# The Python side of the integration.
cp custom_components/domusos/*.py "$STAGE/domusos/"
cp custom_components/domusos/manifest.json "$STAGE/domusos/"
cp custom_components/domusos/strings.json "$STAGE/domusos/"
mkdir -p "$STAGE/domusos/translations"
cp custom_components/domusos/translations/*.json "$STAGE/domusos/translations/"
if [[ -d custom_components/domusos/brand ]]; then
  mkdir -p "$STAGE/domusos/brand"
  cp custom_components/domusos/brand/* "$STAGE/domusos/brand/"
fi

# The built frontend, including the panel bridge vite emits from the docs.
mkdir -p "$STAGE/domusos/frontend"
cp -r dist/. "$STAGE/domusos/frontend/"

echo "Creating the archive…"
rm -f "$ARCHIVE"
# Windows ships bsdtar as tar.exe; both accept these flags.
tar -czf "$ARCHIVE" -C "$STAGE" domusos

echo "Copying to $HOST…"
scp -q "$ARCHIVE" "$HOST:/tmp/domusos-deploy.tar.gz"

echo "Installing on $HOST…"
ssh "$HOST" bash -s <<REMOTE
set -euo pipefail
BACKUP="/config/domusos-backup-\$(date +%Y%m%d-%H%M%S).tar.gz"
if [ -d "$REMOTE_DIR" ]; then
  echo "Backing up the current install to \$BACKUP"
  tar -czf "\$BACKUP" -C /config/custom_components domusos
fi
rm -rf "$REMOTE_DIR"
mkdir -p /config/custom_components
tar -xzf /tmp/domusos-deploy.tar.gz -C /config/custom_components
rm -f /tmp/domusos-deploy.tar.gz
echo "Installed files:"
find "$REMOTE_DIR" -maxdepth 1 -mindepth 1 | sort
REMOTE

echo
echo "Done. Restart Home Assistant to load it:"
echo "  ssh $HOST 'ha core restart'"
echo
echo "To roll back, extract the backup this script left in /config on the host."
