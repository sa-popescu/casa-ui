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

A document that has no storage file yet (a new install) starts empty: its
first access saves the empty record as the storage file, once, and from the
next start on the store loads that file. The frontend system data is neither
read nor written.

This module is plain Python so the local harness can test it. shared_config.py
wires it into Home Assistant: the storage files and the websocket commands.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import copy
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any, Protocol

SHARED_HOUSE = "shared_house"
DASHBOARD_REVISIONS = "dashboard_revisions"
APP_CONFIGURATIONS = "app_configurations"
DOCUMENT_IDS = (SHARED_HOUSE, DASHBOARD_REVISIONS, APP_CONFIGURATIONS)

# The "schema" each document carries.
SHARED_HOUSE_SCHEMA = "casaui-house-configuration"
REVISION_HISTORY_SCHEMA = "casaui-dashboard-revision-history"
APP_CONFIGURATIONS_SCHEMA = "casaui-app-configurations"

# Far above what a house produces (the dashboard is a few tens of KiB), low
# enough that a runaway client cannot fill the disk through this store.
MAX_DOCUMENT_BYTES = 1024 * 1024
# The previous revisions the dashboard keeps; the current one makes five.
MAX_ARCHIVED_REVISIONS = 4
MAX_SAFE_INTEGER = 2**53 - 1
MAX_TIMESTAMP_CHARS = 64
# How deep objects and lists may nest, the document itself being level 1. A
# house's documents stay under 20. Home Assistant's JSON encoder gives up at
# 254 levels, counting what wraps the document in the file and in an answer:
# past that the file is not written and no answer carrying the document can
# be sent, for any device, until a restart.
MAX_DOCUMENT_DEPTH = 64
# The date and time form every browser's Date.parse reads: a date with its
# dashes, then T, a time with its colons and Z or an offset as +HH:MM. The
# dashboard reads a time back with Date.parse, which answers NaN for the other
# ISO forms datetime.fromisoformat takes (no separators, a week date).
_BROWSER_TIMESTAMP = re.compile(
    r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
    r"(?:T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:Z|[+-][0-9]{2}:[0-9]{2})?)?"
)


class SharedDocumentError(Exception):
    """Base class for the refusals below."""


class DocumentPermissionError(SharedDocumentError):
    """The user may read the document but not change it."""


class InvalidDocumentError(SharedDocumentError):
    """The value is not a document of the expected kind; the message says why."""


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


# ── Shapes ───────────────────────────────────────────────────────────────────
# The checks the panel bridge makes before it passes a write on
# (docs/home-assistant-panel-bridge.md), so a document that reaches the store
# from any client is one the dashboard can read back. Stricter than the
# bridge in three places since 1.11 (the form of a time, version true, how
# deep it nests); what the app itself writes passes both.


def _is_positive_int(value: Any) -> bool:
    # bool is an int subclass; True must not pass for revision 1.
    return type(value) is int and 0 < value <= MAX_SAFE_INTEGER


def _is_version_1(value: Any) -> bool:
    # bool is an int subclass and True == 1; the dashboard compares with ===.
    return not isinstance(value, bool) and value == 1


def _is_timestamp(value: Any) -> bool:
    if not isinstance(value, str) or not value or len(value) > MAX_TIMESTAMP_CHARS:
        return False
    if not _BROWSER_TIMESTAMP.fullmatch(value):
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
        and _is_version_1(value.get("version"))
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
        and _is_version_1(value.get("version"))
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
        and _is_version_1(value.get("version"))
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
        is_valid=is_shared_house_document,
        revisioned=True,
    ),
    DASHBOARD_REVISIONS: DocumentSpec(
        document_id=DASHBOARD_REVISIONS,
        storage_key="casaui_dashboard_revisions",
        is_valid=is_revision_history_document,
        revisioned=False,
    ),
    APP_CONFIGURATIONS: DocumentSpec(
        document_id=APP_CONFIGURATIONS,
        storage_key="casaui_app_configurations",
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


def _nests_deeper_than(value: Any, limit: int) -> bool:
    """Whether objects and lists nest more than ``limit`` levels, the value being level 1.

    A loop, not a recursion: the answer has to come for a document nested
    deeper than Python itself can follow.
    """
    waiting: list[tuple[Any, int]] = [(value, 1)]
    while waiting:
        item, level = waiting.pop()
        if isinstance(item, dict):
            children: Any = item.values()
        elif isinstance(item, list):
            children = item
        else:
            continue
        if level > limit:
            return True
        waiting.extend((child, level + 1) for child in children)
    return False


class SharedDocumentStore:
    """One shared document: reads, compare-and-set writes, one lock."""

    def __init__(
        self,
        spec: DocumentSpec,
        backend: DocumentBackend,
        *,
        clock: Callable[[], str] = utc_now_iso,
    ) -> None:
        self._spec = spec
        self._backend = backend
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
        # Before the size: measuring it walks the document level by level.
        if _nests_deeper_than(value, MAX_DOCUMENT_DEPTH):
            raise InvalidDocumentError(f"the document nests deeper than {MAX_DOCUMENT_DEPTH} levels")
        try:
            size = _document_bytes(value)
        except (TypeError, ValueError) as error:
            raise InvalidDocumentError(f"the document cannot be stored as JSON: {error}") from error
        if size > MAX_DOCUMENT_BYTES:
            raise InvalidDocumentError(
                f"the document is {size} bytes, above the {MAX_DOCUMENT_BYTES} byte limit"
            )

    # ── Loading ──────────────────────────────────────────────────────────────

    async def _async_current(self) -> DocumentRecord:
        """Called with the lock held."""
        if self._record is None:
            self._record = await self._async_load()
        return self._record

    async def _async_load(self) -> DocumentRecord:
        stored = await self._backend.async_load()
        if stored is None:
            return await self._async_start_empty()
        return self._record_from_storage(stored)

    def _record_from_storage(self, stored: Any) -> DocumentRecord:
        if not isinstance(stored, dict):
            raise InvalidDocumentError(f"the stored {self._spec.document_id} file is damaged")
        value = stored.get("value")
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

    async def _async_start_empty(self) -> DocumentRecord:
        """No storage file yet (a new install): save the empty record as the file.

        Once, with the lock held: later accesses use the record kept in memory,
        and from the next start on the store loads that file. A save that
        fails keeps no record, so the next access tries again.
        """
        record = DocumentRecord(value=None, revision=0, updated_at=None, updated_by=None, fingerprint=None)
        await self._backend.async_save(record.to_storage())
        return record
