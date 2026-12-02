"""e-bloc.ro inside Casa UI: one coordinator per apartment, and the action that sends a meter's index.

Each e-bloc.ro apartment is a subentry of Casa UI's entry (config_flow.py,
EblocSubentryFlow), holding the account's e-mail address and password and the
association and apartment it reads. Adding, changing or removing one reloads
Casa UI's entry, which builds the coordinators again here.

The portal itself is in ebloc_api.py. The entities are in sensor.py and
binary_sensor.py; they read the coordinator of their subentry.

A receipt that appears while Home Assistant runs fires casaui_ebloc_new_payment
{apartment, receipt, date, amount}, which an automation can announce with
casaui.notify. The receipts present at a start are only learnt, never announced.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
import logging
from typing import Any

import aiohttp
from aiohttp import CookieJar
import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.const import ATTR_ENTITY_ID, CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv, entity_registry as er, issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .const import (
    CONF_EBLOC_APARTMENT_ID,
    CONF_EBLOC_APARTMENT_TITLE,
    CONF_EBLOC_ASSOCIATION_ID,
    DOMAIN,
    SUBENTRY_EBLOC,
)
from .ebloc_api import (
    EblocApartment,
    EblocApartmentData,
    EblocAuthError,
    EblocClient,
    EblocError,
    EblocMeter,
    EblocSaveError,
)

_LOGGER = logging.getLogger(__name__)

# The portal changes a few times a month (a new list, a payment, the reading
# window); every three hours is fresh enough and light on the association's site.
UPDATE_INTERVAL = timedelta(hours=3)
DATA_EBLOC = "ebloc_coordinators"
SERVICE_SUBMIT_INDEX = "ebloc_submit_index"
# Fired once for each receipt that appears while Home Assistant runs, so an
# automation can announce a payment. Never for the receipts already there at
# a start: the first read only learns them.
EVENT_NEW_PAYMENT = "casaui_ebloc_new_payment"
MAX_PAYMENT_EVENTS = 3
ATTR_INDEX = "index"
# The newest rows of the portal's debts list kept in sensor.date_client's attributes.
MAX_DEBT_ROWS = 24

SUBMIT_INDEX_SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_ENTITY_ID): cv.entity_id,
        vol.Required(ATTR_INDEX): vol.All(vol.Coerce(float), vol.Range(min=0, max=999999.999)),
    }
)


def new_client(hass: HomeAssistant, username: str, password: str) -> EblocClient:
    """A client with a cookie jar of its own: the portal's session must not leak into Home Assistant's shared one."""
    # A session of our own on Home Assistant's connection pool. Not one from
    # async_create_clientsession: Home Assistant forbids closing those (the
    # warning "closes the Home Assistant aiohttp session") and every sign-in
    # check then left an "Unclosed client session" behind. connector_owner=False
    # keeps the shared pool open when this session is closed on unload
    # (async_unload_ebloc) or after a sign-in check (ebloc_ws._sign_in).
    session = aiohttp.ClientSession(
        connector=async_get_clientsession(hass).connector,
        connector_owner=False,
        cookie_jar=CookieJar(),
    )
    return EblocClient(session, username, password)


def apartment_of(subentry: ConfigSubentry) -> EblocApartment:
    return EblocApartment(
        association_id=str(subentry.data[CONF_EBLOC_ASSOCIATION_ID]),
        apartment_id=str(subentry.data[CONF_EBLOC_APARTMENT_ID]),
        title=str(subentry.data.get(CONF_EBLOC_APARTMENT_TITLE) or subentry.title),
    )


def _auth_issue_id(subentry_id: str) -> str:
    return f"ebloc_auth_{subentry_id}"


class EblocCoordinator(DataUpdateCoordinator[EblocApartmentData]):
    """Reads one apartment from e-bloc.ro."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, subentry: ConfigSubentry) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"e-bloc.ro {subentry.title}",
            update_interval=UPDATE_INTERVAL,
        )
        self.subentry = subentry
        self.apartment = apartment_of(subentry)
        self.client = new_client(hass, subentry.data[CONF_USERNAME], subentry.data[CONF_PASSWORD])
        # The last read failed because the portal refused the password (Settings shows it).
        self.auth_failed = False
        # The receipt numbers already known; None until the first read.
        self._known_receipts: set[str] | None = None

    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(
            identifiers={(DOMAIN, f"ebloc_{self.subentry.subentry_id}")},
            name=f"e-bloc.ro {self.apartment.title}",
            manufacturer="e-bloc.ro",
            model="Apartament",
            entry_type=DeviceEntryType.SERVICE,
            configuration_url="https://www.e-bloc.ro/",
        )

    async def _async_update_data(self) -> EblocApartmentData:
        try:
            data = await self.client.apartment_data(self.apartment)
        except EblocAuthError as error:
            self.auth_failed = True
            # Not ConfigEntryAuthFailed: that would stop all of Casa UI over one account.
            ir.async_create_issue(
                self.hass,
                DOMAIN,
                _auth_issue_id(self.subentry.subentry_id),
                is_fixable=False,
                severity=ir.IssueSeverity.ERROR,
                translation_key="ebloc_auth",
                translation_placeholders={"apartment": self.subentry.title},
            )
            raise UpdateFailed(f"e-bloc.ro refused the sign-in for {self.subentry.title}") from error
        except EblocError as error:
            raise UpdateFailed(str(error)) from error
        self.auth_failed = False
        ir.async_delete_issue(self.hass, DOMAIN, _auth_issue_id(self.subentry.subentry_id))
        self._announce_new_receipts(data)
        return data

    def _announce_new_receipts(self, data: EblocApartmentData) -> None:
        numbers = {receipt.number for receipt in data.receipts if receipt.number}
        known, self._known_receipts = self._known_receipts, (self._known_receipts or set()) | numbers
        if known is None:
            return
        # Newest first, as the portal lists them; a handful at most, whatever the portal does.
        new = [receipt for receipt in data.receipts if receipt.number and receipt.number not in known]
        for receipt in new[:MAX_PAYMENT_EVENTS]:
            self.hass.bus.async_fire(
                EVENT_NEW_PAYMENT,
                {
                    "apartment": self.subentry.title,
                    "receipt": receipt.number,
                    "date": receipt.date,
                    "amount": receipt.amount,
                },
            )

    def meter(self, meter_id: str) -> EblocMeter | None:
        if self.data is None:
            return None
        return next((meter for meter in self.data.meters if meter.meter_id == meter_id), None)

    async def async_submit_index(self, meter_id: str, value: float) -> None:
        data = self.data
        meter = self.meter(meter_id)
        if data is None or meter is None or data.reading_month is None:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="ebloc_meter_unknown"
            )
        if meter.previous_index is not None and value < meter.previous_index:
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="ebloc_index_below_previous",
                translation_placeholders={"previous": f"{meter.previous_index:.3f}"},
            )
        try:
            await self.client.submit_index(self.apartment, data.reading_month, meter, value)
        except EblocSaveError as error:
            raise HomeAssistantError(
                translation_domain=DOMAIN,
                translation_key=f"ebloc_save_{error.reason}",
            ) from error
        except EblocError as error:
            raise HomeAssistantError(
                translation_domain=DOMAIN,
                translation_key="ebloc_save_portal_error",
            ) from error
        await self.async_request_refresh()


@dataclass
class MeterTarget:
    coordinator: EblocCoordinator
    meter_id: str


def coordinators(hass: HomeAssistant) -> dict[str, EblocCoordinator]:
    return hass.data.setdefault(DOMAIN, {}).setdefault(DATA_EBLOC, {})


def meter_targets(hass: HomeAssistant) -> dict[str, MeterTarget]:
    """The meter sensors by unique id, filled by sensor.py, read by the action."""
    return hass.data.setdefault(DOMAIN, {}).setdefault("ebloc_meter_targets", {})


async def async_setup_ebloc(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Builds and refreshes a coordinator for every e-bloc.ro subentry of the entry.

    A refresh that fails leaves the apartment's entities unavailable and tries
    again at the next interval; it never stops Casa UI from setting up.
    """
    await async_unload_ebloc(hass)
    found = coordinators(hass)
    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_EBLOC:
            continue
        coordinator = EblocCoordinator(hass, entry, subentry)
        found[subentry.subentry_id] = coordinator
        await coordinator.async_refresh()
    # Issues of apartments that were removed.
    issue_prefix = _auth_issue_id("")
    for (domain, issue_id) in list(ir.async_get(hass).issues):
        if domain == DOMAIN and issue_id.startswith(issue_prefix) and issue_id[len(issue_prefix):] not in found:
            ir.async_delete_issue(hass, DOMAIN, issue_id)


async def async_unload_ebloc(hass: HomeAssistant) -> None:
    found = coordinators(hass)
    for coordinator in found.values():
        await coordinator.client.close()
    found.clear()
    meter_targets(hass).clear()


@callback
def async_register_ebloc(hass: HomeAssistant) -> None:
    """The action that sends a meter's index, once per start."""

    async def submit_index(call: ServiceCall) -> None:
        entity_id: str = call.data[ATTR_ENTITY_ID]
        entry = er.async_get(hass).async_get(entity_id)
        target = meter_targets(hass).get(entry.unique_id) if entry is not None else None
        if target is None:
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="ebloc_not_a_meter",
                translation_placeholders={"entity_id": entity_id},
            )
        await target.coordinator.async_submit_index(target.meter_id, call.data[ATTR_INDEX])

    hass.services.async_register(DOMAIN, SERVICE_SUBMIT_INDEX, submit_index, schema=SUBMIT_INDEX_SCHEMA)


def ebloc_account_attributes(data: EblocApartmentData) -> dict[str, Any]:
    """The account's attributes under the names Casa UI's Consumption page reads (consumptionEbloc.ts)."""
    attributes: dict[str, Any] = {
        "Cod client": data.client_code,
        "Apartament": data.apartment_label or data.apartment.title,
        "Persoane declarate": data.declared_people,
        "Restanță de plată": None if data.amount_due is None else f"{data.amount_due:.2f} RON",
        "Ultima zi de plată": data.payment_due_date,
        "Contor trimis": None if data.meters_submitted is None else ("Da" if data.meters_submitted else "Nu"),
        "Începere citire contoare": data.reading_opens_on,
        "Încheiere citire contoare": data.reading_closes_on,
        "Luna cu datoria cea mai veche": data.oldest_unpaid_month,
        "Luna afișată": data.billed_month,
    }
    if data.debts:
        # The portal lists every month since the association joined (hundreds
        # of rows back to 2010); the attribute keeps the latest ones.
        latest = sorted(data.debts, key=lambda debt: debt.month or "", reverse=True)[:MAX_DEBT_ROWS]
        attributes["Datorii"] = [
            {"Luna": debt.month, "Descriere": debt.title, "Sumă": debt.amount} for debt in latest
        ]
    return {key: value for key, value in attributes.items() if value is not None}
