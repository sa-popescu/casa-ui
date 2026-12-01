"""Adding an integration or a device from Casa UI's Settings: Home Assistant's
own setup steps, drawn by Casa UI.

The same flows Home Assistant's "Add integration" opens, through the same flow
manager. Each answer carries the step already put into words, in the language
asked for: the title, the text, each field with its label and help, the
choices of a list, the errors. A field Casa UI cannot draw is marked, and the
page then offers Home Assistant's own dialog for that step. Every command
answers an administrator only.

* ``casaui/ha/flow_handlers`` the integrations that can be added here, by name.
* ``casaui/ha/flow_progress`` ``{language?}`` what Home Assistant found on its
  own and waits for someone to set up.
* ``casaui/ha/flow_start`` ``{handler, language?}`` starts adding one.
* ``casaui/ha/flow_step`` ``{flow_id, user_input?, language?}`` answers the
  step, or (without user_input) reads it again, for a step that waits on
  something outside.
* ``casaui/ha/flow_abort`` ``{flow_id}`` stops it.
* ``casaui/ha/flow_ignore`` ``{flow_id}`` stops a found device for good, as
  Home Assistant's Ignore does.
"""

from __future__ import annotations

import logging
import re
from typing import Any

import voluptuous as vol
from homeassistant import config_entries, data_entry_flow, loader
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers import translation

_LOGGER = logging.getLogger(__name__)

FLOW_HANDLERS_TYPE = "casaui/ha/flow_handlers"
FLOW_PROGRESS_TYPE = "casaui/ha/flow_progress"
FLOW_START_TYPE = "casaui/ha/flow_start"
FLOW_STEP_TYPE = "casaui/ha/flow_step"
FLOW_ABORT_TYPE = "casaui/ha/flow_abort"
FLOW_IGNORE_TYPE = "casaui/ha/flow_ignore"

# What the app sends, checked again here (src/services/haFlowsProtocol.ts).
HANDLER = re.compile(r"^[a-z0-9_]{1,64}$")
FLOW_ID = re.compile(r"^[A-Za-z0-9]{1,64}$")
LANGUAGE = re.compile(r"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$")
FIELD_NAME = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
ENTITY_CHOICES_MAX = 500
# The sources a person did not start: what Home Assistant found by itself.
USER_SOURCES = (config_entries.SOURCE_USER, config_entries.SOURCE_RECONFIGURE, config_entries.SOURCE_IGNORE)


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(
        msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can add integrations to Home Assistant."
    )
    return True


def _bad(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    """Refuse an id or a handler that is not one; say so."""
    if "handler" in msg and not HANDLER.match(msg["handler"]):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown integration.")
        return True
    if "flow_id" in msg and not FLOW_ID.match(msg["flow_id"]):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown setup.")
        return True
    if "language" in msg and not LANGUAGE.match(msg["language"]):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown language.")
        return True
    return False


def _language(hass: HomeAssistant, msg: dict[str, Any]) -> str:
    return msg.get("language") or hass.config.language or "en"


# ------------------------------------------------------------------- names


async def _integration_names(hass: HomeAssistant) -> dict[str, dict[str, Any]]:
    """Every integration that sets up from the interface: domain to name and kind."""
    descriptions = await loader.async_get_integration_descriptions(hass)
    names: dict[str, dict[str, Any]] = {}

    def add(domain: str, item: dict[str, Any], kind: str, brand: str | None = None) -> None:
        if not isinstance(item, dict):
            return
        nested = item.get("integrations")
        if isinstance(nested, dict):
            for child, child_item in nested.items():
                add(child, child_item, kind, item.get("name") if isinstance(item.get("name"), str) else None)
            return
        handler = domain
        if item.get("integration_type") == "virtual":
            handler = item.get("supported_by") or ""
            if not handler:
                return
        elif not item.get("config_flow"):
            return
        name = item.get("name") if isinstance(item.get("name"), str) and item.get("name") else domain
        if brand and brand not in name:
            name = f"{brand} {name}"
        names.setdefault(domain, {"handler": handler, "name": name, "kind": kind})

    for source in ("core", "custom"):
        for kind in ("integration", "helper"):
            for domain, item in (descriptions.get(source, {}).get(kind) or {}).items():
                add(domain, item, kind)
    # A virtual entry whose integration does not set up from the interface is no use.
    return {domain: row for domain, row in names.items() if row["handler"] == domain or row["handler"] in names}


@websocket_api.websocket_command({vol.Required("type"): FLOW_HANDLERS_TYPE})
@websocket_api.async_response
async def _ws_flow_handlers(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg):
        return
    try:
        names = await _integration_names(hass)
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "Could not read the integrations.")
        return
    rows = [{"domain": domain, **row} for domain, row in names.items()]
    rows.sort(key=lambda row: str(row["name"]).lower())
    connection.send_result(msg["id"], {"handlers": rows})


# -------------------------------------------------------------- the steps


def _fill(text: str | None, placeholders: dict[str, Any] | None) -> str | None:
    if not text:
        return None
    if not placeholders:
        return text
    return re.sub(r"\{(\w+)\}", lambda match: str(placeholders.get(match.group(1), match.group(0))), text)


def _humanize(key: str) -> str:
    return key.replace("_", " ").strip().capitalize()


class _Strings:
    """One integration's words for its setup, in one language."""

    def __init__(self, domain: str, config: dict[str, str], selector: dict[str, str]) -> None:
        self._config = config
        self._selector = selector
        self._domain = domain

    def config(self, path: str) -> str | None:
        return self._config.get(f"component.{self._domain}.config.{path}")

    def option(self, translation_key: str | None, value: str) -> str | None:
        if not translation_key:
            return None
        return self._selector.get(f"component.{self._domain}.selector.{translation_key}.options.{value}")


async def _strings(hass: HomeAssistant, domain: str, language: str) -> _Strings:
    try:
        config = await translation.async_get_translations(hass, language, "config", [domain])
        selector = await translation.async_get_translations(hass, language, "selector", [domain])
    except Exception as err:  # noqa: BLE001 - without words the keys stand in for them
        _LOGGER.debug("Casa UI could not read %s's words: %s", domain, err)
        config, selector = {}, {}
    return _Strings(domain, config, selector)


def _entity_choices(hass: HomeAssistant, config: dict[str, Any]) -> list[dict[str, str]]:
    domains: set[str] = set()
    filters = config.get("filter")
    for item in filters if isinstance(filters, list) else [filters] if isinstance(filters, dict) else []:
        domain = item.get("domain") if isinstance(item, dict) else None
        if isinstance(domain, str):
            domains.add(domain)
        elif isinstance(domain, list):
            domains.update(value for value in domain if isinstance(value, str))
    if isinstance(config.get("domain"), str):
        domains.add(config["domain"])
    rows = []
    for state in hass.states.async_all():
        if domains and state.domain not in domains:
            continue
        rows.append({"value": state.entity_id, "label": str(state.attributes.get("friendly_name") or state.entity_id)})
        if len(rows) >= ENTITY_CHOICES_MAX:
            break
    rows.sort(key=lambda row: row["label"].lower())
    return rows


def _select_options(options: Any, strings: _Strings, translation_key: str | None) -> list[dict[str, str]]:
    rows = []
    for option in options if isinstance(options, list) else []:
        if isinstance(option, dict):
            value = str(option.get("value", ""))
            label = str(option.get("label") or value)
        elif isinstance(option, (list, tuple)) and option:
            value = str(option[0])
            label = str(option[1]) if len(option) > 1 else value
        else:
            value = label = str(option)
        rows.append({"value": value, "label": strings.option(translation_key, value) or label})
    return rows


def _field(
    hass: HomeAssistant, item: dict[str, Any], strings: _Strings, step: str, section: str | None
) -> dict[str, Any]:
    """One field of a form, as Casa UI draws it."""
    name = str(item.get("name", ""))
    prefix = f"step.{step}.sections.{section}." if section else f"step.{step}."
    field: dict[str, Any] = {
        "name": name,
        "label": strings.config(f"{prefix}data.{name}") or _humanize(name),
        "help": strings.config(f"{prefix}data_description.{name}"),
        "required": bool(item.get("required")) and not item.get("optional"),
    }
    description = item.get("description")
    if "default" in item:
        field["default"] = item["default"]
    elif isinstance(description, dict) and "suggested_value" in description:
        field["default"] = description["suggested_value"]

    kind = item.get("type")
    selector = item.get("selector")
    if kind == "expandable":
        field["kind"] = "section"
        field["label"] = strings.config(f"step.{step}.sections.{name}.name") or _humanize(name)
        field["help"] = strings.config(f"step.{step}.sections.{name}.description")
        field["collapsed"] = not item.get("expanded", True)
        field["fields"] = [_field(hass, child, strings, step, name) for child in item.get("schema") or []]
        field.pop("default", None)
        return field
    if kind == "string":
        field["kind"] = "text"
    elif kind in ("integer", "float"):
        field["kind"] = "number"
        field["step"] = 1 if kind == "integer" else "any"
        if "valueMin" in item:
            field["min"] = item["valueMin"]
        if "valueMax" in item:
            field["max"] = item["valueMax"]
    elif kind == "boolean":
        field["kind"] = "boolean"
    elif kind == "select":
        field["kind"] = "select"
        field["options"] = _select_options(item.get("options"), strings, None)
    elif kind == "multi_select":
        field["kind"] = "multiselect"
        options = item.get("options")
        field["options"] = _select_options(list(options.items()) if isinstance(options, dict) else options, strings, None)
    elif kind == "constant":
        field["kind"] = "constant"
        field["default"] = item.get("value")
    elif isinstance(selector, dict) and len(selector) == 1:
        (selector_name, config), = selector.items()
        config = config if isinstance(config, dict) else {}
        if selector_name == "text":
            text_type = config.get("type")
            field["kind"] = "password" if text_type == "password" else "textarea" if config.get("multiline") else "text"
            if text_type in ("email", "url", "tel", "number"):
                field["inputType"] = text_type
            if config.get("multiple"):
                field["kind"] = "unsupported"
        elif selector_name == "number":
            field["kind"] = "number"
            field["step"] = config.get("step", 1)
            for key in ("min", "max"):
                if isinstance(config.get(key), (int, float)):
                    field[key] = config[key]
            if config.get("unit_of_measurement"):
                field["unit"] = str(config["unit_of_measurement"])
        elif selector_name == "boolean":
            field["kind"] = "boolean"
        elif selector_name == "select":
            field["kind"] = "multiselect" if config.get("multiple") else "select"
            field["options"] = _select_options(config.get("options"), strings, config.get("translation_key"))
            if config.get("custom_value"):
                field["custom"] = True
        elif selector_name == "entity" and not config.get("multiple"):
            field["kind"] = "select"
            field["options"] = _entity_choices(hass, config)
        elif selector_name == "constant":
            field["kind"] = "constant"
            field["default"] = config.get("value", True)
        else:
            field["kind"] = "unsupported"
            field["selector"] = str(selector_name)
    else:
        field["kind"] = "unsupported"
    return field


def _view(hass: HomeAssistant, result: dict[str, Any], strings: _Strings, name: str) -> dict[str, Any]:
    """Home Assistant's answer to a step, put into words for the page."""
    kind = str(result.get("type"))
    step = str(result.get("step_id", ""))
    placeholders = result.get("description_placeholders") or {}
    view: dict[str, Any] = {
        "flow_id": result.get("flow_id"),
        "handler": result.get("handler"),
        "name": name,
        "type": kind,
        "step_id": step,
    }
    if kind == data_entry_flow.FlowResultType.FORM:
        schema = result.get("data_schema")
        from homeassistant.helpers import config_validation as cv
        from probatio import to_field_list

        items = to_field_list(schema, custom_serializer=cv.custom_serializer) if schema is not None else []
        view["fields"] = [_field(hass, item, strings, step, None) for item in items]
        errors = result.get("errors") or {}
        view["errors"] = {
            str(field): _fill(strings.config(f"error.{error}"), placeholders) or _humanize(str(error))
            for field, error in errors.items()
        }
        view["last_step"] = result.get("last_step")
    elif kind == data_entry_flow.FlowResultType.MENU:
        options = result.get("menu_options") or []
        pairs = list(options.items()) if isinstance(options, dict) else [(option, None) for option in options]
        view["menu"] = [
            {"value": str(value), "label": strings.config(f"step.{step}.menu_options.{value}") or label or _humanize(str(value))}
            for value, label in pairs
        ]
    elif kind == data_entry_flow.FlowResultType.ABORT:
        reason = str(result.get("reason", ""))
        view["reason"] = reason
        view["description"] = _fill(strings.config(f"abort.{reason}"), placeholders) or _humanize(reason)
    elif kind == data_entry_flow.FlowResultType.CREATE_ENTRY:
        view["entry_title"] = result.get("title")
        view["description"] = _fill(strings.config(f"create_entry.{result.get('description') or 'default'}"), placeholders)
    elif kind == data_entry_flow.FlowResultType.EXTERNAL_STEP:
        url = result.get("url")
        view["url"] = url if isinstance(url, str) and url.startswith(("https://", "http://")) else None
    elif kind == data_entry_flow.FlowResultType.SHOW_PROGRESS:
        action = result.get("progress_action")
        view["description"] = _fill(strings.config(f"progress.{action}"), placeholders)
    if kind in (data_entry_flow.FlowResultType.FORM, data_entry_flow.FlowResultType.MENU, data_entry_flow.FlowResultType.EXTERNAL_STEP):
        view["title"] = _fill(strings.config(f"step.{step}.title"), placeholders)
        view["description"] = _fill(strings.config(f"step.{step}.description"), placeholders)
    return view


async def _answer_view(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], result: dict[str, Any]
) -> None:
    handler = str(result.get("handler", ""))
    domain = str(result.get("translation_domain") or handler)
    strings = await _strings(hass, domain, _language(hass, msg))
    names = await _integration_names(hass)
    name = names.get(handler, {}).get("name") or handler
    connection.send_result(msg["id"], _view(hass, dict(result), strings, name))


def _not_found(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "This setup has ended.")


@websocket_api.websocket_command(
    {vol.Required("type"): FLOW_START_TYPE, vol.Required("handler"): str, vol.Optional("language"): str}
)
@websocket_api.async_response
async def _ws_flow_start(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or _bad(connection, msg):
        return
    try:
        result = await hass.config_entries.flow.async_init(msg["handler"], context={"source": config_entries.SOURCE_USER})
    except data_entry_flow.UnknownHandler:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown integration.")
        return
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The setup did not start.")
        return
    await _answer_view(hass, connection, msg, result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): FLOW_STEP_TYPE,
        vol.Required("flow_id"): str,
        vol.Optional("user_input"): dict,
        vol.Optional("language"): str,
    }
)
@websocket_api.async_response
async def _ws_flow_step(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or _bad(connection, msg):
        return
    user_input = msg.get("user_input")
    if user_input is not None and not all(isinstance(key, str) and FIELD_NAME.match(key) for key in user_input):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown field.")
        return
    try:
        result = await hass.config_entries.flow.async_configure(msg["flow_id"], user_input)
    except data_entry_flow.UnknownFlow:
        _not_found(connection, msg)
        return
    except data_entry_flow.InvalidData as err:
        fields = ", ".join(sorted(str(key) for key in (err.schema_errors or {}))) or "the values"
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, f"Check {fields}.")
        return
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "The step failed.")
        return
    await _answer_view(hass, connection, msg, result)


@websocket_api.websocket_command({vol.Required("type"): FLOW_ABORT_TYPE, vol.Required("flow_id"): str})
@websocket_api.async_response
async def _ws_flow_abort(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or _bad(connection, msg):
        return
    try:
        hass.config_entries.flow.async_abort(msg["flow_id"])
    except data_entry_flow.UnknownFlow:
        pass  # Already ended: what was asked for.
    connection.send_result(msg["id"], {"ok": True})


# ------------------------------------------------------- found by itself


@websocket_api.websocket_command({vol.Required("type"): FLOW_PROGRESS_TYPE, vol.Optional("language"): str})
@websocket_api.async_response
async def _ws_flow_progress(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or _bad(connection, msg):
        return
    names = await _integration_names(hass)
    language = _language(hass, msg)
    rows = []
    for flow in hass.config_entries.flow.async_progress():
        context = flow.get("context") or {}
        if context.get("source") in USER_SOURCES:
            continue
        handler = str(flow.get("handler", ""))
        strings = await _strings(hass, handler, language)
        name = names.get(handler, {}).get("name") or handler
        title = _fill(strings.config("flow_title"), context.get("title_placeholders") or {})
        rows.append(
            {
                "flow_id": flow["flow_id"],
                "handler": handler,
                "name": name,
                "title": title if title and "{" not in title else name,
                "source": context.get("source"),
                "can_ignore": "unique_id" in context,
            }
        )
    rows.sort(key=lambda row: str(row["title"]).lower())
    connection.send_result(msg["id"], {"flows": rows})


@websocket_api.websocket_command({vol.Required("type"): FLOW_IGNORE_TYPE, vol.Required("flow_id"): str})
@websocket_api.async_response
async def _ws_flow_ignore(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or _bad(connection, msg):
        return
    flow = next((item for item in hass.config_entries.flow.async_progress() if item["flow_id"] == msg["flow_id"]), None)
    if flow is None:
        _not_found(connection, msg)
        return
    context = flow.get("context") or {}
    if "unique_id" not in context:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Home Assistant cannot ignore this one.")
        return
    names = await _integration_names(hass)
    ignore_context: dict[str, Any] = {"source": config_entries.SOURCE_IGNORE}
    if "discovery_key" in context:
        ignore_context["discovery_key"] = context["discovery_key"]
    try:
        await hass.config_entries.flow.async_init(
            flow["handler"],
            context=ignore_context,
            data={"unique_id": context["unique_id"], "title": names.get(flow["handler"], {}).get("name") or flow["handler"]},
        )
    except Exception as err:  # noqa: BLE001 - the reason goes back to the page
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(err) or "It was not ignored.")
        return
    connection.send_result(msg["id"], {"ok": True})


def async_register_ha_flows(hass: HomeAssistant) -> None:
    """Register the commands, once per start."""
    for command in (_ws_flow_handlers, _ws_flow_progress, _ws_flow_start, _ws_flow_step, _ws_flow_abort, _ws_flow_ignore):
        websocket_api.async_register_command(hass, command)
