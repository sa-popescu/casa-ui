"""DIGI România inside Casa UI: the sign-in from Settings, the kept session and the entities.

DIGI is replaced by FakeDigiClient (digi_api.py is tested against a fake
website in the plain layer); these tests are about Home Assistant's side.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest

from homeassistant.config_entries import ConfigEntryState, ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir

from custom_components.casaui import digi
from custom_components.casaui.const import DOMAIN, SUBENTRY_DIGI
from custom_components.casaui.digi_api import (
    DigiAccountData,
    DigiAddress,
    DigiAuthError,
    DigiCodeError,
    DigiCodeMethod,
    DigiInvoice,
    DigiSignedOut,
)

if TYPE_CHECKING:
    from conftest import SetupCasaUi


def invoices() -> list[DigiInvoice]:
    return [
        DigiInvoice("9002", "Str. Sălaj 261", "2026-11-16", "2026-12-16", "Servicii", 65.5, rest=65.5, number="FDB-9002"),
        DigiInvoice("9001", "Str. Sălaj 261", "2026-10-16", "2026-11-16", "Servicii", 64.0, rest=0.0, number="FDB-9001"),
    ]


class FakeDigiClient:
    """Stands for DigiClient; the class attributes are what every instance answers."""

    methods = [DigiCodeMethod("sms:p1", "07** *** 123")]
    addresses_seen = [DigiAddress("111", "Str. Sălaj 261")]
    invoices: list[DigiInvoice] = []
    # Sessions DIGI still accepts, by cookie value.
    live_sessions: set[str] = set()
    issued = 0

    def __init__(self) -> None:
        self.cookie: str | None = None
        self.code_sent = False
        self.closed = False

    async def close(self) -> None:
        self.closed = True

    def export_cookies(self) -> list[dict[str, str]]:
        return [{"key": "DIGISESSID", "value": self.cookie, "domain": "www.digi.ro", "path": "/"}] if self.cookie else []

    def import_cookies(self, cookies: list[dict[str, Any]] | None) -> None:
        self.cookie = next((str(cookie["value"]) for cookie in cookies or [] if cookie["key"] == "DIGISESSID"), None)

    async def sign_in(self, email: str, password: str) -> list[DigiCodeMethod] | None:
        if password != "secret":
            raise DigiAuthError("refused")
        return list(FakeDigiClient.methods)

    async def send_code(self, method_id: str) -> None:
        self.code_sent = True

    async def verify_code(self, code: str) -> None:
        if not self.code_sent or code != "123456":
            raise DigiCodeError("refused")
        FakeDigiClient.issued += 1
        self.cookie = f"s{FakeDigiClient.issued}"
        FakeDigiClient.live_sessions.add(self.cookie)

    async def addresses(self) -> list[DigiAddress]:
        return list(FakeDigiClient.addresses_seen)

    async def choose_address(self, address_id: str) -> None:
        return None

    async def account(self) -> DigiAccountData:
        if self.cookie not in FakeDigiClient.live_sessions:
            raise DigiSignedOut("ended")
        return DigiAccountData(list(FakeDigiClient.invoices))


@pytest.fixture(autouse=True)
def fake_digi(monkeypatch: pytest.MonkeyPatch) -> None:
    FakeDigiClient.invoices = invoices()
    FakeDigiClient.live_sessions = set()
    FakeDigiClient.issued = 0
    FakeDigiClient.methods = [DigiCodeMethod("sms:p1", "07** *** 123")]
    FakeDigiClient.addresses_seen = [DigiAddress("111", "Str. Sălaj 261")]
    monkeypatch.setattr(digi, "new_client", lambda hass: FakeDigiClient())


async def ask(client: Any, message: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(message)
    return await client.receive_json()


async def test_an_account_is_added_from_settings_with_the_sms_code(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client, hass_storage: dict[str, Any]
) -> None:
    entry = await setup_casaui()
    client = await hass_ws_client(hass)
    assert (await ask(client, {"type": "casaui/digi/list"}))["result"] == {"accounts": []}

    answer = await ask(client, {"type": "casaui/digi/sign_in", "username": "andrei@example.com", "password": "wrong"})
    assert answer["error"]["message"] == "invalid_auth"

    # One phone: the code goes out at once.
    answer = await ask(client, {"type": "casaui/digi/sign_in", "username": "andrei@example.com", "password": "secret"})
    assert answer["result"]["step"] == "code"
    login_id = answer["result"]["login_id"]

    answer = await ask(client, {"type": "casaui/digi/verify", "login_id": login_id, "code": "000000"})
    assert answer["error"]["message"] == "invalid_code"
    answer = await ask(client, {"type": "casaui/digi/verify", "login_id": login_id, "code": "123456"})
    assert answer["result"]["step"] == "done"
    subentry_id = answer["result"]["subentry_id"]
    await hass.async_block_till_done()

    subentry = entry.subentries[subentry_id]
    assert subentry.subentry_type == SUBENTRY_DIGI
    assert dict(subentry.data) == {"username": "andrei@example.com", "address": "Str. Sălaj 261"}
    # The session is kept apart, never with the password.
    assert hass_storage["casaui.digi_sessions"]["data"]["sessions"][subentry_id][0]["value"] == "s1"

    assert hass.states.get("sensor.digi_de_plata").state == "65.5"
    assert hass.states.get("sensor.digi_ultima_factura").attributes["Număr"] == "FDB-9002"
    assert hass.states.get("sensor.digi_scadenta").state == "2026-12-16"
    assert hass.states.get("binary_sensor.digi_factura_de_plata").state == "on"

    (account,) = (await ask(client, {"type": "casaui/digi/list"}))["result"]["accounts"]
    assert account["status"] == "ok" and account["amount_due"] == 65.5 and account["unpaid"] == 1
    assert account["latest"]["number"] == "FDB-9002"
    assert "sensor.digi_de_plata" in account["entity_ids"]

    answer = await ask(client, {"type": "casaui/digi/sign_in", "username": "Andrei@example.com", "password": "secret"})
    assert answer["error"]["message"] == "already_configured"

    assert (await ask(client, {"type": "casaui/digi/remove", "subentry_id": subentry_id}))["success"] is True
    await hass.async_block_till_done()
    assert entry.subentries == {}
    assert hass.states.get("sensor.digi_de_plata") is None
    assert hass_storage["casaui.digi_sessions"]["data"]["sessions"] == {}


async def test_several_phones_and_addresses_are_chosen(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client
) -> None:
    FakeDigiClient.methods = [DigiCodeMethod("sms:p1", "07** *** 123"), DigiCodeMethod("email", "")]
    FakeDigiClient.addresses_seen = [DigiAddress("111", "Str. Sălaj 261"), DigiAddress("222", "Str. Mare 1")]
    entry = await setup_casaui()
    client = await hass_ws_client(hass)

    answer = await ask(client, {"type": "casaui/digi/sign_in", "username": "andrei@example.com", "password": "secret"})
    assert answer["result"]["step"] == "method"
    assert answer["result"]["methods"] == [
        {"id": "0", "kind": "sms", "label": "07** *** 123"},
        {"id": "1", "kind": "email", "label": ""},
    ]
    login_id = answer["result"]["login_id"]
    answer = await ask(client, {"type": "casaui/digi/send_code", "login_id": login_id, "method": "1"})
    assert answer["result"] == {"login_id": login_id, "step": "code", "method": "1"}
    answer = await ask(client, {"type": "casaui/digi/verify", "login_id": login_id, "code": "123456"})
    assert answer["result"]["step"] == "address"
    assert answer["result"]["addresses"] == [{"id": "0", "label": "Str. Sălaj 261"}, {"id": "1", "label": "Str. Mare 1"}]

    answer = await ask(client, {"type": "casaui/digi/address", "login_id": login_id, "address": "1"})
    assert answer["result"]["step"] == "done"
    await hass.async_block_till_done()
    assert entry.subentries[answer["result"]["subentry_id"]].data["address"] == "Str. Mare 1"

    # The sign-in is over: its id answers nothing any more.
    answer = await ask(client, {"type": "casaui/digi/verify", "login_id": login_id, "code": "123456"})
    assert answer["error"]["message"] == "expired"


async def test_an_ended_session_is_said_and_a_new_sign_in_renews_it(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client, hass_storage: dict[str, Any]
) -> None:
    subentry = ConfigSubentryData(
        data={"username": "andrei@example.com", "address": "Str. Sălaj 261"},
        subentry_type=SUBENTRY_DIGI,
        title="andrei@example.com",
        unique_id="andrei@example.com",
    )
    entry = await setup_casaui(subentries_data=[subentry])
    (subentry_id,) = entry.subentries
    assert entry.state is ConfigEntryState.LOADED
    assert hass.states.get("sensor.digi_de_plata").state == "unavailable"
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"digi_signed_out_{subentry_id}") is not None

    client = await hass_ws_client(hass)
    (account,) = (await ask(client, {"type": "casaui/digi/list"}))["result"]["accounts"]
    assert account["status"] == "signed_out"

    answer = await ask(
        client,
        {"type": "casaui/digi/sign_in", "username": "other@example.com", "password": "secret", "subentry_id": subentry_id},
    )
    assert answer["error"]["message"] == "wrong_account"
    answer = await ask(
        client,
        {"type": "casaui/digi/sign_in", "username": "andrei@example.com", "password": "secret", "subentry_id": subentry_id},
    )
    login_id = answer["result"]["login_id"]
    answer = await ask(client, {"type": "casaui/digi/verify", "login_id": login_id, "code": "123456"})
    assert answer["result"] == {"step": "done", "subentry_id": subentry_id}
    await hass.async_block_till_done()

    assert hass.states.get("sensor.digi_de_plata").state == "65.5"
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"digi_signed_out_{subentry_id}") is None
    assert hass_storage["casaui.digi_sessions"]["data"]["sessions"][subentry_id][0]["value"] == "s1"


async def test_a_new_invoice_is_announced_once_and_never_at_a_start(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_storage: dict[str, Any]
) -> None:
    FakeDigiClient.live_sessions = {"kept"}
    subentry = ConfigSubentryData(
        data={"username": "andrei@example.com", "address": ""},
        subentry_type=SUBENTRY_DIGI,
        title="andrei@example.com",
        unique_id="andrei@example.com",
    )
    events: list[dict[str, Any]] = []
    hass.bus.async_listen(digi.EVENT_NEW_INVOICE, lambda event: events.append(dict(event.data)))
    entry = await setup_casaui(subentries_data=[subentry])
    (subentry_id,) = entry.subentries
    # No kept session for this id: signed out; give it one and read again.
    await digi.sessions(hass).put(subentry_id, [{"key": "DIGISESSID", "value": "kept", "domain": "www.digi.ro", "path": "/"}])
    coordinator = digi.coordinators(hass)[subentry_id]
    await coordinator.async_resume()
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    assert hass.states.get("sensor.digi_de_plata").state == "65.5"
    assert events == []

    FakeDigiClient.invoices = [
        DigiInvoice("9003", "Str. Sălaj 261", "2026-12-16", "2027-01-16", "Servicii", 66.0, rest=66.0, number="FDB-9003"),
        *invoices(),
    ]
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    assert events == [
        {"account": "andrei@example.com", "number": "FDB-9003", "amount": 66.0, "due_date": "2027-01-16", "unpaid": True}
    ]
    assert hass.states.get("sensor.digi_de_plata").state == "131.5"


async def test_a_member_cannot_manage_digi(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client, member_token: str
) -> None:
    await setup_casaui()
    client = await hass_ws_client(hass, member_token)
    assert (await ask(client, {"type": "casaui/digi/list"}))["error"]["code"] == "unauthorized"
