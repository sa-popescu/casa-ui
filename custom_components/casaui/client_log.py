"""Casa UI's client error reports in Home Assistant: websocket commands.

* ``casaui/client_log/report`` ``{reports}`` (any signed-in user) takes 1-20
  reports a device collected (the shape is in client_reports.py). Each one
  that is valid and within the rate limits is written to Home Assistant's log
  under ``custom_components.casaui.frontend``, so it shows in Settings >
  System > Logs, and kept in memory. The answer is
  ``{accepted, rejected, throttled}``.
* ``casaui/client_log/list`` (an administrator) answers the last 200 reports
  kept since Home Assistant started, newest first, each with ``received_at``,
  ``user_id`` and ``user_name``, and ``totals`` of accepted, rejected and
  throttled reports.

The checks, the redaction and the rate limits are in client_reports.py.
"""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .client_reports import MAX_REPORTS_PER_CALL, ClientReportJournal, log_report
from .const import DOMAIN

REPORT_TYPE = "casaui/client_log/report"
LIST_TYPE = "casaui/client_log/list"
DATA_JOURNAL = "client_log_journal"
# Named, not derived from __name__: this is the logger an administrator filters
# on (logger: logs: custom_components.casaui.frontend: ...).
FRONTEND_LOGGER_NAME = "custom_components.casaui.frontend"

_LOGGER = logging.getLogger(__name__)
_FRONTEND_LOGGER = logging.getLogger(FRONTEND_LOGGER_NAME)


def _journal(hass: HomeAssistant) -> ClientReportJournal:
    return hass.data[DOMAIN][DATA_JOURNAL]


@websocket_api.websocket_command(
    {
        vol.Required("type"): REPORT_TYPE,
        vol.Required("reports"): vol.All(list, vol.Length(min=1, max=MAX_REPORTS_PER_CALL)),
    }
)
@callback
def _ws_client_log_report(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    reports = msg["reports"]
    # Checked again here, for a caller that bypasses the schema.
    if not isinstance(reports, list) or not 1 <= len(reports) <= MAX_REPORTS_PER_CALL:
        connection.send_error(
            msg["id"], websocket_api.ERR_INVALID_FORMAT, f"Send 1 to {MAX_REPORTS_PER_CALL} reports."
        )
        return
    user = connection.user
    outcome = _journal(hass).submit(reports, user.id, getattr(user, "name", None))
    for entry in outcome.accepted:
        log_report(_FRONTEND_LOGGER, entry)
    if outcome.throttle_notice:
        _LOGGER.warning(
            "Casa UI error reports from %s are arriving faster than the rate limit; "
            "%d were dropped",
            getattr(user, "name", None) or user.id,
            outcome.throttled,
        )
    connection.send_result(msg["id"], outcome.answer())


@websocket_api.websocket_command({vol.Required("type"): LIST_TYPE})
@callback
def _ws_client_log_list(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    # The reports name users and devices of the whole house: administrators only.
    if not connection.user.is_admin:
        connection.send_error(
            msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can read the Casa UI reports."
        )
        return
    connection.send_result(msg["id"], _journal(hass).recent())


def async_register_client_log(hass: HomeAssistant) -> None:
    """Create the journal and register the commands, once per start."""
    hass.data.setdefault(DOMAIN, {})[DATA_JOURNAL] = ClientReportJournal()
    websocket_api.async_register_command(hass, _ws_client_log_report)
    websocket_api.async_register_command(hass, _ws_client_log_list)
