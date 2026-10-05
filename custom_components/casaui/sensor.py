"""A Casa UI device's battery and screen, as the browser reports them.

Known while the page is open and asking for commands; a browser that cannot
read its battery (Safari, Firefox) leaves that sensor unavailable.
"""

from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .device_entity import CasaUiDeviceEntity, async_setup_device_entities
from .devices import SCREEN_STATES, DevicesController


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    async_setup_device_entities(
        hass,
        entry,
        async_add_entities,
        lambda controller, device_id: [DeviceBattery(controller, device_id), DeviceScreen(controller, device_id)],
    )


class DeviceBattery(CasaUiDeviceEntity, SensorEntity):
    """How full the device's battery is."""

    _attr_device_class = SensorDeviceClass.BATTERY
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, controller: DevicesController, device_id: str) -> None:
        super().__init__(controller, device_id, "device_battery")

    @property
    def available(self) -> bool:
        return self._reported("battery") is not None

    @property
    def native_value(self) -> int | None:
        level = self._reported("battery")
        return None if level is None else round(level)


class DeviceScreen(CasaUiDeviceEntity, SensorEntity):
    """What the device shows: the app, its screensaver, or something else."""

    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = list(SCREEN_STATES)
    _attr_icon = "mdi:tablet"

    def __init__(self, controller: DevicesController, device_id: str) -> None:
        super().__init__(controller, device_id, "device_screen")

    @property
    def available(self) -> bool:
        return self._online

    @property
    def native_value(self) -> str | None:
        return self._reported("screen")
