"""When the sensors Casa UI shows last reported: "Synced 12 minutes ago".

Home Assistant keeps ``last_reported`` on every state, the last time the
device sent a value, the same value included. The state stream the frontend
follows leaves it out, so a battery sensor that wakes every two hours and
finds the room as it was looks silent from the states alone.

casaui/entity/last_reported answers it for 1 to 50 entities, to any
signed-in user, for the entities that user may read. It reads the state
machine only and changes nothing.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv

LAST_REPORTED_TYPE = "casaui/entity/last_reported"
MAX_ENTITIES = 50


def _distinct(values: list[str]) -> list[str]:
    if len(set(values)) != len(values):
        raise vol.Invalid("entity_ids repeats an entity")
    return values


@websocket_api.websocket_command(
    {
        vol.Required("type"): LAST_REPORTED_TYPE,
        vol.Required("entity_ids"): vol.All(
            [cv.entity_id], vol.Length(min=1, max=MAX_ENTITIES), _distinct
        ),
    }
)
@callback
def _ws_last_reported(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Answer {last_reported: {entity_id: ISO time}}; unknown or unreadable entities are left out."""
    permissions = connection.user.permissions
    last_reported: dict[str, str] = {}
    for entity_id in msg["entity_ids"]:
        if not permissions.check_entity(entity_id, POLICY_READ):
            continue
        state = hass.states.get(entity_id)
        if state is None:
            continue
        # last_updated where a Home Assistant older than 2024.3 has no last_reported.
        reported = getattr(state, "last_reported", None) or state.last_updated
        last_reported[entity_id] = reported.isoformat()
    connection.send_result(msg["id"], {"last_reported": last_reported})


def async_register_entity_reports(hass: HomeAssistant) -> None:
    """Register the command, once per start."""
    websocket_api.async_register_command(hass, _ws_last_reported)
