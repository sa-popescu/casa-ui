"""Constants for Casa UI."""

from __future__ import annotations

DOMAIN = "casaui"
VERSION = "0.1.0-beta.32"
PANEL_TITLE = "Casa UI"
PANEL_ICON = "mdi:home-assistant"
PANEL_URL_PATH = "casaui"
PANEL_WEB_COMPONENT = "ha-dashboard-builder-panel"
STATIC_URL_PATH = "/casaui_static"

# The baby monitor can have its own sidebar entry and URL (https://<ha>/bebe).
# It is the same Casa UI build opened straight on the camera view, which is
# selected by ?route= because that survives a reload of the iframe. The entry
# is optional (CONF_BABY_MONITOR_PANEL), off unless an administrator turns it
# on in the integration's options.
BABY_PANEL_URL_PATH = "bebe"
BABY_PANEL_ICON = "mdi:baby-face-outline"
BABY_PANEL_ROUTE = "/bebe"

# The config entry's options.
CONF_BABY_MONITOR_PANEL = "baby_monitor_panel"
CONF_BABY_MONITOR_TITLE = "baby_monitor_title"
DEFAULT_BABY_MONITOR_TITLE = "Baby monitor"
# Before entry version 2 the baby monitor's entry was always registered, under
# this title; the migration keeps it that way for those installs.
LEGACY_BABY_MONITOR_TITLE = "Bebe"
