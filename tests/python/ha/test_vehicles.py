"""The cars' papers: kept from Settings, shown as sensors, and reminded each morning.

casaui.notify is replaced by a recorder, so these tests are about what is
sent and when, not about the phones.
"""

from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING, Any

import pytest

from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import device_registry as dr, entity_registry as er

from custom_components.casaui import vehicles
from custom_components.casaui.const import DOMAIN
from custom_components.casaui.vehicles import reminder_bucket, reminder_text

if TYPE_CHECKING:
    from conftest import SetupCasaUi

pytestmark = pytest.mark.freeze_time("2026-12-04T08:00:00+00:00", real_asyncio=True)


async def ask(client: Any, message: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=30)


def car(**documents: str | None) -> dict[str, Any]:
    return {
        "type": "casaui/vehicles/save",
        "name": "Dacia",
        "plate": "b 123-abc",
        "vin": "uu1abc12345678901",
        "reminders": True,
        "documents": {kind: {"expires": expires} for kind, expires in documents.items()},
    }


def record_notify(hass: HomeAssistant) -> list[dict[str, Any]]:
    """What casaui.notify is asked to send, in place of the real action (after the setup)."""
    calls: list[dict[str, Any]] = []

    async def recording(call: ServiceCall) -> None:
        calls.append(dict(call.data))

    hass.services.async_register(DOMAIN, "notify", recording)
    return calls


def test_the_thresholds_and_the_words() -> None:
    assert [reminder_bucket(days) for days in (45, 31, 30, 8, 7, 2, 1, 0, -1, -300)] == [
        None, None, 30, 30, 7, 7, 1, 0, -1, -1,
    ]  # fmt: skip
    vehicle = {"name": "Dacia", "plate": "B123ABC"}
    assert reminder_text("rovinieta", vehicle, date(2026, 12, 11), 7) == (
        "Rovinieta expiră în 7 zile",
        "Dacia (B 123 ABC) · data de expirare: 11 decembrie 2026.",
    )
    assert reminder_text("itp", vehicle, date(2027, 1, 3), 30)[0] == "ITP-ul expiră în 30 de zile"
    assert reminder_text("rca", vehicle, date(2026, 12, 5), 1)[0] == "Polița RCA expiră mâine"
    assert reminder_text("extinctor", vehicle, date(2026, 12, 1), -3)[0] == "Extinctorul a expirat"


async def test_a_car_is_kept_shown_and_removed(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client, hass_storage: dict[str, Any]
) -> None:
    entry = await setup_casaui()
    client = await hass_ws_client(hass)

    reply = await ask(client, car(rovinieta="2027-06-01", rca="2026-12-20", itp=None))
    assert reply["success"], reply
    vehicle_id = reply["result"]["vehicle_id"]
    await hass.async_block_till_done()

    state = hass.states.get("sensor.b123abc_rovinieta")
    assert state is not None and state.state == "2027-06-01"
    assert state.attributes["days_left"] == 179
    assert state.attributes["plate"] == "B 123 ABC"
    assert hass.states.get("sensor.b123abc_rca").state == "2026-12-20"
    assert hass.states.get("sensor.b123abc_itp") is None

    listed = (await ask(client, {"type": "casaui/vehicles/list"}))["result"]["vehicles"]
    assert listed[0]["vehicle_id"] == vehicle_id
    assert listed[0]["plate"] == "B123ABC" and listed[0]["vin"] == "UU1ABC12345678901"
    assert listed[0]["documents"]["rca"] == {
        "expires": "2026-12-20", "note": "", "days_left": 16, "entity_id": "sensor.b123abc_rca",
    }  # fmt: skip
    assert hass_storage[vehicles.STORAGE_KEY]["data"]["vehicles"][0]["plate"] == "B123ABC"

    # The same plate twice is refused; a date that is not one too.
    assert (await ask(client, car(rca="2027-01-01")))["error"]["code"] == "already_configured"
    assert (await ask(client, {**car(rca="2027-02-30"), "plate": "SJ12XYZ"}))["success"] is False

    # The RCA taken away loses its sensor; the ITP given a date gets one.
    message = {**car(rovinieta="2027-06-01", itp="2027-03-10"), "vehicle_id": vehicle_id}
    assert (await ask(client, message))["success"]
    await hass.async_block_till_done()
    assert hass.states.get("sensor.b123abc_rca") is None
    assert er.async_get(hass).async_get_entity_id("sensor", DOMAIN, f"casaui_vehicle_{vehicle_id}_rca") is None
    assert hass.states.get("sensor.b123abc_itp").state == "2027-03-10"

    assert (await ask(client, {"type": "casaui/vehicles/remove", "vehicle_id": vehicle_id}))["success"]
    await hass.async_block_till_done()
    assert hass.states.get("sensor.b123abc_rovinieta") is None
    assert not [
        device
        for device in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id)
        if (DOMAIN, f"vehicle_{vehicle_id}") in device.identifiers
    ]
    assert (await ask(client, {"type": "casaui/vehicles/list"}))["result"]["vehicles"] == []


async def test_reminders_go_once_per_threshold(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client
) -> None:
    await setup_casaui()
    sent = record_notify(hass)
    client = await hass_ws_client(hass)
    # Today is December 4: the RCA is 6 days off, the vignette long past, the ITP far.
    reply = await ask(client, car(rca="2026-12-10", rovinieta="2026-01-01", itp="2027-09-01"))
    await hass.async_block_till_done()
    manager = vehicles.manager_of(hass)

    assert await manager.async_send_reminders() == 2
    titles = sorted(call["title"] for call in sent)
    assert titles == ["Polița RCA expiră în 6 zile", "Rovinieta a expirat"]
    rca = next(call for call in sent if call["title"].startswith("Polița RCA"))
    assert rca["page"] == "masina"
    assert rca["entity_id"] == "sensor.b123abc_rca"
    assert rca["message"] == "Dacia (B 123 ABC) · data de expirare: 10 decembrie 2026."

    # The same morning again, or a restart: nothing new.
    assert await manager.async_send_reminders() == 0

    # A new date starts over; reminders turned off send nothing but are still counted.
    vehicle_id = reply["result"]["vehicle_id"]
    message = {**car(rca="2026-12-05"), "vehicle_id": vehicle_id, "reminders": False}
    assert (await ask(client, message))["success"]
    assert await manager.async_send_reminders() == 0
    assert len(sent) == 2


async def test_a_member_cannot_see_the_cars(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_ws_client, member_token: str
) -> None:
    await setup_casaui()
    client = await hass_ws_client(hass, member_token)
    for message in ({"type": "casaui/vehicles/list"}, car(rca="2027-01-01")):
        reply = await ask(client, message)
        assert reply["success"] is False
        assert reply["error"]["code"] == "unauthorized"
