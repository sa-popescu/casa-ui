"""e-bloc.ro inside Casa UI: adding an apartment, its entities, and sending an index.

The portal is replaced by FakeClient (ebloc_api.py is tested against a fake
portal in the plain layer); these tests are about Home Assistant's side.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest

from homeassistant.config_entries import SOURCE_USER, ConfigEntryState, ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import issue_registry as ir

from custom_components.casaui import config_flow, ebloc
from custom_components.casaui.const import DOMAIN, SUBENTRY_EBLOC
from custom_components.casaui.ebloc_api import (
    EblocApartment,
    EblocApartmentData,
    EblocAuthError,
    EblocMeter,
    EblocReceipt,
    EblocSaveError,
)

if TYPE_CHECKING:
    from conftest import SetupCasaUi

APARTMENT_12 = EblocApartment("1024", "12", "Ap. 12")
APARTMENT_7 = EblocApartment("2048", "7", "Ap. 7")


class FakeClient:
    """Stands for EblocClient; the class attributes are what every instance answers."""

    password = "secret"
    apartments_seen = [APARTMENT_12, APARTMENT_7]
    sent: list[tuple[str, str, str, float]] = []
    save_error: str | None = None
    refuse_refresh = False
    receipts: list[EblocReceipt] = []

    def __init__(self, username: str, password: str) -> None:
        self._password = password

    async def close(self) -> None:
        return None

    async def apartments(self) -> list[EblocApartment]:
        if self._password != self.password:
            raise EblocAuthError("refused")
        return list(self.apartments_seen)

    async def apartment_data(self, apartment: EblocApartment) -> EblocApartmentData:
        if self._password != self.password or FakeClient.refuse_refresh:
            raise EblocAuthError("refused")
        return EblocApartmentData(
            apartment=apartment,
            client_code="A1B2",
            apartment_label="12",
            amount_due=420.41,
            payment_due_date="2026-12-20",
            billed_month="2026-11",
            oldest_unpaid_month="2026-10",
            declared_people=3,
            meters_submitted=False,
            reading_opens_on="2026-12-01",
            reading_closes_on="2026-12-05",
            reading_month="2026-12",
            reading_open=True,
            meters=[
                EblocMeter("5", "Apă rece", 1, 100.25, None, False, None),
                EblocMeter("6", "Repartitor", 128, None, None, False, None),
            ],
            receipts=list(FakeClient.receipts),
        )

    async def submit_index(
        self, apartment: EblocApartment, month: str, meter: EblocMeter, value: float
    ) -> None:
        if FakeClient.save_error:
            raise EblocSaveError(FakeClient.save_error)
        FakeClient.sent.append((apartment.key, month, meter.meter_id, value))


@pytest.fixture(autouse=True)
def fake_portal(monkeypatch: pytest.MonkeyPatch) -> None:
    FakeClient.sent = []
    FakeClient.save_error = None
    FakeClient.refuse_refresh = False
    FakeClient.receipts = [EblocReceipt("11", "2026-10-15", 420.41, None)]

    def new_client(hass: HomeAssistant, username: str, password: str) -> FakeClient:
        return FakeClient(username, password)

    monkeypatch.setattr(ebloc, "new_client", new_client)
    monkeypatch.setattr(config_flow, "new_client", new_client)


def apartment_subentry(apartment: EblocApartment = APARTMENT_12, password: str = "secret") -> ConfigSubentryData:
    return ConfigSubentryData(
        data={
            "username": "andrei@example.com",
            "password": password,
            "association_id": apartment.association_id,
            "apartment_id": apartment.apartment_id,
            "apartment_title": apartment.title,
        },
        subentry_type=SUBENTRY_EBLOC,
        title=apartment.title,
        unique_id=apartment.key,
    )


async def test_an_apartment_is_added_from_the_integration_page(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    entry = await setup_casaui()
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_EBLOC), context={"source": SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "user"

    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {"username": "andrei@example.com", "password": "wrong"}
    )
    assert result["errors"] == {"base": "invalid_auth"}

    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {"username": " andrei@example.com ", "password": "secret"}
    )
    # Two apartments: the account chooses one.
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "apartment"
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {"apartment": "1024_12"}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()

    (subentry,) = entry.subentries.values()
    assert subentry.unique_id == "1024_12"
    assert subentry.data["username"] == "andrei@example.com"
    # The entry reloaded with the apartment's entities.
    assert entry.state is ConfigEntryState.LOADED
    assert hass.states.get("sensor.date_client").state == "420.41"

    # The second time only the other apartment is left, so it is added at once.
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_EBLOC), context={"source": SOURCE_USER}
    )
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {"username": "andrei@example.com", "password": "secret"}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY and result["title"] == "Ap. 7"


async def test_the_entities_carry_what_the_consumption_page_reads(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    await setup_casaui(subentries_data=[apartment_subentry()])

    account = hass.states.get("sensor.date_client")
    assert account.state == "420.41"
    assert account.attributes["unit_of_measurement"] == "RON"
    expected: dict[str, Any] = {
        "Cod client": "A1B2",
        "Apartament": "12",
        "Persoane declarate": 3,
        "Restanță de plată": "420.41 RON",
        "Ultima zi de plată": "2026-12-20",
        "Contor trimis": "Nu",
        "Începere citire contoare": "2026-12-01",
        "Încheiere citire contoare": "2026-12-05",
        "Luna cu datoria cea mai veche": "2026-10",
        "Luna afișată": "2026-11",
    }
    for key, value in expected.items():
        assert account.attributes[key] == value

    assert hass.states.get("sensor.ultima_zi_de_plata").state == "2026-12-20"
    payments = hass.states.get("sensor.plati_si_chitante")
    assert payments.state == "2026-10-15"
    assert payments.attributes["Sumă plătită 1"] == "420.41 RON"

    meter = hass.states.get("sensor.index_apa_rece")
    assert meter.state == "100.25"
    assert meter.attributes["unit_of_measurement"] == "m³"
    assert meter.attributes["Index vechi"] == "100.250 mc"
    # A meter without an index of its own (type 128) gets no sensor.
    assert hass.states.get("sensor.index_repartitor") is None
    assert hass.states.get("binary_sensor.citire_contoare") is not None


async def test_an_index_is_sent_from_the_meter_sensor(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    await setup_casaui(subentries_data=[apartment_subentry()])

    await hass.services.async_call(
        DOMAIN, "ebloc_submit_index", {"entity_id": "sensor.index_apa_rece", "index": 103.5}, blocking=True
    )
    assert FakeClient.sent == [("1024_12", "2026-12", "5", 103.5)]

    with pytest.raises(ServiceValidationError):
        await hass.services.async_call(
            DOMAIN, "ebloc_submit_index", {"entity_id": "sensor.index_apa_rece", "index": 99}, blocking=True
        )
    with pytest.raises(ServiceValidationError):
        await hass.services.async_call(
            DOMAIN, "ebloc_submit_index", {"entity_id": "sensor.date_client", "index": 200}, blocking=True
        )
    FakeClient.save_error = "reading_closed"
    with pytest.raises(HomeAssistantError) as raised:
        await hass.services.async_call(
            DOMAIN, "ebloc_submit_index", {"entity_id": "sensor.index_apa_rece", "index": 104}, blocking=True
        )
    assert raised.value.translation_key == "ebloc_save_reading_closed"


async def test_a_new_receipt_is_announced_once_and_never_at_a_start(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    events: list[dict[str, Any]] = []
    hass.bus.async_listen(ebloc.EVENT_NEW_PAYMENT, lambda event: events.append(dict(event.data)))
    # Many receipts at the first read: learnt, none announced (a start, a restart).
    FakeClient.receipts = [EblocReceipt(str(number), "2026-01-01", 1.0, None) for number in range(40)]
    await setup_casaui(subentries_data=[apartment_subentry()])
    await hass.async_block_till_done()
    assert events == []
    (coordinator,) = ebloc.coordinators(hass).values()

    FakeClient.receipts = [EblocReceipt("633518747164", "2026-12-01", 669.85, None), *FakeClient.receipts]
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    assert events == [{"apartment": "Ap. 12", "receipt": "633518747164", "date": "2026-12-01", "amount": 669.85}]

    # The same receipts again: nothing new.
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    assert len(events) == 1

    # A portal that suddenly lists many unknown receipts announces a handful at most.
    FakeClient.receipts = [EblocReceipt(f"9{number}", "2026-12-02", 2.0, None) for number in range(20)]
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    assert len(events) == 1 + ebloc.MAX_PAYMENT_EVENTS


async def test_a_refused_password_raises_an_issue_and_leaves_casa_ui_running(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    entry = await setup_casaui(subentries_data=[apartment_subentry(password="old")])

    assert entry.state is ConfigEntryState.LOADED
    assert hass.states.get("sensor.date_client").state == "unavailable"
    (subentry_id,) = entry.subentries
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"ebloc_auth_{subentry_id}") is not None

    # A new password, through the subentry's reconfigure step, clears it.
    result = await entry.start_subentry_reconfigure_flow(hass, subentry_id)
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {"username": "andrei@example.com", "password": "secret"}
    )
    assert result["type"] is FlowResultType.ABORT and result["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert hass.states.get("sensor.date_client").state == "420.41"
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"ebloc_auth_{subentry_id}") is None


async def test_settings_add_change_and_remove_an_apartment(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client
) -> None:
    entry = await setup_casaui()
    client = await hass_ws_client(hass)

    await client.send_json_auto_id({"type": "casaui/ebloc/list"})
    assert (await client.receive_json())["result"] == {"accounts": []}

    await client.send_json_auto_id(
        {"type": "casaui/ebloc/apartments", "username": "andrei@example.com", "password": "wrong"}
    )
    answer = await client.receive_json()
    assert answer["success"] is False and answer["error"]["message"] == "invalid_auth"

    await client.send_json_auto_id(
        {"type": "casaui/ebloc/apartments", "username": "andrei@example.com", "password": "secret"}
    )
    assert (await client.receive_json())["result"]["apartments"] == [
        {"key": "1024_12", "title": "Ap. 12", "added": False},
        {"key": "2048_7", "title": "Ap. 7", "added": False},
    ]

    await client.send_json_auto_id(
        {"type": "casaui/ebloc/add", "username": "andrei@example.com", "password": "secret", "apartment": "1024_12"}
    )
    subentry_id = (await client.receive_json())["result"]["subentry_id"]
    await hass.async_block_till_done()
    assert hass.states.get("sensor.date_client").state == "420.41"

    await client.send_json_auto_id(
        {"type": "casaui/ebloc/add", "username": "andrei@example.com", "password": "secret", "apartment": "1024_12"}
    )
    assert (await client.receive_json())["error"]["message"] == "already_configured"

    await client.send_json_auto_id({"type": "casaui/ebloc/list"})
    (account,) = (await client.receive_json())["result"]["accounts"]
    assert account["subentry_id"] == subentry_id
    assert account["status"] == "ok" and account["amount_due"] == 420.41 and account["meters"] == 1
    assert "sensor.date_client" in account["entity_ids"]

    await client.send_json_auto_id(
        {"type": "casaui/ebloc/update", "subentry_id": subentry_id, "username": "andrei@example.com", "password": "nope"}
    )
    assert (await client.receive_json())["error"]["message"] == "invalid_auth"
    FakeClient.password = "new"
    try:
        await client.send_json_auto_id(
            {"type": "casaui/ebloc/update", "subentry_id": subentry_id, "username": "andrei@example.com", "password": "new"}
        )
        assert (await client.receive_json())["success"] is True
        await hass.async_block_till_done()
        assert entry.subentries[subentry_id].data["password"] == "new"
    finally:
        FakeClient.password = "secret"

    await client.send_json_auto_id({"type": "casaui/ebloc/remove", "subentry_id": subentry_id})
    assert (await client.receive_json())["success"] is True
    await hass.async_block_till_done()
    assert entry.subentries == {}
    assert hass.states.get("sensor.date_client") is None


async def test_a_member_cannot_manage_e_bloc(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client, member_token: str
) -> None:
    await setup_casaui()
    client = await hass_ws_client(hass, member_token)
    await client.send_json_auto_id({"type": "casaui/ebloc/list"})
    assert (await client.receive_json())["error"]["code"] == "unauthorized"
