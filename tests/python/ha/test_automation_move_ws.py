"""Moving a package automation into automations.yaml (custom_components/casaui/automation_move.py).

A package automation answers 404 to Home Assistant's config route. The source
command says where it is and whether it can be moved; the move copies both
files first, takes only that item out of its file, writes it into
automations.yaml, reloads, and leaves it editable through the config route.
A secret stays where it is, and a member is refused.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.config import async_hass_config_yaml
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util.yaml import load_yaml

from custom_components.casaui.automation_move import async_register_automation_move

ANSWER_WITHIN = 30

CONFIGURATION = """\
homeassistant:
  packages:
    tv: !include packages/tv.yaml
automation: !include automations.yaml
"""

AUTOMATIONS = """\
- id: '1700000000000'
  alias: Hall light
  triggers: []
  actions: []
"""

PACKAGE = """\
# The living room TV
automation:
  - alias: TV off at bedtime
    triggers:
      - trigger: state
        entity_id: input_boolean.tv_guest
        to: "off"
    actions:
      - action: homeassistant.turn_off
        target:
          entity_id: switch.tv
  - id: tv_secret
    alias: TV token
    triggers: []
    actions:
      - action: notify.notify
        data:
          message: !secret tv_token

input_boolean:
  tv_guest: {}
"""


async def ask(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=ANSWER_WITHIN)


@pytest.fixture
async def house(hass: HomeAssistant, tmp_path: Path) -> Path:
    (tmp_path / "packages").mkdir()
    (tmp_path / "configuration.yaml").write_text(CONFIGURATION, encoding="utf-8")
    (tmp_path / "automations.yaml").write_text(AUTOMATIONS, encoding="utf-8")
    (tmp_path / "packages" / "tv.yaml").write_text(PACKAGE, encoding="utf-8")
    (tmp_path / "secrets.yaml").write_text("tv_token: abc\n", encoding="utf-8")
    hass.config.config_dir = str(tmp_path)
    config = await async_hass_config_yaml(hass)
    assert await async_setup_component(hass, "websocket_api", {})
    assert await async_setup_component(hass, "automation", config)
    await hass.async_block_till_done()
    async_register_automation_move(hass)
    return tmp_path


async def test_moves_a_package_automation_into_automations_yaml(
    hass: HomeAssistant, house: Path, hass_ws_client: WebSocketGenerator
) -> None:
    assert hass.states.get("automation.tv_off_at_bedtime") is not None
    client = await hass_ws_client(hass)

    source = await ask(client, {"type": "casaui/ha/automation_source", "entity_id": "automation.tv_off_at_bedtime"})
    assert source["success"]
    assert source["result"] == {"file": "packages/tv.yaml", "line": 3, "movable": True, "reason": None}

    moved = await ask(client, {"type": "casaui/ha/automation_move", "entity_id": "automation.tv_off_at_bedtime"})
    assert moved["success"], moved
    result = moved["result"]
    assert result["entity_id"] == "automation.tv_off_at_bedtime"
    assert result["file"] == "packages/tv.yaml"

    # In automations.yaml, with an id, after the one that was there.
    automations = load_yaml(str(house / "automations.yaml"))
    assert [item["alias"] for item in automations] == ["Hall light", "TV off at bedtime"]
    assert automations[1]["id"] == result["id"]
    assert automations[1]["actions"][0]["target"]["entity_id"] == "switch.tv"

    # Its own file lost only that item: the comment, the other automation and
    # the rest of the package are as they were.
    package = (house / "packages" / "tv.yaml").read_text(encoding="utf-8")
    assert "TV off at bedtime" not in package
    assert package.startswith("# The living room TV\nautomation:\n  - id: tv_secret\n")
    assert package.endswith("input_boolean:\n  tv_guest: {}\n")

    # Both files were copied first.
    backup = house / result["backup"]
    assert (backup / "packages" / "tv.yaml").read_text(encoding="utf-8") == PACKAGE
    assert (backup / "automations.yaml").read_text(encoding="utf-8") == AUTOMATIONS

    # Running, once, from automations.yaml.
    assert hass.states.get("automation.tv_off_at_bedtime").attributes["id"] == result["id"]
    assert len(hass.states.async_entity_ids("automation")) == 3


async def test_an_automation_with_a_secret_stays_where_it_is(
    hass: HomeAssistant, house: Path, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    source = await ask(client, {"type": "casaui/ha/automation_source", "entity_id": "automation.tv_token"})
    assert source["result"]["movable"] is False
    assert source["result"]["reason"] == "uses_tags"

    moved = await ask(client, {"type": "casaui/ha/automation_move", "entity_id": "automation.tv_token"})
    assert not moved["success"]
    assert moved["error"]["message"] == "uses_tags"
    assert (house / "packages" / "tv.yaml").read_text(encoding="utf-8") == PACKAGE
    assert (house / "automations.yaml").read_text(encoding="utf-8") == AUTOMATIONS


async def test_one_already_in_automations_yaml_needs_no_move(
    hass: HomeAssistant, house: Path, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    source = await ask(client, {"type": "casaui/ha/automation_source", "entity_id": "automation.hall_light"})
    assert source["result"] == {"movable": False, "reason": "already_editable", "file": None, "line": None}


async def test_puts_everything_back_when_automations_yaml_is_not_loaded(
    hass: HomeAssistant, house: Path, hass_ws_client: WebSocketGenerator
) -> None:
    # Without "automation: !include automations.yaml" the moved automation
    # would stop running: the move is undone.
    (house / "configuration.yaml").write_text(CONFIGURATION.replace("automation: !include automations.yaml\n", ""))
    client = await hass_ws_client(hass)
    moved = await ask(client, {"type": "casaui/ha/automation_move", "entity_id": "automation.tv_off_at_bedtime"})
    assert not moved["success"]
    assert moved["error"]["message"] == "rolled_back"
    assert (house / "packages" / "tv.yaml").read_text(encoding="utf-8") == PACKAGE
    assert (house / "automations.yaml").read_text(encoding="utf-8") == AUTOMATIONS
    await hass.async_block_till_done()
    assert hass.states.get("automation.tv_off_at_bedtime") is not None


async def test_a_member_is_refused(
    hass: HomeAssistant, house: Path, hass_ws_client: WebSocketGenerator, member_token: str
) -> None:
    client = await hass_ws_client(hass, member_token)
    for kind in ("automation_source", "automation_move"):
        reply = await ask(client, {"type": f"casaui/ha/{kind}", "entity_id": "automation.tv_off_at_bedtime"})
        assert reply["error"]["code"] == "unauthorized"
    assert (house / "packages" / "tv.yaml").read_text(encoding="utf-8") == PACKAGE
