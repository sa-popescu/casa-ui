"""A Casa UI device's battery and screen, as the browser reports them, and
when the appliances' consumables were last replaced.

The battery and the screen are known while the page is open and asking for
commands; a browser that cannot read its battery (Safari, Firefox) leaves
that sensor unavailable. The consumables' sensor is the house's, one for
all the appliances (consumables.py).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .consumables import ConsumablesStore, store_of
from .device_entity import CasaUiDeviceEntity, async_setup_device_entities
from .devices import SCREEN_STATES, DevicesController
from .digi_entities import async_add_digi_sensors
from .ebloc_entities import async_add_ebloc_sensors
from .vehicles_entities import async_add_vehicle_sensors


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    async_setup_device_entities(
        hass,
        entry,
        async_add_entities,
        lambda controller, device_id: [DeviceBattery(controller, device_id), DeviceScreen(controller, device_id)],
    )
    async_add_entities([ConsumablesSensor(store_of(hass))])
    # The e-bloc.ro apartments' sensors, each under its subentry.
    async_add_ebloc_sensors(hass, entry, async_add_entities)
    # The DIGI accounts' sensors, each under its subentry.
    async_add_digi_sensors(hass, entry, async_add_entities)
    # The cars' papers, each with its expiry date (vehicles.py).
    async_add_vehicle_sensors(hass, entry, async_add_entities)


class ConsumablesSensor(SensorEntity):
    """When the appliances' consumables were last replaced, read by every screen.

    The state is the last replacement; the `replaced` attribute holds them
    all, by device id and consumable id, each with when and by whom. That
    attribute is left out of the recorder: it is the whole store again at
    every change, and the store keeps it already.
    """

    # Not a device's: its name is the whole name ("Casa UI consumables").
    _attr_has_entity_name = True
    _attr_translation_key = "consumables"
    _attr_unique_id = "casaui_consumables"
    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _attr_icon = "mdi:air-filter"
    _attr_should_poll = False
    _unrecorded_attributes = frozenset({"replaced"})

    def __init__(self, store: ConsumablesStore) -> None:
        self._store = store

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._store.add_listener(self.async_write_ha_state))

    @property
    def native_value(self) -> datetime | None:
        return self._store.last_replaced()

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"replaced": self._store.replaced()}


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
