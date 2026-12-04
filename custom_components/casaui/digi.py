"""DIGI România inside Casa UI: one coordinator per account, the kept sessions and the sign-ins under way.

Each DIGI account is a subentry of Casa UI's entry (SUBENTRY_DIGI), added
from Casa UI's Settings (digi_ws.py). The subentry holds the e-mail address
and the address the session works on; never the password. DIGI asks for a
code sent by SMS at every sign-in, so the session's cookies are what lets
Casa UI read the invoices for months: they are kept in a store of their own
(.storage/casaui.digi_sessions), saved again whenever DIGI renews them, and
renewing them never reloads Casa UI's entry. When DIGI ends the session, the
account says so (a repair, and Settings shows "sign in again").

An invoice that appears while Home Assistant runs fires
casaui_digi_new_invoice {account, number, amount, due_date}, which an
automation can announce with casaui.notify. The invoices present at a start
are only learnt, never announced.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta
import logging
import secrets
import time
from typing import Any

import aiohttp
from aiohttp import CookieJar

from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.const import CONF_USERNAME
from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .const import DOMAIN, SUBENTRY_DIGI
from .digi_api import DigiAccountData, DigiAddress, DigiClient, DigiError, DigiSignedOut

_LOGGER = logging.getLogger(__name__)

# Invoices come once a month; every six hours is fresh enough, and each read
# also keeps the session alive.
UPDATE_INTERVAL = timedelta(hours=6)
DATA_DIGI = "digi_coordinators"
DATA_SESSIONS = "digi_sessions"
DATA_SIGN_INS = "digi_sign_ins"
STORAGE_KEY = f"{DOMAIN}.digi_sessions"
STORAGE_VERSION = 1
EVENT_NEW_INVOICE = "casaui_digi_new_invoice"
MAX_INVOICE_EVENTS = 3
# A sign-in waits this long for its code (DIGI's own code lasts two minutes).
SIGN_IN_TTL = 10 * 60
MAX_SIGN_INS = 3


def new_client(hass: HomeAssistant) -> DigiClient:
    """A client with a cookie jar of its own on Home Assistant's connection pool (see ebloc.new_client)."""
    session = aiohttp.ClientSession(
        connector=async_get_clientsession(hass).connector,
        connector_owner=False,
        cookie_jar=CookieJar(),
    )
    return DigiClient(session)


class DigiSessions:
    """The cookies of each account's session, by subentry id."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, private=True)
        self._data: dict[str, list[dict[str, str]]] | None = None

    async def _load(self) -> dict[str, list[dict[str, str]]]:
        if self._data is None:
            stored = await self._store.async_load() or {}
            sessions = stored.get("sessions") if isinstance(stored, dict) else None
            self._data = dict(sessions) if isinstance(sessions, dict) else {}
        return self._data

    async def get(self, subentry_id: str) -> list[dict[str, str]]:
        return list((await self._load()).get(subentry_id) or [])

    async def put(self, subentry_id: str, cookies: list[dict[str, str]]) -> None:
        data = await self._load()
        if data.get(subentry_id) == cookies:
            return
        data[subentry_id] = cookies
        await self._store.async_save({"sessions": data})

    async def keep_only(self, subentry_ids: set[str]) -> None:
        data = await self._load()
        gone = [key for key in data if key not in subentry_ids]
        if not gone:
            return
        for key in gone:
            data.pop(key, None)
        await self._store.async_save({"sessions": data})


def sessions(hass: HomeAssistant) -> DigiSessions:
    domain_data = hass.data.setdefault(DOMAIN, {})
    if DATA_SESSIONS not in domain_data:
        domain_data[DATA_SESSIONS] = DigiSessions(hass)
    return domain_data[DATA_SESSIONS]


def _issue_id(subentry_id: str) -> str:
    return f"digi_signed_out_{subentry_id}"


class DigiCoordinator(DataUpdateCoordinator[DigiAccountData]):
    """Reads one DIGI account's invoices."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, subentry: ConfigSubentry) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"DIGI {subentry.title}",
            update_interval=UPDATE_INTERVAL,
        )
        self.subentry = subentry
        self.client = new_client(hass)
        # DIGI ended the session: a new sign-in (with a code) is needed.
        self.signed_out = False
        self._known_invoices: set[str] | None = None

    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(
            identifiers={(DOMAIN, f"digi_{self.subentry.subentry_id}")},
            name=f"DIGI {self.subentry.title}",
            manufacturer="DIGI România",
            model="Contul meu",
            entry_type=DeviceEntryType.SERVICE,
            configuration_url="https://www.digi.ro/my-account/invoices",
        )

    async def async_resume(self) -> None:
        """Takes up the kept session."""
        self.client.import_cookies(await sessions(self.hass).get(self.subentry.subentry_id))

    async def _async_update_data(self) -> DigiAccountData:
        try:
            data = await self.client.account()
        except DigiSignedOut as error:
            self.signed_out = True
            # Not ConfigEntryAuthFailed: that would stop all of Casa UI over one account.
            ir.async_create_issue(
                self.hass,
                DOMAIN,
                _issue_id(self.subentry.subentry_id),
                is_fixable=False,
                severity=ir.IssueSeverity.WARNING,
                translation_key="digi_signed_out",
                translation_placeholders={"account": self.subentry.title},
            )
            raise UpdateFailed(f"The DIGI session of {self.subentry.title} ended") from error
        except DigiError as error:
            raise UpdateFailed(str(error)) from error
        self.signed_out = False
        ir.async_delete_issue(self.hass, DOMAIN, _issue_id(self.subentry.subentry_id))
        await sessions(self.hass).put(self.subentry.subentry_id, self.client.export_cookies())
        self._announce_new_invoices(data)
        return data

    def _announce_new_invoices(self, data: DigiAccountData) -> None:
        ids = {invoice.invoice_id for invoice in data.invoices}
        known, self._known_invoices = self._known_invoices, (self._known_invoices or set()) | ids
        if known is None:
            return
        new = [invoice for invoice in data.invoices if invoice.invoice_id not in known]
        for invoice in new[:MAX_INVOICE_EVENTS]:
            self.hass.bus.async_fire(
                EVENT_NEW_INVOICE,
                {
                    "account": self.subentry.title,
                    "number": invoice.number or invoice.invoice_id,
                    "amount": invoice.amount,
                    "due_date": invoice.due_date,
                    "unpaid": invoice.unpaid,
                },
            )


def coordinators(hass: HomeAssistant) -> dict[str, DigiCoordinator]:
    return hass.data.setdefault(DOMAIN, {}).setdefault(DATA_DIGI, {})


async def async_setup_digi(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Builds and refreshes a coordinator for every DIGI subentry; a failed read never stops Casa UI."""
    await async_unload_digi(hass)
    found = coordinators(hass)
    for subentry in entry.subentries.values():
        if subentry.subentry_type != SUBENTRY_DIGI:
            continue
        coordinator = DigiCoordinator(hass, entry, subentry)
        found[subentry.subentry_id] = coordinator
        await coordinator.async_resume()
        await coordinator.async_refresh()
    await sessions(hass).keep_only(set(found))
    prefix = _issue_id("")
    for domain, issue_id in list(ir.async_get(hass).issues):
        if domain == DOMAIN and issue_id.startswith(prefix) and issue_id[len(prefix):] not in found:
            ir.async_delete_issue(hass, DOMAIN, issue_id)


async def async_unload_digi(hass: HomeAssistant) -> None:
    found = coordinators(hass)
    for coordinator in found.values():
        await coordinator.client.close()
    found.clear()


# ── Sign-ins under way (Settings › DIGI) ─────────────────────────────────────


@dataclass
class DigiSignIn:
    """One sign-in between its steps: the client holds the half-made session."""

    client: DigiClient
    username: str
    # Set when the sign-in renews an account's session instead of adding one.
    subentry_id: str | None
    started: float = field(default_factory=time.monotonic)
    methods: list[str] = field(default_factory=list)
    addresses: list[DigiAddress] = field(default_factory=list)


def _sign_ins(hass: HomeAssistant) -> dict[str, DigiSignIn]:
    return hass.data.setdefault(DOMAIN, {}).setdefault(DATA_SIGN_INS, {})


async def _drop(sign_in: DigiSignIn) -> None:
    try:
        await sign_in.client.close()
    except Exception:  # noqa: BLE001 - closing is best effort
        _LOGGER.debug("Closing a DIGI sign-in failed", exc_info=True)


async def async_forget_old_sign_ins(hass: HomeAssistant) -> None:
    found = _sign_ins(hass)
    now = time.monotonic()
    for login_id, sign_in in list(found.items()):
        if now - sign_in.started > SIGN_IN_TTL:
            await _drop(found.pop(login_id))
    while len(found) >= MAX_SIGN_INS:
        oldest = min(found, key=lambda key: found[key].started)
        await _drop(found.pop(oldest))


async def async_begin_sign_in(hass: HomeAssistant, sign_in: DigiSignIn) -> str:
    await async_forget_old_sign_ins(hass)
    login_id = secrets.token_hex(16)
    _sign_ins(hass)[login_id] = sign_in
    return login_id


def sign_in_of(hass: HomeAssistant, login_id: str) -> DigiSignIn | None:
    sign_in = _sign_ins(hass).get(login_id)
    if sign_in is None or time.monotonic() - sign_in.started > SIGN_IN_TTL:
        return None
    return sign_in


async def async_end_sign_in(hass: HomeAssistant, login_id: str, *, close: bool = True) -> None:
    sign_in = _sign_ins(hass).pop(login_id, None)
    if sign_in is not None and close:
        await _drop(sign_in)


async def async_unload_sign_ins(hass: HomeAssistant) -> None:
    found = _sign_ins(hass)
    for login_id in list(found):
        await _drop(found.pop(login_id))


def account_username(subentry: ConfigSubentry) -> str:
    return str(subentry.data.get(CONF_USERNAME, ""))
