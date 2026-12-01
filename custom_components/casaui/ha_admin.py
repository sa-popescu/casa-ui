"""Home Assistant's own settings, read and changed from Casa UI's Settings.

The pages an administrator otherwise opens in Home Assistant when something
does not work: the integrations, the repairs, the notifications of the bell,
the errors of the log and the backups. Every command here answers an
administrator only, whoever asks and however the message arrives (the panel
bridge and the app check the shapes too, Home Assistant stays the authority).

* ``casaui/ha/summary`` the counts the Settings rows show.
* ``casaui/ha/integrations`` every integration entry, with its integration's
  name, its state and how many devices and entities it brings.
* ``casaui/ha/integration_action`` ``{entry_id, action}`` reloads, enables,
  disables or deletes one entry. Casa UI's own entry cannot be disabled or
  deleted from here: that would close the page that asked.
* ``casaui/ha/repairs`` ``{language}`` the open repairs, worded in that
  language when the integration has the words; ``casaui/ha/repair_ignore``
  ``{domain, issue_id, ignore}`` ignores one or brings it back.
* ``casaui/ha/notifications`` the notifications of the bell;
  ``casaui/ha/notification_dismiss`` ``{notification_id}`` dismisses one, or
  every one with ``"*"``.
* ``casaui/ha/log`` the errors and warnings Home Assistant kept (the
  system_log integration); ``casaui/ha/log_clear`` empties that list.
* ``casaui/ha/backups`` the backups on every backup location;
  ``casaui/ha/backup_create`` starts one with the automatic backup settings;
  ``casaui/ha/backup_delete`` ``{backup_id}`` deletes one everywhere;
  ``casaui/ha/backup_restore`` ``{backup_id, everything?, password?}``
  restores one: everything it holds, or Home Assistant's own settings and
  history only; Home Assistant restarts into it;
  ``casaui/ha/backup_download`` ``{backup_id}`` answers a download address
  signed for one minute, for this user.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta
import logging
import re
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http.auth import async_sign_path
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    device_registry as dr,
    entity_registry as er,
    issue_registry as ir,
    translation,
)
from homeassistant.loader import async_get_integrations

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

SUMMARY_TYPE = "casaui/ha/summary"
INTEGRATIONS_TYPE = "casaui/ha/integrations"
INTEGRATION_ACTION_TYPE = "casaui/ha/integration_action"
REPAIRS_TYPE = "casaui/ha/repairs"
REPAIR_IGNORE_TYPE = "casaui/ha/repair_ignore"
NOTIFICATIONS_TYPE = "casaui/ha/notifications"
NOTIFICATION_DISMISS_TYPE = "casaui/ha/notification_dismiss"
LOG_TYPE = "casaui/ha/log"
LOG_CLEAR_TYPE = "casaui/ha/log_clear"
BACKUPS_TYPE = "casaui/ha/backups"
BACKUP_CREATE_TYPE = "casaui/ha/backup_create"
BACKUP_DELETE_TYPE = "casaui/ha/backup_delete"
BACKUP_DOWNLOAD_TYPE = "casaui/ha/backup_download"
BACKUP_RESTORE_TYPE = "casaui/ha/backup_restore"

INTEGRATION_ACTIONS = ("reload", "enable", "disable", "delete")
# What the app sends, checked again here (src/services/haAdminProtocol.ts).
ENTRY_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
HA_NAME = re.compile(r"^[a-z0-9_]{1,64}$")
ISSUE_ID = re.compile(r"^[A-Za-z0-9_.:-]{1,255}$")
LANGUAGE = re.compile(r"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$")
BACKUP_ID = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
NOTIFICATION_ID_MAX = 255
# Home Assistant's own log keeps 50 entries by default; the page shows them all.
LOG_MAX_ENTRIES = 200
LOG_MAX_MESSAGE = 2000
LOG_MAX_EXCEPTION = 8000
DOWNLOAD_LINK_SECONDS = 60
# The local copy first when a backup is in several places.
LOCAL_AGENTS = ("hassio.local", "backup.local")


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    """Answer the refusal and say so when the user is not an administrator."""
    if connection.user.is_admin:
        return False
    connection.send_error(
        msg["id"],
        websocket_api.ERR_UNAUTHORIZED,
        "Only an administrator can change Home Assistant's settings.",
    )
    return True


def _invalid(connection: websocket_api.ActiveConnection, msg: dict[str, Any], what: str) -> None:
    connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, what)


def _iso(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value, UTC).isoformat()
    isoformat = getattr(value, "isoformat", None)
    return isoformat() if callable(isoformat) else str(value)


# ---------------------------------------------------------------- integrations


def _registry_devices(registry: dr.DeviceRegistry) -> Iterable[dr.DeviceEntry]:
    """Every device in the registry, on old and new Home Assistant alike.

    `registry.devices` used to be a mapping of id to entry; newer Home
    Assistant iterates it straight to the entries and logs a deprecation for
    any mapping use, `.values()` included.
    """
    devices = registry.devices
    return devices.values() if isinstance(devices, Mapping) else devices


def _device_entry_ids(device: dr.DeviceEntry) -> set[str]:
    """The config entries a device belongs to.

    Newer Home Assistant gives a device one config entry, `config_entry_id`,
    and logs a deprecation for reading the old `config_entries` set.
    """
    entry_id = getattr(device, "config_entry_id", None)
    if isinstance(entry_id, str):
        return {entry_id}
    return set(getattr(device, "config_entries", ()) or ())


async def _integration_rows(hass: HomeAssistant) -> list[dict[str, Any]]:
    entries = hass.config_entries.async_entries()
    domains = {entry.domain for entry in entries}
    names: dict[str, str] = {}
    for domain, integration in (await async_get_integrations(hass, domains)).items():
        names[domain] = integration.name if not isinstance(integration, Exception) else domain

    device_counts: dict[str, int] = {}
    for device in _registry_devices(dr.async_get(hass)):
        for entry_id in _device_entry_ids(device):
            device_counts[entry_id] = device_counts.get(entry_id, 0) + 1
    entity_counts: dict[str, int] = {}
    for entity in er.async_get(hass).entities.values():
        if entity.config_entry_id:
            entity_counts[entity.config_entry_id] = entity_counts.get(entity.config_entry_id, 0) + 1

    rows = []
    for entry in entries:
        # Ignored discoveries are not integrations anyone set up.
        if entry.source == "ignore":
            continue
        rows.append(
            {
                "entry_id": entry.entry_id,
                "domain": entry.domain,
                "name": names.get(entry.domain, entry.domain),
                "title": entry.title,
                "state": entry.state.value,
                "reason": entry.reason,
                "disabled_by": entry.disabled_by.value if entry.disabled_by else None,
                "source": entry.source,
                "devices": device_counts.get(entry.entry_id, 0),
                "entities": entity_counts.get(entry.entry_id, 0),
                "supports_reload": bool(entry.supports_unload),
                "is_casaui": entry.domain == DOMAIN,
            }
        )
    return rows


_FAILED_STATES = {
    ConfigEntryState.SETUP_ERROR.value,
    ConfigEntryState.SETUP_RETRY.value,
    ConfigEntryState.MIGRATION_ERROR.value,
    ConfigEntryState.FAILED_UNLOAD.value,
}


@websocket_api.websocket_command({vol.Required("type"): INTEGRATIONS_TYPE})
@websocket_api.async_response
async def _ws_integrations(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    connection.send_result(msg["id"], {"entries": await _integration_rows(hass)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): INTEGRATION_ACTION_TYPE,
        vol.Required("entry_id"): str,
        vol.Required("action"): vol.In(INTEGRATION_ACTIONS),
    }
)
@websocket_api.async_response
async def _ws_integration_action(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    entry_id = msg["entry_id"]
    action = msg["action"]
    if not ENTRY_ID.match(entry_id):
        _invalid(connection, msg, "Unknown integration entry.")
        return
    entry = hass.config_entries.async_get_entry(entry_id)
    if entry is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown integration entry.")
        return
    if entry.domain == DOMAIN and action in ("disable", "delete"):
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_ALLOWED, "Casa UI cannot switch itself off from its own page."
        )
        return
    try:
        if action == "reload":
            ok = await hass.config_entries.async_reload(entry_id)
            result: dict[str, Any] = {"ok": bool(ok)}
        elif action == "enable":
            ok = await hass.config_entries.async_set_disabled_by(entry_id, None)
            result = {"ok": bool(ok)}
        elif action == "disable":
            ok = await hass.config_entries.async_set_disabled_by(entry_id, ConfigEntryDisabler.USER)
            result = {"ok": bool(ok)}
        else:
            removed = await hass.config_entries.async_remove(entry_id)
            result = {"ok": True, "require_restart": bool(removed.get("require_restart"))}
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        _LOGGER.warning("Casa UI could not %s the integration entry %s: %s", action, entry_id, err)
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The action failed.")
        return
    updated = hass.config_entries.async_get_entry(entry_id)
    result["state"] = updated.state.value if updated else None
    result["reason"] = updated.reason if updated else None
    connection.send_result(msg["id"], result)


# --------------------------------------------------------------------- repairs


def _fill(text: str | None, placeholders: dict[str, str] | None) -> str | None:
    if not text:
        return None
    for key, value in (placeholders or {}).items():
        text = text.replace("{" + str(key) + "}", str(value))
    return text


async def _repair_rows(hass: HomeAssistant, language: str) -> list[dict[str, Any]]:
    issues = [issue for issue in ir.async_get(hass).issues.values() if issue.active]
    # Only domains Home Assistant can still load: asking translations for an
    # integration that was removed (a custom one uninstalled while its repair
    # stayed) logs a warning on every visit and finds no words anyway.
    domains = {
        domain
        for domain, integration in (await async_get_integrations(hass, {issue.domain for issue in issues})).items()
        if not isinstance(integration, Exception)
    }
    words: dict[str, str] = {}
    if domains:
        words = await translation.async_get_translations(hass, language, "issues", domains)
        if language != "en":
            english = await translation.async_get_translations(hass, "en", "issues", domains)
            words = {**english, **words}
    rows = []
    for issue in issues:
        base = f"component.{issue.domain}.issues.{issue.translation_key}"
        placeholders = issue.translation_placeholders
        rows.append(
            {
                "domain": issue.domain,
                "issue_id": issue.issue_id,
                # An enum on a repair raised since the start, a plain string on
                # one Home Assistant read back from its storage.
                "severity": str(getattr(issue.severity, "value", issue.severity)) if issue.severity else None,
                "title": _fill(words.get(f"{base}.title"), placeholders),
                "description": _fill(
                    words.get(f"{base}.description") or words.get(f"{base}.fix_flow.step.confirm.description"),
                    placeholders,
                ),
                "is_fixable": bool(issue.is_fixable),
                "ignored": issue.dismissed_version is not None,
                "learn_more_url": issue.learn_more_url,
                "breaks_in_ha_version": issue.breaks_in_ha_version,
                "created": _iso(issue.created),
            }
        )
    rows.sort(key=lambda row: row["created"] or "", reverse=True)
    return rows


@websocket_api.websocket_command({vol.Required("type"): REPAIRS_TYPE, vol.Required("language"): str})
@websocket_api.async_response
async def _ws_repairs(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    language = msg["language"]
    if not LANGUAGE.match(language):
        _invalid(connection, msg, "Unknown language.")
        return
    connection.send_result(msg["id"], {"issues": await _repair_rows(hass, language)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): REPAIR_IGNORE_TYPE,
        vol.Required("domain"): str,
        vol.Required("issue_id"): str,
        vol.Required("ignore"): bool,
    }
)
@callback
def _ws_repair_ignore(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    if not HA_NAME.match(msg["domain"]) or not ISSUE_ID.match(msg["issue_id"]):
        _invalid(connection, msg, "Unknown repair.")
        return
    if ir.async_get(hass).async_get_issue(msg["domain"], msg["issue_id"]) is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown repair.")
        return
    ir.async_ignore_issue(hass, msg["domain"], msg["issue_id"], msg["ignore"])
    connection.send_result(msg["id"], {"ok": True})


# --------------------------------------------------------------- notifications


def _notifications(hass: HomeAssistant) -> dict[str, Any]:
    # The bell's list. Home Assistant offers no public reader inside Python,
    # only its websocket subscription, so the module's own accessor is used.
    from homeassistant.components import persistent_notification

    getter = getattr(persistent_notification, "_async_get_or_create_notifications", None)
    return getter(hass) if callable(getter) else {}


@websocket_api.websocket_command({vol.Required("type"): NOTIFICATIONS_TYPE})
@callback
def _ws_notifications(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    rows = [
        {
            "notification_id": item.get("notification_id"),
            "title": item.get("title"),
            "message": item.get("message"),
            "created_at": _iso(item.get("created_at")),
        }
        for item in _notifications(hass).values()
    ]
    rows.sort(key=lambda row: row["created_at"] or "", reverse=True)
    connection.send_result(msg["id"], {"notifications": rows})


@websocket_api.websocket_command(
    {vol.Required("type"): NOTIFICATION_DISMISS_TYPE, vol.Required("notification_id"): str}
)
@callback
def _ws_notification_dismiss(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    from homeassistant.components import persistent_notification

    notification_id = msg["notification_id"]
    if not 1 <= len(notification_id) <= NOTIFICATION_ID_MAX:
        _invalid(connection, msg, "Unknown notification.")
        return
    if notification_id == "*":
        persistent_notification.async_dismiss_all(hass)
    else:
        persistent_notification.async_dismiss(hass, notification_id)
    connection.send_result(msg["id"], {"ok": True})


# ------------------------------------------------------------------------- log


def _log_handler(hass: HomeAssistant) -> Any:
    return hass.data.get("system_log")


def _log_rows(hass: HomeAssistant) -> list[dict[str, Any]] | None:
    handler = _log_handler(hass)
    records = getattr(handler, "records", None)
    if records is None or not hasattr(records, "to_list"):
        return None
    rows = []
    for item in records.to_list()[:LOG_MAX_ENTRIES]:
        messages = item.get("message") or []
        source = item.get("source") or []
        rows.append(
            {
                "name": str(item.get("name") or ""),
                "level": str(item.get("level") or ""),
                "message": "\n".join(str(line) for line in messages)[:LOG_MAX_MESSAGE],
                "source": f"{source[0]}:{source[1]}" if len(source) >= 2 else None,
                "exception": str(item.get("exception") or "")[:LOG_MAX_EXCEPTION] or None,
                "count": int(item.get("count") or 1),
                "first_occurred": _iso(item.get("first_occurred")),
                "timestamp": _iso(item.get("timestamp")),
            }
        )
    return rows


@websocket_api.websocket_command({vol.Required("type"): LOG_TYPE})
@callback
def _ws_log(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    rows = _log_rows(hass)
    connection.send_result(msg["id"], {"available": rows is not None, "entries": rows or []})


@websocket_api.websocket_command({vol.Required("type"): LOG_CLEAR_TYPE})
@callback
def _ws_log_clear(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    records = getattr(_log_handler(hass), "records", None)
    if records is not None and hasattr(records, "clear"):
        records.clear()
    connection.send_result(msg["id"], {"ok": True})


# --------------------------------------------------------------------- backups


def _backup_manager(hass: HomeAssistant) -> Any:
    try:
        from homeassistant.components.backup.const import DATA_MANAGER
    except ImportError:
        return None
    return hass.data.get(DATA_MANAGER)


def _preferred_agent(agent_ids: list[str]) -> str | None:
    for agent_id in LOCAL_AGENTS:
        if agent_id in agent_ids:
            return agent_id
    return agent_ids[0] if agent_ids else None


async def _backup_rows(hass: HomeAssistant) -> dict[str, Any]:
    manager = _backup_manager(hass)
    if manager is None:
        return {"available": False, "backups": [], "agent_errors": []}
    backups, agent_errors = await manager.async_get_backups()
    rows = []
    for backup in backups.values():
        agents = getattr(backup, "agents", {}) or {}
        sizes = [status.size for status in agents.values() if getattr(status, "size", None)]
        rows.append(
            {
                "backup_id": backup.backup_id,
                "name": backup.name,
                "date": backup.date,
                "size": max(sizes) if sizes else None,
                "locations": sorted(agents),
                "automatic": bool(getattr(backup, "with_automatic_settings", False)),
                "protected": any(getattr(status, "protected", False) for status in agents.values()),
                "homeassistant_version": backup.homeassistant_version,
                "addons": len(backup.addons or []),
                "database_included": bool(backup.database_included),
            }
        )
    rows.sort(key=lambda row: row["date"] or "", reverse=True)
    state = getattr(manager, "state", None)
    return {
        "available": True,
        "backups": rows,
        "agent_errors": sorted(agent_errors),
        "in_progress": bool(state is not None and str(getattr(state, "value", state)) != "idle"),
    }


@websocket_api.websocket_command({vol.Required("type"): BACKUPS_TYPE})
@websocket_api.async_response
async def _ws_backups(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    connection.send_result(msg["id"], await _backup_rows(hass))


@websocket_api.websocket_command({vol.Required("type"): BACKUP_CREATE_TYPE})
@websocket_api.async_response
async def _ws_backup_create(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    manager = _backup_manager(hass)
    if manager is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Backups are not set up.")
        return
    try:
        await manager.async_create_automatic_backup()
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The backup did not start.")
        return
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command({vol.Required("type"): BACKUP_DELETE_TYPE, vol.Required("backup_id"): str})
@websocket_api.async_response
async def _ws_backup_delete(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    if not BACKUP_ID.match(msg["backup_id"]):
        _invalid(connection, msg, "Unknown backup.")
        return
    manager = _backup_manager(hass)
    if manager is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Backups are not set up.")
        return
    try:
        errors = await manager.async_delete_backup(msg["backup_id"])
    except Exception as err:  # noqa: BLE001
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The backup was not deleted.")
        return
    connection.send_result(msg["id"], {"ok": not errors, "failed_locations": sorted(errors)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): BACKUP_RESTORE_TYPE,
        vol.Required("backup_id"): str,
        vol.Optional("everything", default=True): bool,
        vol.Optional("password"): str,
    }
)
@websocket_api.async_response
async def _ws_backup_restore(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    backup_id = msg["backup_id"]
    if not BACKUP_ID.match(backup_id) or len(msg.get("password") or "") > 256:
        _invalid(connection, msg, "Unknown backup.")
        return
    manager = _backup_manager(hass)
    if manager is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Backups are not available here.")
        return
    backup, _errors = await manager.async_get_backup(backup_id)
    agent_id = _preferred_agent(sorted((getattr(backup, "agents", None) or {}))) if backup else None
    if backup is None or agent_id is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown backup.")
        return
    # Add-ons and folders exist only where the Supervisor runs; elsewhere Home Assistant refuses them.
    whole = msg["everything"] and "hassio" in hass.config.components
    addons = [addon.slug for addon in backup.addons or []] if whole else None
    folders = list(backup.folders or []) if whole else None
    try:
        await manager.async_restore_backup(
            backup_id,
            agent_id=agent_id,
            password=msg.get("password") or None,
            restore_addons=addons or None,
            restore_database=bool(backup.database_included),
            restore_folders=folders or None,
            restore_homeassistant=True,
        )
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        if type(err).__name__ == "IncorrectPasswordError":
            connection.send_error(msg["id"], "password_incorrect", "password_incorrect")
            return
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The backup was not restored.")
        return
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command({vol.Required("type"): BACKUP_DOWNLOAD_TYPE, vol.Required("backup_id"): str})
@websocket_api.async_response
async def _ws_backup_download(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    backup_id = msg["backup_id"]
    if not BACKUP_ID.match(backup_id):
        _invalid(connection, msg, "Unknown backup.")
        return
    manager = _backup_manager(hass)
    if manager is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Backups are not set up.")
        return
    backup, _errors = await manager.async_get_backup(backup_id)
    agent_id = _preferred_agent(sorted((getattr(backup, "agents", None) or {}))) if backup else None
    if backup is None or agent_id is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown backup.")
        return
    path = async_sign_path(
        hass,
        f"/api/backup/download/{backup_id}?agent_id={agent_id}",
        timedelta(seconds=DOWNLOAD_LINK_SECONDS),
        refresh_token_id=connection.refresh_token_id,
    )
    connection.send_result(msg["id"], {"path": path, "location": agent_id})


# --------------------------------------------------------------------- summary


def _addons_path(hass: HomeAssistant) -> str:
    """Where Home Assistant lists the add-ons (now called apps).

    Older Home Assistant had them in its own "hassio" panel; newer releases
    moved them into Settings at /config/apps, and /hassio answers 404.
    """
    from . import _panel_exists

    return "/hassio/dashboard" if _panel_exists(hass, "hassio") else "/config/apps"


@websocket_api.websocket_command({vol.Required("type"): SUMMARY_TYPE})
@websocket_api.async_response
async def _ws_summary(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    rows = await _integration_rows(hass)
    issues = [issue for issue in ir.async_get(hass).issues.values() if issue.active and issue.dismissed_version is None]
    log = _log_rows(hass)
    backups: dict[str, Any] = {"available": False, "backups": []}
    try:
        backups = await _backup_rows(hass)
    except Exception as err:  # noqa: BLE001 - a backup location that fails only hides the count
        _LOGGER.debug("Casa UI could not list the backups: %s", err)
    newest = backups["backups"][0]["date"] if backups.get("backups") else None
    connection.send_result(
        msg["id"],
        {
            "integrations": len(rows),
            "integrations_failed": sum(1 for row in rows if row["state"] in _FAILED_STATES),
            "integrations_disabled": sum(1 for row in rows if row["disabled_by"]),
            "repairs": len(issues),
            "notifications": len(_notifications(hass)),
            "log_errors": None if log is None else sum(1 for row in log if row["level"] in ("ERROR", "CRITICAL")),
            "log_warnings": None if log is None else sum(1 for row in log if row["level"] == "WARNING"),
            "backups": len(backups.get("backups", [])) if backups.get("available") else None,
            "newest_backup": newest,
            "addons_available": "hassio" in hass.config.components,
            "addons_path": _addons_path(hass),
        },
    )


def async_register_ha_admin(hass: HomeAssistant) -> None:
    """Register the commands, once per start."""
    for command in (
        _ws_summary,
        _ws_integrations,
        _ws_integration_action,
        _ws_repairs,
        _ws_repair_ignore,
        _ws_notifications,
        _ws_notification_dismiss,
        _ws_log,
        _ws_log_clear,
        _ws_backups,
        _ws_backup_create,
        _ws_backup_delete,
        _ws_backup_download,
        _ws_backup_restore,
    ):
        websocket_api.async_register_command(hass, command)
