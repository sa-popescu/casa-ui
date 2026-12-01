"""Home Assistant's own settings over Casa UI's websocket (custom_components/casaui/ha_admin.py).

Every command answers an administrator only. The integrations list names
each entry's integration and counts its devices and entities; an entry is
reloaded, disabled, enabled and deleted, except Casa UI's own, which cannot
switch itself off. The repairs, the bell and the log are read and cleared;
without the backup integration the backups say they are not available.
"""

from __future__ import annotations

from typing import Any

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.components import persistent_notification
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, issue_registry as ir
from homeassistant.setup import async_setup_component

from custom_components.casaui.const import DOMAIN
from custom_components.casaui.ha_admin import async_register_ha_admin

ANSWER_WITHIN = 30

READS: list[dict[str, Any]] = [
    {"type": "casaui/ha/summary"},
    {"type": "casaui/ha/integrations"},
    {"type": "casaui/ha/repairs", "language": "ro"},
    {"type": "casaui/ha/notifications"},
    {"type": "casaui/ha/log"},
    {"type": "casaui/ha/backups"},
]
WRITES: list[dict[str, Any]] = [
    {"type": "casaui/ha/integration_action", "entry_id": "abc", "action": "reload"},
    {"type": "casaui/ha/repair_ignore", "domain": "demo", "issue_id": "x", "ignore": True},
    {"type": "casaui/ha/notification_dismiss", "notification_id": "*"},
    {"type": "casaui/ha/log_clear"},
    {"type": "casaui/ha/backup_create"},
    {"type": "casaui/ha/backup_delete", "backup_id": "abc"},
    {"type": "casaui/ha/backup_download", "backup_id": "abc"},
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
    assert await async_setup_component(hass, "persistent_notification", {})
    assert await async_setup_component(hass, "system_log", {})
    async_register_ha_admin(hass)


@pytest.mark.parametrize("message", READS + WRITES, ids=lambda message: message["type"])
async def test_a_member_is_refused_everything(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, member_token: str, message: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass, member_token)
    assert (await refused(client, message))["code"] == "unauthorized"


async def test_lists_the_integrations_and_keeps_casa_ui_switched_on(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, caplog: pytest.LogCaptureFixture
) -> None:
    casa = MockConfigEntry(domain=DOMAIN, title="Casa UI")
    casa.add_to_hass(hass)
    other = MockConfigEntry(domain="demo", title="Demo house")
    other.add_to_hass(hass)
    counted = MockConfigEntry(domain="demo", title="Demo shed")
    counted.add_to_hass(hass)
    dr.async_get(hass).async_get_or_create(config_entry_id=counted.entry_id, identifiers={("demo", "shed-lamp")})
    client = await hass_ws_client(hass)

    entries = (await answered(client, {"type": "casaui/ha/integrations"}))["entries"]
    by_id = {entry["entry_id"]: entry for entry in entries}
    assert by_id[casa.entry_id]["is_casaui"] is True
    assert by_id[other.entry_id]["title"] == "Demo house"
    assert by_id[other.entry_id]["state"] == "not_loaded"
    assert by_id[other.entry_id]["devices"] == 0
    assert by_id[counted.entry_id]["devices"] == 1
    # Counted without the device registry uses newer Home Assistant deprecates.
    assert "device_registry.devices" not in caplog.text
    assert "config_entries`" not in caplog.text

    for action in ("disable", "delete"):
        error = await refused(
            client, {"type": "casaui/ha/integration_action", "entry_id": casa.entry_id, "action": action}
        )
        assert error["code"] == "not_allowed"

    await answered(client, {"type": "casaui/ha/integration_action", "entry_id": other.entry_id, "action": "disable"})
    assert hass.config_entries.async_get_entry(other.entry_id).disabled_by is not None
    await answered(client, {"type": "casaui/ha/integration_action", "entry_id": other.entry_id, "action": "enable"})
    assert hass.config_entries.async_get_entry(other.entry_id).disabled_by is None
    await answered(client, {"type": "casaui/ha/integration_action", "entry_id": other.entry_id, "action": "delete"})
    assert hass.config_entries.async_get_entry(other.entry_id) is None

    error = await refused(client, {"type": "casaui/ha/integration_action", "entry_id": "missing", "action": "reload"})
    assert error["code"] == "not_found"


async def test_reads_and_ignores_a_repair(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    ir.async_create_issue(
        hass,
        "demo",
        "old_firmware",
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key="old_firmware",
        translation_placeholders={"name": "Boiler"},
    )
    client = await hass_ws_client(hass)
    issues = (await answered(client, {"type": "casaui/ha/repairs", "language": "ro"}))["issues"]
    assert [(issue["domain"], issue["issue_id"], issue["severity"], issue["ignored"]) for issue in issues] == [
        ("demo", "old_firmware", "warning", False)
    ]
    assert (await answered(client, {"type": "casaui/ha/summary"}))["repairs"] == 1

    await answered(
        client, {"type": "casaui/ha/repair_ignore", "domain": "demo", "issue_id": "old_firmware", "ignore": True}
    )
    issues = (await answered(client, {"type": "casaui/ha/repairs", "language": "ro"}))["issues"]
    assert issues[0]["ignored"] is True
    assert (await answered(client, {"type": "casaui/ha/summary"}))["repairs"] == 0

    error = await refused(client, {"type": "casaui/ha/repairs", "language": "../etc"})
    assert error["code"] == "invalid_format"


async def test_a_repair_of_a_removed_integration_is_listed_without_its_words(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, caplog: pytest.LogCaptureFixture
) -> None:
    # A custom integration uninstalled while its repair stayed behind: asking
    # its translations would log "Failed to load integration for translation".
    ir.async_create_issue(
        hass,
        "uninstalled_utility",
        "token_expired",
        is_fixable=False,
        severity=ir.IssueSeverity.ERROR,
        translation_key="token_expired",
    )
    client = await hass_ws_client(hass)
    issues = (await answered(client, {"type": "casaui/ha/repairs", "language": "ro"}))["issues"]
    assert [(issue["domain"], issue["title"]) for issue in issues] == [("uninstalled_utility", None)]
    assert "Failed to load integration for translation" not in caplog.text


async def test_a_repair_read_back_from_storage_has_its_severity_as_text(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    # Home Assistant restores a repair from its storage with the severity as a
    # plain string, not an IssueSeverity: reading .value on it failed the page.
    ir.async_create_issue(
        hass, "demo", "restored", is_fixable=False, severity=ir.IssueSeverity.ERROR, translation_key="restored"
    )
    issue = ir.async_get(hass).async_get_issue("demo", "restored")
    object.__setattr__(issue, "severity", "error")
    client = await hass_ws_client(hass)
    issues = (await answered(client, {"type": "casaui/ha/repairs", "language": "ro"}))["issues"]
    assert [(entry["issue_id"], entry["severity"]) for entry in issues] == [("restored", "error")]


async def test_the_summary_points_at_the_add_ons_where_this_home_assistant_has_them(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    # No Supervisor panel here, as on a Home Assistant that moved them to Settings.
    assert (await answered(client, {"type": "casaui/ha/summary"}))["addons_path"] == "/config/apps"


async def test_reads_and_dismisses_the_bell(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    persistent_notification.async_create(hass, "Login attempt failed", title="Login", notification_id="login")
    persistent_notification.async_create(hass, "New devices found", notification_id="discovery")
    client = await hass_ws_client(hass)
    rows = (await answered(client, {"type": "casaui/ha/notifications"}))["notifications"]
    assert {row["notification_id"] for row in rows} == {"login", "discovery"}

    await answered(client, {"type": "casaui/ha/notification_dismiss", "notification_id": "login"})
    rows = (await answered(client, {"type": "casaui/ha/notifications"}))["notifications"]
    assert [row["notification_id"] for row in rows] == ["discovery"]

    await answered(client, {"type": "casaui/ha/notification_dismiss", "notification_id": "*"})
    assert (await answered(client, {"type": "casaui/ha/notifications"}))["notifications"] == []


async def test_reads_and_clears_the_log(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    import logging

    logging.getLogger("homeassistant.components.demo").error("The boiler did not answer")
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    log = await answered(client, {"type": "casaui/ha/log"})
    assert log["available"] is True
    assert any("The boiler did not answer" in entry["message"] for entry in log["entries"])
    assert all(entry["level"] in ("ERROR", "CRITICAL", "WARNING") for entry in log["entries"])

    await answered(client, {"type": "casaui/ha/log_clear"})
    assert (await answered(client, {"type": "casaui/ha/log"}))["entries"] == []


async def test_backups_without_the_backup_integration(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    assert (await answered(client, {"type": "casaui/ha/backups"}))["available"] is False
    assert (await refused(client, {"type": "casaui/ha/backup_create"}))["code"] == "not_supported"
    assert (await refused(client, {"type": "casaui/ha/backup_download", "backup_id": "../x"}))["code"] == "invalid_format"
    summary = await answered(client, {"type": "casaui/ha/summary"})
    assert summary["backups"] is None


async def test_backups_with_the_backup_integration(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    assert await async_setup_component(hass, "backup", {})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    listing = await answered(client, {"type": "casaui/ha/backups"})
    assert listing["available"] is True
    assert listing["backups"] == []
    assert (await refused(client, {"type": "casaui/ha/backup_download", "backup_id": "abc123"}))["code"] == "not_found"
    assert (await answered(client, {"type": "casaui/ha/summary"}))["backups"] == 0
