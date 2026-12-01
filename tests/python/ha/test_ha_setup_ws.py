"""Adding integrations, found devices, the accounts and restoring a backup, over
Casa UI's websocket (custom_components/casaui/ha_flows.py, ha_users.py and
the restore in ha_admin.py).

Every command answers an administrator only. A setup's steps come back put
into words with their fields; a field Casa UI cannot draw is marked. The
accounts follow Home Assistant's own rules: no one deletes or demotes
themselves, the owner stays, only the owner sets another's password.
"""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.auth.models import Credentials
from homeassistant.auth.providers import homeassistant as local_auth_provider
from homeassistant.core import HomeAssistant
from homeassistant.helpers import selector
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockModule,
    MockUser,
    mock_config_flow,
    mock_integration,
    mock_platform,
)
from pytest_homeassistant_custom_component.typing import (
    MockHAClientWebSocket,
    WebSocketGenerator,
)

from custom_components.casaui.ha_admin import async_register_ha_admin
from custom_components.casaui.ha_flows import async_register_ha_flows
from custom_components.casaui.ha_users import async_register_ha_users

ANSWER_WITHIN = 30

ALL_MESSAGES: list[dict[str, Any]] = [
    {"type": "casaui/ha/flow_handlers"},
    {"type": "casaui/ha/flow_progress"},
    {"type": "casaui/ha/flow_start", "handler": "flowtest"},
    {"type": "casaui/ha/flow_step", "flow_id": "abc"},
    {"type": "casaui/ha/flow_abort", "flow_id": "abc"},
    {"type": "casaui/ha/flow_ignore", "flow_id": "abc"},
    {"type": "casaui/ha/users"},
    {"type": "casaui/ha/user_create", "name": "Ana", "username": "ana", "password": "secret-1"},
    {"type": "casaui/ha/user_update", "user_id": "abc", "name": "Ana"},
    {"type": "casaui/ha/user_password", "user_id": "abc", "password": "secret-1"},
    {"type": "casaui/ha/user_delete", "user_id": "abc"},
    {"type": "casaui/ha/backup_restore", "backup_id": "abc"},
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
async def commands(hass: HomeAssistant, local_auth: local_auth_provider.HassAuthProvider) -> None:
    assert await async_setup_component(hass, "websocket_api", {})
    async_register_ha_flows(hass)
    async_register_ha_users(hass)
    async_register_ha_admin(hass)


class FlowTest(config_entries.ConfigFlow):
    """A setup with a menu, a form of every kind of field, and an entry at the end."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> config_entries.ConfigFlowResult:
        return self.async_show_menu(step_id="user", menu_options=["manual", "cloud"])

    async def async_step_manual(self, user_input: dict[str, Any] | None = None) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            if user_input["host"] == "bad":
                errors["base"] = "cannot_connect"
            else:
                return self.async_create_entry(title=f"Box at {user_input['host']}", data=user_input)
        schema = vol.Schema(
            {
                vol.Required("host", default="192.168.1.2"): str,
                vol.Optional("port", default=80): int,
                vol.Optional("ssl"): bool,
                vol.Required("password"): selector.TextSelector(selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)),
                vol.Optional("mode"): selector.SelectSelector(selector.SelectSelectorConfig(options=["fast", "slow"])),
                vol.Optional("where"): selector.LocationSelector(),
            }
        )
        return self.async_show_form(step_id="manual", data_schema=schema, errors=errors)

    async def async_step_cloud(self, user_input: dict[str, Any] | None = None) -> config_entries.ConfigFlowResult:
        return self.async_abort(reason="not_supported")

    async def async_step_zeroconf(self, discovery_info: Any) -> config_entries.ConfigFlowResult:
        await self.async_set_unique_id("box-1")
        self.context["title_placeholders"] = {"name": "Living room box"}
        return await self.async_step_manual()


@pytest.fixture
def flowtest(hass: HomeAssistant, commands: None):
    mock_integration(hass, MockModule("flowtest"))
    mock_platform(hass, "flowtest.config_flow", None)
    with mock_config_flow("flowtest", FlowTest):
        yield


@pytest.mark.parametrize("message", ALL_MESSAGES, ids=lambda message: message["type"])
async def test_a_member_is_refused_everything(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, member_token: str, message: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass, member_token)
    assert (await refused(client, message))["code"] == "unauthorized"


# ------------------------------------------------------------------ flows


async def test_lists_the_integrations_that_set_up_here(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    handlers = (await answered(client, {"type": "casaui/ha/flow_handlers"}))["handlers"]
    by_domain = {row["domain"]: row for row in handlers}
    assert by_domain["hue"]["name"] == "Philips Hue"
    assert by_domain["hue"]["handler"] == "hue"
    assert by_domain["template"]["kind"] == "helper"
    # A YAML-only integration cannot be added from the interface.
    assert "currencylayer" not in by_domain
    names = [row["name"].lower() for row in handlers]
    assert names == sorted(names)


async def test_strange_ids_are_refused(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    assert (await refused(client, {"type": "casaui/ha/flow_start", "handler": "../x"}))["code"] == "invalid_format"
    assert (await refused(client, {"type": "casaui/ha/flow_step", "flow_id": "a/b"}))["code"] == "invalid_format"
    assert (await refused(client, {"type": "casaui/ha/flow_step", "flow_id": "abc", "language": "x y"}))["code"] == "invalid_format"
    assert (await refused(client, {"type": "casaui/ha/flow_step", "flow_id": "abc"}))["code"] == "not_found"
    assert (await refused(client, {"type": "casaui/ha/flow_start", "handler": "no_such_thing"}))["code"] in ("not_found", "home_assistant_error")


async def test_walks_a_setup_from_the_menu_to_the_entry(
    hass: HomeAssistant, flowtest: None, hass_ws_client: WebSocketGenerator
) -> None:
    client = await hass_ws_client(hass)
    menu = await answered(client, {"type": "casaui/ha/flow_start", "handler": "flowtest", "language": "en"})
    assert menu["type"] == "menu"
    assert [option["value"] for option in menu["menu"]] == ["manual", "cloud"]
    assert menu["menu"][0]["label"] == "Manual"

    form = await answered(client, {"type": "casaui/ha/flow_step", "flow_id": menu["flow_id"], "user_input": {"next_step_id": "manual"}})
    assert form["type"] == "form"
    fields = {field["name"]: field for field in form["fields"]}
    assert fields["host"] == {"name": "host", "label": "Host", "help": None, "required": True, "default": "192.168.1.2", "kind": "text"}
    assert fields["port"]["kind"] == "number" and fields["port"]["step"] == 1 and fields["port"]["required"] is False
    assert fields["ssl"]["kind"] == "boolean"
    assert fields["password"]["kind"] == "password"
    assert fields["mode"]["kind"] == "select"
    assert fields["mode"]["options"] == [{"value": "fast", "label": "fast"}, {"value": "slow", "label": "slow"}]
    assert fields["where"]["kind"] == "unsupported" and fields["where"]["selector"] == "location"

    wrong = await answered(
        client, {"type": "casaui/ha/flow_step", "flow_id": form["flow_id"], "user_input": {"host": "bad", "password": "x"}}
    )
    assert wrong["type"] == "form"
    assert wrong["errors"] == {"base": "Cannot connect"}

    done = await answered(
        client, {"type": "casaui/ha/flow_step", "flow_id": form["flow_id"], "user_input": {"host": "box.local", "password": "x"}}
    )
    assert done["type"] == "create_entry"
    assert done["entry_title"] == "Box at box.local"
    assert "data" not in done
    assert [entry.title for entry in hass.config_entries.async_entries("flowtest")] == ["Box at box.local"]


async def test_a_wrong_value_and_an_abort(hass: HomeAssistant, flowtest: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    menu = await answered(client, {"type": "casaui/ha/flow_start", "handler": "flowtest"})
    aborted = await answered(client, {"type": "casaui/ha/flow_step", "flow_id": menu["flow_id"], "user_input": {"next_step_id": "cloud"}})
    assert aborted["type"] == "abort"
    assert aborted["reason"] == "not_supported"
    assert aborted["description"] == "Not supported"

    menu = await answered(client, {"type": "casaui/ha/flow_start", "handler": "flowtest"})
    await answered(client, {"type": "casaui/ha/flow_step", "flow_id": menu["flow_id"], "user_input": {"next_step_id": "manual"}})
    error = await refused(client, {"type": "casaui/ha/flow_step", "flow_id": menu["flow_id"], "user_input": {"host": 5}})
    assert error["code"] == "invalid_format"
    bad_key = await refused(client, {"type": "casaui/ha/flow_step", "flow_id": menu["flow_id"], "user_input": {"a b": 1}})
    assert bad_key["code"] == "invalid_format"
    assert await answered(client, {"type": "casaui/ha/flow_abort", "flow_id": menu["flow_id"]}) == {"ok": True}
    assert hass.config_entries.flow.async_progress() == []
    # Stopping one that already ended is what was asked for.
    assert await answered(client, {"type": "casaui/ha/flow_abort", "flow_id": menu["flow_id"]}) == {"ok": True}


async def test_lists_and_ignores_what_was_found(hass: HomeAssistant, flowtest: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    await hass.config_entries.flow.async_init("flowtest", context={"source": config_entries.SOURCE_ZEROCONF}, data={})
    await answered(client, {"type": "casaui/ha/flow_start", "handler": "flowtest"})
    found = (await answered(client, {"type": "casaui/ha/flow_progress"}))["flows"]
    assert len(found) == 1
    assert found[0]["handler"] == "flowtest"
    assert found[0]["source"] == "zeroconf"
    assert found[0]["can_ignore"] is True

    step = await answered(client, {"type": "casaui/ha/flow_step", "flow_id": found[0]["flow_id"]})
    assert step["type"] == "form" and step["step_id"] == "manual"

    assert await answered(client, {"type": "casaui/ha/flow_ignore", "flow_id": found[0]["flow_id"]}) == {"ok": True}
    await hass.async_block_till_done()
    assert (await answered(client, {"type": "casaui/ha/flow_progress"}))["flows"] == []
    ignored = hass.config_entries.async_entries("flowtest", include_ignore=True)
    assert [entry.source for entry in ignored] == [config_entries.SOURCE_IGNORE]


# ------------------------------------------------------------------ users


async def owner_token(hass: HomeAssistant) -> str:
    group = await hass.auth.async_get_group(GROUP_ID_ADMIN)
    owner = MockUser(name="Andrei", is_owner=True, groups=[group]).add_to_hass(hass)
    credential = Credentials(
        id="mock-owner-credential", auth_provider_type="homeassistant", auth_provider_id=None, data={"username": "andrei"}, is_new=False
    )
    owner.credentials.append(credential)
    refresh_token = await hass.auth.async_create_refresh_token(owner, CLIENT_ID, credential=credential)
    return hass.auth.async_create_access_token(refresh_token)


async def test_creates_changes_and_deletes_an_account(
    hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator, local_auth: local_auth_provider.HassAuthProvider
) -> None:
    client = await hass_ws_client(hass, await owner_token(hass))
    created = (
        await answered(
            client,
            {"type": "casaui/ha/user_create", "name": " Ana ", "username": "ana", "password": "secret-1", "admin": False, "local_only": True},
        )
    )["user"]
    assert created["name"] == "Ana"
    assert created["username"] == "ana"
    assert created["admin"] is False and created["local_only"] is True and created["active"] is True
    await local_auth.async_validate_login("ana", "secret-1")

    taken = await refused(client, {"type": "casaui/ha/user_create", "name": "Ana 2", "username": "ana", "password": "secret-2"})
    assert taken["code"] == "username_exists"
    assert (await refused(client, {"type": "casaui/ha/user_create", "name": "X", "username": "a b", "password": "p"}))["code"] == "invalid_format"

    listing = await answered(client, {"type": "casaui/ha/users"})
    assert listing["i_am_owner"] is True
    assert listing["users"][0]["owner"] is True and listing["users"][0]["me"] is True
    assert "Ana" in [row["name"] for row in listing["users"]]
    assert not any(row["name"] == "Home Assistant Content" for row in listing["users"])

    updated = (await answered(client, {"type": "casaui/ha/user_update", "user_id": created["id"], "admin": True, "active": False}))["user"]
    assert updated["admin"] is True and updated["active"] is False

    assert await answered(client, {"type": "casaui/ha/user_password", "user_id": created["id"], "password": "secret-3"}) == {"ok": True}
    await local_auth.async_validate_login("ana", "secret-3")

    assert await answered(client, {"type": "casaui/ha/user_delete", "user_id": created["id"]}) == {"ok": True}
    assert await hass.auth.async_get_user(created["id"]) is None
    with pytest.raises(local_auth_provider.InvalidAuth):
        await local_auth.async_validate_login("ana", "secret-3")


async def test_the_owner_and_oneself_stay(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    token = await owner_token(hass)
    client = await hass_ws_client(hass, token)
    me = next(row for row in (await answered(client, {"type": "casaui/ha/users"}))["users"] if row["me"])
    assert (await refused(client, {"type": "casaui/ha/user_delete", "user_id": me["id"]}))["code"] == "cannot_change_self"
    assert (await refused(client, {"type": "casaui/ha/user_update", "user_id": me["id"], "active": False}))["code"] == "cannot_change_owner"

    admin_client = await hass_ws_client(hass)
    assert (await refused(admin_client, {"type": "casaui/ha/user_delete", "user_id": me["id"]}))["code"] == "cannot_change_owner"
    assert (await refused(admin_client, {"type": "casaui/ha/user_password", "user_id": me["id"], "password": "x"}))["code"] == "unauthorized"
    assert (await refused(admin_client, {"type": "casaui/ha/user_update", "user_id": "../x"}))["code"] == "invalid_format"
    system = await hass.auth.async_create_system_user("Robot")
    assert (await refused(admin_client, {"type": "casaui/ha/user_delete", "user_id": system.id}))["code"] == "not_found"


# ---------------------------------------------------------------- restore


async def test_restore_without_the_backup_integration(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    client = await hass_ws_client(hass)
    assert (await refused(client, {"type": "casaui/ha/backup_restore", "backup_id": "../x"}))["code"] == "invalid_format"
    assert (await refused(client, {"type": "casaui/ha/backup_restore", "backup_id": "abc"}))["code"] == "not_supported"


async def test_restores_everything_or_home_assistant_only(hass: HomeAssistant, commands: None, hass_ws_client: WebSocketGenerator) -> None:
    backup = MagicMock(
        agents={"hassio.local": MagicMock(), "cloud.cloud": MagicMock()},
        addons=[MagicMock(slug="core_mosquitto")],
        folders=["share"],
        database_included=True,
    )
    manager = MagicMock()
    manager.async_get_backup = AsyncMock(return_value=(backup, {}))
    manager.async_restore_backup = AsyncMock(return_value=None)
    hass.config.components.add("hassio")
    with patch("custom_components.casaui.ha_admin._backup_manager", return_value=manager):
        client = await hass_ws_client(hass)
        assert await answered(client, {"type": "casaui/ha/backup_restore", "backup_id": "abc", "password": "p"}) == {"ok": True}
        manager.async_restore_backup.assert_awaited_with(
            "abc",
            agent_id="hassio.local",
            password="p",
            restore_addons=["core_mosquitto"],
            restore_database=True,
            restore_folders=["share"],
            restore_homeassistant=True,
        )
        await answered(client, {"type": "casaui/ha/backup_restore", "backup_id": "abc", "everything": False})
        assert manager.async_restore_backup.await_args.kwargs["restore_addons"] is None
        assert manager.async_restore_backup.await_args.kwargs["restore_folders"] is None

        class IncorrectPasswordError(Exception):
            pass

        manager.async_restore_backup.side_effect = IncorrectPasswordError()
        assert (await refused(client, {"type": "casaui/ha/backup_restore", "backup_id": "abc"}))["code"] == "password_incorrect"
        manager.async_get_backup.return_value = (None, {})
        assert (await refused(client, {"type": "casaui/ha/backup_restore", "backup_id": "abc"}))["code"] == "not_found"
