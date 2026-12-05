"""Constants for Casa UI."""

from __future__ import annotations

DOMAIN = "casaui"
VERSION = "1.33.0"
PANEL_TITLE = "Casa UI"
PANEL_ICON = "mdi:home-assistant"
PANEL_URL_PATH = "casaui"
PANEL_WEB_COMPONENT = "ha-dashboard-builder-panel"
STATIC_URL_PATH = "/casaui_static"
# The same build, served at a path of its own for Casa UI as an installed app
# outside Home Assistant's frontend (casaui.bluemouse.cc, stage 3 of the
# plan): the app's own scope, manifest and, later, service worker live here.
# Like STATIC_URL_PATH it serves the built files only, with no sign-in; the
# app signs in to Home Assistant itself.
APP_URL_PATH = "/casaui_app"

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
# Hostnames that open the installed app instead of Home Assistant (app_host.py).
CONF_APP_HOSTNAMES = "app_hostnames"
DEFAULT_BABY_MONITOR_TITLE = "Baby monitor"
# Before entry version 2 the baby monitor's entry was always registered, under
# this title; the migration keeps it that way for those installs.
LEGACY_BABY_MONITOR_TITLE = "Bebe"

# e-bloc.ro accounts are subentries of Casa UI's entry (one per apartment),
# added from the integration's page with "Add e-bloc.ro account".
SUBENTRY_EBLOC = "ebloc"
CONF_EBLOC_ASSOCIATION_ID = "association_id"
CONF_EBLOC_APARTMENT_ID = "apartment_id"
CONF_EBLOC_APARTMENT_TITLE = "apartment_title"

# DIGI România accounts are subentries too (one per account), added from
# Casa UI's Settings > Accounts and services (digi_ws.py). The session's
# cookies are kept apart, in digi.py's store, so renewing them never reloads
# Casa UI; the password is not kept at all (a new sign-in needs a new code).
SUBENTRY_DIGI = "digi"
CONF_DIGI_ADDRESS = "address"
