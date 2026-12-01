"""Energy, network, voice and the developer tools, from Casa UI's Settings.

What an administrator otherwise does on those Home Assistant pages, under
Home Assistant's own rules. Every command answers an administrator only.

* ``casaui/ha/energy`` what the Energy dashboard counts: its sources and the
  devices it follows, with the energy sensors that could be added;
  ``casaui/ha/energy_device`` ``{statistic_id, add, name?}`` follows one more
  device, or one fewer.
* ``casaui/ha/network`` Home Assistant's addresses (on the home network and
  from outside) and its network adapters; ``casaui/ha/network_urls``
  ``{internal_url?, external_url?}`` sets the addresses (``""`` clears one);
  ``casaui/ha/network_adapters`` ``{adapters}`` the adapters Home Assistant
  listens on (none: chosen automatically).
* ``casaui/ha/voice`` the voice assistants, the preferred one, and what the
  voice may control; ``casaui/ha/voice_preferred`` ``{pipeline_id}``;
  ``casaui/ha/voice_expose`` ``{entity_ids, expose}``.
* ``casaui/ha/template`` ``{template}`` renders a template once.
* ``casaui/ha/action`` ``{domain, service, data?}`` runs an action, answering
  what it returns.
* ``casaui/ha/server`` ``{action}``: ``check_config``, ``reload_all`` or
  ``restart`` (only after the configuration checks out).
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any
from urllib.parse import urlsplit

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, SupportsResponse
from homeassistant.exceptions import HomeAssistantError

_LOGGER = logging.getLogger(__name__)

ENERGY_TYPE = "casaui/ha/energy"
ENERGY_DEVICE_TYPE = "casaui/ha/energy_device"
NETWORK_TYPE = "casaui/ha/network"
NETWORK_URLS_TYPE = "casaui/ha/network_urls"
NETWORK_ADAPTERS_TYPE = "casaui/ha/network_adapters"
VOICE_TYPE = "casaui/ha/voice"
VOICE_PREFERRED_TYPE = "casaui/ha/voice_preferred"
VOICE_EXPOSE_TYPE = "casaui/ha/voice_expose"
TEMPLATE_TYPE = "casaui/ha/template"
ACTION_TYPE = "casaui/ha/action"
SERVER_TYPE = "casaui/ha/server"

# What the app sends, checked again here (src/services/haSystemProtocol.ts).
ENTITY_ID = re.compile(r"^[a-z0-9_]{1,64}\.[a-z0-9_]{1,255}$")
STATISTIC_ID = re.compile(r"^[a-z0-9_]{1,64}[.:][a-z0-9_]{1,255}$")
DOMAIN_NAME = re.compile(r"^[a-z0-9_]{1,64}$")
ADAPTER_NAME = re.compile(r"^[A-Za-z0-9_.:@-]{1,64}$")
PIPELINE_ID = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
SERVER_ACTIONS = ("check_config", "reload_all", "restart")
TEMPLATE_MAX = 20_000
RESULT_MAX = 50_000
DATA_MAX = 32_000
EXPOSE_MAX = 500
URL_MAX = 255
RENDER_SECONDS = 5
CONVERSATION = "conversation"


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(
        msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can change Home Assistant's settings."
    )
    return True


def _invalid(connection: websocket_api.ActiveConnection, msg: dict[str, Any], what: str) -> None:
    connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, what)


def _name_of(hass: HomeAssistant, entity_id: str) -> str:
    state = hass.states.get(entity_id)
    if state is not None and state.attributes.get("friendly_name"):
        return str(state.attributes["friendly_name"])
    return entity_id


# ------------------------------------------------------------------ energy


async def _energy_manager(hass: HomeAssistant) -> Any:
    if "energy" not in hass.config.components:
        return None
    from homeassistant.components.energy.data import async_get_manager

    return await async_get_manager(hass)


def _source_rows(hass: HomeAssistant, sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows = []
    for source in sources:
        pairs: list[tuple[str, Any]] = [(key, value) for key, value in source.items() if key.startswith("stat_")]
        for key, stat_key in (("flow_from", "stat_energy_from"), ("flow_to", "stat_energy_to")):
            pairs.extend((f"{key}.{stat_key}", flow.get(stat_key)) for flow in source.get(key) or [] if isinstance(flow, dict))
        stats = [
            {"role": role, "statistic_id": statistic_id, "name": _name_of(hass, statistic_id)}
            for role, statistic_id in pairs
            if isinstance(statistic_id, str) and statistic_id
        ]
        rows.append({"type": str(source.get("type", "")), "name": source.get("name"), "stats": stats})
    return rows


def _energy_candidates(hass: HomeAssistant, used: set[str]) -> list[dict[str, str]]:
    rows = []
    for state in hass.states.async_all("sensor"):
        if state.entity_id in used:
            continue
        if state.attributes.get("device_class") != "energy":
            continue
        if state.attributes.get("state_class") not in ("total", "total_increasing"):
            continue
        rows.append({"statistic_id": state.entity_id, "name": _name_of(hass, state.entity_id)})
    rows.sort(key=lambda row: row["name"].lower())
    return rows


async def _energy_answer(hass: HomeAssistant) -> dict[str, Any]:
    manager = await _energy_manager(hass)
    if manager is None:
        return {"available": False, "sources": [], "devices": [], "candidates": []}
    data = manager.data or manager.default_preferences()
    sources = _source_rows(hass, list(data.get("energy_sources") or []))
    devices = [
        {
            "statistic_id": device["stat_consumption"],
            "name": device.get("name") or _name_of(hass, device["stat_consumption"]),
        }
        for device in data.get("device_consumption") or []
        if isinstance(device, dict) and isinstance(device.get("stat_consumption"), str)
    ]
    used = {stat["statistic_id"] for source in sources for stat in source["stats"]} | {
        device["statistic_id"] for device in devices
    }
    return {"available": True, "sources": sources, "devices": devices, "candidates": _energy_candidates(hass, used)}


@websocket_api.websocket_command({vol.Required("type"): ENERGY_TYPE})
@websocket_api.async_response
async def _ws_energy(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    connection.send_result(msg["id"], await _energy_answer(hass))


@websocket_api.websocket_command(
    {
        vol.Required("type"): ENERGY_DEVICE_TYPE,
        vol.Required("statistic_id"): str,
        vol.Required("add"): bool,
        vol.Optional("name"): str,
    }
)
@websocket_api.async_response
async def _ws_energy_device(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    statistic_id = msg["statistic_id"]
    name = (msg.get("name") or "").strip()
    if not STATISTIC_ID.match(statistic_id) or len(name) > 100:
        _invalid(connection, msg, "Unknown sensor.")
        return
    manager = await _energy_manager(hass)
    if manager is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "The Energy dashboard is not set up.")
        return
    data = manager.data or manager.default_preferences()
    devices = [dict(device) for device in data.get("device_consumption") or [] if device.get("stat_consumption") != statistic_id]
    if msg["add"]:
        device: dict[str, Any] = {"stat_consumption": statistic_id}
        if name:
            device["name"] = name
        devices.append(device)
    await manager.async_update({"device_consumption": devices})
    connection.send_result(msg["id"], await _energy_answer(hass))


# ----------------------------------------------------------------- network


def _url_ok(value: str) -> bool:
    if value == "":
        return True
    if len(value) > URL_MAX or any(ord(char) <= 32 for char in value):
        return False
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return False
    return (
        parts.scheme in ("http", "https")
        and bool(parts.hostname)
        and parts.username is None
        and parts.password is None
        and parts.path in ("", "/")
        and not parts.query
        and not parts.fragment
        and (port is None or 0 < port < 65536)
    )


async def _network_answer(hass: HomeAssistant) -> dict[str, Any]:
    adapters: list[dict[str, Any]] = []
    configured: list[str] = []
    available = "network" in hass.config.components
    if available:
        from homeassistant.components.network.network import async_get_network

        network = await async_get_network(hass)
        configured = list(network.configured_adapters)
        for adapter in network.adapters:
            adapters.append(
                {
                    "name": adapter["name"],
                    "enabled": bool(adapter["enabled"]),
                    "default": bool(adapter["default"]),
                    "auto": bool(adapter["auto"]),
                    "ipv4": [f"{item['address']}/{item['network_prefix']}" for item in adapter["ipv4"]],
                    "ipv6": [f"{item['address']}/{item['network_prefix']}" for item in adapter["ipv6"]],
                }
            )
    return {
        "available": available,
        "internal_url": hass.config.internal_url,
        "external_url": hass.config.external_url,
        "adapters": adapters,
        "configured_adapters": configured,
    }


@websocket_api.websocket_command({vol.Required("type"): NETWORK_TYPE})
@websocket_api.async_response
async def _ws_network(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    connection.send_result(msg["id"], await _network_answer(hass))


@websocket_api.websocket_command(
    {vol.Required("type"): NETWORK_URLS_TYPE, vol.Optional("internal_url"): str, vol.Optional("external_url"): str}
)
@websocket_api.async_response
async def _ws_network_urls(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    changes = {key: msg[key].strip().rstrip("/") for key in ("internal_url", "external_url") if key in msg}
    if not changes or not all(_url_ok(value) for value in changes.values()):
        _invalid(connection, msg, "invalid_url")
        return
    try:
        await hass.config.async_update(**{key: value or None for key, value in changes.items()})
    except (HomeAssistantError, ValueError) as err:
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "Not saved.")
        return
    connection.send_result(msg["id"], await _network_answer(hass))


@websocket_api.websocket_command({vol.Required("type"): NETWORK_ADAPTERS_TYPE, vol.Required("adapters"): [str]})
@websocket_api.async_response
async def _ws_network_adapters(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    if "network" not in hass.config.components:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "The network integration is not loaded.")
        return
    from homeassistant.components.network.network import async_get_network

    network = await async_get_network(hass)
    known = {adapter["name"] for adapter in network.adapters}
    adapters = msg["adapters"]
    if len(adapters) > 32 or not all(ADAPTER_NAME.match(name) and name in known for name in adapters):
        _invalid(connection, msg, "Unknown adapter.")
        return
    await network.async_reconfig({"configured_adapters": list(dict.fromkeys(adapters))})
    connection.send_result(msg["id"], await _network_answer(hass))


# ------------------------------------------------------------------- voice


def _exposing(hass: HomeAssistant) -> bool:
    from homeassistant.components.homeassistant.const import DATA_EXPOSED_ENTITIES

    return DATA_EXPOSED_ENTITIES in hass.data


def _voice_answer(hass: HomeAssistant) -> dict[str, Any]:
    pipelines: list[dict[str, Any]] = []
    preferred: str | None = None
    if "assist_pipeline" in hass.config.components:
        from homeassistant.components.assist_pipeline.pipeline import (
            async_get_pipeline,
            async_get_pipelines,
        )

        try:
            preferred = async_get_pipeline(hass).id
        except Exception:  # noqa: BLE001 - no preferred one yet
            preferred = None
        for pipeline in async_get_pipelines(hass):
            pipelines.append(
                {
                    "id": pipeline.id,
                    "name": pipeline.name,
                    "language": pipeline.language,
                    "conversation_engine": pipeline.conversation_engine,
                    "stt_engine": pipeline.stt_engine,
                    "tts_engine": pipeline.tts_engine,
                    "wake_word_entity": pipeline.wake_word_entity,
                }
            )
    pipelines.sort(key=lambda row: str(row["name"]).lower())
    entities: list[dict[str, Any]] = []
    exposing = _exposing(hass)
    if exposing:
        from homeassistant.components.homeassistant.exposed_entities import (
            async_should_expose,
        )

        for state in hass.states.async_all():
            if state.domain in ("automation", "script", "zone", "sun", "update", "event", "persistent_notification"):
                continue
            entities.append(
                {
                    "entity_id": state.entity_id,
                    "name": str(state.attributes.get("friendly_name") or state.entity_id),
                    "exposed": async_should_expose(hass, CONVERSATION, state.entity_id),
                }
            )
        entities.sort(key=lambda row: (not row["exposed"], row["name"].lower()))
    return {"available": bool(pipelines) or exposing, "pipelines": pipelines, "preferred": preferred, "entities": entities}


@websocket_api.websocket_command({vol.Required("type"): VOICE_TYPE})
@websocket_api.async_response
async def _ws_voice(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    connection.send_result(msg["id"], _voice_answer(hass))


@websocket_api.websocket_command({vol.Required("type"): VOICE_PREFERRED_TYPE, vol.Required("pipeline_id"): str})
@websocket_api.async_response
async def _ws_voice_preferred(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    if not PIPELINE_ID.match(msg["pipeline_id"]):
        _invalid(connection, msg, "Unknown assistant.")
        return
    if "assist_pipeline" not in hass.config.components:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Assist is not set up.")
        return
    from homeassistant.components.assist_pipeline.pipeline import KEY_ASSIST_PIPELINE

    store = hass.data[KEY_ASSIST_PIPELINE].pipeline_store
    if msg["pipeline_id"] not in store.data:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown assistant.")
        return
    store.async_set_preferred_item(msg["pipeline_id"])
    connection.send_result(msg["id"], _voice_answer(hass))


@websocket_api.websocket_command(
    {vol.Required("type"): VOICE_EXPOSE_TYPE, vol.Required("entity_ids"): [str], vol.Required("expose"): bool}
)
@websocket_api.async_response
async def _ws_voice_expose(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    entity_ids = msg["entity_ids"]
    if not entity_ids or len(entity_ids) > EXPOSE_MAX or not all(ENTITY_ID.match(entity_id) for entity_id in entity_ids):
        _invalid(connection, msg, "Unknown entity.")
        return
    if not _exposing(hass):
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Assist is not set up.")
        return
    from homeassistant.components.homeassistant.exposed_entities import (
        async_expose_entity,
    )

    for entity_id in entity_ids:
        async_expose_entity(hass, CONVERSATION, entity_id, msg["expose"])
    connection.send_result(msg["id"], {"ok": True})


# --------------------------------------------------------- developer tools


def _clip(value: Any) -> tuple[Any, bool]:
    """A value small enough to send back, and whether it was cut."""
    try:
        text = json.dumps(value, default=str)
    except (TypeError, ValueError):
        text = json.dumps(str(value))
    if len(text) <= RESULT_MAX:
        return json.loads(text), False
    return text[:RESULT_MAX], True


@websocket_api.websocket_command({vol.Required("type"): TEMPLATE_TYPE, vol.Required("template"): str})
@websocket_api.async_response
async def _ws_template(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    text = msg["template"]
    if not text.strip() or len(text) > TEMPLATE_MAX:
        _invalid(connection, msg, "empty_or_long")
        return
    from homeassistant.helpers.template import Template

    template = Template(text, hass)
    try:
        if await template.async_render_will_timeout(RENDER_SECONDS):
            connection.send_result(msg["id"], {"ok": False, "error": "timeout"})
            return
        rendered = template.async_render(parse_result=False)
    except Exception as err:  # noqa: BLE001 - the template's own error is the answer
        connection.send_result(msg["id"], {"ok": False, "error": str(err) or type(err).__name__})
        return
    result, truncated = _clip(str(rendered))
    connection.send_result(msg["id"], {"ok": True, "result": result, "truncated": truncated})


@websocket_api.websocket_command(
    {vol.Required("type"): ACTION_TYPE, vol.Required("domain"): str, vol.Required("service"): str, vol.Optional("data"): dict}
)
@websocket_api.async_response
async def _ws_action(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    domain, service, data = msg["domain"], msg["service"], msg.get("data") or {}
    if not DOMAIN_NAME.match(domain) or not DOMAIN_NAME.match(service):
        _invalid(connection, msg, "Unknown action.")
        return
    try:
        if len(json.dumps(data, default=str)) > DATA_MAX:
            _invalid(connection, msg, "The data is too long.")
            return
    except (TypeError, ValueError):
        _invalid(connection, msg, "The data is not valid.")
        return
    if not hass.services.has_service(domain, service):
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, f"{domain}.{service} does not exist.")
        return
    supports = hass.services.supports_response(domain, service)
    try:
        response = await hass.services.async_call(
            domain,
            service,
            data,
            blocking=True,
            context=connection.context(msg),
            return_response=supports != SupportsResponse.NONE,
        )
    except (vol.Invalid, HomeAssistantError, ValueError) as err:
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The action failed.")
        return
    result, truncated = _clip(response)
    connection.send_result(msg["id"], {"ok": True, "response": result, "truncated": truncated})


async def _check_config(hass: HomeAssistant) -> dict[str, Any]:
    from homeassistant.helpers.check_config import async_check_ha_config_file

    checked = await async_check_ha_config_file(hass)
    return {
        "valid": not checked.errors,
        "errors": [str(error.message)[:2000] for error in checked.errors][:50],
        "warnings": [str(warning.message)[:2000] for warning in checked.warnings][:50],
    }


@websocket_api.websocket_command({vol.Required("type"): SERVER_TYPE, vol.Required("action"): vol.In(SERVER_ACTIONS)})
@websocket_api.async_response
async def _ws_server(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    action = msg["action"]
    try:
        if action == "check_config":
            connection.send_result(msg["id"], await _check_config(hass))
            return
        if action == "reload_all":
            await hass.services.async_call("homeassistant", "reload_all", blocking=True, context=connection.context(msg))
            connection.send_result(msg["id"], {"ok": True})
            return
        checked = await _check_config(hass)
        if not checked["valid"]:
            connection.send_result(msg["id"], {"ok": False, **checked})
            return
        # Answer first: the restart ends this connection.
        connection.send_result(msg["id"], {"ok": True, **checked})
        hass.async_create_task(
            hass.services.async_call("homeassistant", "restart", context=connection.context(msg)),
            "casaui restart",
        )
    except (asyncio.CancelledError, KeyboardInterrupt):
        raise
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "It did not work.")


def async_register_ha_system(hass: HomeAssistant) -> None:
    """Register the commands, once per start."""
    for command in (
        _ws_energy,
        _ws_energy_device,
        _ws_network,
        _ws_network_urls,
        _ws_network_adapters,
        _ws_voice,
        _ws_voice_preferred,
        _ws_voice_expose,
        _ws_template,
        _ws_action,
        _ws_server,
    ):
        websocket_api.async_register_command(hass, command)
