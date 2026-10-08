"""Casa UI's shared documents, written with compare-and-set.

Every device of the house reads and writes three documents: the dashboard
layout (with the security and rooms settings), the archive of its previous
revisions, and the app configurations (attention dismissals and preferences,
automations, TV favourites, room properties, light lockouts). They used to live
in Home Assistant's frontend system data, whose ``frontend/set_system_data``
stores whatever it is given. Two devices that both read revision N could then
both publish N+1, and the later one silently replaced the other's edits.

Here each stored document has a fingerprint, the SHA-256 of its canonical
JSON. A write names the fingerprint it was based on (``None`` for "there was
nothing"), and it is applied only if that is still what is stored, checked and
applied under one lock per document. Otherwise nothing is written and the
caller gets the current document back to merge with.

The old location is only read, once: when a document has no storage file yet
(a new install, or a house coming from a release before 0.1.0-beta.28), its
first access imports whatever that document's frontend system data key holds,
and saves the result, empty or not, as the storage file. From then on the key
is neither read nor written again, so it keeps whatever it held (see
docs/update-and-rollback.md for removing it by hand).

This module is plain Python so the local harness can test it. shared_config.py
wires it into Home Assistant: the storage files, the websocket commands and
the read of the frontend system data.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
import copy
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import logging
from typing import Any, Protocol

_LOGGER = logging.getLogger(__name__)

SHARED_HOUSE = "shared_house"
DASHBOARD_REVISIONS = "dashboard_revisions"
APP_CONFIGURATIONS = "app_configurations"
DOCUMENT_IDS = (SHARED_HOUSE, DASHBOARD_REVISIONS, APP_CONFIGURATIONS)

# The "schema" each document carries.
SHARED_HOUSE_SCHEMA = "casaui-house-configuration"
REVISION_HISTORY_SCHEMA = "casaui-dashboard-revision-history"
APP_CONFIGURATIONS_SCHEMA = "casaui-app-configurations"

# Releases before 1.0 wrote the layout and its archive under the schema names
# on the left, inherited from the project Casa UI started from (NOTICE.md).
# A stored document that still carries one is served under the current name,
# and a write from a page that has not been reloaded since the update is
# upgraded before it is stored, so every client reads the current names. The
# file itself changes only with the next write: reading never rewrites it, so
# a deploy that is rolled back after its read-only health check finds the
# files as the previous release left them.
LEGACY_SCHEMAS = {
    "premium-home-house-configuration": SHARED_HOUSE_SCHEMA,
    "premium-home-dashboard-revision-history": REVISION_HISTORY_SCHEMA,
}

# The frontend system data keys the documents lived under before
# 0.1.0-beta.28, read once by a store that has no file yet.
LEGACY_SHARED_HOUSE_KEY = "premium-home.shared-house.v1"
LEGACY_DASHBOARD_REVISIONS_KEY = "premium-home.dashboard-revisions.v1"
LEGACY_APP_CONFIGURATIONS_KEY = "casaui.app-configurations.v1"

# Far above what a house produces (the dashboard is a few tens of KiB), low
# enough that a runaway client cannot fill the disk through this store.
MAX_DOCUMENT_BYTES = 1024 * 1024
# The previous revisions the dashboard keeps; the current one makes five.
MAX_ARCHIVED_REVISIONS = 4
MAX_SAFE_INTEGER = 2**53 - 1
MAX_TIMESTAMP_CHARS = 64


class SharedDocumentError(Exception):
    """Base class for the refusals below."""


class DocumentPermissionError(SharedDocumentError):
    """The user may read the document but not change it."""


class InvalidDocumentError(SharedDocumentError):
    """The value is not a document of the expected kind; the message says why."""


class LegacyUnavailableError(SharedDocumentError):
    """The old location cannot be read, so the one-time import cannot happen yet."""


class DocumentNotStoredError(SharedDocumentError):
    """The document did not reach its file; the one stored before stands."""


class DocumentUser(Protocol):
    """The part of a Home Assistant user the permission check needs."""

    id: str
    is_admin: bool


class DocumentBackend(Protocol):
    """Where a document is kept: a Home Assistant Store in production."""

    async def async_load(self) -> Any: ...

    async def async_save(self, data: dict[str, Any]) -> None: ...


class LegacyLocation(Protocol):
    """One key of the frontend system data, where the document used to live.

    Read only: the store imports from it once and never writes to it.
    """

    async def async_read(self) -> Any: ...


def canonical_json(value: Any) -> str:
    """The JSON every fingerprint is computed from: sorted keys, no spaces."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def fingerprint_of(value: Any) -> str | None:
    """The document's fingerprint, or None when there is no document."""
    if value is None:
        return None
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def upgrade_legacy_schema(value: Any) -> Any:
    """The document with its pre-1.0 schema name replaced, else ``value`` itself.

    Returns a new dict when it changes something, so callers can tell an
    upgrade apart with ``is``.
    """
    if isinstance(value, dict) and value.get("schema") in LEGACY_SCHEMAS:
        return {**value, "schema": LEGACY_SCHEMAS[value["schema"]]}
    return value


# ── Shapes ───────────────────────────────────────────────────────────────────
# The same checks the panel bridge makes before it passes a write on
# (docs/home-assistant-panel-bridge.md), so a document that reaches the store
# from any client is one the dashboard can read back.


def _is_positive_int(value: Any) -> bool:
    # bool is an int subclass; True must not pass for revision 1.
    return type(value) is int and 0 < value <= MAX_SAFE_INTEGER


def _is_timestamp(value: Any) -> bool:
    if not isinstance(value, str) or not value or len(value) > MAX_TIMESTAMP_CHARS:
        return False
    try:
        datetime.fromisoformat(value)
    except ValueError:
        return False
    return True


def _is_layout(value: Any) -> bool:
    return (
        isinstance(value, dict)
        and isinstance(value.get("sections"), list)
        and isinstance(value.get("widgets"), list)
    )


def is_shared_house_document(value: Any) -> bool:
    return (
        isinstance(value, dict)
        and value.get("schema") == SHARED_HOUSE_SCHEMA
        and value.get("version") == 1
        and _is_positive_int(value.get("revision"))
        and _is_timestamp(value.get("updatedAt"))
        and isinstance(value.get("updatedByUserId"), str)
        and _is_layout(value.get("dashboard"))
        and isinstance(value.get("security"), dict)
        and isinstance(value.get("rooms"), dict)
    )


def _is_archived_revision(value: Any) -> bool:
    return (
        isinstance(value, dict)
        and _is_positive_int(value.get("revision"))
        and _is_timestamp(value.get("createdAt"))
        and isinstance(value.get("createdByUserId"), str)
        and _is_layout(value.get("dashboard"))
    )


def is_revision_history_document(value: Any) -> bool:
    if not (
        isinstance(value, dict)
        and value.get("schema") == REVISION_HISTORY_SCHEMA
        and value.get("version") == 1
        and _is_timestamp(value.get("updatedAt"))
        and isinstance(value.get("entries"), list)
        and len(value["entries"]) <= MAX_ARCHIVED_REVISIONS
    ):
        return False
    entries = value["entries"]
    if not all(_is_archived_revision(entry) for entry in entries):
        return False
    return len({entry["revision"] for entry in entries}) == len(entries)


def is_app_configurations_document(value: Any) -> bool:
    return (
        isinstance(value, dict)
        and value.get("schema") == APP_CONFIGURATIONS_SCHEMA
        and value.get("version") == 1
        and _is_positive_int(value.get("revision"))
        and _is_timestamp(value.get("updatedAt"))
        and isinstance(value.get("updatedByUserId"), str)
        and isinstance(value.get("apps"), dict)
    )


@dataclass(frozen=True)
class DocumentSpec:
    """What one shared document is and who may change it."""

    document_id: str
    # The file under .storage/ that holds it.
    storage_key: str
    # The frontend system data key it lived under before this store, imported
    # once when the storage file does not exist yet ("" for none).
    legacy_key: str
    is_valid: Callable[[Any], bool]
    # The document carries its own "revision", raised by one on every write.
    revisioned: bool
    # Everyone signed in may read. Writing needs an administrator for all three
    # today: frontend/set_system_data, the only way to write them before, is
    # admin-only in Home Assistant, and the dashboard lets only an owner or an
    # administrator try. A member's attention dismissals, TV favourites and
    # the like stay on their own device instead.
    write_requires_admin: bool = True


DOCUMENT_SPECS: dict[str, DocumentSpec] = {
    SHARED_HOUSE: DocumentSpec(
        document_id=SHARED_HOUSE,
        storage_key="casaui_shared_house",
        legacy_key=LEGACY_SHARED_HOUSE_KEY,
        is_valid=is_shared_house_document,
        revisioned=True,
    ),
    DASHBOARD_REVISIONS: DocumentSpec(
        document_id=DASHBOARD_REVISIONS,
        storage_key="casaui_dashboard_revisions",
        legacy_key=LEGACY_DASHBOARD_REVISIONS_KEY,
        is_valid=is_revision_history_document,
        revisioned=False,
    ),
    APP_CONFIGURATIONS: DocumentSpec(
        document_id=APP_CONFIGURATIONS,
        storage_key="casaui_app_configurations",
        legacy_key=LEGACY_APP_CONFIGURATIONS_KEY,
        is_valid=is_app_configurations_document,
        revisioned=True,
    ),
}


@dataclass(frozen=True)
class DocumentRecord:
    """A stored document with what the store knows about it."""

    value: dict[str, Any] | None
    # Raised on every change, clearing included; 0 means never written.
    revision: int
    updated_at: str | None
    updated_by: str | None
    fingerprint: str | None

    def snapshot(self, document_id: str) -> dict[str, Any]:
        """What the websocket commands answer with."""
        return {
            "document": document_id,
            "value": self.value,
            "revision": self.revision,
            "updated_at": self.updated_at,
            "fingerprint": self.fingerprint,
        }

    def to_storage(self) -> dict[str, Any]:
        # Files written by 0.1.0-beta.28 to beta.31 also carry
        # "legacy_fingerprint", which this release ignores and drops on the
        # next write.
        return {
            "value": self.value,
            "revision": self.revision,
            "updated_at": self.updated_at,
            "updated_by": self.updated_by,
        }


@dataclass(frozen=True)
class WriteOutcome:
    """A compare-and-set: saved, or refused with the document as it is now."""

    status: str  # "saved" or "conflict"
    record: DocumentRecord


def _document_bytes(value: Any) -> int:
    return len(canonical_json(value).encode("utf-8"))


class SharedDocumentStore:
    """One shared document: reads, compare-and-set writes, one lock."""

    def __init__(
        self,
        spec: DocumentSpec,
        backend: DocumentBackend,
        legacy: LegacyLocation | None = None,
        *,
        clock: Callable[[], str] = utc_now_iso,
    ) -> None:
        self._spec = spec
        self._backend = backend
        self._legacy = legacy
        self._clock = clock
        self._lock = asyncio.Lock()
        self._record: DocumentRecord | None = None

    @property
    def spec(self) -> DocumentSpec:
        return self._spec

    async def async_read(self) -> DocumentRecord:
        """The document as stored now."""
        async with self._lock:
            return await self._async_current()

    async def async_write(
        self,
        value: dict[str, Any] | None,
        expected_fingerprint: str | None,
        user: DocumentUser,
    ) -> WriteOutcome:
        """Store ``value`` if the document still has ``expected_fingerprint``.

        ``None`` as the value clears the document (the dashboard reset does
        that). The permission and the shape are checked before anything is
        read, so a refused write has no side effect at all.
        """
        if self._spec.write_requires_admin and not getattr(user, "is_admin", False):
            raise DocumentPermissionError(
                "Unauthorized: only a Home Assistant administrator can change this shared document."
            )
        if value is not None:
            value = upgrade_legacy_schema(value)
            self._check_shape(value)

        async with self._lock:
            current = await self._async_current()
            if current.fingerprint != expected_fingerprint:
                return WriteOutcome("conflict", current)
            if value is not None and self._spec.revisioned:
                expected_revision = (current.value or {}).get("revision", 0) + 1
                if value.get("revision") != expected_revision:
                    raise InvalidDocumentError(
                        f"the document revision must be {expected_revision}, the one after the stored document"
                    )
            stored_value = copy.deepcopy(value)
            record = DocumentRecord(
                value=stored_value,
                revision=current.revision + 1,
                updated_at=self._clock(),
                updated_by=getattr(user, "id", None),
                fingerprint=fingerprint_of(stored_value),
            )
            await self._backend.async_save(record.to_storage())
            self._record = record
            return WriteOutcome("saved", record)

    def _check_shape(self, value: Any) -> None:
        if not self._spec.is_valid(value):
            raise InvalidDocumentError(f"this is not a valid {self._spec.document_id} document")
        try:
            size = _document_bytes(value)
        except (TypeError, ValueError) as error:
            raise InvalidDocumentError(f"the document cannot be stored as JSON: {error}") from error
        if size > MAX_DOCUMENT_BYTES:
            raise InvalidDocumentError(
                f"the document is {size} bytes, above the {MAX_DOCUMENT_BYTES} byte limit"
            )

    # ── Loading and the one-time import ──────────────────────────────────────

    async def _async_current(self) -> DocumentRecord:
        """Called with the lock held."""
        if self._record is None:
            self._record = await self._async_load_or_import()
        return self._record

    async def _async_load_or_import(self) -> DocumentRecord:
        stored = await self._backend.async_load()
        if stored is None:
            return await self._async_import()
        return self._record_from_storage(stored)

    def _record_from_storage(self, stored: Any) -> DocumentRecord:
        if not isinstance(stored, dict):
            raise InvalidDocumentError(f"the stored {self._spec.document_id} file is damaged")
        value = upgrade_legacy_schema(stored.get("value"))
        if value is not None and not self._spec.is_valid(value):
            # Never replaced silently: an administrator has to look at it.
            raise InvalidDocumentError(f"the stored {self._spec.document_id} document is damaged")
        revision = stored.get("revision")
        return DocumentRecord(
            value=value,
            revision=revision if type(revision) is int and revision >= 0 else 0,
            updated_at=stored.get("updated_at") if isinstance(stored.get("updated_at"), str) else None,
            updated_by=stored.get("updated_by") if isinstance(stored.get("updated_by"), str) else None,
            fingerprint=fingerprint_of(value),
        )

    async def _async_import(self) -> DocumentRecord:
        """No storage file yet: take the document over from the old location.

        Read only, and once: the file saved here, empty or not, is what every
        later access loads, so the old location is never looked at again.
        """
        legacy_value: Any = None
        if self._legacy is not None:
            try:
                legacy_value = await self._legacy.async_read()
            except Exception as error:
                # Starting empty here would hide a house's dashboard behind a
                # fresh setup. Nothing is written; the next access tries again.
                raise LegacyUnavailableError(
                    f"The {self._spec.document_id} document could not be read from the frontend system data "
                    f"to import it into Casa UI's store: {error}"
                ) from error
        try:
            legacy_value = upgrade_legacy_schema(legacy_value)
            value = copy.deepcopy(legacy_value) if self._spec.is_valid(legacy_value) else None
            fingerprint = fingerprint_of(value)
        except (TypeError, ValueError):
            value, fingerprint = None, None
        if legacy_value is not None and value is None:
            _LOGGER.warning(
                "The %s document in the frontend system data is not valid; Casa UI's store starts empty "
                "and the frontend system data is left as it is",
                self._spec.document_id,
            )
        record = DocumentRecord(
            value=value,
            revision=1 if value is not None else 0,
            updated_at=self._clock() if value is not None else None,
            updated_by=None,
            fingerprint=fingerprint,
        )
        await self._backend.async_save(record.to_storage())
        if value is not None:
            _LOGGER.info(
                "Imported the %s document from the frontend system data into Casa UI's store; "
                "the frontend system data is no longer read",
                self._spec.document_id,
            )
        return record


class CallbackLegacyLocation:
    """A read-only LegacyLocation made of one coroutine function (shared_config.py)."""

    def __init__(self, read: Callable[[], Awaitable[Any]]) -> None:
        self._read = read

    async def async_read(self) -> Any:
        return await self._read()
