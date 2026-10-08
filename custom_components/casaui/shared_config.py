"""Casa UI's shared documents in Home Assistant: storage and websocket commands.

* ``casaui/config/get`` ``{document}`` (any signed-in user) answers the document
  as stored: ``{document, value, revision, updated_at, fingerprint}``, with
  ``value`` and ``fingerprint`` null while there is none.
* ``casaui/config/set`` ``{document, value, expected_fingerprint}`` (an
  administrator) stores ``value``, or clears the document when it is null, only
  if the document still has ``expected_fingerprint`` (null: "there was none").
  It answers ``{status: "saved" | "conflict", document, value, revision,
  updated_at, fingerprint}``: the new document, or the one that is stored and
  was not replaced.

``document`` is ``shared_house`` (the dashboard layout with the security and
rooms settings), ``dashboard_revisions`` (the archive of earlier layouts) or
``app_configurations``. The logic is in shared_store.py; this module gives it
Home Assistant Stores under .storage/casaui_* and a read-only view of the
frontend system data key each document came from, for the one-time import of a
document that has no storage file yet.
"""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .shared_store import (
    DOCUMENT_IDS,
    DOCUMENT_SPECS,
    CallbackLegacyLocation,
    DocumentNotStoredError,
    DocumentPermissionError,
    InvalidDocumentError,
    LegacyUnavailableError,
    SharedDocumentStore,
)

_LOGGER = logging.getLogger(__name__)

STORAGE_VERSION = 1
DATA_STORES = "shared_documents"
FINGERPRINT_REGEX = r"^[0-9a-f]{64}$"

# The dashboard reset marker is the one Casa UI key left in the frontend
# system data (the panel bridge lets the dashboard read and write it, and no
# other key). Releases before 1.0 kept it under LEGACY_RESET_MARKER_KEY, a name
# inherited from the project Casa UI started from (NOTICE.md).
RESET_MARKER_KEY = "casaui.dashboard-reset.v1"
LEGACY_RESET_MARKER_KEY = "premium-home.dashboard-reset.v1"


class _HomeAssistantBackend:
    """One document's file under .storage/."""

    def __init__(self, hass: HomeAssistant, key: str) -> None:
        # Written through a temporary file: a crash mid-write leaves the
        # previous document, never half of one.
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, key, atomic_writes=True)

    async def async_load(self) -> Any:
        return await self._store.async_load()

    async def async_save(self, data: dict[str, Any]) -> None:
        await self._store.async_save(data)
        # Home Assistant's Store logs a failed write (a full or read-only
        # disk) and returns as if it had worked. Read back, the file tells: a
        # document answered "saved" has to be the one a restart will find.
        if await self._store.async_load() != data:
            raise DocumentNotStoredError(
                "Home Assistant could not write the document to its storage; the one stored before stands"
            )


async def _async_frontend_system_store(hass: HomeAssistant) -> Any | None:
    """Home Assistant's frontend system data, where the documents used to live.

    Only read, for the one-time import. It is not a public API: a Home
    Assistant without it has no old location to import from, and the store
    starts empty rather than refusing every read. Loading it writes nothing.
    """
    try:
        from homeassistant.components.frontend.storage import (  # noqa: PLC0415
            async_system_store,
        )
    except ImportError:
        return None
    return await async_system_store(hass)


async def async_migrate_reset_marker(hass: HomeAssistant) -> None:
    """Move the dashboard reset marker from its pre-1.0 key, once.

    The value moves to RESET_MARKER_KEY unless that key already holds one,
    and the old key is removed. The frontend system store is not a public API,
    so a Home Assistant whose store looks different is left untouched, with
    the reason in the log: the marker only matters while a reset is under way.
    """
    system_store = await _async_frontend_system_store(hass)
    data = getattr(system_store, "data", None)
    if not isinstance(data, dict) or LEGACY_RESET_MARKER_KEY not in data:
        return
    set_item = getattr(system_store, "async_set_item", None)
    if not callable(set_item):
        _LOGGER.warning(
            "Casa UI could not move its dashboard reset marker from %s to %s: this Home Assistant's "
            "frontend system data has no async_set_item",
            LEGACY_RESET_MARKER_KEY,
            RESET_MARKER_KEY,
        )
        return
    legacy_value = data.get(LEGACY_RESET_MARKER_KEY)
    current_value = data.get(RESET_MARKER_KEY)
    try:
        # Removed before the save async_set_item schedules, so the file is
        # written once, without the old key.
        data.pop(LEGACY_RESET_MARKER_KEY, None)
        await set_item(RESET_MARKER_KEY, current_value if current_value is not None else legacy_value)
    except Exception as error:  # noqa: BLE001
        data.setdefault(LEGACY_RESET_MARKER_KEY, legacy_value)
        _LOGGER.warning(
            "Casa UI could not move its dashboard reset marker from %s to %s: %s",
            LEGACY_RESET_MARKER_KEY,
            RESET_MARKER_KEY,
            error,
        )
        return
    _LOGGER.info("Casa UI moved its dashboard reset marker to %s", RESET_MARKER_KEY)


def _legacy_location(hass: HomeAssistant, key: str) -> CallbackLegacyLocation:
    """The document's old frontend system data key, read-only."""

    async def read() -> Any:
        system_store = await _async_frontend_system_store(hass)
        if system_store is None:
            _LOGGER.warning(
                "This Home Assistant has no frontend system data module, so nothing is imported from %s "
                "(.storage/frontend.system_data); Casa UI's store starts empty",
                key,
            )
            return None
        return system_store.data.get(key)

    return CallbackLegacyLocation(read)


def _store(hass: HomeAssistant, document_id: str) -> SharedDocumentStore:
    return hass.data[DOMAIN][DATA_STORES][document_id]


def _send_store_error(
    connection: websocket_api.ActiveConnection, msg_id: int, document_id: str, error: Exception
) -> None:
    """The refusals the dashboard tells apart (see haSharedDocuments.ts)."""
    if isinstance(error, DocumentPermissionError):
        connection.send_error(msg_id, websocket_api.ERR_UNAUTHORIZED, str(error))
    elif isinstance(error, (LegacyUnavailableError, DocumentNotStoredError)):
        # A passing failure, tried again on the next access. Deliberately not
        # "not supported", which the dashboard reads as a missing integration.
        connection.send_error(msg_id, websocket_api.ERR_HOME_ASSISTANT_ERROR, str(error))
    else:
        connection.send_error(
            msg_id, websocket_api.ERR_INVALID_FORMAT, f"The {document_id} document was refused: {error}"
        )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/config/get",
        vol.Required("document"): vol.In(DOCUMENT_IDS),
    }
)
@websocket_api.async_response
async def _ws_config_get(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    document_id = msg["document"]
    try:
        record = await _store(hass, document_id).async_read()
    except (LegacyUnavailableError, InvalidDocumentError, DocumentNotStoredError) as error:
        _send_store_error(connection, msg["id"], document_id, error)
        return
    connection.send_result(msg["id"], record.snapshot(document_id))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/config/set",
        vol.Required("document"): vol.In(DOCUMENT_IDS),
        vol.Required("value"): vol.Any(None, dict),
        vol.Required("expected_fingerprint"): vol.Any(None, vol.All(str, vol.Match(FINGERPRINT_REGEX))),
    }
)
@websocket_api.async_response
async def _ws_config_set(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    document_id = msg["document"]
    try:
        # Who may write is decided per document in shared_store.DOCUMENT_SPECS
        # (an administrator for all three), before anything is read or stored.
        outcome = await _store(hass, document_id).async_write(
            msg["value"], msg["expected_fingerprint"], connection.user
        )
    except (DocumentPermissionError, InvalidDocumentError, LegacyUnavailableError, DocumentNotStoredError) as error:
        _send_store_error(connection, msg["id"], document_id, error)
        return
    connection.send_result(msg["id"], {"status": outcome.status, **outcome.record.snapshot(document_id)})


def async_register_shared_config(hass: HomeAssistant) -> None:
    """Create the document stores and register the commands, once per start."""
    hass.data.setdefault(DOMAIN, {})[DATA_STORES] = {
        document_id: SharedDocumentStore(
            spec,
            _HomeAssistantBackend(hass, spec.storage_key),
            _legacy_location(hass, spec.legacy_key),
        )
        for document_id, spec in DOCUMENT_SPECS.items()
    }
    websocket_api.async_register_command(hass, _ws_config_get)
    websocket_api.async_register_command(hass, _ws_config_set)
