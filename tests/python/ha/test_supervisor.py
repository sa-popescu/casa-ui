"""Casa UI's supervisor inside Home Assistant (custom_components/casaui/supervisor.py).

Its rules are tested in the plain layer (test_supervisor_rules.py); here, that
it reloads a failed entry and journals it, that an assistant's report lands in
the same journal, and that only an administrator reads or changes it.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant

from custom_components.casaui import supervisor as supervisor_module
from custom_components.casaui.const import DOMAIN
from custom_components.casaui.supervisor import supervisor_of


@pytest.fixture(autouse=True)
def no_settling() -> Any:
    with patch.object(supervisor_module, "SETTLE_SECONDS", 0):
        yield


async def test_a_failed_entry_is_reloaded_and_journaled(hass: HomeAssistant, casaui_entry: MockConfigEntry) -> None:
    broken = MockConfigEntry(domain="tapo", title="Tapo", state=ConfigEntryState.SETUP_ERROR)
    broken.add_to_hass(hass)
    supervisor = supervisor_of(hass)
    supervisor._first_failed[broken.entry_id] = datetime.now(UTC) - timedelta(hours=1)
    reloaded: list[str] = []

    async def reload(entry_id: str) -> bool:
        reloaded.append(entry_id)
        broken.mock_state(hass, ConfigEntryState.LOADED)
        return True

    with patch.object(hass.config_entries, "async_reload", reload):
        rows = await supervisor.async_run()

    assert reloaded == [broken.entry_id]
    fixes = [row for row in rows if row["kind"] == "reloaded"]
    assert fixes and fixes[0]["outcome"] == "fixed" and fixes[0]["subject"] == "Tapo"
    assert supervisor.memory.reloads[broken.entry_id]
    assert supervisor.journal[0]["id"] == rows[-1]["id"]


async def test_an_assistant_reports_into_the_same_journal(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, hass_ws_client: WebSocketGenerator
) -> None:
    answer = await hass.services.async_call(
        DOMAIN,
        "supervisor_report",
        {"title": "Am repornit Gree", "message": "Nu răspundea; l-am reîncărcat.", "notify": False},
        blocking=True,
        return_response=True,
    )

    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "casaui/ha/supervisor"})
    reply = await client.receive_json()
    assert reply["success"]
    row = reply["result"]["journal"][0]
    assert row["id"] == answer["id"]
    assert (row["source"], row["kind"], row["outcome"], row["title"]) == ("ai", "ai", "fixed", "Am repornit Gree")

    await client.send_json_auto_id({"type": "casaui/ha/supervisor_set", "enabled": False, "ignore": "abc"})
    reply = await client.receive_json()
    assert reply["result"]["enabled"] is False
    assert reply["result"]["ignored"] == [{"entry_id": "abc", "title": "abc"}]


@pytest.mark.parametrize(
    "message",
    [
        {"type": "casaui/ha/supervisor"},
        {"type": "casaui/ha/supervisor_set", "enabled": False},
        {"type": "casaui/ha/supervisor_run"},
        {"type": "casaui/ha/supervisor_clear"},
    ],
)
async def test_a_member_is_refused(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    hass_ws_client: WebSocketGenerator,
    member_token: str,
    message: dict[str, Any],
) -> None:
    client = await hass_ws_client(hass, member_token)
    await client.send_json_auto_id(message)
    reply = await client.receive_json()
    assert not reply["success"]
    assert reply["error"]["code"] == "unauthorized"


async def test_the_ai_is_asked_about_a_new_error_and_its_action_is_run(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    from homeassistant.core import ServiceCall, SupportsResponse

    asked: list[dict[str, Any]] = []
    reloads: list[str] = []

    async def generate(call: ServiceCall) -> dict[str, Any]:
        asked.append(dict(call.data))
        return {"conversation_id": "c", "data": {"summary": "Automatizările nu se încărcau; le-am reîncărcat.", "action": "reload_automations"}}

    async def reload_automations(call: ServiceCall) -> None:
        reloads.append("automation")

    hass.services.async_register("ai_task", "generate_data", generate, supports_response=SupportsResponse.ONLY)
    hass.services.async_register("automation", "reload", reload_automations)
    hass.states.async_set("ai_task.google_ai_task", "unknown")
    error = {"name": "homeassistant.components.automation", "level": "ERROR", "message": "Invalid config", "source": "a.py:1"}

    with patch.object(supervisor_module, "_log_rows", return_value=[error]):
        rows = await supervisor_of(hass).async_run()

    assert asked and asked[0]["entity_id"] == "ai_task.google_ai_task"
    assert "Invalid config" in asked[0]["instructions"]
    assert reloads == ["automation"]
    ai = [row for row in rows if row["kind"] == "ai_fix"]
    assert ai and ai[0]["outcome"] == "fixed" and ai[0]["source"] == "ai"
    assert supervisor_of(hass).answer()["ai"]["active"] == "ai_task.google_ai_task"
