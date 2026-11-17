"""When the appliances' consumables were last replaced, over the websocket.

casaui/consumables/replaced is the one thing in Casa UI's shared state that
a member of the house may change: the date a filter, the water or the sand
of one device was replaced. These tests pin who may use it (an
administrator, Sam the member, never the read-only user), what it refuses
(a device Home Assistant does not have, a malformed id, a date in the
future or too far back, too many consumables), undo, what lands in
.storage/casaui_consumables, what is read back at start, and the sensor
every screen reads the dates from.
"""

from __future__ import annotations

import copy
from typing import TYPE_CHECKING, Any

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.setup import async_setup_component

from custom_components.casaui.consumables import STORAGE_KEY, async_register_consumables

if TYPE_CHECKING:
    from pytest_homeassistant_custom_component.common import MockConfigEntry as Entry

NOW = "2026-11-17T10:00:00+00:00"
pytestmark = pytest.mark.freeze_time(NOW, real_asyncio=True)

ANSWER_WITHIN = 30
SENSOR = "sensor.casa_ui_consumables"


async def ask(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=ANSWER_WITHIN)


async def answered(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    reply = await ask(client, message)
    assert reply["success"], f"refused: {reply['error']}"
    return reply["result"]


async def refused(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, str]:
    reply = await ask(client, message)
    assert not reply["success"], f"answered: {reply['result']}"
    return reply["error"]


def replaced(device_id: str, consumable_id: str = "filter", **fields: Any) -> dict[str, Any]:
    return {"type": "casaui/consumables/replaced", "device_id": device_id, "consumable_id": consumable_id, **fields}


def stored(hass_storage: dict[str, Any]) -> dict[str, Any]:
    return copy.deepcopy(hass_storage[STORAGE_KEY]["data"]["devices"])


@pytest.fixture
async def humidifier(hass: HomeAssistant) -> str:
    """A device in Home Assistant's registry, as an integration made it."""
    entry = MockConfigEntry(domain="vesync")
    entry.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(config_entry_id=entry.entry_id, identifiers={("vesync", "lv600s")}, name="LV600S")
    return device.id


@pytest.fixture
async def consumables(hass: HomeAssistant) -> None:
    """The store and the two commands, without the config entry."""
    assert await async_setup_component(hass, "websocket_api", {})
    await async_register_consumables(hass)


@pytest.fixture
async def member(hass: HomeAssistant, consumables: None, hass_ws_client: WebSocketGenerator, member_token: str) -> MockHAClientWebSocket:
    return await hass_ws_client(hass, member_token)


@pytest.fixture
async def admin(hass: HomeAssistant, consumables: None, hass_ws_client: WebSocketGenerator) -> MockHAClientWebSocket:
    return await hass_ws_client(hass)


# ── Who may say a consumable was replaced ────────────────────────────────────


async def test_a_member_says_a_filter_was_replaced_now(
    member: MockHAClientWebSocket, humidifier: str, member_user: MockUser, hass_storage: dict[str, Any]
) -> None:
    result = await answered(member, replaced(humidifier))
    assert result == {"device_id": humidifier, "consumable_id": "filter", "replaced": {"at": NOW, "by": member_user.name}}
    assert stored(hass_storage) == {humidifier: {"filter": {"at": NOW, "by": "Sam", "previous": None}}}


async def test_the_read_only_user_may_only_look(
    hass: HomeAssistant, consumables: None, hass_ws_client: WebSocketGenerator, hass_read_only_access_token: str, humidifier: str, hass_storage: dict[str, Any]
) -> None:
    read_only = await hass_ws_client(hass, hass_read_only_access_token)
    assert (await refused(read_only, replaced(humidifier)))["code"] == "unauthorized"
    assert STORAGE_KEY not in hass_storage


async def test_only_an_administrator_forgets_a_consumable(
    admin: MockHAClientWebSocket, member: MockHAClientWebSocket, humidifier: str, hass_storage: dict[str, Any]
) -> None:
    await answered(member, replaced(humidifier))
    forget = {"type": "casaui/consumables/forget", "device_id": humidifier, "consumable_id": "filter"}
    assert (await refused(member, forget))["code"] == "unauthorized"
    assert await answered(admin, forget) == {"forgotten": True}
    assert stored(hass_storage) == {}
    assert await answered(admin, forget) == {"forgotten": False}


# ── What it refuses ──────────────────────────────────────────────────────────


async def test_refuses_a_device_home_assistant_does_not_have(member: MockHAClientWebSocket, hass_storage: dict[str, Any]) -> None:
    assert (await refused(member, replaced("no-such-device")))["code"] == "not_found"
    assert STORAGE_KEY not in hass_storage


@pytest.mark.parametrize("consumable_id", ["", "Filter", "filter-1", "a" * 25, "../x", "filter\n"])
async def test_refuses_a_malformed_consumable_id(member: MockHAClientWebSocket, humidifier: str, consumable_id: str) -> None:
    assert (await refused(member, replaced(humidifier, consumable_id)))["code"] == "invalid_format"


@pytest.mark.parametrize(
    ("at", "kept"),
    [
        ("2026-05-14T08:30:00+00:00", "2026-05-14T08:30:00+00:00"),
        ("2026-11-17T12:00:00+02:00", "2026-11-17T10:00:00+00:00"),
    ],
)
async def test_takes_a_replacement_dated_earlier(member: MockHAClientWebSocket, humidifier: str, at: str, kept: str) -> None:
    assert (await answered(member, replaced(humidifier, at=at)))["replaced"]["at"] == kept


@pytest.mark.parametrize("at", ["2026-11-18T10:00:00+00:00", "2024-11-01T10:00:00+00:00", "2026-05-14T08:30:00", "yesterday"])
async def test_refuses_a_date_in_the_future_too_old_without_a_time_zone_or_not_a_date(
    member: MockHAClientWebSocket, humidifier: str, at: str, hass_storage: dict[str, Any]
) -> None:
    assert (await refused(member, replaced(humidifier, at=at)))["code"] == "invalid_format"
    assert STORAGE_KEY not in hass_storage


async def test_keeps_at_most_twelve_consumables_per_device(member: MockHAClientWebSocket, humidifier: str) -> None:
    for index in range(12):
        await answered(member, replaced(humidifier, f"part_{index}"))
    assert (await refused(member, replaced(humidifier, "part_12")))["code"] == "invalid_format"
    # One already kept may still be replaced again.
    await answered(member, replaced(humidifier, "part_3"))


# ── Undo ─────────────────────────────────────────────────────────────────────


async def test_undo_puts_back_the_date_before(
    admin: MockHAClientWebSocket, member: MockHAClientWebSocket, humidifier: str, hass_storage: dict[str, Any]
) -> None:
    await answered(admin, replaced(humidifier, at="2026-05-14T08:30:00+00:00"))
    await answered(member, replaced(humidifier))
    result = await answered(member, replaced(humidifier, undo=True))
    assert result["replaced"]["at"] == "2026-05-14T08:30:00+00:00"
    assert stored(hass_storage)[humidifier]["filter"]["previous"] is None
    # Undone once more, nothing is left: it was the first date it had.
    assert (await answered(member, replaced(humidifier, undo=True)))["replaced"] is None
    assert stored(hass_storage) == {}
    assert (await refused(member, replaced(humidifier, undo=True)))["code"] == "not_found"


# ── The file ─────────────────────────────────────────────────────────────────


async def test_reads_back_what_was_kept_and_leaves_out_what_is_not_its_own(
    hass: HomeAssistant, hass_storage: dict[str, Any], hass_ws_client: WebSocketGenerator, humidifier: str
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": 1,
        "minor_version": 1,
        "key": STORAGE_KEY,
        "data": {
            "devices": {
                humidifier: {
                    "filter": {"at": "2026-05-14T08:30:00+00:00", "by": "Andreea", "previous": None},
                    "Bad Id": {"at": "2026-05-14T08:30:00+00:00", "by": "x"},
                    "water": {"at": "not a date", "by": "x"},
                },
                "other": "not consumables",
            }
        },
    }
    assert await async_setup_component(hass, "websocket_api", {})
    await async_register_consumables(hass)
    client = await hass_ws_client(hass)
    await answered(client, replaced(humidifier, "water"))
    assert stored(hass_storage) == {
        humidifier: {
            "filter": {"at": "2026-05-14T08:30:00+00:00", "by": "Andreea", "previous": None},
            "water": {"at": NOW, "by": "Mock User", "previous": None},
        }
    }


# ── The sensor every screen reads ────────────────────────────────────────────


async def test_the_sensor_says_every_replacement_as_it_happens(
    hass: HomeAssistant, casaui_entry: Entry, hass_ws_client: WebSocketGenerator, member_token: str, humidifier: str
) -> None:
    state = hass.states.get(SENSOR)
    assert state is not None
    assert state.state == "unknown"
    assert state.attributes["replaced"] == {}
    member = await hass_ws_client(hass, member_token)
    await answered(member, replaced(humidifier, at="2026-05-14T08:30:00+00:00"))
    await hass.async_block_till_done()
    state = hass.states.get(SENSOR)
    assert state.state == "2026-05-14T08:30:00+00:00"
    assert state.attributes["replaced"] == {humidifier: {"filter": {"at": "2026-05-14T08:30:00+00:00", "by": "Sam"}}}
