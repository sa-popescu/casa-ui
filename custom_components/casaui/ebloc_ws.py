"""The e-bloc.ro apartments, managed from Casa UI's Settings (Settings > e-bloc.ro).

The same subentries the integration page adds (config_flow.py,
EblocSubentryFlow), listed, added, given a new password and removed through
casaui/ebloc/*. Administrators only. A refusal's message is one of the codes
in ERROR_CODES, so the app can word it in the reader's language: the panel
bridge passes a command's message on, not its code.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.const import CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er

from .const import (
    CONF_EBLOC_APARTMENT_ID,
    CONF_EBLOC_APARTMENT_TITLE,
    CONF_EBLOC_ASSOCIATION_ID,
    DOMAIN,
    SUBENTRY_EBLOC,
)
from . import ebloc
from .ebloc_api import EblocApartment, EblocAuthError, EblocError

LIST_TYPE = "casaui/ebloc/list"
APARTMENTS_TYPE = "casaui/ebloc/apartments"
ADD_TYPE = "casaui/ebloc/add"
UPDATE_TYPE = "casaui/ebloc/update"
REMOVE_TYPE = "casaui/ebloc/remove"

ERROR_CODES = (
    "invalid_auth",
    "cannot_connect",
    "no_apartments",
    "already_configured",
    "apartment_missing",
    "not_found",
    "not_loaded",
)

# An e-mail address and a password, as the portal's own form takes them.
USERNAME = vol.All(str, vol.Strip, vol.Length(min=3, max=254))
PASSWORD = vol.All(str, vol.Length(min=1, max=256))
APARTMENT_KEY = vol.All(str, vol.Match(r"^\d{1,12}_\d{1,12}$"))
SUBENTRY_ID = vol.All(str, vol.Match(r"^[A-Za-z0-9_-]{1,64}$"))


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can manage e-bloc.ro.")
    return True


def _casaui_entry(hass: HomeAssistant) -> ConfigEntry | None:
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


def _apartment_subentries(entry: ConfigEntry) -> list[ConfigSubentry]:
    return [subentry for subentry in entry.subentries.values() if subentry.subentry_type == SUBENTRY_EBLOC]


def _fail(connection: websocket_api.ActiveConnection, msg: dict[str, Any], code: str) -> None:
    connection.send_error(msg["id"], code, code)


async def _sign_in(hass: HomeAssistant, username: str, password: str) -> tuple[list[EblocApartment], str | None]:
    client = ebloc.new_client(hass, username, password)
    try:
        apartments = await client.apartments()
    except EblocAuthError:
        return [], "invalid_auth"
    except EblocError:
        return [], "cannot_connect"
    finally:
        await client.close()
    if not apartments:
        return [], "no_apartments"
    return apartments, None


def _account_view(hass: HomeAssistant, entry: ConfigEntry, subentry: ConfigSubentry) -> dict[str, Any]:
    coordinator = ebloc.coordinators(hass).get(subentry.subentry_id)
    data = coordinator.data if coordinator else None
    if coordinator is None:
        status = "loading"
    elif coordinator.last_update_success and data is not None:
        status = "ok"
    elif coordinator.auth_failed:
        status = "auth_failed"
    else:
        status = "error"
    registry = er.async_get(hass)
    entity_ids = sorted(
        entity.entity_id
        for entity in registry.entities.get_entries_for_config_entry_id(entry.entry_id)
        if entity.config_subentry_id == subentry.subentry_id
    )
    return {
        "subentry_id": subentry.subentry_id,
        "title": subentry.title,
        "username": subentry.data.get(CONF_USERNAME, ""),
        "apartment": subentry.unique_id,
        "status": status,
        "amount_due": data.amount_due if data else None,
        "payment_due_date": data.payment_due_date if data else None,
        "meters": len([meter for meter in data.meters if meter.has_index]) if data else 0,
        "reading_open": bool(data.reading_open) if data else False,
        "entity_ids": entity_ids,
    }


@websocket_api.websocket_command({vol.Required("type"): LIST_TYPE})
@callback
def _ws_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    accounts = [_account_view(hass, entry, subentry) for subentry in _apartment_subentries(entry)] if entry else []
    connection.send_result(msg["id"], {"accounts": accounts})


@websocket_api.websocket_command(
    {vol.Required("type"): APARTMENTS_TYPE, vol.Required("username"): USERNAME, vol.Required("password"): PASSWORD}
)
@websocket_api.async_response
async def _ws_apartments(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The apartments an account sees, each saying whether it is added already."""
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    if entry is None:
        _fail(connection, msg, "not_loaded")
        return
    apartments, error = await _sign_in(hass, msg["username"], msg["password"])
    if error:
        _fail(connection, msg, error)
        return
    taken = {subentry.unique_id for subentry in _apartment_subentries(entry)}
    connection.send_result(
        msg["id"],
        {
            "apartments": [
                {"key": apartment.key, "title": apartment.title, "added": apartment.key in taken}
                for apartment in apartments
            ]
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): ADD_TYPE,
        vol.Required("username"): USERNAME,
        vol.Required("password"): PASSWORD,
        vol.Required("apartment"): APARTMENT_KEY,
    }
)
@websocket_api.async_response
async def _ws_add(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Signs in again (the password is checked here, not trusted) and adds the apartment."""
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    if entry is None:
        _fail(connection, msg, "not_loaded")
        return
    apartments, error = await _sign_in(hass, msg["username"], msg["password"])
    if error:
        _fail(connection, msg, error)
        return
    apartment = next((candidate for candidate in apartments if candidate.key == msg["apartment"]), None)
    if apartment is None:
        _fail(connection, msg, "apartment_missing")
        return
    if any(subentry.unique_id == apartment.key for subentry in _apartment_subentries(entry)):
        _fail(connection, msg, "already_configured")
        return
    subentry = ConfigSubentry(
        data={
            CONF_USERNAME: msg["username"],
            CONF_PASSWORD: msg["password"],
            CONF_EBLOC_ASSOCIATION_ID: apartment.association_id,
            CONF_EBLOC_APARTMENT_ID: apartment.apartment_id,
            CONF_EBLOC_APARTMENT_TITLE: apartment.title,
        },
        subentry_type=SUBENTRY_EBLOC,
        title=apartment.title,
        unique_id=apartment.key,
    )
    # The entry's update listener reloads it, which reads the apartment and adds its entities.
    hass.config_entries.async_add_subentry(entry, subentry)
    connection.send_result(msg["id"], {"subentry_id": subentry.subentry_id})


@websocket_api.websocket_command(
    {
        vol.Required("type"): UPDATE_TYPE,
        vol.Required("subentry_id"): SUBENTRY_ID,
        vol.Required("username"): USERNAME,
        vol.Required("password"): PASSWORD,
    }
)
@websocket_api.async_response
async def _ws_update(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """A new password (or address) for one apartment, once the portal accepts it."""
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    subentry = entry.subentries.get(msg["subentry_id"]) if entry else None
    if entry is None or subentry is None or subentry.subentry_type != SUBENTRY_EBLOC:
        _fail(connection, msg, "not_found")
        return
    apartments, error = await _sign_in(hass, msg["username"], msg["password"])
    if error:
        _fail(connection, msg, error)
        return
    if subentry.unique_id not in {apartment.key for apartment in apartments}:
        _fail(connection, msg, "apartment_missing")
        return
    hass.config_entries.async_update_subentry(
        entry,
        subentry,
        data={**subentry.data, CONF_USERNAME: msg["username"], CONF_PASSWORD: msg["password"]},
    )
    connection.send_result(msg["id"], {"subentry_id": subentry.subentry_id})


@websocket_api.websocket_command({vol.Required("type"): REMOVE_TYPE, vol.Required("subentry_id"): SUBENTRY_ID})
@callback
def _ws_remove(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Removes the apartment, its device and its entities."""
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    subentry = entry.subentries.get(msg["subentry_id"]) if entry else None
    if entry is None or subentry is None or subentry.subentry_type != SUBENTRY_EBLOC:
        _fail(connection, msg, "not_found")
        return
    hass.config_entries.async_remove_subentry(entry, subentry.subentry_id)
    connection.send_result(msg["id"], {"removed": True})


@callback
def async_register_ebloc_ws(hass: HomeAssistant) -> None:
    for command in (_ws_list, _ws_apartments, _ws_add, _ws_update, _ws_remove):
        websocket_api.async_register_command(hass, command)
