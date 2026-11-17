"""When each appliance's consumables were last replaced: a filter, the water, the sand.

What a consumable is (its name, how often it is replaced, which sensor it
reads) lives in the app's appliance settings, which only an administrator
writes. When one was replaced is kept here instead, so that anyone in the
house may say so:

* ``casaui/consumables/replaced`` ``{device_id, consumable_id, at?, undo?}``
  (anyone signed in who may control the house, members included; never a
  read-only user) stores when that one consumable of that one device was
  replaced, now by the server's clock or at ``at`` (not in the future, at
  most two years back), and who said so. With ``undo`` it puts back the date
  it had before the last change instead. Nothing else can be changed
  through it: the device must be in Home Assistant's device registry, the
  consumable id is a short name, and there are at most
  ``MAX_CONSUMABLES_PER_DEVICE`` per device and ``MAX_DEVICES`` devices.
* ``casaui/consumables/forget`` ``{device_id, consumable_id}`` (an
  administrator) drops what is kept for a consumable that no longer exists.

Everyone reads the dates from the attributes of one sensor (sensor.py,
``ConsumablesSensor``), so every screen sees a change as it happens, and
automations can use them. Its state is the time of the last replacement.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
import re
from typing import Any

import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_CONTROL
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN

STORAGE_KEY = "casaui_consumables"
STORAGE_VERSION = 1
DATA_CONSUMABLES = "consumables"

# \Z, not $: in Python $ also matches just before a final line break.
CONSUMABLE_ID = re.compile(r"^[a-z0-9_]{1,24}\Z")
MAX_CONSUMABLES_PER_DEVICE = 12
MAX_DEVICES = 300
# How far back a replacement may be dated ("I changed it last spring").
OLDEST = timedelta(days=2 * 366)
# A clock a little ahead of the server's is not a date in the future.
CLOCK_SKEW = timedelta(minutes=5)
MAX_NAME = 80
# Read for the permission check: whoever may control it may say a filter was replaced.
SENSOR_ENTITY_ID = "sensor.casa_ui_consumables"


class ConsumableError(Exception):
    """A request the store refuses, with the code the websocket answers."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _iso(moment: datetime) -> str:
    return dt_util.as_utc(moment).isoformat(timespec="seconds")


def _valid_entry(value: Any) -> dict[str, Any] | None:
    """One stored replacement, as written by this module; None when it is not one."""
    if not isinstance(value, dict) or not isinstance(value.get("at"), str):
        return None
    if dt_util.parse_datetime(value["at"]) is None:
        return None
    entry: dict[str, Any] = {"at": value["at"], "by": str(value.get("by") or "")[:MAX_NAME]}
    previous = _valid_entry(value.get("previous")) if value.get("previous") is not None else None
    entry["previous"] = {"at": previous["at"], "by": previous["by"]} if previous else None
    return entry


class ConsumablesStore:
    """The replacement dates by device and consumable, in .storage/casaui_consumables."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        # Written through a temporary file: a crash mid-write leaves the previous file.
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True)
        self._devices: dict[str, dict[str, dict[str, Any]]] = {}
        self._listeners: list[Callable[[], None]] = []

    async def async_load(self) -> None:
        data = await self._store.async_load()
        devices = data.get("devices") if isinstance(data, dict) else None
        if not isinstance(devices, dict):
            return
        for device_id, consumables in list(devices.items())[:MAX_DEVICES]:
            if not isinstance(device_id, str) or not isinstance(consumables, dict):
                continue
            kept = {
                consumable_id: entry
                for consumable_id, value in list(consumables.items())[:MAX_CONSUMABLES_PER_DEVICE]
                if isinstance(consumable_id, str) and CONSUMABLE_ID.match(consumable_id) and (entry := _valid_entry(value))
            }
            if kept:
                self._devices[device_id] = kept

    def replaced(self) -> dict[str, dict[str, dict[str, str]]]:
        """What everyone reads: when and by whom, without the date kept for undo."""
        return {
            device_id: {consumable_id: {"at": entry["at"], "by": entry["by"]} for consumable_id, entry in consumables.items()}
            for device_id, consumables in self._devices.items()
        }

    def last_replaced(self) -> datetime | None:
        moments = [dt_util.parse_datetime(entry["at"]) for consumables in self._devices.values() for entry in consumables.values()]
        known = [moment for moment in moments if moment is not None]
        return max(known) if known else None

    @callback
    def add_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    async def _async_save(self) -> None:
        await self._store.async_save({"devices": self._devices})
        for listener in list(self._listeners):
            listener()

    async def async_mark(self, device_id: str, consumable_id: str, at: datetime | None, by: str) -> dict[str, str]:
        """Stores a replacement; at is None for now."""
        now = dt_util.utcnow()
        moment = now if at is None else at
        if moment.tzinfo is None:
            raise ConsumableError(websocket_api.ERR_INVALID_FORMAT, "The date needs a time zone.")
        if moment > now + CLOCK_SKEW:
            raise ConsumableError(websocket_api.ERR_INVALID_FORMAT, "A replacement cannot be dated in the future.")
        if moment < now - OLDEST:
            raise ConsumableError(websocket_api.ERR_INVALID_FORMAT, "A replacement can be dated at most two years back.")
        consumables = self._devices.get(device_id, {})
        if device_id not in self._devices and len(self._devices) >= MAX_DEVICES:
            raise ConsumableError(websocket_api.ERR_INVALID_FORMAT, "Too many devices have consumables.")
        if consumable_id not in consumables and len(consumables) >= MAX_CONSUMABLES_PER_DEVICE:
            raise ConsumableError(websocket_api.ERR_INVALID_FORMAT, "This device has too many consumables.")
        before = consumables.get(consumable_id)
        entry = {
            "at": _iso(moment),
            "by": by[:MAX_NAME],
            "previous": {"at": before["at"], "by": before["by"]} if before else None,
        }
        self._devices[device_id] = {**consumables, consumable_id: entry}
        await self._async_save()
        return {"at": entry["at"], "by": entry["by"]}

    async def async_undo(self, device_id: str, consumable_id: str) -> dict[str, str] | None:
        """Puts back the date before the last change; None when there was none before it."""
        consumables = self._devices.get(device_id, {})
        entry = consumables.get(consumable_id)
        if entry is None:
            raise ConsumableError(websocket_api.ERR_NOT_FOUND, "Nothing is stored for this consumable.")
        previous = entry["previous"]
        rest = {key: value for key, value in consumables.items() if key != consumable_id}
        if previous is not None:
            rest[consumable_id] = {**previous, "previous": None}
        if rest:
            self._devices[device_id] = rest
        else:
            self._devices.pop(device_id, None)
        await self._async_save()
        return None if previous is None else {"at": previous["at"], "by": previous["by"]}

    async def async_forget(self, device_id: str, consumable_id: str) -> bool:
        consumables = self._devices.get(device_id, {})
        if consumable_id not in consumables:
            return False
        rest = {key: value for key, value in consumables.items() if key != consumable_id}
        if rest:
            self._devices[device_id] = rest
        else:
            self._devices.pop(device_id, None)
        await self._async_save()
        return True


def store_of(hass: HomeAssistant) -> ConsumablesStore:
    return hass.data[DOMAIN][DATA_CONSUMABLES]


def _consumable_id(value: Any) -> str:
    if not isinstance(value, str) or not CONSUMABLE_ID.match(value):
        raise vol.Invalid("a consumable id is 1 to 24 lowercase letters, digits or underscores")
    return value


def _moment(value: Any) -> datetime:
    moment = dt_util.parse_datetime(value) if isinstance(value, str) else None
    if moment is None:
        raise vol.Invalid("not a date and time")
    return moment


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/consumables/replaced",
        vol.Required("device_id"): vol.All(str, vol.Length(min=1, max=64)),
        vol.Required("consumable_id"): _consumable_id,
        vol.Optional("at"): _moment,
        vol.Optional("undo", default=False): bool,
    }
)
@websocket_api.async_response
async def _ws_replaced(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    user = connection.user
    # Whoever may control the house may say a filter was replaced; a read-only user may not.
    if not user.is_admin and not user.permissions.check_entity(SENSOR_ENTITY_ID, POLICY_CONTROL):
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Unauthorized: this user may only look.")
        return
    device_id = msg["device_id"]
    if dr.async_get(hass).async_get(device_id) is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Home Assistant has no such device.")
        return
    store = store_of(hass)
    try:
        if msg["undo"]:
            result = await store.async_undo(device_id, msg["consumable_id"])
        else:
            result = await store.async_mark(device_id, msg["consumable_id"], msg.get("at"), user.name or "")
    except ConsumableError as error:
        connection.send_error(msg["id"], error.code, str(error))
        return
    connection.send_result(msg["id"], {"device_id": device_id, "consumable_id": msg["consumable_id"], "replaced": result})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/consumables/forget",
        vol.Required("device_id"): vol.All(str, vol.Length(min=1, max=64)),
        vol.Required("consumable_id"): _consumable_id,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_forget(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    forgotten = await store_of(hass).async_forget(msg["device_id"], msg["consumable_id"])
    connection.send_result(msg["id"], {"forgotten": forgotten})


async def async_register_consumables(hass: HomeAssistant) -> None:
    """The store and its commands, once per start."""
    store = ConsumablesStore(hass)
    await store.async_load()
    hass.data.setdefault(DOMAIN, {})[DATA_CONSUMABLES] = store
    websocket_api.async_register_command(hass, _ws_replaced)
    websocket_api.async_register_command(hass, _ws_forget)
