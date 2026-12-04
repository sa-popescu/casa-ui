"""The entities of one DIGI account (digi.py), for sensor.py and binary_sensor.py.

Romanian names, like the website: sensor.digi_de_plata (what is left to pay),
sensor.digi_ultima_factura, sensor.digi_scadenta and
binary_sensor.digi_factura_de_plata. A second account gets _2.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util

from .digi import DigiCoordinator, coordinators
from .digi_api import PAY_URL, DigiInvoice

# The newest invoices listed in sensor.digi_ultima_factura's attributes.
HISTORY_ROWS = 12


def _date(text: str | None) -> date | None:
    return dt_util.parse_date(text) if text else None


def _invoice_row(invoice: DigiInvoice) -> dict[str, Any]:
    row: dict[str, Any] = {
        "Număr": invoice.number or invoice.invoice_id,
        "Emisă": invoice.issue_date,
        "Scadentă": invoice.due_date,
        "Sumă": invoice.amount,
        "Achitată": not invoice.unpaid,
    }
    if invoice.unpaid:
        row["Rest de plată"] = invoice.to_pay
    return row


class DigiEntity(CoordinatorEntity[DigiCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: DigiCoordinator, key: str, name: str, object_id: str, platform: str = "sensor") -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"casaui_digi_{coordinator.subentry.subentry_id}_{key}"
        self._attr_name = name
        self._attr_device_info = coordinator.device_info
        self.entity_id = f"{platform}.{object_id}"


class DigiAmountDueSensor(DigiEntity, SensorEntity):
    """What is left to pay; the unpaid invoices in the attributes."""

    _attr_device_class = SensorDeviceClass.MONETARY
    _attr_native_unit_of_measurement = "RON"
    _attr_suggested_display_precision = 2
    _attr_icon = "mdi:cash-clock"

    def __init__(self, coordinator: DigiCoordinator) -> None:
        super().__init__(coordinator, "amount_due", "De plată", "digi_de_plata")

    @property
    def native_value(self) -> float | None:
        return self.coordinator.data.amount_due if self.coordinator.data else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.coordinator.data
        if not data:
            return {}
        return {
            "Facturi neachitate": len(data.unpaid),
            "Scadență": data.next_due_date,
            "Facturi": [_invoice_row(invoice) for invoice in data.unpaid],
            "Plată online": PAY_URL,
        }


class DigiLatestInvoiceSensor(DigiEntity, SensorEntity):
    """The newest invoice's amount; its details, and the ones before, in the attributes."""

    _attr_device_class = SensorDeviceClass.MONETARY
    _attr_native_unit_of_measurement = "RON"
    _attr_suggested_display_precision = 2
    _attr_icon = "mdi:file-document-outline"
    _unrecorded_attributes = frozenset({"Istoric", "Servicii"})

    def __init__(self, coordinator: DigiCoordinator) -> None:
        super().__init__(coordinator, "latest_invoice", "Ultima factură", "digi_ultima_factura")

    @property
    def native_value(self) -> float | None:
        latest = self.coordinator.data.latest if self.coordinator.data else None
        return latest.amount if latest else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.coordinator.data
        latest = data.latest if data else None
        if not data or latest is None:
            return {}
        attributes: dict[str, Any] = {
            "Număr": latest.number or latest.invoice_id,
            "Emisă": latest.issue_date,
            "Scadentă": latest.due_date,
            "Stare": latest.status or ("Neachitată" if latest.unpaid else "Achitată"),
            "Adresă": latest.address or None,
            "Servicii": latest.services or None,
            "Istoric": [_invoice_row(invoice) for invoice in data.invoices[:HISTORY_ROWS]],
        }
        return {key: value for key, value in attributes.items() if value is not None}


class DigiDueDateSensor(DigiEntity, SensorEntity):
    """The first due date of an unpaid invoice; unknown when everything is paid."""

    _attr_device_class = SensorDeviceClass.DATE
    _attr_icon = "mdi:calendar-alert"

    def __init__(self, coordinator: DigiCoordinator) -> None:
        super().__init__(coordinator, "due_date", "Scadență", "digi_scadenta")

    @property
    def native_value(self) -> date | None:
        return _date(self.coordinator.data.next_due_date) if self.coordinator.data else None


class DigiUnpaidSensor(DigiEntity, BinarySensorEntity):
    """On while an invoice waits to be paid; `Restantă` once its due date has passed."""

    _attr_icon = "mdi:invoice-text-clock-outline"

    def __init__(self, coordinator: DigiCoordinator) -> None:
        super().__init__(coordinator, "unpaid", "Factură de plată", "digi_factura_de_plata", "binary_sensor")

    @property
    def is_on(self) -> bool | None:
        return bool(self.coordinator.data.unpaid) if self.coordinator.data else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.coordinator.data
        if not data:
            return {}
        due = _date(data.next_due_date)
        return {
            "Sumă": data.amount_due,
            "Scadență": data.next_due_date,
            "Restantă": bool(due and due < dt_util.now().date()),
        }


def async_add_digi_sensors(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    for subentry_id, coordinator in coordinators(hass).items():
        async_add_entities(
            [DigiAmountDueSensor(coordinator), DigiLatestInvoiceSensor(coordinator), DigiDueDateSensor(coordinator)],
            config_subentry_id=subentry_id,
        )


def async_add_digi_binary_sensors(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    for subentry_id, coordinator in coordinators(hass).items():
        async_add_entities([DigiUnpaidSensor(coordinator)], config_subentry_id=subentry_id)
