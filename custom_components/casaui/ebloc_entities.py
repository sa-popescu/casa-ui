"""The entities of one e-bloc.ro apartment (ebloc.py), for sensor.py and binary_sensor.py.

Their names are Romanian, like the portal and the attributes Casa UI's
Consumption page reads; the first apartment's entities are sensor.date_client, sensor.plati_si_chitante, sensor.ultima_zi_de_plata,
one sensor.index_<meter> per meter and binary_sensor.citire_contoare.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfEnergy, UnitOfVolume
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util, slugify

from .ebloc import EblocCoordinator, MeterTarget, coordinators, ebloc_account_attributes, meter_targets
from .ebloc_api import EblocMeter

# The portal's meter types (PageIndex.js, GetContorColor): unit and device class.
METER_KINDS: dict[int, tuple[str | None, SensorDeviceClass | None, str]] = {
    1: (UnitOfVolume.CUBIC_METERS, SensorDeviceClass.WATER, "mdi:water"),  # apă rece
    2: (UnitOfVolume.CUBIC_METERS, SensorDeviceClass.WATER, "mdi:water-thermometer"),  # apă caldă
    4: (UnitOfVolume.CUBIC_METERS, SensorDeviceClass.GAS, "mdi:fire"),  # gaz
    16: (None, None, "mdi:radiator"),  # repartitor căldură
    32: (UnitOfEnergy.KILO_WATT_HOUR, SensorDeviceClass.ENERGY, "mdi:flash"),  # energie electrică
    64: (None, None, "mdi:snowflake"),  # răcire
}
DEFAULT_METER_KIND: tuple[str | None, SensorDeviceClass | None, str] = (None, None, "mdi:counter")
# Casa UI's Consumption page shows the unit beside the index; the portal says "mc".
PORTAL_UNIT = {UnitOfVolume.CUBIC_METERS: "mc", UnitOfEnergy.KILO_WATT_HOUR: "kWh"}
TRACKED_RECEIPTS = 12


def _parse_date(text: str | None) -> date | None:
    return dt_util.parse_date(text) if text else None


class EblocEntity(CoordinatorEntity[EblocCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: EblocCoordinator, key: str, name: str, platform: str = "sensor") -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"casaui_ebloc_{coordinator.subentry.subentry_id}_{key}"
        self._attr_name = name
        self._attr_device_info = coordinator.device_info
        # The entity id leaves the device out (sensor.date_client, not
        # sensor.e_bloc_ro_ap_12_date_client): those are the ids Casa UI's
        # Consumption page looks for first. A second apartment gets _2.
        self.entity_id = f"{platform}.{slugify(name)}"


class EblocAccountSensor(EblocEntity, SensorEntity):
    """What the apartment owes; the attributes are the portal's account card."""

    _attr_device_class = SensorDeviceClass.MONETARY
    _attr_native_unit_of_measurement = "RON"
    _attr_suggested_display_precision = 2
    _attr_icon = "mdi:home-city"
    # The month-by-month list is for a look at the entity, not for history:
    # recorded, it pushed the attributes past the recorder's 16 KB limit.
    _unrecorded_attributes = frozenset({"Datorii"})

    def __init__(self, coordinator: EblocCoordinator) -> None:
        super().__init__(coordinator, "account", "Date client")

    @property
    def native_value(self) -> float | None:
        return self.coordinator.data.amount_due if self.coordinator.data else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return ebloc_account_attributes(self.coordinator.data) if self.coordinator.data else {}


class EblocDueDateSensor(EblocEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.DATE
    _attr_icon = "mdi:calendar-alert"

    def __init__(self, coordinator: EblocCoordinator) -> None:
        super().__init__(coordinator, "due_date", "Ultima zi de plată")

    @property
    def native_value(self) -> date | None:
        return _parse_date(self.coordinator.data.payment_due_date) if self.coordinator.data else None


class EblocPaymentsSensor(EblocEntity, SensorEntity):
    """The last payment's date; the receipts as Casa UI reads them (Chitanță 1, Data 1, Sumă plătită 1, ...)."""

    _attr_device_class = SensorDeviceClass.DATE
    _attr_icon = "mdi:receipt-text-check"
    _unrecorded_attributes = frozenset({"Număr total de chitanțe"})

    def __init__(self, coordinator: EblocCoordinator) -> None:
        super().__init__(coordinator, "payments", "Plăți și chitanțe")

    @property
    def native_value(self) -> date | None:
        data = self.coordinator.data
        if not data or not data.receipts:
            return None
        return _parse_date(data.receipts[0].date)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.coordinator.data
        if not data:
            return {}
        attributes: dict[str, Any] = {"Număr total de chitanțe": len(data.receipts)}
        for number, receipt in enumerate(data.receipts[:TRACKED_RECEIPTS], start=1):
            attributes[f"Chitanță {number}"] = receipt.number or "-"
            attributes[f"Data {number}"] = receipt.date or "-"
            attributes[f"Sumă plătită {number}"] = f"{receipt.amount:.2f} RON"
        return attributes


class EblocMeterSensor(EblocEntity, SensorEntity):
    """One meter's latest index; the action casaui.ebloc_submit_index sends a new one."""

    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_suggested_display_precision = 3

    def __init__(self, coordinator: EblocCoordinator, meter: EblocMeter) -> None:
        super().__init__(coordinator, f"meter_{meter.meter_id}", f"Index {meter.title}")
        self._meter_id = meter.meter_id
        unit, device_class, icon = METER_KINDS.get(meter.meter_type, DEFAULT_METER_KIND)
        self._attr_native_unit_of_measurement = unit
        self._attr_device_class = device_class
        self._attr_icon = icon
        if device_class is None:
            self._attr_state_class = SensorStateClass.MEASUREMENT
        self._portal_unit = PORTAL_UNIT.get(unit, "") if unit else ""

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        targets = meter_targets(self.hass)
        targets[self.unique_id] = MeterTarget(self.coordinator, self._meter_id)
        self.async_on_remove(lambda: targets.pop(self.unique_id, None))

    @property
    def _meter(self) -> EblocMeter | None:
        return self.coordinator.meter(self._meter_id)

    @property
    def available(self) -> bool:
        return super().available and self._meter is not None

    @property
    def native_value(self) -> float | None:
        meter = self._meter
        if meter is None:
            return None
        return meter.current_index if meter.current_index is not None else meter.previous_index

    def _with_unit(self, value: float | None) -> str | None:
        if value is None:
            return None
        return f"{value:.3f} {self._portal_unit}".strip()

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        meter = self._meter
        data = self.coordinator.data
        if meter is None or data is None:
            return {}
        attributes = {
            "Index vechi": self._with_unit(meter.previous_index),
            "Index nou": self._with_unit(meter.current_index),
            "Consum": meter.consumption,
            "Estimat": meter.estimated,
            "Data citirii": meter.read_on,
            "Luna": data.reading_month,
        }
        return {key: value for key, value in attributes.items() if value is not None}


class EblocReadingOpenSensor(EblocEntity, BinarySensorEntity):
    """On while the association collects the meters' indexes (and today is inside its window)."""

    _attr_icon = "mdi:counter"

    def __init__(self, coordinator: EblocCoordinator) -> None:
        super().__init__(coordinator, "reading_open", "Citire contoare", "binary_sensor")

    @property
    def is_on(self) -> bool | None:
        data = self.coordinator.data
        if data is None:
            return None
        if not data.reading_open:
            return False
        today = dt_util.now().date()
        opens = _parse_date(data.reading_opens_on)
        closes = _parse_date(data.reading_closes_on)
        return (opens is None or opens <= today) and (closes is None or today <= closes)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.coordinator.data
        if data is None:
            return {}
        attributes = {
            "Contor trimis": None if data.meters_submitted is None else ("Da" if data.meters_submitted else "Nu"),
            "Începere citire contoare": data.reading_opens_on,
            "Încheiere citire contoare": data.reading_closes_on,
            "Luna": data.reading_month,
        }
        return {key: value for key, value in attributes.items() if value is not None}


@callback
def async_add_ebloc_sensors(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    for subentry_id, coordinator in coordinators(hass).items():
        async_add_entities(
            [EblocAccountSensor(coordinator), EblocDueDateSensor(coordinator), EblocPaymentsSensor(coordinator)],
            config_subentry_id=subentry_id,
        )
        _follow_meters(entry, coordinator, subentry_id, async_add_entities)


def _follow_meters(
    entry: ConfigEntry,
    coordinator: EblocCoordinator,
    subentry_id: str,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Adds a sensor per meter, now and whenever the portal shows a meter not seen before."""
    known: set[str] = set()

    @callback
    def add_new_meters() -> None:
        meters = coordinator.data.meters if coordinator.data else []
        new = [meter for meter in meters if meter.has_index and meter.meter_id not in known]
        if not new:
            return
        known.update(meter.meter_id for meter in new)
        async_add_entities(
            [EblocMeterSensor(coordinator, meter) for meter in new], config_subentry_id=subentry_id
        )

    add_new_meters()
    entry.async_on_unload(coordinator.async_add_listener(add_new_meters))


@callback
def async_add_ebloc_binary_sensors(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    for subentry_id, coordinator in coordinators(hass).items():
        async_add_entities([EblocReadingOpenSensor(coordinator)], config_subentry_id=subentry_id)
