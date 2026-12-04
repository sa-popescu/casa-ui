"""The house's cars and when their papers expire: rovinietă, RCA, ITP and the rest.

Settings > Accounts and services > Car. None of the official checks can be
read in the background: the vignette (portal.etoll.ro, which replaced
erovinieta.ro in October 2026), the RCA policy (AIDA) and the ITP (itp.ro)
all ask for a captcha. So the dates are written in Casa UI, the page opens
each official check, and Casa UI reminds the house before a date comes.

Everything is one document under .storage/casaui_vehicles (not subentries:
a date changed must not reload Casa UI's entry):

    {"vehicles": [{id, name, plate, vin, reminders, documents: {kind: {expires, note}}}],
     "reminded": {"<id>:<kind>": {"expires", "bucket"}}}

Each document with a date is a sensor (vehicles_entities.py), its state the
date, with days_left in its attributes. Every morning at REMINDER_TIME the
documents 30, 7, 1 and 0 days from their date, or past it, send one
casaui.notify each (page "masina") and fire casaui_vehicle_reminder
{vehicle, plate, document, expires, days_left}. Each threshold is sent once
per date: a missed morning sends the nearest one, never all of them.

Websocket commands, administrators only (a refusal's message is one of
ERROR_CODES):

* ``casaui/vehicles/list`` answers ``{vehicles}``.
* ``casaui/vehicles/save`` ``{vehicle_id?, name, plate, vin, reminders,
  documents}`` adds a car (without vehicle_id) or replaces one, and answers
  ``{vehicle_id}``. ``documents`` is ``{kind: {expires, note?}}``, expires
  YYYY-MM-DD or null for a paper not kept.
* ``casaui/vehicles/remove`` ``{vehicle_id}`` removes a car with its sensors.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime, time
import logging
import re
import secrets
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = "casaui_vehicles"
STORAGE_VERSION = 1
DATA_VEHICLES = "vehicles"
SIGNAL_CHANGED = "casaui_vehicles_changed"
EVENT_REMINDER = "casaui_vehicle_reminder"
NOTIFY_PAGE = "masina"

LIST_TYPE = "casaui/vehicles/list"
SAVE_TYPE = "casaui/vehicles/save"
REMOVE_TYPE = "casaui/vehicles/remove"
ERROR_CODES = ("invalid", "already_configured", "not_found", "too_many")

# The papers a car has, in the order the page shows them. The label is the
# subject of the notification's title ("Rovinieta expiră în 7 zile").
DOCUMENT_KINDS: dict[str, dict[str, str]] = {
    "rovinieta": {"name": "Rovinietă", "subject": "Rovinieta", "icon": "mdi:highway"},
    "rca": {"name": "RCA", "subject": "Polița RCA", "icon": "mdi:shield-car"},
    "itp": {"name": "ITP", "subject": "ITP-ul", "icon": "mdi:car-wrench"},
    "casco": {"name": "CASCO", "subject": "Polița CASCO", "icon": "mdi:shield-check"},
    "trusa": {"name": "Trusă medicală", "subject": "Trusa medicală", "icon": "mdi:medical-bag"},
    "extinctor": {"name": "Extinctor", "subject": "Extinctorul", "icon": "mdi:fire-extinguisher"},
}

MAX_VEHICLES = 10
MAX_NAME = 40
MAX_NOTE = 120
# Days before the date at which a reminder goes out; 0 is the day itself and
# -1 any day after it.
BUCKETS = (30, 7, 1, 0)
REMINDER_TIME = time(9, 0, 0)
# The oldest and furthest dates accepted: a paper may have expired years ago,
# and an RCA or a vignette lasts at most a year or two ahead.
OLDEST = date(2000, 1, 1)
FURTHEST_YEARS = 10

# \Z, not $: in Python $ also matches just before a final line break.
VEHICLE_ID = re.compile(r"^[a-f0-9]{8}\Z")
PLATE = re.compile(r"^[A-Z0-9]{2,10}\Z")
VIN = re.compile(r"^[A-HJ-NPR-Z0-9]{11,17}\Z")
DATE_TEXT = re.compile(r"^\d{4}-\d{2}-\d{2}\Z")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
# A Romanian plate, B 123 ABC or SJ 12 ABC, written with its spaces.
RO_PLATE = re.compile(r"^([A-Z]{1,2})(\d{2,3})([A-Z]{3})\Z")

MONTHS = (
    "ianuarie", "februarie", "martie", "aprilie", "mai", "iunie",
    "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie",
)  # fmt: skip


class VehicleError(Exception):
    """A request refused, with the code the websocket answers."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def normalize_plate(text: str) -> str:
    return re.sub(r"[\s\-.]", "", text).upper()


def pretty_plate(plate: str) -> str:
    match = RO_PLATE.match(plate)
    return " ".join(match.groups()) if match else plate


def vehicle_label(vehicle: dict[str, Any]) -> str:
    """The car as people name it: "Dacia (B 123 ABC)", or the plate alone."""
    plate = pretty_plate(vehicle["plate"])
    return f"{vehicle['name']} ({plate})" if vehicle.get("name") else plate


def romanian_date(day: date) -> str:
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def _days_word(days: int) -> str:
    # 1 zi, 2 zile, 20 de zile (from 20 on, and 0, Romanian puts "de" before the noun).
    if days == 1:
        return "o zi"
    return f"{days} de zile" if days == 0 or days % 100 >= 20 else f"{days} zile"


def reminder_bucket(days_left: int) -> int | None:
    """The threshold a document is at: 30, 7, 1, 0, -1 once past, None while far off."""
    if days_left < 0:
        return -1
    for bucket in reversed(BUCKETS):
        if days_left <= bucket:
            return bucket
    return None


def reminder_text(kind: str, vehicle: dict[str, Any], expires: date, days_left: int) -> tuple[str, str]:
    subject = DOCUMENT_KINDS[kind]["subject"]
    if days_left < 0:
        title = f"{subject} a expirat"
    elif days_left == 0:
        title = f"{subject} expiră azi"
    elif days_left == 1:
        title = f"{subject} expiră mâine"
    else:
        title = f"{subject} expiră în {_days_word(days_left)}"
    return title, f"{vehicle_label(vehicle)} · data de expirare: {romanian_date(expires)}."


def _parse_day(text: Any) -> date | None:
    if not isinstance(text, str) or not DATE_TEXT.match(text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def _clean_text(value: Any, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    return CONTROL.sub(" ", value).strip()[:limit]


def _valid_vehicle(value: Any) -> dict[str, Any] | None:
    """A stored car as this module writes it; None when it is not one."""
    if not isinstance(value, dict):
        return None
    vehicle_id, plate = value.get("id"), value.get("plate")
    if not isinstance(vehicle_id, str) or not VEHICLE_ID.match(vehicle_id):
        return None
    if not isinstance(plate, str) or not PLATE.match(plate):
        return None
    vin = value.get("vin")
    documents: dict[str, dict[str, str]] = {}
    raw = value.get("documents")
    for kind in DOCUMENT_KINDS:
        item = raw.get(kind) if isinstance(raw, dict) else None
        if isinstance(item, dict) and _parse_day(item.get("expires")):
            documents[kind] = {"expires": item["expires"], "note": _clean_text(item.get("note"), MAX_NOTE)}
    return {
        "id": vehicle_id,
        "name": _clean_text(value.get("name"), MAX_NAME),
        "plate": plate,
        "vin": vin if isinstance(vin, str) and VIN.match(vin) else "",
        "reminders": value.get("reminders") is not False,
        "documents": documents,
    }


class VehiclesManager:
    """The store, the reminders and the entities' news."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, private=True)
        self.vehicles: list[dict[str, Any]] = []
        self._reminded: dict[str, dict[str, Any]] = {}
        self._unsubscribers: list[Callable[[], None]] = []

    async def async_load(self) -> None:
        stored = await self._store.async_load() or {}
        raw = stored.get("vehicles") if isinstance(stored, dict) else None
        vehicles = [_valid_vehicle(item) for item in raw] if isinstance(raw, list) else []
        self.vehicles = [item for item in vehicles if item is not None][:MAX_VEHICLES]
        reminded = stored.get("reminded") if isinstance(stored, dict) else None
        self._reminded = {
            key: {"expires": item["expires"], "bucket": item["bucket"]}
            for key, item in (reminded.items() if isinstance(reminded, dict) else [])
            if isinstance(item, dict) and isinstance(item.get("expires"), str) and isinstance(item.get("bucket"), int)
        }

    async def _async_save(self) -> None:
        await self._store.async_save({"vehicles": self.vehicles, "reminded": self._reminded})

    def get(self, vehicle_id: str) -> dict[str, Any] | None:
        return next((item for item in self.vehicles if item["id"] == vehicle_id), None)

    def today(self) -> date:
        return dt_util.now().date()

    # ── Changes from Settings ────────────────────────────────────────────────

    async def async_save_vehicle(self, data: dict[str, Any]) -> str:
        plate = normalize_plate(data["plate"])
        if not PLATE.match(plate):
            raise VehicleError("invalid")
        vin = data.get("vin", "").strip().upper()
        if vin and not VIN.match(vin):
            raise VehicleError("invalid")
        documents: dict[str, dict[str, str]] = {}
        furthest = date(self.today().year + FURTHEST_YEARS, 12, 31)
        for kind, item in data.get("documents", {}).items():
            expires = item.get("expires")
            if expires is None:
                continue
            day = _parse_day(expires)
            if day is None or not OLDEST <= day <= furthest:
                raise VehicleError("invalid")
            documents[kind] = {"expires": expires, "note": _clean_text(item.get("note"), MAX_NOTE)}

        vehicle_id = data.get("vehicle_id")
        if vehicle_id is not None and self.get(vehicle_id) is None:
            raise VehicleError("not_found")
        if any(item["plate"] == plate and item["id"] != vehicle_id for item in self.vehicles):
            raise VehicleError("already_configured")
        if vehicle_id is None:
            if len(self.vehicles) >= MAX_VEHICLES:
                raise VehicleError("too_many")
            vehicle_id = secrets.token_hex(4)
            while self.get(vehicle_id) is not None:
                vehicle_id = secrets.token_hex(4)

        vehicle = {
            "id": vehicle_id,
            "name": _clean_text(data.get("name"), MAX_NAME),
            "plate": plate,
            "vin": vin,
            "reminders": bool(data.get("reminders", True)),
            "documents": documents,
        }
        index = next((i for i, item in enumerate(self.vehicles) if item["id"] == vehicle_id), None)
        if index is None:
            self.vehicles.append(vehicle)
        else:
            self.vehicles[index] = vehicle
        # A date changed starts its reminders over; a document taken away forgets them.
        for kind in DOCUMENT_KINDS:
            key = f"{vehicle_id}:{kind}"
            kept = self._reminded.get(key)
            if kept and (kind not in documents or kept["expires"] != documents[kind]["expires"]):
                self._reminded.pop(key, None)
        await self._async_save()
        async_dispatcher_send(self.hass, SIGNAL_CHANGED)
        # The device keeps the car's name as it is now.
        devices = dr.async_get(self.hass)
        if (device := self._device(vehicle_id)) is not None:
            plate = pretty_plate(plate)
            devices.async_update_device(device.id, name=f"{vehicle['name']} {plate}" if vehicle["name"] else plate)
        return vehicle_id

    async def async_remove_vehicle(self, vehicle_id: str) -> None:
        vehicle = self.get(vehicle_id)
        if vehicle is None:
            raise VehicleError("not_found")
        self.vehicles.remove(vehicle)
        for kind in DOCUMENT_KINDS:
            self._reminded.pop(f"{vehicle_id}:{kind}", None)
        await self._async_save()
        async_dispatcher_send(self.hass, SIGNAL_CHANGED)
        # The car's device goes too, with what is left on it.
        if (device := self._device(vehicle_id)) is not None:
            dr.async_get(self.hass).async_remove_device(device.id)

    def _device(self, vehicle_id: str) -> dr.DeviceEntry | None:
        identifier = (DOMAIN, f"vehicle_{vehicle_id}")
        registry = dr.async_get(self.hass)
        for entry in self.hass.config_entries.async_entries(DOMAIN):
            for device in dr.async_entries_for_config_entry(registry, entry.entry_id):
                if identifier in device.identifiers:
                    return device
        return None

    # ── Reminders ────────────────────────────────────────────────────────────

    def start(self) -> None:
        """Every morning the reminders; every midnight the days left move on."""
        self.stop()

        async def _morning(_now: datetime) -> None:
            await self.async_send_reminders()

        @callback
        def _midnight(_now: datetime) -> None:
            async_dispatcher_send(self.hass, SIGNAL_CHANGED)

        async def _started(_hass: HomeAssistant) -> None:
            # Home Assistant started after this morning's time (an update, a
            # restart): today's reminders go now rather than tomorrow.
            if dt_util.now().time() >= REMINDER_TIME:
                await self.async_send_reminders()

        self._unsubscribers = [
            async_track_time_change(
                self.hass, _morning, hour=REMINDER_TIME.hour, minute=REMINDER_TIME.minute, second=REMINDER_TIME.second
            ),
            async_track_time_change(self.hass, _midnight, hour=0, minute=0, second=5),
            async_at_started(self.hass, _started),
        ]

    def stop(self) -> None:
        for unsubscribe in self._unsubscribers:
            unsubscribe()
        self._unsubscribers = []

    async def async_send_reminders(self) -> int:
        """Sends what is due this morning; answers how many went out."""
        today = self.today()
        sent = 0
        changed = False
        for vehicle in list(self.vehicles):
            for kind, item in vehicle["documents"].items():
                expires = _parse_day(item["expires"])
                if expires is None:
                    continue
                days_left = (expires - today).days
                bucket = reminder_bucket(days_left)
                if bucket is None:
                    continue
                key = f"{vehicle['id']}:{kind}"
                kept = self._reminded.get(key)
                if kept and kept["expires"] == item["expires"] and kept["bucket"] <= bucket:
                    continue
                self._reminded[key] = {"expires": item["expires"], "bucket": bucket}
                changed = True
                if not vehicle["reminders"]:
                    continue
                await self._async_remind(vehicle, kind, expires, days_left)
                sent += 1
        if changed:
            await self._async_save()
        return sent

    async def _async_remind(self, vehicle: dict[str, Any], kind: str, expires: date, days_left: int) -> None:
        self.hass.bus.async_fire(
            EVENT_REMINDER,
            {
                "vehicle": vehicle_label(vehicle),
                "plate": vehicle["plate"],
                "document": kind,
                "expires": expires.isoformat(),
                "days_left": days_left,
            },
        )
        title, message = reminder_text(kind, vehicle, expires, days_left)
        if not self.hass.services.has_service(DOMAIN, "notify"):
            return
        payload: dict[str, Any] = {
            "title": title,
            "message": message,
            "page": NOTIFY_PAGE,
            # The next reminder for the same paper replaces this one on the phone.
            "tag": f"masina_{vehicle['id']}_{kind}",
            "level": "normal",
        }
        entity_id = er.async_get(self.hass).async_get_entity_id(
            "sensor", DOMAIN, f"casaui_vehicle_{vehicle['id']}_{kind}"
        )
        if entity_id:
            payload["entity_id"] = entity_id
        try:
            await self.hass.services.async_call(DOMAIN, "notify", payload, blocking=True)
        except Exception:  # noqa: BLE001 - one reminder refused must not stop the others
            _LOGGER.warning("Casa UI could not send the reminder for %s", key_text(vehicle, kind), exc_info=True)

    # ── What Settings reads ──────────────────────────────────────────────────

    def view(self) -> list[dict[str, Any]]:
        today = self.today()
        registry = er.async_get(self.hass)
        result = []
        for vehicle in self.vehicles:
            documents = {}
            for kind, item in vehicle["documents"].items():
                expires = _parse_day(item["expires"])
                documents[kind] = {
                    "expires": item["expires"],
                    "note": item["note"],
                    "days_left": (expires - today).days if expires else None,
                    "entity_id": registry.async_get_entity_id("sensor", DOMAIN, f"casaui_vehicle_{vehicle['id']}_{kind}"),
                }
            result.append(
                {
                    "vehicle_id": vehicle["id"],
                    "name": vehicle["name"],
                    "plate": vehicle["plate"],
                    "vin": vehicle["vin"],
                    "reminders": vehicle["reminders"],
                    "documents": documents,
                }
            )
        return result


def key_text(vehicle: dict[str, Any], kind: str) -> str:
    return f"{DOCUMENT_KINDS[kind]['name']} {pretty_plate(vehicle['plate'])}"


def manager_of(hass: HomeAssistant) -> VehiclesManager | None:
    return hass.data.get(DOMAIN, {}).get(DATA_VEHICLES)


# ── Websocket ────────────────────────────────────────────────────────────────


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can manage the cars.")
    return True


def _date_or_none(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str) and _parse_day(value):
        return value
    raise vol.Invalid("a date is YYYY-MM-DD")


ID_SCHEMA = vol.All(str, vol.Match(VEHICLE_ID.pattern))
DOCUMENT_SCHEMA = vol.Schema(
    {
        vol.Required("expires"): _date_or_none,
        vol.Optional("note", default=""): vol.All(str, vol.Length(max=MAX_NOTE)),
    }
)


@websocket_api.websocket_command({vol.Required("type"): LIST_TYPE})
@callback
def _ws_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    manager = manager_of(hass)
    connection.send_result(msg["id"], {"vehicles": manager.view() if manager else []})


@websocket_api.websocket_command(
    {
        vol.Required("type"): SAVE_TYPE,
        vol.Optional("vehicle_id"): ID_SCHEMA,
        vol.Required("name"): vol.All(str, vol.Length(max=MAX_NAME)),
        vol.Required("plate"): vol.All(str, vol.Length(min=2, max=16)),
        vol.Required("vin"): vol.All(str, vol.Length(max=17)),
        vol.Required("reminders"): bool,
        vol.Required("documents"): vol.Schema({vol.In(list(DOCUMENT_KINDS)): DOCUMENT_SCHEMA}),
    }
)
@websocket_api.async_response
async def _ws_save(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    manager = manager_of(hass)
    if manager is None:
        connection.send_error(msg["id"], "not_found", "not_found")
        return
    try:
        vehicle_id = await manager.async_save_vehicle(msg)
    except VehicleError as error:
        connection.send_error(msg["id"], error.code, error.code)
        return
    connection.send_result(msg["id"], {"vehicle_id": vehicle_id})


@websocket_api.websocket_command({vol.Required("type"): REMOVE_TYPE, vol.Required("vehicle_id"): ID_SCHEMA})
@websocket_api.async_response
async def _ws_remove(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    manager = manager_of(hass)
    try:
        if manager is None:
            raise VehicleError("not_found")
        await manager.async_remove_vehicle(msg["vehicle_id"])
    except VehicleError as error:
        connection.send_error(msg["id"], error.code, error.code)
        return
    connection.send_result(msg["id"], {"removed": True})


async def async_register_vehicles(hass: HomeAssistant) -> None:
    """The store and the commands, once per start."""
    manager = VehiclesManager(hass)
    await manager.async_load()
    hass.data.setdefault(DOMAIN, {})[DATA_VEHICLES] = manager
    for handler in (_ws_list, _ws_save, _ws_remove):
        websocket_api.async_register_command(hass, handler)


def async_start_vehicles(hass: HomeAssistant) -> None:
    if (manager := manager_of(hass)) is not None:
        manager.start()


def async_stop_vehicles(hass: HomeAssistant) -> None:
    if (manager := manager_of(hass)) is not None:
        manager.stop()
