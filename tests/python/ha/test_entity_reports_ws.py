"""casaui/entity/last_reported: when the entities on screen last reported.

The page shows "Synced 12 minutes ago" under a reading. Home Assistant keeps
the moment on the state (last_reported) but leaves it out of the state stream,
so the integration answers it. These tests are about what it answers: the time
of the last report, a repeated value included, nothing for an unknown entity,
and a refusal for a call outside 1 to 50 distinct entity ids.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.casaui.entity_reports import (
    LAST_REPORTED_TYPE,
    MAX_ENTITIES,
    async_register_entity_reports,
)

ANSWER_WITHIN = 30
SENSOR = "sensor.bedroom_temperature"


async def client_for(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> MockHAClientWebSocket:
    assert await async_setup_component(hass, "websocket_api", {})
    async_register_entity_reports(hass)
    return await hass_ws_client(hass)


async def ask(client: MockHAClientWebSocket, entity_ids: Any) -> dict[str, Any]:
    await client.send_json_auto_id({"type": LAST_REPORTED_TYPE, "entity_ids": entity_ids})
    return await client.receive_json(timeout=ANSWER_WITHIN)


async def test_answers_the_last_report_a_repeated_value_included(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, freezer: FrozenDateTimeFactory
) -> None:
    # The client connects first, at the real now. Its access token is issued
    # at the real now and lives 30 minutes, so a clock moved before or two
    # hours past it turns the login away (auth_invalid). Once in, the
    # connection stays in, and the clock can move.
    client = await client_for(hass, hass_ws_client)
    changed = dt_util.utcnow().replace(microsecond=0)
    reported_at = changed + timedelta(hours=2)
    freezer.move_to(changed)
    hass.states.async_set(SENSOR, "22.5", {"unit_of_measurement": "°C"})
    # Two hours on, the sensor wakes and finds the room as it was.
    freezer.move_to(reported_at)
    hass.states.async_set(SENSOR, "22.5", {"unit_of_measurement": "°C"})

    reply = await ask(client, [SENSOR, "sensor.not_there"])

    assert reply["success"], reply
    reported = reply["result"]["last_reported"]
    # Only the entity that exists, at the second report, not at the change.
    assert list(reported) == [SENSOR]
    assert datetime.fromisoformat(reported[SENSOR]) == reported_at
    state = hass.states.get(SENSOR)
    assert state is not None
    assert state.last_changed == changed


async def test_refuses_a_call_outside_one_to_fifty_distinct_entities(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
) -> None:
    client = await client_for(hass, hass_ws_client)
    too_many = [f"sensor.s{number}" for number in range(MAX_ENTITIES + 1)]
    for entity_ids in ([], too_many, [SENSOR, SENSOR], ["not an entity id"], "sensor.a"):
        reply = await ask(client, entity_ids)
        assert not reply["success"], entity_ids
        assert reply["error"]["code"] == "invalid_format", entity_ids
