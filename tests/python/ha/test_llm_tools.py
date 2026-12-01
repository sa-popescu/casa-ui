"""Casa UI's diagnostics for an assistant over Model Context Protocol (llm_tools.py).

The "Casa UI diagnostics" LLM API is registered for Home Assistant's Model
Context Protocol Server. Its two tools read the log and the problems, and answer
an administrator only.
"""

from __future__ import annotations

from dataclasses import dataclass
import logging
from typing import Any

from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser

from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import issue_registry as ir, llm
from homeassistant.setup import async_setup_component

from custom_components.casaui.llm_tools import API_ID, async_register_llm_api


def _context(user_id: str | None) -> llm.LLMContext:
    return llm.LLMContext(
        platform="mcp_server", context=Context(user_id=user_id), language="en", assistant="conversation", device_id=None
    )


@dataclass
class Answer:
    data: dict[str, Any]
    error: bool


async def _call(hass: HomeAssistant, user_id: str | None, tool: str) -> Answer:
    # The tool itself, as APIInstance.async_call_tool would call it: that one
    # also writes a conversation trace, whose integration needs packages the
    # test layer does not install.
    context = _context(user_id)
    api = await llm.async_get_api(hass, API_ID, context)
    found = next(candidate for candidate in api.tools if candidate.name == tool)
    try:
        result = await found.async_call(hass, llm.ToolInput(tool_name=tool, tool_args={}), context)
    except HomeAssistantError as err:  # Home Assistant before ToolResult
        return Answer(data={"error": str(err)}, error=True)
    if isinstance(result, dict):  # Home Assistant before ToolResult
        return Answer(data=result, error=False)
    return Answer(data=result.data, error=result.error)


async def test_an_administrator_reads_the_log_with_its_traceback(hass: HomeAssistant, hass_admin_user: MockUser) -> None:
    assert await async_setup_component(hass, "system_log", {})
    async_register_llm_api(hass)
    try:
        raise AttributeError("'str' object has no attribute 'value'")
    except AttributeError:
        logging.getLogger("custom_components.casaui.ha_admin").exception("Error handling message")
    await hass.async_block_till_done()

    result = await _call(hass, hass_admin_user.id, "casaui_ha_log")
    assert not result.error
    entry = next(row for row in result.data["entries"] if row["name"] == "custom_components.casaui.ha_admin")
    assert "has no attribute 'value'" in entry["exception"]


async def test_an_administrator_reads_the_problems(hass: HomeAssistant, hass_admin_user: MockUser) -> None:
    async_register_llm_api(hass)
    ir.async_create_issue(
        hass, "demo", "old_firmware", is_fixable=False, severity=ir.IssueSeverity.WARNING, translation_key="old_firmware"
    )
    MockConfigEntry(domain="erovinieta", title="Rovinieta").add_to_hass(hass)
    hass.states.async_set(
        "update.gree_update",
        "on",
        {"title": "Gree A/C", "installed_version": "4.0.18", "latest_version": "5.0.0", "in_progress": False},
    )
    hass.states.async_set("update.current", "off", {"installed_version": "1.0", "latest_version": "1.0"})

    data = (await _call(hass, hass_admin_user.id, "casaui_ha_problems")).data
    assert [(row["domain"], row["issue_id"]) for row in data["repairs"]] == [("demo", "old_firmware")]
    assert [row["domain"] for row in data["integrations"]] == ["erovinieta"]
    assert [(row["entity_id"], row["latest_version"]) for row in data["updates"]] == [("update.gree_update", "5.0.0")]


async def test_a_member_or_an_unknown_caller_reads_nothing(hass: HomeAssistant, member_user: MockUser) -> None:
    async_register_llm_api(hass)
    for user_id in (member_user.id, None):
        for tool in ("casaui_ha_log", "casaui_ha_problems"):
            result = await _call(hass, user_id, tool)
            assert result.error
            assert "administrator" in result.data["error"]


async def test_registering_twice_keeps_one_api(hass: HomeAssistant) -> None:
    async_register_llm_api(hass)
    async_register_llm_api(hass)
    assert [api.id for api in llm.async_get_apis(hass)].count(API_ID) == 1
