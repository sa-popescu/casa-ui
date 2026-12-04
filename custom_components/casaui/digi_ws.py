"""The DIGI România accounts, managed from Casa UI's Settings (Accounts and services > DIGI).

DIGI's sign-in has steps (the password, then a code sent by SMS or e-mail,
then the address), so it is held between commands as a sign-in under way
(digi.DigiSignIn), named by a random login_id that only the administrator who
started it learns:

* ``casaui/digi/sign_in`` ``{username, password, subentry_id?}`` sends the
  password. With subentry_id it renews that account's session.
* ``casaui/digi/send_code`` ``{login_id, method}`` sends the code the way chosen.
* ``casaui/digi/verify`` ``{login_id, code}`` checks it.
* ``casaui/digi/address`` ``{login_id, address}`` picks the address, when the
  account has several.

Each answers the next step: ``{login_id, step: "method", methods}``,
``{login_id, step: "code", destination}``, ``{login_id, step: "address",
addresses}`` or ``{step: "done", subentry_id}``. A method and an address are
named by their place in the list given, never by DIGI's own values.

``casaui/digi/list`` and ``casaui/digi/remove`` ``{subentry_id}`` complete it.
Administrators only. A refusal's message is one of ERROR_CODES.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.const import CONF_USERNAME
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er

from . import digi
from .const import CONF_DIGI_ADDRESS, DOMAIN, SUBENTRY_DIGI
from .digi_api import DigiAuthError, DigiCodeError, DigiError

LIST_TYPE = "casaui/digi/list"
SIGN_IN_TYPE = "casaui/digi/sign_in"
SEND_CODE_TYPE = "casaui/digi/send_code"
VERIFY_TYPE = "casaui/digi/verify"
ADDRESS_TYPE = "casaui/digi/address"
REMOVE_TYPE = "casaui/digi/remove"

ERROR_CODES = (
    "invalid_auth",
    "cannot_connect",
    "code_not_sent",
    "invalid_code",
    "expired",
    "already_configured",
    "wrong_account",
    "not_found",
    "not_loaded",
)

USERNAME = vol.All(str, vol.Strip, vol.Length(min=3, max=254))
PASSWORD = vol.All(str, vol.Length(min=1, max=256))
SUBENTRY_ID = vol.All(str, vol.Match(r"^[A-Za-z0-9_-]{1,64}$"))
LOGIN_ID = vol.All(str, vol.Match(r"^[a-f0-9]{32}$"))
CHOICE = vol.All(str, vol.Match(r"^\d{1,2}$"))
CODE = vol.All(str, vol.Strip, vol.Match(r"^[A-Za-z0-9]{4,10}$"))


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can manage DIGI.")
    return True


def _fail(connection: websocket_api.ActiveConnection, msg: dict[str, Any], code: str) -> None:
    connection.send_error(msg["id"], code, code)


def _casaui_entry(hass: HomeAssistant) -> ConfigEntry | None:
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


def _accounts(entry: ConfigEntry) -> list[ConfigSubentry]:
    return [subentry for subentry in entry.subentries.values() if subentry.subentry_type == SUBENTRY_DIGI]


def _account_view(hass: HomeAssistant, entry: ConfigEntry, subentry: ConfigSubentry) -> dict[str, Any]:
    coordinator = digi.coordinators(hass).get(subentry.subentry_id)
    data = coordinator.data if coordinator else None
    if coordinator is None:
        status = "loading"
    elif coordinator.signed_out:
        status = "signed_out"
    elif coordinator.last_update_success and data is not None:
        status = "ok"
    else:
        status = "error"
    latest = data.latest if data else None
    registry = er.async_get(hass)
    return {
        "subentry_id": subentry.subentry_id,
        "title": subentry.title,
        "username": digi.account_username(subentry),
        "address": subentry.data.get(CONF_DIGI_ADDRESS) or None,
        "status": status,
        "amount_due": data.amount_due if data else None,
        "next_due_date": data.next_due_date if data else None,
        "unpaid": len(data.unpaid) if data else 0,
        "latest": (
            {
                "number": latest.number or latest.invoice_id,
                "amount": latest.amount,
                "issue_date": latest.issue_date,
                "due_date": latest.due_date,
                "unpaid": latest.unpaid,
            }
            if latest
            else None
        ),
        "entity_ids": sorted(
            entity.entity_id
            for entity in registry.entities.get_entries_for_config_entry_id(entry.entry_id)
            if entity.config_subentry_id == subentry.subentry_id
        ),
    }


@websocket_api.websocket_command({vol.Required("type"): LIST_TYPE})
@callback
def _ws_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    accounts = [_account_view(hass, entry, subentry) for subentry in _accounts(entry)] if entry else []
    connection.send_result(msg["id"], {"accounts": accounts})


async def _finish(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], login_id: str, address: str | None
) -> None:
    """Checks that the session reaches the invoices, then adds the account or renews its session."""
    entry = _casaui_entry(hass)
    sign_in = digi.sign_in_of(hass, login_id)
    if entry is None or sign_in is None:
        _fail(connection, msg, "expired" if entry else "not_loaded")
        return
    try:
        await sign_in.client.account()
    except DigiError:
        await digi.async_end_sign_in(hass, login_id)
        _fail(connection, msg, "cannot_connect")
        return
    cookies = sign_in.client.export_cookies()
    await digi.async_end_sign_in(hass, login_id)

    if sign_in.subentry_id is not None:
        subentry = entry.subentries.get(sign_in.subentry_id)
        if subentry is None or subentry.subentry_type != SUBENTRY_DIGI:
            _fail(connection, msg, "not_found")
            return
        await digi.sessions(hass).put(subentry.subentry_id, cookies)
        if address and address != subentry.data.get(CONF_DIGI_ADDRESS):
            # The entry's update listener reloads it, which takes the new session up.
            hass.config_entries.async_update_subentry(entry, subentry, data={**subentry.data, CONF_DIGI_ADDRESS: address})
        elif coordinator := digi.coordinators(hass).get(subentry.subentry_id):
            await coordinator.async_resume()
            await coordinator.async_request_refresh()
        connection.send_result(msg["id"], {"step": "done", "subentry_id": subentry.subentry_id})
        return

    subentry = ConfigSubentry(
        data={CONF_USERNAME: sign_in.username, CONF_DIGI_ADDRESS: address or ""},
        subentry_type=SUBENTRY_DIGI,
        title=sign_in.username,
        unique_id=sign_in.username.lower(),
    )
    # The session first: the reload that adding the subentry starts reads it.
    await digi.sessions(hass).put(subentry.subentry_id, cookies)
    hass.config_entries.async_add_subentry(entry, subentry)
    connection.send_result(msg["id"], {"step": "done", "subentry_id": subentry.subentry_id})


async def _address_step(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], login_id: str
) -> None:
    sign_in = digi.sign_in_of(hass, login_id)
    if sign_in is None:
        _fail(connection, msg, "expired")
        return
    try:
        addresses = await sign_in.client.addresses()
    except DigiError:
        addresses = []
    if len(addresses) > 1:
        sign_in.addresses = addresses
        connection.send_result(
            msg["id"],
            {
                "login_id": login_id,
                "step": "address",
                "addresses": [{"id": str(place), "label": address.label} for place, address in enumerate(addresses)],
            },
        )
        return
    label = None
    if addresses:
        try:
            await sign_in.client.choose_address(addresses[0].address_id)
        except DigiError:
            pass
        label = addresses[0].label
    await _finish(hass, connection, msg, login_id, label)


async def _code_step(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], login_id: str, place: int
) -> None:
    sign_in = digi.sign_in_of(hass, login_id)
    if sign_in is None or place >= len(sign_in.methods):
        _fail(connection, msg, "expired")
        return
    try:
        await sign_in.client.send_code(sign_in.methods[place])
    except DigiCodeError:
        _fail(connection, msg, "code_not_sent")
        return
    except DigiError:
        _fail(connection, msg, "cannot_connect")
        return
    connection.send_result(msg["id"], {"login_id": login_id, "step": "code", "method": str(place)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): SIGN_IN_TYPE,
        vol.Required("username"): USERNAME,
        vol.Required("password"): PASSWORD,
        vol.Optional("subentry_id"): SUBENTRY_ID,
    }
)
@websocket_api.async_response
async def _ws_sign_in(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    if entry is None:
        _fail(connection, msg, "not_loaded")
        return
    username: str = msg["username"]
    renewing = msg.get("subentry_id")
    if renewing is not None:
        subentry = entry.subentries.get(renewing)
        if subentry is None or subentry.subentry_type != SUBENTRY_DIGI:
            _fail(connection, msg, "not_found")
            return
        if subentry.unique_id != username.lower():
            _fail(connection, msg, "wrong_account")
            return
    elif any(subentry.unique_id == username.lower() for subentry in _accounts(entry)):
        _fail(connection, msg, "already_configured")
        return

    client = digi.new_client(hass)
    try:
        methods = await client.sign_in(username, msg["password"])
    except DigiAuthError:
        await client.close()
        _fail(connection, msg, "invalid_auth")
        return
    except DigiError:
        await client.close()
        _fail(connection, msg, "cannot_connect")
        return
    sign_in = digi.DigiSignIn(client=client, username=username, subentry_id=renewing)
    login_id = await digi.async_begin_sign_in(hass, sign_in)
    if methods is None:
        await _address_step(hass, connection, msg, login_id)
        return
    sign_in.methods = [method.method_id for method in methods]
    if len(methods) == 1:
        # One way only (an SMS to the account's phone): the code goes out now.
        await _code_step(hass, connection, msg, login_id, 0)
        return
    connection.send_result(
        msg["id"],
        {
            "login_id": login_id,
            "step": "method",
            "methods": [
                {"id": str(place), "kind": "email" if method.method_id == "email" else "sms", "label": method.label}
                for place, method in enumerate(methods)
            ],
        },
    )


@websocket_api.websocket_command(
    {vol.Required("type"): SEND_CODE_TYPE, vol.Required("login_id"): LOGIN_ID, vol.Required("method"): CHOICE}
)
@websocket_api.async_response
async def _ws_send_code(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    await _code_step(hass, connection, msg, msg["login_id"], int(msg["method"]))


@websocket_api.websocket_command(
    {vol.Required("type"): VERIFY_TYPE, vol.Required("login_id"): LOGIN_ID, vol.Required("code"): CODE}
)
@websocket_api.async_response
async def _ws_verify(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    sign_in = digi.sign_in_of(hass, msg["login_id"])
    if sign_in is None:
        _fail(connection, msg, "expired")
        return
    try:
        await sign_in.client.verify_code(msg["code"])
    except DigiCodeError:
        _fail(connection, msg, "invalid_code")
        return
    except DigiError:
        _fail(connection, msg, "cannot_connect")
        return
    await _address_step(hass, connection, msg, msg["login_id"])


@websocket_api.websocket_command(
    {vol.Required("type"): ADDRESS_TYPE, vol.Required("login_id"): LOGIN_ID, vol.Required("address"): CHOICE}
)
@websocket_api.async_response
async def _ws_address(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    sign_in = digi.sign_in_of(hass, msg["login_id"])
    place = int(msg["address"])
    if sign_in is None or place >= len(sign_in.addresses):
        _fail(connection, msg, "expired")
        return
    address = sign_in.addresses[place]
    try:
        await sign_in.client.choose_address(address.address_id)
    except DigiError:
        _fail(connection, msg, "cannot_connect")
        return
    await _finish(hass, connection, msg, msg["login_id"], address.label)


@websocket_api.websocket_command({vol.Required("type"): REMOVE_TYPE, vol.Required("subentry_id"): SUBENTRY_ID})
@callback
def _ws_remove(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Removes the account, its device and its entities; the reload forgets its session."""
    if _refuse_unless_admin(connection, msg):
        return
    entry = _casaui_entry(hass)
    subentry = entry.subentries.get(msg["subentry_id"]) if entry else None
    if entry is None or subentry is None or subentry.subentry_type != SUBENTRY_DIGI:
        _fail(connection, msg, "not_found")
        return
    hass.config_entries.async_remove_subentry(entry, subentry.subentry_id)
    connection.send_result(msg["id"], {"removed": True})


@callback
def async_register_digi_ws(hass: HomeAssistant) -> None:
    for command in (_ws_list, _ws_sign_in, _ws_send_code, _ws_verify, _ws_address, _ws_remove):
        websocket_api.async_register_command(hass, command)
