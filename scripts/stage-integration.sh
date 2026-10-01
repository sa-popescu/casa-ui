#!/usr/bin/env bash
# Stages Casa UI the way it is installed on a Home Assistant host: the
# integration's Python side with the built frontend in frontend/.
#
# The file list is the one the "Staging the payload" block of
# scripts/deploy-to-homeassistant.sh copies, so the real Home Assistant
# end-to-end workflow and the release zip (.github/workflows/release.yml) hold
# exactly what a deploy installs. Keep the two in step;
# panelDistributionContract.test.ts checks that both copy every file of the
# integration.
#
# Usage:
#   scripts/stage-integration.sh <custom_components directory>
#
# Creates <custom_components directory>/casaui. It refuses to touch one that
# already exists. Run `npm run build` first.

set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <custom_components directory>" >&2
  exit 2
fi

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_PARENT="$1"
STAGE="$TARGET_PARENT/casaui"

cd "$PROJECT_ROOT"

if [[ ! -f dist/index.html ]]; then
  echo "dist/index.html is missing. Run 'npm run build' first." >&2
  exit 1
fi
if [[ ! -f dist/ha-dashboard-builder-panel.js ]]; then
  echo "dist/ha-dashboard-builder-panel.js is missing; the build did not emit the panel bridge." >&2
  exit 1
fi
if [[ -e "$STAGE" ]]; then
  echo "$STAGE already exists; remove it first (this script never overwrites an install)." >&2
  exit 1
fi

mkdir -p "$STAGE/translations" "$STAGE/frontend"

# The Python side of the integration.
cp custom_components/casaui/*.py "$STAGE/"
cp custom_components/casaui/manifest.json "$STAGE/"
cp custom_components/casaui/strings.json "$STAGE/"
cp custom_components/casaui/services.yaml "$STAGE/"
cp custom_components/casaui/translations/*.json "$STAGE/translations/"
if [[ -d custom_components/casaui/brand ]]; then
  mkdir -p "$STAGE/brand"
  cp custom_components/casaui/brand/* "$STAGE/brand/"
fi

# The built frontend, including the panel bridge vite emits from the docs.
cp -r dist/. "$STAGE/frontend/"

VERSION="$(sed -nE 's/^[[:space:]]*"version": "([^"]+)".*/\1/p' custom_components/casaui/manifest.json)"
echo "Staged Casa UI ${VERSION:-(unknown version)} in $STAGE:"
# ls rather than find: application control on the managed laptop blocks Git
# for Windows' find and sort.
ls -1A "$STAGE"
