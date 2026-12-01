"""The accounts that sign in to Home Assistant, from Casa UI's Settings.

What Home Assistant's Users page does, under the same rules: an administrator
lists, adds, renames, makes administrator or not, switches off and deletes
accounts; only the owner sets another account's password. No one deletes
their own account, nor switches off or deletes the owner, and the accounts
Home Assistant makes for itself are left alone.

* ``casaui/ha/users`` every account a person signs in with.
* ``casaui/ha/user_create`` ``{name, username, password, admin?, local_only?}``.
* ``casaui/ha/user_update`` ``{user_id, name?, admin?, active?, local_only?}``.
* ``casaui/ha/user_password`` ``{user_id, password}``.
* ``casaui/ha/user_delete`` ``{user_id}``.

A refusal the page words itself carries its code as its message too
(``username_exists``, ``cannot_change_owner``, ``cannot_change_self``): the
panel bridge keeps only the message.
"""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.auth.providers import homeassistant as auth_ha
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

USERS_TYPE = "casaui/ha/users"
USER_CREATE_TYPE = "casaui/ha/user_create"
USER_UPDATE_TYPE = "casaui/ha/user_update"
USER_PASSWORD_TYPE = "casaui/ha/user_password"
USER_DELETE_TYPE = "casaui/ha/user_delete"

# What the app sends, checked again here (src/services/haUsersProtocol.ts).
USER_ID = re.compile(r"^[A-Za-z0-9]{1,64}$")
USERNAME = re.compile(r"^[A-Za-z0-9._@-]{1,64}$")
NAME_MAX = 100
PASSWORD_MAX = 256


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can manage the accounts.")
    return True


def _username(user: Any) -> str | None:
    return next(
        (cred.data.get("username") for cred in user.credentials if cred.auth_provider_type == "homeassistant"),
        None,
    )


def _row(user: Any, me: str) -> dict[str, Any]:
    return {
        "id": user.id,
        "name": user.name or "",
        "username": _username(user),
        # By group, not is_admin: a switched-off administrator is still one.
        "admin": user.is_owner or any(group.id == GROUP_ID_ADMIN for group in user.groups),
        "owner": user.is_owner,
        "active": user.is_active,
        "local_only": user.local_only,
        "me": user.id == me,
    }


def _text_ok(value: str, maximum: int) -> bool:
    return bool(value.strip()) and len(value) <= maximum and not any(ord(char) < 32 for char in value)


async def _user_or_answer(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any | None:
    if _refuse_unless_admin(connection, msg):
        return None
    if not USER_ID.match(msg["user_id"]):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown account.")
        return None
    user = await hass.auth.async_get_user(msg["user_id"])
    if user is None or user.system_generated:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown account.")
        return None
    return user


@websocket_api.websocket_command({vol.Required("type"): USERS_TYPE})
@websocket_api.async_response
async def _ws_users(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    users = [user for user in await hass.auth.async_get_users() if not user.system_generated]
    rows = sorted((_row(user, connection.user.id) for user in users), key=lambda row: (not row["owner"], row["name"].lower()))
    connection.send_result(msg["id"], {"users": rows, "i_am_owner": connection.user.is_owner})


@websocket_api.websocket_command(
    {
        vol.Required("type"): USER_CREATE_TYPE,
        vol.Required("name"): str,
        vol.Required("username"): str,
        vol.Required("password"): str,
        vol.Optional("admin", default=False): bool,
        vol.Optional("local_only", default=False): bool,
    }
)
@websocket_api.async_response
async def _ws_user_create(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    username = msg["username"].strip()
    if not _text_ok(msg["name"], NAME_MAX) or not USERNAME.match(username) or not _text_ok(msg["password"], PASSWORD_MAX):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Name, username or password is not valid.")
        return
    provider = auth_ha.async_get_provider(hass)
    try:
        await provider.async_add_auth(username, msg["password"])
    except auth_ha.InvalidUser:
        connection.send_error(msg["id"], "username_exists", "username_exists")
        return
    user = await hass.auth.async_create_user(
        msg["name"].strip(), group_ids=[GROUP_ID_ADMIN if msg["admin"] else GROUP_ID_USER], local_only=msg["local_only"]
    )
    try:
        credentials = await provider.async_get_or_create_credentials({"username": username})
        await hass.auth.async_link_user(user, credentials)
    except Exception as err:  # noqa: BLE001 - undo both halves, then say why
        await hass.auth.async_remove_user(user)
        await provider.async_remove_auth(username)
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The account was not created.")
        return
    connection.send_result(msg["id"], {"user": _row(user, connection.user.id)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): USER_UPDATE_TYPE,
        vol.Required("user_id"): str,
        vol.Optional("name"): str,
        vol.Optional("admin"): bool,
        vol.Optional("active"): bool,
        vol.Optional("local_only"): bool,
    }
)
@websocket_api.async_response
async def _ws_user_update(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    user = await _user_or_answer(hass, connection, msg)
    if user is None:
        return
    changes: dict[str, Any] = {}
    if "name" in msg:
        if not _text_ok(msg["name"], NAME_MAX):
            connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "The name is not valid.")
            return
        changes["name"] = msg["name"].strip()
    if user.is_owner and (msg.get("active") is False or msg.get("admin") is False):
        connection.send_error(msg["id"], "cannot_change_owner", "cannot_change_owner")
        return
    if user.id == connection.user.id and (msg.get("active") is False or msg.get("admin") is False):
        connection.send_error(msg["id"], "cannot_change_self", "cannot_change_self")
        return
    if "admin" in msg:
        changes["group_ids"] = [GROUP_ID_ADMIN if msg["admin"] else GROUP_ID_USER]
    if "active" in msg:
        changes["is_active"] = msg["active"]
    if "local_only" in msg:
        changes["local_only"] = msg["local_only"]
    if changes:
        await hass.auth.async_update_user(user, **changes)
    connection.send_result(msg["id"], {"user": _row(user, connection.user.id)})


@websocket_api.websocket_command(
    {vol.Required("type"): USER_PASSWORD_TYPE, vol.Required("user_id"): str, vol.Required("password"): str}
)
@websocket_api.async_response
async def _ws_user_password(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    user = await _user_or_answer(hass, connection, msg)
    if user is None:
        return
    if not connection.user.is_owner:
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only the owner sets another account's password.")
        return
    if not _text_ok(msg["password"], PASSWORD_MAX):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "The password is not valid.")
        return
    username = _username(user)
    if username is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "This account has no password here.")
        return
    await auth_ha.async_get_provider(hass).async_change_password(username, msg["password"])
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command({vol.Required("type"): USER_DELETE_TYPE, vol.Required("user_id"): str})
@websocket_api.async_response
async def _ws_user_delete(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    user = await _user_or_answer(hass, connection, msg)
    if user is None:
        return
    if user.id == connection.user.id:
        connection.send_error(msg["id"], "cannot_change_self", "cannot_change_self")
        return
    if user.is_owner:
        connection.send_error(msg["id"], "cannot_change_owner", "cannot_change_owner")
        return
    username = _username(user)
    await hass.auth.async_remove_user(user)
    if username is not None:
        try:
            await auth_ha.async_get_provider(hass).async_remove_auth(username)
        except auth_ha.InvalidUser:
            pass  # Home Assistant removed it with the account.
    connection.send_result(msg["id"], {"ok": True})


def async_register_ha_users(hass: HomeAssistant) -> None:
    """Register the commands, once per start."""
    for command in (_ws_users, _ws_user_create, _ws_user_update, _ws_user_password, _ws_user_delete):
        websocket_api.async_register_command(hass, command)
