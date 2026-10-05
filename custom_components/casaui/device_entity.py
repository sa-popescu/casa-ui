"""What every entity of a Casa UI device (a browser that opted in, devices.py)
shares: the device it belongs to, and being told when that device reports."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity import Entity
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .devices import DATA_DEVICES, DevicesController, device_name, registry_identifier, unique_id


class CasaUiDeviceEntity(Entity):
    """One thing a device says about itself (its battery, its screen)."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, controller: DevicesController, device_id: str, key: str) -> None:
        self._controller = controller
        self._device_id = device_id
        self._attr_translation_key = key
        self._attr_unique_id = f"{unique_id(device_id)}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, registry_identifier(device_id))},
            name=device_name(controller.devices[device_id]["name"]),
            manufacturer="Casa UI",
            model="Browser",
        )

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._controller.add_listener(self._device_id, self._handle_update))

    @callback
    def _handle_update(self) -> None:
        if self._device_id in self._controller.devices:
            self.async_write_ha_state()

    @property
    def _online(self) -> bool:
        return self._device_id in self._controller.devices and self._controller.is_online(self._device_id)

    def _reported(self, key: str) -> Any:
        """What the device last said for one key; None once it went quiet."""
        return self._controller.runtime(self._device_id).state.get(key) if self._online else None


def async_setup_device_entities(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
    build: Callable[[DevicesController, str], list[Entity]],
) -> None:
    """Adds a platform's entities for every device, now and as devices register."""
    controller: DevicesController = hass.data[DOMAIN][DATA_DEVICES]
    async_add_entities([entity for device_id in controller.devices for entity in build(controller, device_id)])

    @callback
    def add(device_id: str) -> None:
        async_add_entities(build(controller, device_id))

    entry.async_on_unload(controller.add_added_callback(add))
