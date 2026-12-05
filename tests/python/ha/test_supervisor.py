"""Casa UI's supervisor inside Home Assistant (custom_components/casaui/supervisor.py).

Its rules are tested in the plain layer (test_supervisor_rules.py); here, that
it reloads a failed entry and journals it, that an assistant's report lands in
the same journal, and that only an administrator reads or changes it.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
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
        {"type": "casaui/ha/supervisor_undo", "row_id": "0123456789abcdef"},
        {"type": "casaui/ha/supervisor_ask", "message": "Rezolvă erorile"},
        {"type": "casaui/ha/supervisor_chat_clear"},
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


def _ai(hass: HomeAssistant, answers: list[dict[str, Any]], gate: Any = None) -> list[dict[str, Any]]:
    """An ai_task service answering `answers` in turn (each once `gate`, an
    asyncio.Event, is set, when there is one); answers what it was asked."""
    from homeassistant.core import ServiceCall, SupportsResponse

    asked: list[dict[str, Any]] = []

    async def generate(call: ServiceCall) -> dict[str, Any]:
        if gate is not None:
            await gate.wait()
        asked.append(dict(call.data))
        return {"conversation_id": "c", "data": answers[min(len(asked), len(answers)) - 1]}

    hass.services.async_register("ai_task", "generate_data", generate, supports_response=SupportsResponse.ONLY)
    hass.states.async_set("ai_task.google_ai_task", "unknown")
    return asked


async def test_the_ai_is_asked_about_a_new_error_and_its_action_is_run_then_checked(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    from homeassistant.core import ServiceCall

    asked = _ai(hass, [{"summary": "Automatizările nu se încărcau; le-am reîncărcat.", "action": "reload_yaml", "target": "automation"}])
    reloads: list[str] = []

    async def reload_automations(call: ServiceCall) -> None:
        reloads.append("automation")

    hass.services.async_register("automation", "reload", reload_automations)
    error = {"name": "homeassistant.components.automation", "level": "ERROR", "message": "Invalid config", "source": "a.py:1", "count": 3}
    supervisor = supervisor_of(hass)

    with patch.object(supervisor_module, "_log_rows", return_value=[error]):
        rows = await supervisor.async_run()

    assert asked and asked[0]["entity_id"] == "ai_task.google_ai_task"
    assert "Invalid config" in asked[0]["instructions"]
    assert reloads == ["automation"]
    ai = [row for row in rows if row["kind"] == "ai_fix"]
    assert ai and ai[0]["outcome"] == "reported" and ai[0]["source"] == "ai"
    issue = supervisor.memory.issues[ai[0]["issue"]]
    assert issue["status"] == "fixing"
    assert supervisor.answer()["ai"]["active"] == "ai_task.google_ai_task"

    # A quarter of an hour later the error has not repeated: fixed.
    issue["last_active"] = (datetime.now(UTC) - timedelta(minutes=21)).isoformat()
    issue["acted_at"] = (datetime.now(UTC) - timedelta(minutes=20)).isoformat()
    supervisor.memory.ai_calls.clear()
    with patch.object(supervisor_module, "_log_rows", return_value=[error]):
        rows = await supervisor.async_run()
    assert [row["kind"] for row in rows] == ["ai_verified"]
    assert rows[0]["outcome"] == "fixed" and issue["status"] == "fixed"


async def test_the_ai_edits_a_yaml_file_with_a_backup_and_it_can_be_undone(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, hass_ws_client: WebSocketGenerator, tmp_path: Any
) -> None:
    from homeassistant.core import ServiceCall

    hass.config.config_dir = str(tmp_path)
    old = "- id: '17'\n  alias: Telecomandă\n  triggers:\n  - device_id: 791ec5a968d3534407ab3ef97f17bfdb\n    domain: zha\n"
    (tmp_path / "automations.yaml").write_text(old)
    asked = _ai(
        hass,
        [
            {
                "summary": "Telecomanda folosea vechiul ZHA; am mutat-o pe MQTT.",
                "action": "edit_config",
                "path": "automations.yaml",
                "find": "    domain: zha",
                "replace": "    domain: mqtt",
            }
        ],
    )
    reloads: list[str] = []

    async def reload_automations(call: ServiceCall) -> None:
        reloads.append("automation")

    hass.services.async_register("automation", "reload", reload_automations)
    error = {
        "name": "homeassistant.components.automation.telecomanda",
        "level": "ERROR",
        "message": "Got error 'Unable to get zha device 791ec5a968d3534407ab3ef97f17bfdb' when setting up triggers",
        "source": "a.py:1",
        "count": 1,
    }
    supervisor = supervisor_of(hass)

    with (
        patch.object(supervisor_module, "_log_rows", return_value=[error]),
        patch.object(supervisor_module, "check_configuration", return_value=[]),
    ):
        rows = await supervisor.async_run()

    assert "File automations.yaml" in asked[0]["instructions"]
    assert (tmp_path / "automations.yaml").read_text() == old.replace("domain: zha", "domain: mqtt")
    assert reloads == ["automation"]
    fix = next(row for row in rows if row["kind"] == "ai_fix")
    assert "+     domain: mqtt" in fix["detail"]

    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "casaui/ha/supervisor"})
    reply = await client.receive_json()
    public = next(row for row in reply["result"]["journal"] if row["id"] == fix["id"])
    assert public["undoable"] is True and "undo" not in public

    await client.send_json_auto_id({"type": "casaui/ha/supervisor_undo", "row_id": fix["id"]})
    reply = await client.receive_json()
    assert reply["success"], reply
    assert (tmp_path / "automations.yaml").read_text() == old
    assert reply["result"]["journal"][0]["kind"] == "undone"
    assert supervisor.memory.issues[fix["issue"]]["status"] == "advised"

    await client.send_json_auto_id({"type": "casaui/ha/supervisor_undo", "row_id": fix["id"]})
    reply = await client.receive_json()
    assert not reply["success"] and reply["error"]["code"] == "not_undoable"


async def test_an_edit_the_configuration_check_refuses_is_put_back(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, tmp_path: Any
) -> None:
    hass.config.config_dir = str(tmp_path)
    old = "- id: '17'\n  triggers:\n  - entity_id: sensor.vechi\n"
    (tmp_path / "automations.yaml").write_text(old)
    _ai(hass, [{"summary": "x", "action": "edit_config", "path": "automations.yaml", "find": "sensor.vechi", "replace": "sensor.nou: ["}])
    error = {"name": "homeassistant.components.automation.x", "level": "ERROR", "message": "sensor.vechi is unknown", "source": "a", "count": 1}
    checks = iter([[], ["automation: broken"]])

    async def check(_hass: HomeAssistant) -> list[str]:
        return next(checks)

    with (
        patch.object(supervisor_module, "_log_rows", return_value=[error]),
        patch.object(supervisor_module, "check_configuration", check),
    ):
        rows = await supervisor_of(hass).async_run()

    assert (tmp_path / "automations.yaml").read_text() == old
    fix = next(row for row in rows if row["kind"] == "ai_fix")
    assert fix["outcome"] == "failed" and "configuration check failed" in fix["detail"]


async def test_the_ai_may_disable_only_an_entity_nothing_uses(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, tmp_path: Any
) -> None:
    from homeassistant.helpers import entity_registry as er

    registry = er.async_get(hass)
    registry.async_get_or_create("sensor", "rest", "broken", suggested_object_id="broken_feed")
    hass.states.async_set("sensor.broken_feed", "unknown")
    asked = _ai(hass, [{"summary": "Senzorul vechi dă doar erori; l-am oprit.", "action": "disable_entity", "target": "sensor.broken_feed"}])
    error = {
        "name": "homeassistant.components.rest.sensor",
        "level": "ERROR",
        "message": "Error parsing value for sensor.broken_feed: 'value_json' is undefined",
        "source": "rest",
        "count": 2000,
    }

    with patch.object(supervisor_module, "_log_rows", return_value=[error]):
        rows = await supervisor_of(hass).async_run()

    assert "disable_entity" in asked[0]["instructions"]
    assert registry.async_get("sensor.broken_feed").disabled_by is er.RegistryEntryDisabler.USER
    fix = next(row for row in rows if row["kind"] == "ai_fix")
    assert fix["undo"] == {"type": "entity", "entity_id": "sensor.broken_feed"}


async def test_an_entity_a_casa_ui_page_uses_is_never_offered_for_disabling(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    from homeassistant.helpers import entity_registry as er

    registry = er.async_get(hass)
    registry.async_get_or_create("sensor", "rest", "bebe", suggested_object_id="bebe")
    registry.async_get_or_create("sensor", "rest", "spare", suggested_object_id="spare")
    # A camera may be cast to the TV, which no store shows: never offered.
    registry.async_get_or_create("camera", "tapo_control", "direct", suggested_object_id="cam_direct")
    storage = Path(hass.config.config_dir) / ".storage"
    storage.mkdir(exist_ok=True)
    (storage / "casaui_modes").write_text('{"data": {"sensors": ["sensor.bebe"]}}')
    # The journal names both; that is not a use.
    (storage / "casaui.supervisor").write_text('{"data": {"journal": ["sensor.bebe sensor.spare"]}}')

    free = await supervisor_of(hass)._disable_candidates(
        ["sensor.bebe", "sensor.spare", "sensor.unknown", "camera.cam_direct"]
    )

    assert free == frozenset({"sensor.spare"})



GREE_ERROR = {
    "name": "custom_components.gree_custom",
    "level": "ERROR",
    "message": "Error setting up device f4911e3f3505",
    "source": "custom_components/gree_custom/__init__.py:240",
    "count": 4,
}
TEMPLATE_WARNING = {
    "name": "homeassistant.helpers.template.extensions.devices",
    "level": "WARNING",
    "message": "A template reads device attribute 'config_entries', which is deprecated",
    "source": "helpers/template/extensions/devices.py:167",
    "count": 1,
}


async def test_the_owner_writes_to_the_ai_and_it_works_on_what_the_question_is_about(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, hass_ws_client: WebSocketGenerator
) -> None:
    import asyncio

    from homeassistant.core import ServiceCall

    gate = asyncio.Event()
    asked = _ai(
        hass,
        [
            {"reply": "Aerul Gree nu răspunde; mă uit la el.", "fix": "1"},
            {"summary": "Am reîncărcat automatizările.", "action": "reload_yaml", "target": "automation"},
        ],
        gate,
    )
    reloads: list[str] = []

    async def reload_automations(call: ServiceCall) -> None:
        reloads.append("automation")

    hass.services.async_register("automation", "reload", reload_automations)
    supervisor = supervisor_of(hass)
    client = await hass_ws_client(hass)

    with patch.object(supervisor_module, "_log_rows", return_value=[TEMPLATE_WARNING, GREE_ERROR]):
        await client.send_json_auto_id({"type": "casaui/ha/supervisor_ask", "message": "  Uită-te acum la aer  "})
        reply = await client.receive_json()
        assert reply["success"], reply
        assert reply["result"]["asking"] is True
        assert reply["result"]["chat"][-1]["role"] == "person"
        assert reply["result"]["chat"][-1]["text"] == "Uită-te acum la aer"

        await client.send_json_auto_id({"type": "casaui/ha/supervisor_ask", "message": "Și acum?"})
        busy = await client.receive_json()
        assert not busy["success"] and busy["error"]["code"] == "busy"

        gate.set()
        await hass.async_block_till_done(wait_background_tasks=True)

    # The question first, with every problem in the log (the warning too, after the error).
    question = asked[0]["instructions"]
    assert "Uită-te acum la aer" in question
    assert question.index("1. [error] custom_components.gree_custom") < question.index("2. [warning]")
    assert asked[0]["structure"].keys() == {"reply", "fix"}
    # Then the one problem it chose, with the owner's words.
    assert "Error setting up device f4911e3f3505" in asked[1]["instructions"]
    assert "The owner asked you just now" in asked[1]["instructions"]
    assert len(asked) == 2 and reloads == ["automation"]

    await client.send_json_auto_id({"type": "casaui/ha/supervisor"})
    state = (await client.receive_json())["result"]
    assert state["asking"] is False
    answer = state["chat"][-1]
    assert answer["role"] == "ai"
    assert answer["text"].startswith("Aerul Gree nu răspunde; mă uit la el.\n• Am reîncărcat automatizările.")
    fix = next(row for row in state["journal"] if row["kind"] == "ai_fix")
    assert answer["rows"] == [fix["id"]]
    assert supervisor.memory.issues[fix["issue"]]["status"] == "fixing"
    # The warning is not taken up by the looks on their own.
    warning = next(issue for issue in supervisor.memory.issues.values() if issue.get("level") == "WARNING")
    assert warning["status"] == "watching"

    await client.send_json_auto_id({"type": "casaui/ha/supervisor_chat_clear"})
    cleared = await client.receive_json()
    assert cleared["success"] and cleared["result"]["chat"] == []


async def test_fix_now_works_on_every_problem_and_leaves_the_harmless_aside_next_time(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    asked = _ai(
        hass,
        [
            {"summary": "Aerul Gree e fără Wi-Fi; verifică-l.", "action": "none"},
            {"summary": "Televizorul era în standby; inofensiv.", "action": "mute"},
            {"summary": "Avertismentul vine dintr-un șablon rulat o dată.", "action": "mute"},
            {"summary": "Tot fără Wi-Fi.", "action": "none"},
        ],
    )
    supervisor = supervisor_of(hass)
    tv = {"name": "homeassistant.components.androidtv.entity", "level": "ERROR", "message": "ADB timed out", "source": "e.py:70", "count": 2}

    with patch.object(supervisor_module, "_log_rows", return_value=[TEMPLATE_WARNING, tv, GREE_ERROR]):
        await supervisor.async_ask("Rezolvă erorile din jurnal", "fix")
        await hass.async_block_till_done(wait_background_tasks=True)
        # No question to read first: each problem, errors before the warning.
        assert len(asked) == 3
        assert all("Choose exactly ONE action" in item["instructions"] for item in asked)
        assert "f4911e3f3505" in asked[0]["instructions"] and "ADB timed out" in asked[1]["instructions"]
        assert supervisor.chat[-1]["text"].split("\n") == [
            "• Aerul Gree e fără Wi-Fi; verifică-l.",
            "• Televizorul era în standby; inofensiv.",
            "• Avertismentul vine dintr-un șablon rulat o dată.",
        ]

        # Asked again: the two found harmless are only counted.
        await supervisor.async_ask("Rezolvă erorile din jurnal", "fix")
        await hass.async_block_till_done(wait_background_tasks=True)
    assert len(asked) == 4
    lines = supervisor.chat[-1]["text"].split("\n")
    assert lines[0] == "• Tot fără Wi-Fi."
    assert "2" in lines[1]


async def test_a_question_needs_the_ai(hass: HomeAssistant, casaui_entry: MockConfigEntry, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "casaui/ha/supervisor_ask", "message": "Rezolvă"})
    reply = await client.receive_json()
    assert not reply["success"] and reply["error"]["code"] == "no_ai"

    _ai(hass, [{"reply": "x"}])
    supervisor_of(hass).ai_enabled = False
    await client.send_json_auto_id({"type": "casaui/ha/supervisor_ask", "message": "Rezolvă"})
    reply = await client.receive_json()
    assert not reply["success"] and reply["error"]["code"] == "ai_off"

    await client.send_json_auto_id({"type": "casaui/ha/supervisor_ask", "message": "   "})
    reply = await client.receive_json()
    assert not reply["success"] and reply["error"]["code"] == "invalid_format"


async def test_an_integration_whose_device_is_out_of_reach_is_never_reloaded_by_the_ai(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    gree = MockConfigEntry(domain="gree_custom", title="Local-only Devices", state=ConfigEntryState.LOADED)
    gree.add_to_hass(hass)
    tapo = MockConfigEntry(domain="tapo", title="Tapo", state=ConfigEntryState.LOADED)
    tapo.add_to_hass(hass)
    asked = _ai(hass, [{"summary": "Reîncarc Tapo.", "action": "reload_entry", "target": tapo.entry_id}])
    unreachable = {**GREE_ERROR, "message": "Error setting up device f4911e3f3505: Failed to communicate with device '192.168.0.56:7000' after 3 attempts"}
    reloaded: list[str] = []

    async def reload(entry_id: str) -> bool:
        reloaded.append(entry_id)
        return True

    supervisor = supervisor_of(hass)
    with (
        patch.object(supervisor_module, "_log_rows", return_value=[unreachable]),
        patch.object(hass.config_entries, "async_reload", reload),
    ):
        await supervisor.async_ask("Rezolvă erorile din jurnal", "fix")
        await hass.async_block_till_done(wait_background_tasks=True)

    assert len(asked) == 1 and "reload_entry" not in asked[0]["instructions"]
    assert gree.entry_id not in asked[0]["instructions"]
    assert reloaded == []
    fix = supervisor.journal[0]
    assert fix["kind"] == "ai_fix" and "refused" in fix["detail"]
