"""Casa UI integration."""

from __future__ import annotations

import inspect
import logging
from pathlib import Path
from typing import Any

from homeassistant.components import frontend, panel_custom
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED, Platform
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .app_host import async_register_app_host, guard_frontend_pages, set_app_hostnames
from .client_log import async_register_client_log
from .ha_addons import async_register_ha_addons
from .ha_admin import async_register_ha_admin
from .ha_flows import async_register_ha_flows
from .ha_system import async_register_ha_system
from .ha_users import async_register_ha_users
from .llm_tools import async_register_llm_api
from .automation_move import async_register_automation_move
from .consumables import async_register_consumables
from .webpush import async_setup_webpush
from .digi import async_setup_digi, async_unload_digi, async_unload_sign_ins
from .digi_ws import async_register_digi_ws
from .ebloc import async_register_ebloc, async_setup_ebloc, async_unload_ebloc
from .ebloc_ws import async_register_ebloc_ws
from .vehicles import async_register_vehicles, async_start_vehicles, async_stop_vehicles
from .calendar_ws import async_register_calendar_ws
from .places import async_register_places
from .devices import async_register_devices
from .entity_reports import async_register_entity_reports
from .supervisor import async_register_supervisor, async_start_supervisor, async_stop_supervisor
from .const import (
    BABY_PANEL_ICON,
    BABY_PANEL_ROUTE,
    BABY_PANEL_URL_PATH,
    CONF_BABY_MONITOR_PANEL,
    CONF_APP_HOSTNAMES,
    CONF_BABY_MONITOR_TITLE,
    DEFAULT_BABY_MONITOR_TITLE,
    DOMAIN,
    LEGACY_BABY_MONITOR_TITLE,
    PANEL_ICON,
    PANEL_TITLE,
    PANEL_URL_PATH,
    PANEL_WEB_COMPONENT,
    STATIC_URL_PATH,
)
from .frontend_files import (
    FrontendAppView,
    FrontendBuild,
    FrontendIndexView,
    read_frontend_build,
    static_path_configs,
)
from .modes import async_register_modes, async_start_modes, async_stop_modes
from .notifications import (
    async_register_notifications,
    async_start_notifications,
    async_stop_notifications,
)
from .music import async_register_music
from .radio import async_register_radio
from .shared_config import async_register_shared_config
from .tv import async_register_tv
from .wallpaper import async_register_wallpaper

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
# The house mode select entity (select.py).
PLATFORMS = [Platform.SELECT, Platform.MEDIA_PLAYER, Platform.SENSOR, Platform.BINARY_SENSOR]


def _frontend_assets_present(frontend_directory: Path) -> bool:
    """Return whether the packaged frontend is present on disk.

    Runs in an executor: the two stat calls would otherwise block the event
    loop, which is noticeable when /config lives on a network mount.
    """
    return (frontend_directory / "index.html").is_file() and (
        frontend_directory / "ha-dashboard-builder-panel.js"
    ).is_file()


def _panel_exists(hass: HomeAssistant, frontend_url_path: str) -> bool:
    """Return whether a panel exists across supported Home Assistant versions."""
    panel_exists = getattr(frontend, "async_panel_exists", None)
    if callable(panel_exists):
        return bool(panel_exists(hass, frontend_url_path))

    panels_key = getattr(frontend, "DATA_PANELS", None)
    if panels_key is None:
        return False
    return frontend_url_path in hass.data.get(panels_key, {})


def _remove_panel(hass: HomeAssistant, frontend_url_path: str) -> None:
    """Remove the sidebar panel, tolerating a panel that is already gone.

    The removal is unconditional on purpose. `_panel_exists` relies on
    Home Assistant internals that are not part of the public API, so a probe
    that stops resolving would silently skip the removal and leave the next
    setup to fail with "Overwriting panel casaui".
    """
    remove_panel = frontend.async_remove_panel
    keyword_arguments: dict[str, Any] = {}
    if "warn_if_unknown" in inspect.signature(remove_panel).parameters:
        keyword_arguments["warn_if_unknown"] = False
    try:
        remove_panel(hass, frontend_url_path, **keyword_arguments)
    except (KeyError, ValueError):
        # The panel was already removed, which is the outcome we wanted.
        pass


def _panel_options(
    frontend_url_path: str,
    sidebar_title: str,
    sidebar_icon: str,
    config: dict[str, Any],
    cache_key: str,
    embed_iframe: bool = False,
) -> dict[str, Any]:
    """Build the panel_custom arguments shared by both Casa UI panels."""
    options: dict[str, Any] = {
        "frontend_url_path": frontend_url_path,
        "webcomponent_name": PANEL_WEB_COMPONENT,
        "module_url": f"{STATIC_URL_PATH}/ha-dashboard-builder-panel.js?v={cache_key}",
        "sidebar_title": sidebar_title,
        "sidebar_icon": sidebar_icon,
        "require_admin": False,
        "embed_iframe": embed_iframe,
        "config": config,
    }
    if "handle_safe_area" in inspect.signature(
        panel_custom.async_register_panel
    ).parameters:
        options["handle_safe_area"] = True
    return options


async def _register_baby_panel(hass: HomeAssistant, build: FrontendBuild, title: str) -> None:
    """Register the baby monitor's own sidebar entry at /bebe.

    embed_iframe keeps the panel alive while the page is hidden: Home
    Assistant removes an ordinary custom panel from the page after five
    minutes in the background, which would stop the camera's sound, whereas
    the Lovelace page it replaces keeps playing. A clash with another panel
    only costs this shortcut, so it is logged rather than failing Casa UI.
    """
    if _panel_exists(hass, BABY_PANEL_URL_PATH):
        _LOGGER.warning(
            "The '%s' panel path is already in use; the baby monitor has no "
            "sidebar entry of its own", BABY_PANEL_URL_PATH
        )
        return
    options = _panel_options(
        BABY_PANEL_URL_PATH,
        title,
        BABY_PANEL_ICON,
        {
            "app_url": f"{STATIC_URL_PATH}/index.html?v={build.cache_key}&route={BABY_PANEL_ROUTE}",
            "integration_domain": DOMAIN,
            "version": build.version,
        },
        build.cache_key,
        embed_iframe=True,
    )
    try:
        await panel_custom.async_register_panel(hass=hass, **options)
    except ValueError as error:
        _LOGGER.warning("The baby monitor panel could not be registered: %s", error)
        return
    # Remembered so unloading never removes a panel that belongs to someone else.
    hass.data.setdefault(DOMAIN, {})["baby_panel_registered"] = True


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up Casa UI."""
    return True


async def async_migrate_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Bring an entry made by an earlier release up to the current version.

    Version 1 registered the baby monitor's sidebar entry on every install.
    From version 2 it is an option, off for new installs; an install that
    already had the entry keeps it, under the title it had.
    """
    if entry.version > 2:
        # Made by a newer Casa UI; this release cannot know what changed.
        return False
    if entry.version == 1:
        options = {
            CONF_BABY_MONITOR_PANEL: True,
            CONF_BABY_MONITOR_TITLE: LEGACY_BABY_MONITOR_TITLE,
            **entry.options,
        }
        hass.config_entries.async_update_entry(entry, options=options, version=2)
        _LOGGER.info("Casa UI's config entry moved to version 2; the baby monitor keeps its sidebar entry")
    return True


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Apply changed options (the baby monitor's sidebar entry) by reloading."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry
) -> bool:
    """Register the Casa UI static frontend and sidebar panel."""
    integration_directory = Path(__file__).parent
    frontend_directory = integration_directory / "frontend"

    assets_present = await hass.async_add_executor_job(
        _frontend_assets_present, frontend_directory
    )
    if not assets_present:
        # ConfigEntryError, not FileNotFoundError: only the ConfigEntry
        # exceptions are turned into a readable reason on the integrations page.
        raise ConfigEntryError(
            "Casa UI frontend assets are missing. Reinstall the integration from HACS."
        )

    # Read on every setup, including the reload that follows a frontend-only
    # deploy, so the panels below are registered with the new cache key.
    build = await hass.async_add_executor_job(
        read_frontend_build, integration_directory
    )

    domain_data = hass.data.setdefault(DOMAIN, {})
    if not domain_data.get("static_registered"):
        # Static paths and views cannot be unregistered, so they are added
        # once per Home Assistant start. They serve the directory by its path,
        # so a deploy that swaps the files in place is picked up as it is.
        static_paths = await hass.async_add_executor_job(
            static_path_configs, frontend_directory
        )
        await hass.http.async_register_static_paths(static_paths)
        hass.http.register_view(FrontendIndexView(frontend_directory))
        # The same files again for the installed app, under its own scope.
        hass.http.register_view(FrontendAppView(frontend_directory))
        domain_data["static_registered"] = True

    # Casa UI's own hostnames open the app (app_host.py). The redirect is
    # added once per start; the names are read again at every setup.
    set_app_hostnames(hass, entry.options.get(CONF_APP_HOSTNAMES))
    if not domain_data.get("app_host_registered"):
        domain_data["app_host_registered"] = async_register_app_host(hass)
    # Home Assistant's server is usually running by now, too late for the
    # middleware: its page routes are guarded instead, now and once it has
    # finished starting (the frontend may add its index after us).
    # Guarding twice leaves a route as it is, so the listener needs no removal.
    guard_frontend_pages(hass)
    if not hass.is_running:

        @callback
        def _guard_after_start(_event: Event) -> None:
            guard_frontend_pages(hass)

        hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, _guard_after_start)

    # Views and websocket commands cannot be unregistered, so they are added
    # once per Home Assistant start, not on every reload of the entry.
    if not domain_data.get("radio_registered"):
        async_register_radio(hass)
        domain_data["radio_registered"] = True
    if not domain_data.get("tv_registered"):
        async_register_tv(hass)
        domain_data["tv_registered"] = True
    if not domain_data.get("music_registered"):
        # The Music Assistant library's commands and its cover view.
        async_register_music(hass)
        domain_data["music_registered"] = True
    if not domain_data.get("shared_config_registered"):
        async_register_shared_config(hass)
        domain_data["shared_config_registered"] = True
    if not domain_data.get("client_log_registered"):
        async_register_client_log(hass)
        domain_data["client_log_registered"] = True
    if not domain_data.get("ha_admin_registered"):
        # Home Assistant's integrations, repairs, bell, log and backups, for administrators.
        async_register_ha_admin(hass)
        async_register_automation_move(hass)
        # The same health readings for an assistant connected over Model Context Protocol.
        async_register_llm_api(hass)
        domain_data["ha_admin_registered"] = True
    if not domain_data.get("ha_addons_registered"):
        # Home Assistant's add-ons and their store, for administrators.
        async_register_ha_addons(hass)
        domain_data["ha_addons_registered"] = True
    if not domain_data.get("ha_setup_registered"):
        # Adding integrations and found devices, and the accounts, for administrators.
        async_register_ha_flows(hass)
        async_register_ha_users(hass)
        domain_data["ha_setup_registered"] = True
    if not domain_data.get("ha_system_registered"):
        # Energy, network, voice and the developer tools, for administrators.
        async_register_ha_system(hass)
        domain_data["ha_system_registered"] = True
    if not domain_data.get("modes_registered"):
        # The house modes' commands and the casaui.activate_mode action.
        async_register_modes(hass)
        domain_data["modes_registered"] = True
    if not domain_data.get("devices_registered"):
        # The browsers that opted in as devices: their store, commands and relay.
        await async_register_devices(hass)
        domain_data["devices_registered"] = True
    if not domain_data.get("wallpaper_registered"):
        # The photo of the day behind the screensaver.
        async_register_wallpaper(hass)
        domain_data["wallpaper_registered"] = True
    if not domain_data.get("entity_reports_registered"):
        # When the sensors on screen last reported, for "Synced 12 minutes ago".
        async_register_entity_reports(hass)
        domain_data["entity_reports_registered"] = True
    if not domain_data.get("webpush_registered"):
        # Casa UI's own app as a receiver of notifications (Web Push).
        await async_setup_webpush(hass)
        domain_data["webpush_registered"] = True
    if not domain_data.get("notifications_registered"):
        # The notification rules' store and commands; the rules run per entry.
        async_register_notifications(hass)
        domain_data["notifications_registered"] = True
    if not domain_data.get("consumables_registered"):
        # When the appliances' consumables were replaced: the store read by
        # the sensor platform below, and the command anyone may use.
        await async_register_consumables(hass)
        domain_data["consumables_registered"] = True
    if not domain_data.get("ebloc_registered"):
        # The action that sends a meter's index to e-bloc.ro.
        async_register_ebloc(hass)
        # Settings > e-bloc.ro in the app: list, add, new password, remove.
        async_register_ebloc_ws(hass)
        domain_data["ebloc_registered"] = True
    if not domain_data.get("digi_registered"):
        # Settings > Accounts and services > DIGI: sign in (with a code), list, remove.
        async_register_digi_ws(hass)
        domain_data["digi_registered"] = True
    if not domain_data.get("vehicles_registered"):
        # Settings > Accounts and services > Car: the cars' papers and their dates.
        await async_register_vehicles(hass)
        domain_data["vehicles_registered"] = True
    if not domain_data.get("calendar_registered"):
        # The calendars in the app: events with their ids, and adding, changing, deleting one.
        async_register_calendar_ws(hass)
        # Real places for an event's location, as the person types.
        async_register_places(hass)
        domain_data["calendar_registered"] = True
    if not domain_data.get("supervisor_registered"):
        # The supervisor's journal, its commands and casaui.supervisor_report.
        async_register_supervisor(hass)
        domain_data["supervisor_registered"] = True

    if _panel_exists(hass, PANEL_URL_PATH):
        raise ConfigEntryError(
            "The 'casaui' panel path is already in use. Remove the legacy "
            "panel_custom entry before setting up the HACS integration."
        )

    # Embedded for the same reason as the baby monitor: Home Assistant drops an
    # ordinary custom panel after five minutes with the page hidden (a locked
    # phone, another tab), which would stop the radio playing on this device.
    panel_options = _panel_options(
        PANEL_URL_PATH,
        PANEL_TITLE,
        PANEL_ICON,
        {
            "app_url": f"{STATIC_URL_PATH}/index.html?v={build.cache_key}",
            "integration_domain": DOMAIN,
            "version": build.version,
        },
        build.cache_key,
        embed_iframe=True,
    )

    try:
        await panel_custom.async_register_panel(hass=hass, **panel_options)
    except ValueError as error:
        # Raised when the path is taken. Translate it so the user sees the
        # reason on the integrations page instead of a traceback in the log.
        raise ConfigEntryError(str(error)) from error

    try:
        if entry.options.get(CONF_BABY_MONITOR_PANEL, False):
            title = str(entry.options.get(CONF_BABY_MONITOR_TITLE) or DEFAULT_BABY_MONITOR_TITLE)
            await _register_baby_panel(hass, build, title)
        entry.async_on_unload(entry.add_update_listener(_async_options_updated))
        # The house modes' triggers follow the entry; their store and commands
        # stay for the whole start (a reload detaches and attaches them again).
        await async_start_modes(hass)
        # The notification rules run while the entry is loaded, app open or not.
        await async_start_notifications(hass)
        # The supervisor looks at the house while the entry is loaded.
        await async_start_supervisor(hass)
        # The e-bloc.ro apartments (subentries): read once before their
        # entities are added, so each meter gets its sensor.
        await async_setup_ebloc(hass, entry)
        # The DIGI accounts (subentries), on their kept sessions.
        await async_setup_digi(hass, entry)
        # The cars' reminders, each morning.
        async_start_vehicles(hass)
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    except BaseException:
        # The panel is registered by now. Left in place, every retry of the
        # setup would stop at "the panel path is already in use" until Home
        # Assistant restarts; so what this setup started is taken back.
        await _async_stop_and_remove_panels(hass)
        raise
    return True


async def _async_stop_and_remove_panels(hass: HomeAssistant) -> None:
    """Take back what a setup starts: the modes' triggers, the rules and the sidebar panels."""
    async_stop_modes(hass)
    async_stop_supervisor(hass)
    async_stop_vehicles(hass)
    await async_stop_notifications(hass)
    await async_unload_ebloc(hass)
    await async_unload_digi(hass)
    await async_unload_sign_ins(hass)
    if hass.data.get(DOMAIN, {}).pop("baby_panel_registered", False):
        _remove_panel(hass, BABY_PANEL_URL_PATH)
    _remove_panel(hass, PANEL_URL_PATH)


async def async_unload_entry(
    hass: HomeAssistant, entry: ConfigEntry
) -> bool:
    """Unload Casa UI and remove its sidebar panels."""
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    await _async_stop_and_remove_panels(hass)
    return True
