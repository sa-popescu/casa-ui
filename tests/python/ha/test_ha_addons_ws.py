"""Home Assistant's add-ons over Casa UI's websocket (custom_components/casaui/ha_addons.py).

Every command answers an administrator only. Where the Supervisor does not
run, the list and the store say so and the rest are not supported. With a
Supervisor (a fake one here), the add-ons are listed, started, stopped,
updated with a backup, configured after the Supervisor checks the
configuration, and installed from the store; a web interface gets a session
for the user asking.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

from custom_components.casaui.ha_addons import async_register_ha_addons

ANSWER_WITHIN = 30

SLUG_MESSAGES: list[dict[str, Any]] = [
    {"type": "casaui/ha/addon", "slug": "core_mosquitto"},
    {"type": "casaui/ha/addon_action", "slug": "core_mosquitto", "action": "restart"},
    {"type": "casaui/ha/addon_set", "slug": "core_mosquitto", "watchdog": True},
    {"type": "casaui/ha/addon_options", "slug": "core_mosquitto", "options": {"logins": []}},
    {"type": "casaui/ha/addon_logs", "slug": "core_mosquitto"},
    {"type": "casaui/ha/addon_ingress", "slug": "core_mosquitto"},
    {"type": "casaui/ha/store_install", "slug": "core_mosquitto"},
]
ALL_MESSAGES = [{"type": "casaui/ha/addons"}, {"type": "casaui/ha/store"}, *SLUG_MESSAGES]


class State(Enum):
    STARTED = "started"


class Boot(Enum):
    AUTO = "auto"


@dataclass
class FakeAddon:
    slug: str
    name: str
    description: str = "A broker"
    state: Any = State.STARTED
    version: str = "6.4.0"
    version_latest: str = "6.5.0"
    update_available: bool = True
    icon: bool = True
    repository: str = "core"
    boot: Any = Boot.AUTO
    watchdog: bool = True
    auto_update: bool = False
    ingress: bool = True
    ingress_url: str | None = "/api/hassio_ingress/abc/"
    webui: str | None = None
    url: str | None = None
    long_description: str | None = None
    options: dict[str, Any] = field(default_factory=lambda: {"logins": []})
    schema: list[dict[str, Any]] = field(default_factory=lambda: [{"name": "logins", "type": "string"}])
    translations: dict[str, Any] = field(default_factory=dict)
    system_managed: bool = False
    installed: bool = True
    available: bool = True


@dataclass
class FakeRepository:
    slug: str
    name: str
    url: str


def fake_client() -> MagicMock:
    client = MagicMock()
    client.addons.list = AsyncMock(return_value=[FakeAddon("zwave", "Z-Wave JS"), FakeAddon("core_mosquitto", "Mosquitto broker")])
    client.addons.addon_info = AsyncMock(return_value=FakeAddon("core_mosquitto", "Mosquitto broker"))
    for name in ("start_addon", "stop_addon", "restart_addon", "uninstall_addon", "set_addon_options"):
        setattr(client.addons, name, AsyncMock(return_value=None))
    client.addons.addon_config_validate = AsyncMock(return_value=MagicMock(valid=True, message=""))
    client.store.addons_list = AsyncMock(return_value=[FakeAddon("core_samba", "Samba share", installed=False)])
    client.store.repositories_list = AsyncMock(
        return_value=[FakeRepository("core", "Official add-ons", "https://home-assistant.io/addons")]
    )
    client.store.update_addon = AsyncMock(return_value=None)
    client.store.install_addon = AsyncMock(return_value=None)
    client.ingress.create_session = AsyncMock(return_value="session-token")
    return client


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
    async_register_ha_addons(hass)


@pytest.fixture
def supervisor(hass: HomeAssistant, commands: None):
    hass.config.components.add("hassio")
    client = fake_client()
    with patch("homeassistant.components.hassio.get_supervisor_client", return_value=client):
        yield client


@pytest.mark.parametrize("message", ALL_MESSAGES, ids=lambda message: message["type"])
async def test_a_member_is_refused_everything(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, member_token: str, message: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass, member_token)
    assert (await refused(client, message))["code"] == "unauthorized"


async def test_without_the_supervisor_the_list_and_store_say_so(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    assert await answered(client, {"type": "casaui/ha/addons"}) == {"available": False, "addons": []}
    assert await answered(client, {"type": "casaui/ha/store"}) == {"available": False, "addons": [], "repositories": []}
    for message in SLUG_MESSAGES:
        assert (await refused(client, message))["code"] == "not_supported"


async def test_a_strange_slug_is_refused(hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    error = await refused(client, {"type": "casaui/ha/addon_logs", "slug": "../core/logs"})
    assert error["code"] == "invalid_format"
    supervisor.addons.addon_info.assert_not_called()


async def test_lists_the_add_ons_by_name(hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    result = await answered(client, {"type": "casaui/ha/addons"})
    assert result["available"] is True
    assert [row["name"] for row in result["addons"]] == ["Mosquitto broker", "Z-Wave JS"]
    first = result["addons"][0]
    assert first["state"] == "started"
    assert first["update_available"] is True
    assert first["version_latest"] == "6.5.0"


async def test_reads_one_add_on_in_full(hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    result = await answered(client, {"type": "casaui/ha/addon", "slug": "core_mosquitto"})
    assert result["boot"] == "auto"
    assert result["watchdog"] is True
    assert result["ingress"] is True
    assert result["options"] == {"logins": []}
    assert result["schema"][0]["name"] == "logins"


async def test_an_unknown_add_on_is_not_found(hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator) -> None:
    class SupervisorNotFoundError(Exception):
        pass

    supervisor.addons.addon_info.side_effect = SupervisorNotFoundError("No such add-on")
    client = await hass_ws_client(hass)
    assert (await refused(client, {"type": "casaui/ha/addon", "slug": "gone"}))["code"] == "not_found"


@pytest.mark.parametrize(
    ("action", "method"),
    [("start", "start_addon"), ("stop", "stop_addon"), ("restart", "restart_addon"), ("uninstall", "uninstall_addon")],
)
async def test_starts_stops_restarts_and_uninstalls(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator, action: str, method: str
) -> None:
    client = await hass_ws_client(hass)
    await answered(client, {"type": "casaui/ha/addon_action", "slug": "core_mosquitto", "action": action})
    getattr(supervisor.addons, method).assert_awaited_once_with("core_mosquitto")


async def test_updates_in_the_background_with_a_backup(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    await answered(client, {"type": "casaui/ha/addon_action", "slug": "core_mosquitto", "action": "update", "backup": True})
    slug, options = supervisor.store.update_addon.await_args.args
    assert slug == "core_mosquitto"
    assert options.backup is True
    assert options.background is True


async def test_a_failed_action_says_why(hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator) -> None:
    supervisor.addons.start_addon.side_effect = RuntimeError("Port 1883 is taken")
    client = await hass_ws_client(hass)
    error = await refused(client, {"type": "casaui/ha/addon_action", "slug": "core_mosquitto", "action": "start"})
    assert error["code"] == "home_assistant_error"
    assert "1883" in error["message"]


async def test_sets_start_on_boot_and_the_watchdog(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    await answered(client, {"type": "casaui/ha/addon_set", "slug": "core_mosquitto", "boot": "manual", "watchdog": False})
    slug, options = supervisor.addons.set_addon_options.await_args.args
    assert slug == "core_mosquitto"
    assert options.boot.value == "manual"
    assert options.watchdog is False
    assert options.auto_update is None
    error = await refused(client, {"type": "casaui/ha/addon_set", "slug": "core_mosquitto"})
    assert error["code"] == "invalid_format"


async def test_saves_a_configuration_the_supervisor_accepts(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    options = {"logins": [{"username": "casa", "password": "x"}]}
    await answered(client, {"type": "casaui/ha/addon_options", "slug": "core_mosquitto", "options": options})
    supervisor.addons.addon_config_validate.assert_awaited_once_with("core_mosquitto", options)
    assert supervisor.addons.set_addon_options.await_args.args[1].config == options


async def test_refuses_a_configuration_the_supervisor_rejects(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    supervisor.addons.addon_config_validate.return_value = MagicMock(valid=False, message="Missing option 'logins'")
    client = await hass_ws_client(hass)
    error = await refused(client, {"type": "casaui/ha/addon_options", "slug": "core_mosquitto", "options": {}})
    assert error["code"] == "invalid_format"
    assert "logins" in error["message"]
    supervisor.addons.set_addon_options.assert_not_called()


async def test_refuses_an_oversized_configuration(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    error = await refused(client, {"type": "casaui/ha/addon_options", "slug": "core_mosquitto", "options": {"x": "a" * 70_000}})
    assert error["code"] == "invalid_format"
    supervisor.addons.addon_config_validate.assert_not_called()


class FakeLines:
    """aiohasupervisor's ResponseLineIterator: lines without their newline."""

    def __init__(self, lines: list[str]) -> None:
        self._lines = iter(lines)
        self.closed = False

    def __aiter__(self) -> FakeLines:
        return self

    async def __anext__(self) -> str:
        try:
            return next(self._lines)
        except StopIteration:
            raise StopAsyncIteration from None

    def close(self) -> None:
        self.closed = True


async def test_reads_the_end_of_the_log(hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator) -> None:
    lines = FakeLines(["x" * 130_000, "the end"])
    supervisor.addons.addon_logs = AsyncMock(return_value=lines)
    import aiohasupervisor.models as models

    # The pinned test Home Assistant has an aiohasupervisor older than 0.11.
    options = getattr(models, "LogsOptions", None) or dataclass(
        type("LogsOptions", (), {"__annotations__": {"lines": Any, "no_colors": bool}, "lines": None, "no_colors": False})
    )
    with patch.object(models, "LogsOptions", options, create=True):
        client = await hass_ws_client(hass)
        result = await answered(client, {"type": "casaui/ha/addon_logs", "slug": "core_mosquitto"})
    assert result["truncated"] is True
    assert result["log"].endswith("\nthe end")
    assert len(result["log"]) == 120_000
    assert supervisor.addons.addon_logs.await_args.args[0] == "core_mosquitto"
    assert supervisor.addons.addon_logs.await_args.args[1].lines == 2_000
    assert lines.closed


async def test_reads_the_log_through_the_old_handler_on_older_home_assistant(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    """Before aiohasupervisor 0.11 the client had no addon_logs."""
    del supervisor.addons.addon_logs
    handler = MagicMock()
    handler.send_command = AsyncMock(return_value="x" * 130_000 + "the end")
    import homeassistant.components.hassio.const as hassio_const

    key = getattr(hassio_const, "DATA_COMPONENT", "hassio")
    with patch.object(hassio_const, "DATA_COMPONENT", key, create=True):
        hass.data[key] = handler
        client = await hass_ws_client(hass)
        result = await answered(client, {"type": "casaui/ha/addon_logs", "slug": "core_mosquitto"})
    assert result["truncated"] is True
    assert result["log"].endswith("the end")
    assert handler.send_command.await_args.args[0] == "/addons/core_mosquitto/logs"


async def test_opens_a_web_interface_for_this_user(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator, hass_admin_user: Any
) -> None:
    client = await hass_ws_client(hass)
    result = await answered(client, {"type": "casaui/ha/addon_ingress", "slug": "core_mosquitto"})
    assert result == {"session": "session-token", "url": "/api/hassio_ingress/abc/"}
    assert supervisor.ingress.create_session.await_args.args[0].user_id == hass_admin_user.id


async def test_an_add_on_without_a_web_interface(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    supervisor.addons.addon_info.return_value = FakeAddon("core_samba", "Samba share", ingress=False, ingress_url=None)
    client = await hass_ws_client(hass)
    assert (await refused(client, {"type": "casaui/ha/addon_ingress", "slug": "core_samba"}))["code"] == "not_supported"
    supervisor.ingress.create_session.assert_not_called()


async def test_lists_the_store_and_installs_in_the_background(
    hass: HomeAssistant, supervisor: MagicMock, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    result = await answered(client, {"type": "casaui/ha/store"})
    assert result["available"] is True
    assert result["addons"][0]["slug"] == "core_samba"
    assert result["addons"][0]["installed"] is False
    assert result["repositories"] == [{"slug": "core", "name": "Official add-ons", "url": "https://home-assistant.io/addons"}]
    await answered(client, {"type": "casaui/ha/store_install", "slug": "core_samba"})
    slug, options = supervisor.store.install_addon.await_args.args
    assert slug == "core_samba"
    assert options.background is True
