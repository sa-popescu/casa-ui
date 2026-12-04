"""The cars' papers as sensors (vehicles.py), for sensor.py.

One sensor per paper that has a date: sensor.<plate>_<kind>, such as
sensor.b123abc_rovinieta, its state the expiry date, with days_left, the
plate and the note in its attributes. A car is a device of its own. The
sensors follow Settings as it changes: a paper given a date gets its sensor,
a paper or a car taken away loses it.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import slugify

from .const import DOMAIN
from .vehicles import DOCUMENT_KINDS, SIGNAL_CHANGED, VehiclesManager, manager_of, pretty_plate


def _unique_id(vehicle_id: str, kind: str) -> str:
    return f"casaui_vehicle_{vehicle_id}_{kind}"


class VehicleDocumentSensor(SensorEntity):
    """When one paper of one car expires."""

    _attr_has_entity_name = True
    _attr_device_class = SensorDeviceClass.DATE
    _attr_should_poll = False

    def __init__(self, manager: VehiclesManager, vehicle: dict[str, Any], kind: str) -> None:
        self._manager = manager
        self._vehicle_id = vehicle["id"]
        self._kind = kind
        self._attr_unique_id = _unique_id(vehicle["id"], kind)
        self._attr_name = DOCUMENT_KINDS[kind]["name"]
        self._attr_icon = DOCUMENT_KINDS[kind]["icon"]
        self.entity_id = f"sensor.{slugify(vehicle['plate'])}_{kind}"
        plate = pretty_plate(vehicle["plate"])
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"vehicle_{vehicle['id']}")},
            name=f"{vehicle['name']} {plate}" if vehicle["name"] else plate,
            manufacturer="Casa UI",
            model="Mașină",
            entry_type=DeviceEntryType.SERVICE,
        )

    def _item(self) -> dict[str, str] | None:
        vehicle = self._manager.get(self._vehicle_id)
        return vehicle["documents"].get(self._kind) if vehicle else None

    @property
    def native_value(self) -> date | None:
        item = self._item()
        return date.fromisoformat(item["expires"]) if item else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        vehicle = self._manager.get(self._vehicle_id)
        item = self._item()
        if not vehicle or not item:
            return {}
        expires = date.fromisoformat(item["expires"])
        attributes: dict[str, Any] = {
            "days_left": (expires - self._manager.today()).days,
            "plate": pretty_plate(vehicle["plate"]),
        }
        if item["note"]:
            attributes["note"] = item["note"]
        return attributes

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_CHANGED, self._changed))

    @callback
    def _changed(self) -> None:
        if self._item() is not None:
            self.async_write_ha_state()


def async_add_vehicle_sensors(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    manager = manager_of(hass)
    if manager is None:
        return
    added: set[str] = set()

    @callback
    def _sync() -> None:
        wanted: dict[str, tuple[dict[str, Any], str]] = {
            _unique_id(vehicle["id"], kind): (vehicle, kind)
            for vehicle in manager.vehicles
            for kind in vehicle["documents"]
        }
        new = [VehicleDocumentSensor(manager, *wanted[key]) for key in wanted if key not in added]
        if new:
            added.update(entity.unique_id for entity in new if entity.unique_id)
            async_add_entities(new)
        registry = er.async_get(hass)
        for key in list(added):
            if key in wanted:
                continue
            added.discard(key)
            if entity_id := registry.async_get_entity_id("sensor", DOMAIN, key):
                registry.async_remove(entity_id)

        # Sensors of papers taken away while Casa UI was not running.
        for registered in er.async_entries_for_config_entry(registry, entry.entry_id):
            if registered.unique_id.startswith("casaui_vehicle_") and registered.unique_id not in wanted:
                registry.async_remove(registered.entity_id)

    _sync()
    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_CHANGED, _sync))
