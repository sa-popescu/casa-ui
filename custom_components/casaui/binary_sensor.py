"""Whether a Casa UI device is reachable and whether it is charging."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .device_entity import CasaUiDeviceEntity, async_setup_device_entities
from .devices import DevicesController
from .digi_entities import async_add_digi_binary_sensors
from .ebloc_entities import async_add_ebloc_binary_sensors


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    async_setup_device_entities(
        hass,
        entry,
        async_add_entities,
        lambda controller, device_id: [
            DeviceOnline(controller, device_id),
            DeviceCharging(controller, device_id),
            DeviceCamera(controller, device_id),
        ],
    )
    # Whether each e-bloc.ro apartment's association is collecting the meters' indexes.
    async_add_ebloc_binary_sensors(hass, entry, async_add_entities)
    # Whether each DIGI account has an invoice to pay.
    async_add_digi_binary_sensors(hass, entry, async_add_entities)


class DeviceOnline(CasaUiDeviceEntity, BinarySensorEntity):
    """On while the device has Casa UI open and asks for commands."""

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, controller: DevicesController, device_id: str) -> None:
        super().__init__(controller, device_id, "device_online")

    @property
    def is_on(self) -> bool:
        return self._online


class DeviceCharging(CasaUiDeviceEntity, BinarySensorEntity):
    """Whether the device is on its charger."""

    _attr_device_class = BinarySensorDeviceClass.BATTERY_CHARGING
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, controller: DevicesController, device_id: str) -> None:
        super().__init__(controller, device_id, "device_charging")

    @property
    def available(self) -> bool:
        return self._reported("charging") is not None

    @property
    def is_on(self) -> bool | None:
        return self._reported("charging")


class DeviceCamera(CasaUiDeviceEntity, BinarySensorEntity):
    """On while the device sends its camera's picture."""

    _attr_device_class = BinarySensorDeviceClass.RUNNING
    _attr_icon = "mdi:webcam"

    def __init__(self, controller: DevicesController, device_id: str) -> None:
        super().__init__(controller, device_id, "device_camera")

    @property
    def available(self) -> bool:
        return self._online

    @property
    def is_on(self) -> bool:
        return self._reported("camera") == "live"
