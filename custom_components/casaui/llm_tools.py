"""Home Assistant's health, read by an assistant through Model Context Protocol.

Registers the "Casa UI diagnostics" LLM API. Home Assistant's Model Context
Protocol Server integration offers it to a connected assistant next to Assist
(on its own when the server exposes every API, or once picked in the server's
options), so an assistant can read what the Settings pages show without
anyone sending screenshots:

* ``casaui_ha_log`` the errors and warnings Home Assistant kept since it
  started, with their tracebacks (the system_log integration).
* ``casaui_ha_problems`` the open repairs, the integration entries that failed
  or are not loaded, and every update entity with an update or one installing.

Both only read, and answer an administrator only: the server can be set to let
any user in, and a traceback can name paths and hosts of the house. The
administration tools of llm_admin_tools.py join them in the same API.
"""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import issue_registry as ir

from .const import DOMAIN
from .ha_admin import _FAILED_STATES, _integration_rows, _iso, _log_rows
from .llm_admin_tools import build_tools

_LOGGER = logging.getLogger(__name__)

API_ID = "casaui_diagnostics"
API_NAME = "Casa UI diagnostics"
API_PROMPT = (
    "Casa UI diagnostics reads this Home Assistant's health: casaui_ha_log for the "
    "errors and warnings logged since it started, with tracebacks, and "
    "casaui_ha_problems for open repairs, integrations that failed and pending updates. "
    "For an administrator it also administers Home Assistant: casaui_ha_commands and "
    "casaui_ha_command run Home Assistant's own websocket commands (integration entries, "
    "Marketplace, registries), casaui_config_file_read and casaui_config_file_write change "
    "YAML configuration with a backup and a configuration check. Every change is audited. "
    "Casa UI's supervisor keeps a journal (casaui/ha/supervisor); report what you fixed "
    "with the casaui.supervisor_report action so it is journaled and pushed."
)

try:  # Home Assistant before LLM APIs has nothing to register with.
    from homeassistant.helpers import llm
except ImportError:  # pragma: no cover - every supported release has it
    llm = None  # type: ignore[assignment]


async def _admin_user(hass: HomeAssistant, llm_context: Any) -> Any:
    """The calling user when an active administrator, else None."""
    context = getattr(llm_context, "context", None)
    user_id = getattr(context, "user_id", None)
    if not user_id:
        return None
    user = await hass.auth.async_get_user(user_id)
    return user if user and user.is_active and user.is_admin else None


async def _is_admin_context(hass: HomeAssistant, llm_context: Any) -> bool:
    return await _admin_user(hass, llm_context) is not None


def _result(data: dict[str, Any], *, error: bool = False) -> Any:
    tool_result = getattr(llm, "ToolResult", None)
    if tool_result is not None:
        return tool_result(data=data, error=error)
    if error:
        # Before ToolResult a tool reported a failure by raising.
        raise HomeAssistantError(str(data.get("error") or "Refused."))
    return data


def _update_rows(hass: HomeAssistant) -> list[dict[str, Any]]:
    rows = []
    for state in hass.states.async_all("update"):
        attributes = state.attributes
        installing = attributes.get("in_progress")
        if state.state != "on" and not installing:
            continue
        rows.append(
            {
                "entity_id": state.entity_id,
                "title": attributes.get("title") or attributes.get("friendly_name"),
                "state": state.state,
                "installed_version": attributes.get("installed_version"),
                "latest_version": attributes.get("latest_version"),
                "in_progress": installing,
                "update_percentage": attributes.get("update_percentage"),
                "skipped_version": attributes.get("skipped_version"),
                "release_url": attributes.get("release_url"),
                "supported_features": attributes.get("supported_features"),
                "last_changed": _iso(state.last_changed),
            }
        )
    return rows


def _repair_rows(hass: HomeAssistant) -> list[dict[str, Any]]:
    rows = []
    for issue in ir.async_get(hass).issues.values():
        rows.append(
            {
                # Inactive repairs are ones Home Assistant still stores but no
                # integration raised since the start; its Repairs page can
                # still ask their integration's words (a removed one warns).
                "active": issue.active,
                "domain": issue.domain,
                "issue_id": issue.issue_id,
                "translation_key": issue.translation_key,
                "placeholders": issue.translation_placeholders,
                "severity": str(getattr(issue.severity, "value", issue.severity)) if issue.severity else None,
                "ignored": issue.dismissed_version is not None,
                "breaks_in_ha_version": issue.breaks_in_ha_version,
                "learn_more_url": issue.learn_more_url,
                "created": _iso(issue.created),
            }
        )
    return rows


if llm is not None:
    _ANNOTATIONS = (
        {"annotations": llm.ToolAnnotations(read_only=True, destructive=False, idempotent=True, open_world=False)}
        if hasattr(llm, "ToolAnnotations")
        else {}
    )

    class _ReadTool(llm.Tool):
        """A read-only tool answering administrators only."""

        integration = DOMAIN

        def __init__(self) -> None:
            for key, value in _ANNOTATIONS.items():
                setattr(self, key, value)

        async def _read(self, hass: HomeAssistant) -> dict[str, Any]:
            raise NotImplementedError

        async def async_call(self, hass: HomeAssistant, tool_input: Any, llm_context: Any) -> Any:
            if not await _is_admin_context(hass, llm_context):
                return _result({"error": "Only a Home Assistant administrator may read this."}, error=True)
            return _result(await self._read(hass))

    class LogTool(_ReadTool):
        name = "casaui_ha_log"
        description = (
            "The errors and warnings Home Assistant logged since it started (newest first), "
            "each with its logger, source line, count, times and traceback."
        )

        async def _read(self, hass: HomeAssistant) -> dict[str, Any]:
            rows = _log_rows(hass)
            if rows is None:
                return {"available": False, "entries": []}
            return {"available": True, "entries": rows}

    class ProblemsTool(_ReadTool):
        name = "casaui_ha_problems"
        description = (
            "Open repairs (raised since the start and not ignored; repairs_hidden counts the others), "
            "integration entries that failed to load or are not loaded, "
            "and update entities with an update available or installing."
        )

        async def _read(self, hass: HomeAssistant) -> dict[str, Any]:
            integrations = [
                row
                for row in await _integration_rows(hass)
                if row["state"] in _FAILED_STATES or (row["state"] == "not_loaded" and not row["disabled_by"])
            ]
            # Open means raised since the start and not ignored: Home Assistant
            # keeps every repair it ever stored, and the rest only buries the
            # ones that need doing (they stay countable).
            repairs = _repair_rows(hass)
            open_repairs = [row for row in repairs if row["active"] and not row["ignored"]]
            return {
                "repairs": open_repairs,
                "repairs_hidden": len(repairs) - len(open_repairs),
                "integrations": integrations,
                "updates": _update_rows(hass),
            }

    class DiagnosticsAPI(llm.API):
        """The Casa UI diagnostics tools as one LLM API."""

        async def async_get_api_instance(self, llm_context: Any) -> Any:
            return llm.APIInstance(
                api=self,
                api_prompt=API_PROMPT,
                llm_context=llm_context,
                tools=[LogTool(), ProblemsTool(), *build_tools(llm, _result, _admin_user)],
            )


@callback
def async_register_llm_api(hass: HomeAssistant) -> None:
    """Register the diagnostics API, once per start. Never fails Casa UI."""
    if llm is None or not hasattr(llm, "async_register_api"):
        return
    try:
        llm.async_register_api(hass, DiagnosticsAPI(hass=hass, id=API_ID, name=API_NAME))
    except Exception as err:  # noqa: BLE001 - a missing API only costs the assistant's view
        _LOGGER.debug("Casa UI could not register its diagnostics for assistants: %s", err)
