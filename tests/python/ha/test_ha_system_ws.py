"""Energy, network, voice and the developer tools over Casa UI's websocket
(custom_components/casaui/ha_system.py).

Every command answers an administrator only. The energy devices are added
and removed; the addresses are checked before they are saved; the voice's
reach changes per entity; a template renders once; an action runs and answers
what it returns; a restart waits for a configuration that checks out.
"""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.typing import (
    MockHAClientWebSocket,
    WebSocketGenerator,
)

from custom_components.casaui.ha_system import async_register_ha_system

ANSWER_WITHIN = 30

ALL_MESSAGES: list[dict[str, Any]] = [
    {"type": "casaui/ha/energy"},
    {"type": "casaui/ha/energy_device", "statistic_id": "sensor.fridge_energy", "add": True},
    {"type": "casaui/ha/network"},
    {"type": "casaui/ha/network_urls", "internal_url": "http://192.168.1.2:8123"},
    {"type": "casaui/ha/network_adapters", "adapters": []},
    {"type": "casaui/ha/voice"},
    {"type": "casaui/ha/voice_preferred", "pipeline_id": "abc"},
    {"type": "casaui/ha/voice_expose", "entity_ids": ["light.kitchen"], "expose": True},
    {"type": "casaui/ha/template", "template": "{{ 1 + 1 }}"},
    {"type": "casaui/ha/action", "domain": "light", "service": "turn_on"},
    {"type": "casaui/ha/server", "action": "check_config"},
]


async def ask(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=ANSWER_WITHIN)


async def answered(client: MockHAClientWebSocket, message: dict[str, Any]) -> Any:
    reply = await ask(client, message)
    assert reply["success"], f"refused: {reply['error']}"
    return reply["result"]


async def refused(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, str]:
    reply = await ask(client, message)
    assert not reply["success"], f"answered: {reply['result']}"
    return reply["error"]


@pytest.fixture
async def commands(hass: HomeAssistant) -> None:
    assert await async_setup_component(hass, "websocket_api", {})
    async_register_ha_system(hass)


@pytest.mark.parametrize("message", ALL_MESSAGES, ids=lambda message: message["type"])
async def test_a_member_is_refused_everything(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, member_token: str, message: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass, member_token)
    assert (await refused(client, message))["code"] == "unauthorized"


# ------------------------------------------------------------------ energy


class FakeEnergy:
    def __init__(self) -> None:
        self.data: dict[str, Any] = {
            "energy_sources": [
                {"type": "grid", "flow_from": [{"stat_energy_from": "sensor.grid_in"}], "flow_to": [], "cost_adjustment_day": 0},
                {"type": "solar", "stat_energy_from": "sensor.solar", "config_entry_solar_forecast": None},
            ],
            "device_consumption": [{"stat_consumption": "sensor.washer_energy"}],
        }

    @staticmethod
    def default_preferences() -> dict[str, Any]:
        return {"energy_sources": [], "device_consumption": []}

    async def async_update(self, update: dict[str, Any]) -> None:
        self.data = {**self.data, **update}


async def test_energy_lists_and_follows_devices(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    with patch("custom_components.casaui.ha_system._energy_manager", AsyncMock(return_value=None)):
        assert (await answered(client, {"type": "casaui/ha/energy"}))["available"] is False
        assert (await refused(client, {"type": "casaui/ha/energy_device", "statistic_id": "sensor.x", "add": True}))["code"] == "not_supported"

    energy = FakeEnergy()
    hass.states.async_set("sensor.fridge_energy", "12.5", {"device_class": "energy", "state_class": "total_increasing", "friendly_name": "Fridge"})
    hass.states.async_set("sensor.solar", "3", {"device_class": "energy", "state_class": "total_increasing", "friendly_name": "Solar"})
    hass.states.async_set("sensor.temperature", "21", {"device_class": "temperature", "state_class": "measurement"})
    with patch("custom_components.casaui.ha_system._energy_manager", AsyncMock(return_value=energy)):
        listing = await answered(client, {"type": "casaui/ha/energy"})
        assert [source["type"] for source in listing["sources"]] == ["grid", "solar"]
        assert listing["sources"][0]["stats"][0]["statistic_id"] == "sensor.grid_in"
        assert listing["devices"] == [{"statistic_id": "sensor.washer_energy", "name": "sensor.washer_energy"}]
        assert [row["statistic_id"] for row in listing["candidates"]] == ["sensor.fridge_energy"]

        added = await answered(client, {"type": "casaui/ha/energy_device", "statistic_id": "sensor.fridge_energy", "add": True, "name": "Fridge"})
        assert [device["name"] for device in added["devices"]] == ["sensor.washer_energy", "Fridge"]
        assert added["candidates"] == []
        removed = await answered(client, {"type": "casaui/ha/energy_device", "statistic_id": "sensor.washer_energy", "add": False})
        assert [device["statistic_id"] for device in removed["devices"]] == ["sensor.fridge_energy"]
        bad = await refused(client, {"type": "casaui/ha/energy_device", "statistic_id": "../x", "add": True})
        assert bad["code"] == "invalid_format"


# ----------------------------------------------------------------- network


@pytest.mark.parametrize(
    ("url", "ok"),
    [
        ("http://192.168.1.2:8123", True),
        ("https://home.example.org", True),
        ("", True),
        ("ftp://home.example.org", False),
        ("https://user:pass@home.example.org", False),
        ("https://home.example.org/path", False),
        ("https://home.example.org?x=1", False),
        ("javascript:alert(1)", False),
    ],
)
async def test_addresses_are_checked_before_they_are_saved(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, url: str, ok: bool
) -> None:
    client = await hass_ws_client(hass)
    message = {"type": "casaui/ha/network_urls", "external_url": url}
    if ok:
        result = await answered(client, message)
        assert result["external_url"] == (url or None)
        assert hass.config.external_url == (url or None)
    else:
        assert (await refused(client, message))["code"] == "invalid_format"


async def test_lists_and_chooses_the_adapters(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    assert (await answered(client, {"type": "casaui/ha/network"}))["available"] is False
    assert (await refused(client, {"type": "casaui/ha/network_adapters", "adapters": []}))["code"] == "not_supported"

    network = MagicMock()
    network.adapters = [
        {"name": "eth0", "index": 1, "enabled": True, "auto": True, "default": True, "ipv4": [{"address": "192.168.1.2", "network_prefix": 24}], "ipv6": []},
        {"name": "wlan0", "index": 2, "enabled": False, "auto": False, "default": False, "ipv4": [], "ipv6": []},
    ]
    network.configured_adapters = []
    network.async_reconfig = AsyncMock()
    hass.config.components.add("network")
    with patch("homeassistant.components.network.network.async_get_network", AsyncMock(return_value=network)):
        listing = await answered(client, {"type": "casaui/ha/network"})
        assert listing["adapters"][0]["ipv4"] == ["192.168.1.2/24"]
        await answered(client, {"type": "casaui/ha/network_adapters", "adapters": ["eth0", "eth0"]})
        network.async_reconfig.assert_awaited_once_with({"configured_adapters": ["eth0"]})
        assert (await refused(client, {"type": "casaui/ha/network_adapters", "adapters": ["tun9"]}))["code"] == "invalid_format"


# ------------------------------------------------------------------- voice


async def test_voice_reach_changes_per_entity(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    assert await async_setup_component(hass, "homeassistant", {})
    hass.states.async_set("light.kitchen", "on", {"friendly_name": "Kitchen"})
    hass.states.async_set("automation.wake", "on", {})
    client = await hass_ws_client(hass)
    listing = await answered(client, {"type": "casaui/ha/voice"})
    assert listing["pipelines"] == []
    assert [row["entity_id"] for row in listing["entities"]] == ["light.kitchen"]
    await answered(client, {"type": "casaui/ha/voice_expose", "entity_ids": ["light.kitchen"], "expose": False})
    assert (await answered(client, {"type": "casaui/ha/voice"}))["entities"][0]["exposed"] is False
    await answered(client, {"type": "casaui/ha/voice_expose", "entity_ids": ["light.kitchen"], "expose": True})
    assert (await answered(client, {"type": "casaui/ha/voice"}))["entities"][0]["exposed"] is True
    assert (await refused(client, {"type": "casaui/ha/voice_expose", "entity_ids": ["Light Kitchen"], "expose": True}))["code"] == "invalid_format"
    assert (await refused(client, {"type": "casaui/ha/voice_preferred", "pipeline_id": "abc"}))["code"] == "not_supported"


# --------------------------------------------------------- developer tools


async def test_renders_a_template_once(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("sensor.outside", "4.5", {"unit_of_measurement": "°C"})
    client = await hass_ws_client(hass)
    assert await answered(client, {"type": "casaui/ha/template", "template": "It is {{ states('sensor.outside') }} out"}) == {
        "ok": True,
        "result": "It is 4.5 out",
        "truncated": False,
    }
    broken = await answered(client, {"type": "casaui/ha/template", "template": "{{ states( }}"})
    assert broken["ok"] is False and broken["error"]
    assert (await refused(client, {"type": "casaui/ha/template", "template": " "}))["code"] == "invalid_format"


async def test_runs_an_action_and_answers_its_response(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    calls: list[ServiceCall] = []

    async def echo(call: ServiceCall) -> dict[str, Any]:
        calls.append(call)
        return {"echo": call.data.get("text")}

    hass.services.async_register("test", "echo", echo, supports_response=SupportsResponse.OPTIONAL)
    client = await hass_ws_client(hass)
    result = await answered(client, {"type": "casaui/ha/action", "domain": "test", "service": "echo", "data": {"text": "hi"}})
    assert result == {"ok": True, "response": {"echo": "hi"}, "truncated": False}
    assert calls[0].context.user_id is not None
    assert (await refused(client, {"type": "casaui/ha/action", "domain": "test", "service": "nothing"}))["code"] == "not_found"
    assert (await refused(client, {"type": "casaui/ha/action", "domain": "Test", "service": "echo"}))["code"] == "invalid_format"


async def test_restarts_only_a_configuration_that_checks_out(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    restarts: list[ServiceCall] = []
    hass.services.async_register("homeassistant", "restart", lambda call: restarts.append(call))
    reloads: list[ServiceCall] = []
    hass.services.async_register("homeassistant", "reload_all", lambda call: reloads.append(call))
    bad = MagicMock(errors=[MagicMock(message="Invalid config for 'light'")], warnings=[])
    good = MagicMock(errors=[], warnings=[MagicMock(message="Old key")])
    client = await hass_ws_client(hass)
    with patch("homeassistant.helpers.check_config.async_check_ha_config_file", AsyncMock(return_value=bad)):
        assert await answered(client, {"type": "casaui/ha/server", "action": "check_config"}) == {
            "valid": False,
            "errors": ["Invalid config for 'light'"],
            "warnings": [],
        }
        refusal = await answered(client, {"type": "casaui/ha/server", "action": "restart"})
        assert refusal["ok"] is False
        await hass.async_block_till_done()
        assert restarts == []
    with patch("homeassistant.helpers.check_config.async_check_ha_config_file", AsyncMock(return_value=good)):
        assert (await answered(client, {"type": "casaui/ha/server", "action": "restart"}))["ok"] is True
        await hass.async_block_till_done()
        assert len(restarts) == 1
    assert await answered(client, {"type": "casaui/ha/server", "action": "reload_all"}) == {"ok": True}
    assert len(reloads) == 1
    assert (await refused(client, {"type": "casaui/ha/server", "action": "stop"}))["code"] == "invalid_format"
