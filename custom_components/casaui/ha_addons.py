"""Home Assistant's add-ons, from Casa UI's Settings (Home Assistant OS and Supervised).

What an administrator otherwise does on Home Assistant's add-on pages, through
the Supervisor client Home Assistant itself uses. Every command answers an
administrator only, and only where the Supervisor runs; elsewhere the list
says it is not available.

* ``casaui/ha/addons`` the installed add-ons: state, version, update.
* ``casaui/ha/addon`` ``{slug}`` one add-on in full: start on boot, watchdog,
  automatic updates, its web interface, its configuration and the schema of
  that configuration.
* ``casaui/ha/addon_action`` ``{slug, action}``: start, stop, restart, update
  (in the background, with a backup first when ``backup`` is true) or
  uninstall.
* ``casaui/ha/addon_set`` ``{slug, boot?, watchdog?, auto_update?}``.
* ``casaui/ha/addon_options`` ``{slug, options}``: the add-on's configuration,
  checked by the Supervisor before it is saved. A restart applies it.
* ``casaui/ha/addon_logs`` ``{slug}``: the add-on's log, its last lines.
* ``casaui/ha/addon_ingress`` ``{slug}``: a session for the add-on's web
  interface, for this user, and the address to open it at.
* ``casaui/ha/store`` every add-on the store offers, with its repository;
  ``casaui/ha/store_install`` ``{slug}`` installs one in the background.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

ADDONS_TYPE = "casaui/ha/addons"
ADDON_TYPE = "casaui/ha/addon"
ADDON_ACTION_TYPE = "casaui/ha/addon_action"
ADDON_SET_TYPE = "casaui/ha/addon_set"
ADDON_OPTIONS_TYPE = "casaui/ha/addon_options"
ADDON_LOGS_TYPE = "casaui/ha/addon_logs"
ADDON_INGRESS_TYPE = "casaui/ha/addon_ingress"
STORE_TYPE = "casaui/ha/store"
STORE_INSTALL_TYPE = "casaui/ha/store_install"

ADDON_ACTIONS = ("start", "stop", "restart", "update", "uninstall")
# A Supervisor add-on slug: a repository hash and a name, or a core add-on.
SLUG = re.compile(r"^[a-z0-9_-]{1,64}$")
LOG_MAX_CHARS = 120_000
# Lines asked of the Supervisor; LOG_MAX_CHARS still trims what comes back.
LOG_LINES = 2_000
OPTIONS_MAX_CHARS = 64_000


class _Unavailable(Exception):
    """The Supervisor does not run here."""


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(
        msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can manage Home Assistant's add-ons."
    )
    return True


def _client(hass: HomeAssistant) -> Any:
    if "hassio" not in hass.config.components:
        raise _Unavailable
    from homeassistant.components.hassio import get_supervisor_client

    return get_supervisor_client(hass)


def _value(item: Any, name: str, default: Any = None) -> Any:
    value = getattr(item, name, default)
    return getattr(value, "value", value)


def _addon_row(addon: Any) -> dict[str, Any]:
    return {
        "slug": addon.slug,
        "name": addon.name,
        "description": addon.description,
        "state": _value(addon, "state"),
        "version": addon.version,
        "version_latest": addon.version_latest,
        "update_available": bool(addon.update_available),
        "icon": bool(addon.icon),
        "repository": addon.repository,
    }


def _fail(connection: websocket_api.ActiveConnection, msg: dict[str, Any], err: Exception) -> None:
    text = str(err) or "The Supervisor refused it."
    code = websocket_api.ERR_NOT_FOUND if type(err).__name__ == "SupervisorNotFoundError" else websocket_api.ERR_HOME_ASSISTANT_ERROR
    connection.send_error(msg["id"], code, text)


@websocket_api.websocket_command({vol.Required("type"): ADDONS_TYPE})
@websocket_api.async_response
async def _ws_addons(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    try:
        client = _client(hass)
    except _Unavailable:
        connection.send_result(msg["id"], {"available": False, "addons": []})
        return
    try:
        addons = await client.addons.list()
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        _fail(connection, msg, err)
        return
    rows = sorted((_addon_row(addon) for addon in addons), key=lambda row: str(row["name"]).lower())
    connection.send_result(msg["id"], {"available": True, "addons": rows})


def _client_or_answer(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any | None:
    if _refuse_unless_admin(connection, msg):
        return None
    if "slug" in msg and not SLUG.match(msg["slug"]):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown add-on.")
        return None
    try:
        return _client(hass)
    except _Unavailable:
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Add-ons need Home Assistant OS or Supervised."
        )
        return None


@websocket_api.websocket_command({vol.Required("type"): ADDON_TYPE, vol.Required("slug"): str})
@websocket_api.async_response
async def _ws_addon(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    try:
        addon = await client.addons.addon_info(msg["slug"])
    except Exception as err:  # noqa: BLE001
        _fail(connection, msg, err)
        return
    row = _addon_row(addon)
    row.update(
        {
            "boot": _value(addon, "boot"),
            "watchdog": bool(getattr(addon, "watchdog", False)),
            "auto_update": bool(getattr(addon, "auto_update", False)),
            "ingress": bool(getattr(addon, "ingress", False)),
            "webui": getattr(addon, "webui", None),
            "url": getattr(addon, "url", None),
            "long_description": getattr(addon, "long_description", None),
            "options": getattr(addon, "options", None) or {},
            "schema": getattr(addon, "schema", None),
            "translations": getattr(addon, "translations", None) or {},
            "system_managed": bool(getattr(addon, "system_managed", False)),
        }
    )
    connection.send_result(msg["id"], row)


@websocket_api.websocket_command(
    {
        vol.Required("type"): ADDON_ACTION_TYPE,
        vol.Required("slug"): str,
        vol.Required("action"): vol.In(ADDON_ACTIONS),
        vol.Optional("backup"): bool,
    }
)
@websocket_api.async_response
async def _ws_addon_action(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    slug = msg["slug"]
    action = msg["action"]
    try:
        if action == "start":
            await client.addons.start_addon(slug)
        elif action == "stop":
            await client.addons.stop_addon(slug)
        elif action == "restart":
            await client.addons.restart_addon(slug)
        elif action == "update":
            from aiohasupervisor.models import StoreAddonUpdate

            await client.store.update_addon(
                slug, StoreAddonUpdate(backup=bool(msg.get("backup", False)), background=True)
            )
        else:
            await client.addons.uninstall_addon(slug)
    except Exception as err:  # noqa: BLE001
        _LOGGER.warning("Casa UI could not %s the add-on %s: %s", action, slug, err)
        _fail(connection, msg, err)
        return
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): ADDON_SET_TYPE,
        vol.Required("slug"): str,
        vol.Optional("boot"): vol.In(("auto", "manual")),
        vol.Optional("watchdog"): bool,
        vol.Optional("auto_update"): bool,
    }
)
@websocket_api.async_response
async def _ws_addon_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    changes = {key: msg[key] for key in ("boot", "watchdog", "auto_update") if key in msg}
    if not changes:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Nothing to change.")
        return
    from aiohasupervisor.models import AddonBoot, AddonsOptions

    if "boot" in changes:
        changes["boot"] = AddonBoot(changes["boot"])
    try:
        await client.addons.set_addon_options(msg["slug"], AddonsOptions(**changes))
    except Exception as err:  # noqa: BLE001
        _fail(connection, msg, err)
        return
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command(
    {vol.Required("type"): ADDON_OPTIONS_TYPE, vol.Required("slug"): str, vol.Required("options"): dict}
)
@websocket_api.async_response
async def _ws_addon_options(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    options = msg["options"]
    try:
        encoded = json.dumps(options)
    except (TypeError, ValueError):
        encoded = None
    if encoded is None or len(encoded) > OPTIONS_MAX_CHARS:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "The configuration is not valid.")
        return
    from aiohasupervisor.models import AddonsOptions

    try:
        check = await client.addons.addon_config_validate(msg["slug"], options)
        if not getattr(check, "valid", True):
            connection.send_error(
                msg["id"], websocket_api.ERR_INVALID_FORMAT, getattr(check, "message", "") or "The configuration is not valid."
            )
            return
        await client.addons.set_addon_options(msg["slug"], AddonsOptions(config=options))
    except Exception as err:  # noqa: BLE001
        _fail(connection, msg, err)
        return
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command({vol.Required("type"): ADDON_LOGS_TYPE, vol.Required("slug"): str})
@websocket_api.async_response
async def _ws_addon_logs(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    try:
        text = await _read_addon_log(hass, client, msg["slug"])
    except Exception as err:  # noqa: BLE001
        _fail(connection, msg, err)
        return
    text = str(text or "")
    connection.send_result(msg["id"], {"log": text[-LOG_MAX_CHARS:], "truncated": len(text) > LOG_MAX_CHARS})


async def _read_addon_log(hass: HomeAssistant, client: Any, slug: str) -> str:
    """The add-on's log, from the Supervisor client where it can read one.

    aiohasupervisor 0.11 (Home Assistant 2026.12) reads logs itself, and
    Home Assistant dropped the old handler (hassio.const.DATA_COMPONENT) with
    it. Older releases only have that handler.
    """
    addon_logs = getattr(client.addons, "addon_logs", None)
    if addon_logs is not None:
        from aiohasupervisor.models import LogsOptions

        try:
            options = LogsOptions(lines=LOG_LINES, no_colors=True)
        except TypeError:
            options = LogsOptions(lines=LOG_LINES)
        lines = await addon_logs(slug, options, read_timeout=20)
        collected: list[str] = []
        try:
            async for line in lines:
                collected.append(line)
        finally:
            close = getattr(lines, "close", None)
            if callable(close):
                close()
        return "\n".join(collected)

    from homeassistant.components.hassio.const import DATA_COMPONENT

    return await hass.data[DATA_COMPONENT].send_command(
        f"/addons/{slug}/logs", method="get", return_text=True, timeout=20
    )


@websocket_api.websocket_command({vol.Required("type"): ADDON_INGRESS_TYPE, vol.Required("slug"): str})
@websocket_api.async_response
async def _ws_addon_ingress(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    try:
        addon = await client.addons.addon_info(msg["slug"])
        url = getattr(addon, "ingress_url", None)
        if not getattr(addon, "ingress", False) or not url:
            connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "This add-on has no web interface here.")
            return
        from aiohasupervisor.models import CreateSessionOptions

        session = await client.ingress.create_session(CreateSessionOptions(user_id=connection.user.id))
    except Exception as err:  # noqa: BLE001
        _fail(connection, msg, err)
        return
    connection.send_result(msg["id"], {"session": session, "url": url})


@websocket_api.websocket_command({vol.Required("type"): STORE_TYPE})
@websocket_api.async_response
async def _ws_store(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    try:
        client = _client(hass)
    except _Unavailable:
        connection.send_result(msg["id"], {"available": False, "addons": [], "repositories": []})
        return
    try:
        addons = await client.store.addons_list()
        repositories = await client.store.repositories_list()
    except Exception as err:  # noqa: BLE001
        _fail(connection, msg, err)
        return
    rows = []
    for addon in addons:
        row = _addon_row(addon)
        row["installed"] = bool(getattr(addon, "installed", False))
        row["available"] = bool(getattr(addon, "available", True))
        rows.append(row)
    rows.sort(key=lambda row: str(row["name"]).lower())
    connection.send_result(
        msg["id"],
        {
            "available": True,
            "addons": rows,
            "repositories": [{"slug": repo.slug, "name": repo.name, "url": repo.url} for repo in repositories],
        },
    )


@websocket_api.websocket_command({vol.Required("type"): STORE_INSTALL_TYPE, vol.Required("slug"): str})
@websocket_api.async_response
async def _ws_store_install(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    client = _client_or_answer(hass, connection, msg)
    if client is None:
        return
    from aiohasupervisor.models import StoreAddonInstall

    try:
        await client.store.install_addon(msg["slug"], StoreAddonInstall(background=True))
    except Exception as err:  # noqa: BLE001
        _LOGGER.warning("Casa UI could not install the add-on %s: %s", msg["slug"], err)
        _fail(connection, msg, err)
        return
    connection.send_result(msg["id"], {"ok": True})


def async_register_ha_addons(hass: HomeAssistant) -> None:
    """Register the commands, once per start."""
    for command in (
        _ws_addons,
        _ws_addon,
        _ws_addon_action,
        _ws_addon_set,
        _ws_addon_options,
        _ws_addon_logs,
        _ws_addon_ingress,
        _ws_store,
        _ws_store_install,
    ):
        websocket_api.async_register_command(hass, command)
