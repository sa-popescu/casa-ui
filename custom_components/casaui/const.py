"""Constants for Casa UI."""

from __future__ import annotations

DOMAIN = "casaui"
VERSION = "0.1.0-beta.20"
PANEL_TITLE = "Casa UI"
PANEL_ICON = "mdi:home-assistant"
PANEL_URL_PATH = "casaui"
PANEL_WEB_COMPONENT = "ha-dashboard-builder-panel"
STATIC_URL_PATH = "/casaui_static"

# The baby monitor has its own sidebar entry and URL (https://<ha>/bebe). It is
# the same Casa UI build opened straight on the camera view, which is selected
# by ?route= because that survives a reload of the iframe.
BABY_PANEL_URL_PATH = "bebe"
BABY_PANEL_TITLE = "Bebe"
BABY_PANEL_ICON = "mdi:baby-face-outline"
BABY_PANEL_ROUTE = "/bebe"
