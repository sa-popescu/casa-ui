"""The shared documents: fingerprints, the one-time import and compare-and-set.

Every device of the house reads and writes three documents through
shared_store.py: the dashboard layout with the security and rooms settings
(shared_house), the archive of its earlier layouts (dashboard_revisions) and
the app configurations (app_configurations). A write names the fingerprint of
the document it was based on and is applied only if that is still what is
stored; otherwise nothing is written and the writer gets the stored document
back to merge with.

Two revisions appear below and they are not the same thing. A document carries
its own "revision", which the dashboard raises by one with every edit. The
store keeps a count of its own, raised on every change, a clear included.

The schema names, the storage keys and the limits are written out here as
literals: the app and the panel bridge carry the same ones
(docs/home-assistant-panel-bridge.md), so a change on one side fails here.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
import hashlib
import logging
import math
from typing import Any

import pytest

from casaui_plain.shared_store import (
    APP_CONFIGURATIONS,
    DASHBOARD_REVISIONS,
    DOCUMENT_IDS,
    DOCUMENT_SPECS,
    SHARED_HOUSE,
    CallbackLegacyLocation,
    DocumentPermissionError,
    DocumentRecord,
    InvalidDocumentError,
    LegacyUnavailableError,
    SharedDocumentStore,
    canonical_json,
    fingerprint_of,
    is_app_configurations_document,
    is_revision_history_document,
    is_shared_house_document,
    upgrade_legacy_schema,
)
from plain_fakes import ADMIN, MEMBER, START, FakeBackend, FakeClock, FakeLegacyLocation, FakeUser

# When the app last edited a sample document, as a browser writes the time.
EDITED = "2026-03-01T18:30:00.000Z"
# When the store saved a file that is already there as a test starts.
SAVED = "2026-03-01T18:30:01+00:00"
# What the store's clock says until a test moves it.
NOW = START.isoformat()

# The file of a house that had nothing to import: no document, never written.
EMPTY_FILE: dict[str, Any] = {"value": None, "revision": 0, "updated_at": None, "updated_by": None}

NOT_VALID_IN_THE_OLD_LOCATION = (
    "The shared_house document in the frontend system data is not valid; "
    "Casa UI's store starts empty and the frontend system data is left as it is"
)


# ── The sample documents ─────────────────────────────────────────────────────


def house(revision: int = 1, **changes: Any) -> dict[str, Any]:
    """A valid shared_house document: the layout with the security and rooms settings."""
    return {
        "schema": "casaui-house-configuration",
        "version": 1,
        "revision": revision,
        "updatedAt": EDITED,
        "updatedByUserId": "user-alex",
        "dashboard": {"sections": [], "widgets": []},
        "security": {},
        "rooms": {},
        **changes,
    }


def archived(revision: int, **changes: Any) -> dict[str, Any]:
    """One earlier layout as the archive keeps it."""
    return {
        "revision": revision,
        "createdAt": EDITED,
        "createdByUserId": "user-alex",
        "dashboard": {"sections": [], "widgets": []},
        **changes,
    }


def history(*entries: Any, **changes: Any) -> dict[str, Any]:
    """A valid dashboard_revisions document holding these earlier layouts."""
    return {
        "schema": "casaui-dashboard-revision-history",
        "version": 1,
        "updatedAt": EDITED,
        "entries": list(entries),
        **changes,
    }


def apps(revision: int = 1, **changes: Any) -> dict[str, Any]:
    """A valid app_configurations document."""
    return {
        "schema": "casaui-app-configurations",
        "version": 1,
        "revision": revision,
        "updatedAt": EDITED,
        "updatedByUserId": "user-alex",
        "apps": {},
        **changes,
    }


# One valid document of each kind.
SAMPLES: dict[str, dict[str, Any]] = {
    SHARED_HOUSE: house(),
    DASHBOARD_REVISIONS: history(archived(1), archived(2)),
    APP_CONFIGURATIONS: apps(),
}


def without(document: dict[str, Any], field: str) -> dict[str, Any]:
    return {name: value for name, value in document.items() if name != field}


def padded_to(size: int) -> dict[str, Any]:
    """An app configurations document whose canonical JSON is exactly `size` bytes."""
    unpadded = len(canonical_json(apps(apps={"notes": ""})).encode("utf-8"))
    return apps(apps={"notes": "x" * (size - unpadded)})


def file_holding(value: Any, *, revision: int = 1, updated_by: str | None = "user-alex") -> dict[str, Any]:
    """A storage file as the store wrote it some time before the test."""
    return {"value": value, "revision": revision, "updated_at": SAVED, "updated_by": updated_by}


# ── A store with what it reads and writes ────────────────────────────────────


class SlowBackend(FakeBackend):
    """A file whose reads and saves take a moment, as a real one's do.

    Other tasks run meanwhile, so two requests that arrive together do
    overlap. FakeBackend alone answers at once and would hide that.
    """

    async def async_load(self) -> Any:
        await asyncio.sleep(0)
        return await super().async_load()

    async def async_save(self, data: dict[str, Any]) -> None:
        await asyncio.sleep(0)
        await super().async_save(data)


@dataclass
class Scene:
    """One document's store, its file, its old location and its clock."""

    store: SharedDocumentStore
    backend: FakeBackend
    old_location: FakeLegacyLocation
    clock: FakeClock


def open_store(
    document_id: str = SHARED_HOUSE,
    *,
    file: Any = None,
    old_location: Any = None,
    backend: FakeBackend | None = None,
) -> Scene:
    """The store of one document.

    `file` is what its storage file holds (None: there is no file yet) and
    `old_location` what its frontend system data key holds (None: nothing).
    """
    backend = backend if backend is not None else FakeBackend(file)
    legacy = FakeLegacyLocation(old_location)
    clock = FakeClock()
    store = SharedDocumentStore(DOCUMENT_SPECS[document_id], backend, legacy, clock=clock.iso)
    return Scene(store, backend, legacy, clock)


def after_a_restart(scene: Scene) -> SharedDocumentStore:
    """A new store over the same file and old location, as Home Assistant's next start makes one."""
    return SharedDocumentStore(scene.store.spec, scene.backend, scene.old_location, clock=scene.clock.iso)


async def opened(scene: Scene) -> DocumentRecord:
    """Reads the document once and forgets the saves made so far.

    The first access of a store without a file saves the import record, so a
    test about what a write saves counts from here.
    """
    record = await scene.store.async_read()
    scene.backend.saves.clear()
    return record


def nothing_was_touched(scene: Scene) -> bool:
    """Whether neither the file nor the old location was read, and nothing was saved."""
    return (scene.backend.loads, scene.old_location.reads, scene.backend.saves) == (0, 0, [])


def warnings(caplog: pytest.LogCaptureFixture) -> list[str]:
    """The warnings the store logged."""
    return [
        record.getMessage()
        for record in caplog.records
        if record.levelno == logging.WARNING and record.name.endswith("shared_store")
    ]


# ── The canonical JSON and the fingerprint ───────────────────────────────────


def test_canonical_json_sorts_the_keys_at_every_depth_and_leaves_no_spaces() -> None:
    document = {"rooms": {"kitchen": 2, "hall": 1}, "apps": [{"b": True, "a": None}]}

    assert canonical_json(document) == '{"apps":[{"a":null,"b":true}],"rooms":{"hall":1,"kitchen":2}}'


def test_canonical_json_keeps_letters_outside_ascii_as_they_are() -> None:
    assert canonical_json({"name": "Bucătărie"}) == '{"name":"Bucătărie"}'


@pytest.mark.parametrize("number", [math.nan, math.inf, -math.inf], ids=["nan", "infinity", "minus infinity"])
def test_canonical_json_refuses_a_number_json_cannot_hold(number: float) -> None:
    with pytest.raises(ValueError):
        canonical_json({"level": number})


def test_no_document_has_no_fingerprint_and_an_empty_one_has() -> None:
    assert fingerprint_of(None) is None
    # The SHA-256 of the two characters {}.
    assert fingerprint_of({}) == "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"


def test_a_fingerprint_is_the_sha256_of_the_canonical_json_as_utf8() -> None:
    expected = hashlib.sha256('{"name":"Bucătărie","revision":1}'.encode("utf-8")).hexdigest()

    assert fingerprint_of({"revision": 1, "name": "Bucătărie"}) == expected


def test_the_order_of_keys_does_not_change_a_fingerprint_and_the_order_of_a_list_does() -> None:
    document = {"rooms": {"hall": 1, "kitchen": 2}, "order": ["hall", "kitchen"]}
    same_with_keys_moved = {"order": ["hall", "kitchen"], "rooms": {"kitchen": 2, "hall": 1}}
    list_turned_round = {"rooms": {"hall": 1, "kitchen": 2}, "order": ["kitchen", "hall"]}

    assert fingerprint_of(same_with_keys_moved) == fingerprint_of(document)
    assert fingerprint_of(list_turned_round) != fingerprint_of(document)


# ── The schema names from before 1.0 ─────────────────────────────────────────


@pytest.mark.parametrize(
    ("before", "today"),
    [
        ("premium-home-house-configuration", "casaui-house-configuration"),
        ("premium-home-dashboard-revision-history", "casaui-dashboard-revision-history"),
    ],
)
def test_a_schema_name_from_before_1_0_becomes_today_s_in_a_new_document(before: str, today: str) -> None:
    old = {"schema": before, "version": 1}

    upgraded = upgrade_legacy_schema(old)

    assert upgraded == {"schema": today, "version": 1}
    # The document it was given stays as it was.
    assert old == {"schema": before, "version": 1}


@pytest.mark.parametrize(
    "value",
    [
        pytest.param({"schema": "casaui-house-configuration", "version": 1}, id="a document under today's name"),
        pytest.param({"schema": "casaui-app-configurations"}, id="a document that never had another name"),
        pytest.param({"version": 1}, id="an object without a schema"),
        pytest.param("premium-home-house-configuration", id="the old name alone"),
        pytest.param(None, id="nothing"),
    ],
)
def test_anything_else_is_handed_back_as_the_same_object(value: Any) -> None:
    assert upgrade_legacy_schema(value) is value


# ── Which documents are valid ────────────────────────────────────────────────


def test_the_three_documents_keep_their_files_and_the_keys_they_came_from() -> None:
    described = {
        document_id: (spec.storage_key, spec.legacy_key, spec.revisioned, spec.write_requires_admin)
        for document_id, spec in DOCUMENT_SPECS.items()
    }

    # document               its file under .storage       its frontend system data key      has a revision, admin only
    assert described == {
        "shared_house": ("casaui_shared_house", "premium-home.shared-house.v1", True, True),
        "dashboard_revisions": ("casaui_dashboard_revisions", "premium-home.dashboard-revisions.v1", False, True),
        "app_configurations": ("casaui_app_configurations", "casaui.app-configurations.v1", True, True),
    }
    assert DOCUMENT_IDS == ("shared_house", "dashboard_revisions", "app_configurations")


def test_each_sample_document_is_valid_as_its_own_kind_and_as_no_other() -> None:
    pairs = [(kind, sample) for kind in DOCUMENT_IDS for sample in DOCUMENT_IDS]

    verdicts = {(kind, sample): DOCUMENT_SPECS[kind].is_valid(SAMPLES[sample]) for kind, sample in pairs}

    assert verdicts == {(kind, sample): kind == sample for kind, sample in pairs}


@pytest.mark.parametrize("value", [None, [], "casaui-house-configuration", 1])
def test_a_value_that_is_not_an_object_is_no_document_of_any_kind(value: Any) -> None:
    assert [DOCUMENT_SPECS[kind].is_valid(value) for kind in DOCUMENT_IDS] == [False, False, False]


@pytest.mark.parametrize(
    ("kind", "field"), [(kind, field) for kind, sample in SAMPLES.items() for field in sorted(sample)]
)
def test_a_document_needs_every_field_of_its_sample(kind: str, field: str) -> None:
    assert not DOCUMENT_SPECS[kind].is_valid(without(SAMPLES[kind], field))


@pytest.mark.parametrize("field", sorted(archived(1)))
def test_an_archived_layout_needs_every_field_of_its_sample(field: str) -> None:
    assert not is_revision_history_document(history(without(archived(1), field)))


def test_fields_a_document_has_besides_the_checked_ones_are_let_through() -> None:
    layout = {"storageVersion": 14, "sections": [], "widgets": []}

    assert is_shared_house_document(house(dashboard=layout, onboarding={"done": True}))
    assert is_app_configurations_document(apps(apps={"tv": {"favourites": ["library://radio/12"]}}, note="x"))
    assert is_revision_history_document(history(archived(1, dashboard=layout, label="before the move")))


@pytest.mark.parametrize(
    "revision",
    [
        # bool is a kind of int in Python, and True == 1: it must not pass for revision 1.
        pytest.param(True, id="true"),
        pytest.param(0, id="zero"),
        pytest.param(-1, id="a negative number"),
        pytest.param(1.0, id="a number with a fraction part"),
        pytest.param("1", id="text"),
        pytest.param(None, id="nothing"),
        pytest.param(2**53, id="one past what a browser counts exactly"),
    ],
)
def test_a_revision_is_a_whole_number_from_one_up(revision: Any) -> None:
    accepted = {
        "shared_house": is_shared_house_document(house(revision)),
        "app_configurations": is_app_configurations_document(apps(revision)),
        "an archived layout": is_revision_history_document(history(archived(revision))),
    }

    assert accepted == {"shared_house": False, "app_configurations": False, "an archived layout": False}


def test_the_largest_revision_is_the_largest_whole_number_a_browser_counts_exactly() -> None:
    largest = 2**53 - 1

    assert is_shared_house_document(house(largest))
    assert is_app_configurations_document(apps(largest))
    assert is_revision_history_document(history(archived(largest)))


def timestamp_accepted(stamp: Any) -> dict[str, bool]:
    """Whether each place a document carries a time accepts this one."""
    return {
        "shared_house.updatedAt": is_shared_house_document(house(updatedAt=stamp)),
        "app_configurations.updatedAt": is_app_configurations_document(apps(updatedAt=stamp)),
        "dashboard_revisions.updatedAt": is_revision_history_document(history(updatedAt=stamp)),
        "an archived layout's createdAt": is_revision_history_document(history(archived(1, createdAt=stamp))),
    }


EVERYWHERE = dict.fromkeys(timestamp_accepted(EDITED), True)
NOWHERE = dict.fromkeys(timestamp_accepted(EDITED), False)


@pytest.mark.parametrize(
    "stamp",
    [
        pytest.param("2026-03-01T18:30:00.000Z", id="as a browser writes it"),
        pytest.param("2026-03-01T18:30:00+00:00", id="as Python writes it"),
        pytest.param("2026-03-01T20:30:00+02:00", id="with another offset"),
        # The longest text taken: 64 characters.
        pytest.param("2026-03-01T18:30:00." + "0" * 38 + "+00:00", id="64 characters"),
    ],
)
def test_a_time_in_iso_form_is_accepted(stamp: str) -> None:
    assert timestamp_accepted(stamp) == EVERYWHERE


@pytest.mark.parametrize(
    "stamp",
    [
        pytest.param("", id="empty"),
        pytest.param("yesterday", id="a word"),
        pytest.param("Mon, 02 Mar 2026 09:00:00 GMT", id="a date in another form"),
        pytest.param(1772442000, id="seconds as a number"),
        pytest.param(None, id="nothing"),
        pytest.param("2026-03-01T18:30:00." + "0" * 39 + "+00:00", id="65 characters"),
    ],
)
def test_a_time_that_is_not_iso_text_or_is_too_long_is_refused(stamp: Any) -> None:
    assert timestamp_accepted(stamp) == NOWHERE


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "Known defect: a time is checked with datetime.fromisoformat, which also reads ISO forms a browser's "
        "Date.parse answers NaN for (no separators, a week date). The panel bridge and the app check with "
        "Date.parse, so the store can hold a document the dashboard cannot read back (shared_store.py line 163)"
    ),
)
@pytest.mark.parametrize("stamp", ["20260301T183000Z", "2026-W09-7"], ids=["without separators", "a week date"])
def test_a_time_in_an_iso_form_a_browser_cannot_read_is_refused(stamp: str) -> None:
    assert timestamp_accepted(stamp) == NOWHERE


@pytest.mark.parametrize(
    "change",
    [
        pytest.param({"schema": "casaui-app-configurations"}, id="another document's schema"),
        # The store upgrades the old name before it checks; the check itself does not know it.
        pytest.param({"schema": "premium-home-house-configuration"}, id="the schema name from before 1.0"),
        pytest.param({"version": 2}, id="a newer version"),
        pytest.param({"version": "1"}, id="the version as text"),
        pytest.param({"updatedByUserId": None}, id="nobody named as the editor"),
        pytest.param({"dashboard": {"sections": []}}, id="a layout without widgets"),
        pytest.param({"dashboard": {"widgets": []}}, id="a layout without sections"),
        pytest.param({"dashboard": {"sections": {}, "widgets": []}}, id="sections that are not a list"),
        pytest.param({"dashboard": {"sections": [], "widgets": "none"}}, id="widgets that are not a list"),
        pytest.param({"dashboard": []}, id="a layout that is not an object"),
        pytest.param({"security": []}, id="security settings that are not an object"),
        pytest.param({"rooms": "all"}, id="rooms settings that are not an object"),
    ],
)
def test_a_house_document_is_refused_with(change: dict[str, Any]) -> None:
    assert not is_shared_house_document(house(**change))


@pytest.mark.parametrize(
    "change",
    [
        pytest.param({"schema": "casaui-house-configuration"}, id="another document's schema"),
        pytest.param({"version": 2}, id="a newer version"),
        pytest.param({"updatedByUserId": 7}, id="an editor that is not text"),
        pytest.param({"apps": []}, id="apps that are not an object"),
        pytest.param({"apps": None}, id="no apps"),
    ],
)
def test_an_app_configurations_document_is_refused_with(change: dict[str, Any]) -> None:
    assert not is_app_configurations_document(apps(**change))


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "Known defect: the version is compared with ==, and in Python True == 1, so a document whose version is "
        "true passes. The panel bridge (value.version === 1) and the app refuse it, so the store can hold a "
        "document the dashboard cannot read back (shared_store.py lines 181, 205 and 221)"
    ),
)
def test_true_is_not_version_1() -> None:
    accepted = {
        "shared_house": is_shared_house_document(house(version=True)),
        "dashboard_revisions": is_revision_history_document(history(version=True)),
        "app_configurations": is_app_configurations_document(apps(version=True)),
    }

    assert accepted == {"shared_house": False, "dashboard_revisions": False, "app_configurations": False}


def test_the_archive_holds_up_to_four_earlier_layouts() -> None:
    four = [archived(revision) for revision in (1, 2, 3, 4)]

    assert is_revision_history_document(history())
    assert is_revision_history_document(history(*four))
    # The current layout makes five; a fifth archived one is one too many.
    assert not is_revision_history_document(history(*four, archived(5)))


def test_an_archive_that_holds_one_revision_twice_is_refused() -> None:
    assert not is_revision_history_document(history(archived(1), archived(2), archived(1)))


@pytest.mark.parametrize(
    "change",
    [
        pytest.param({"schema": "casaui-house-configuration"}, id="another document's schema"),
        pytest.param({"schema": "premium-home-dashboard-revision-history"}, id="the schema name from before 1.0"),
        pytest.param({"version": 2}, id="a newer version"),
        pytest.param({"entries": {"1": archived(1)}}, id="entries that are not a list"),
        pytest.param({"entries": None}, id="no entries"),
        pytest.param({"entries": ["revision 1"]}, id="an entry that is not an object"),
        pytest.param({"entries": [archived(1, createdByUserId=None)]}, id="an entry nobody made"),
        pytest.param({"entries": [archived(1, dashboard={"sections": []})]}, id="an entry whose layout has no widgets"),
    ],
)
def test_an_archive_is_refused_with(change: dict[str, Any]) -> None:
    assert not is_revision_history_document(history(archived(7), **change))


# ── Reading ──────────────────────────────────────────────────────────────────


async def test_the_first_read_of_a_house_with_nothing_stored_answers_no_document_and_saves_that_once() -> None:
    scene = open_store()

    record = await scene.store.async_read()
    await scene.store.async_read()

    assert record == DocumentRecord(value=None, revision=0, updated_at=None, updated_by=None, fingerprint=None)
    # The file is created empty, so the old location is never asked again.
    assert scene.backend.saves == [EMPTY_FILE]
    assert (scene.backend.loads, scene.old_location.reads) == (1, 1)


async def test_a_store_without_an_old_location_starts_empty_the_same_way() -> None:
    backend = FakeBackend()
    store = SharedDocumentStore(DOCUMENT_SPECS[APP_CONFIGURATIONS], backend, clock=FakeClock().iso)

    record = await store.async_read()

    assert (record.value, record.revision, record.fingerprint) == (None, 0, None)
    assert backend.saves == [EMPTY_FILE]


async def test_a_stored_document_is_read_with_its_fingerprint_and_nothing_is_saved() -> None:
    document = house(3, rooms={"kitchen": {"icon": "stove"}})
    scene = open_store(file=file_holding(document, revision=7), old_location=house(9))

    record = await scene.store.async_read()

    assert record == DocumentRecord(
        value=document, revision=7, updated_at=SAVED, updated_by="user-alex", fingerprint=fingerprint_of(document)
    )
    assert scene.backend.saves == []
    # A house that has its file never looks at the old location.
    assert scene.old_location.reads == 0


async def test_the_file_is_read_once_however_often_the_document_is_asked_for() -> None:
    scene = open_store(file=file_holding(house()))

    first = await scene.store.async_read()
    second = await scene.store.async_read()

    assert first == second
    assert scene.backend.loads == 1


def test_what_a_command_answers_names_the_document_and_leaves_out_who_wrote_it() -> None:
    document = house()
    record = DocumentRecord(
        value=document, revision=7, updated_at=SAVED, updated_by="user-alex", fingerprint=fingerprint_of(document)
    )

    assert record.snapshot("shared_house") == {
        "document": "shared_house",
        "value": document,
        "revision": 7,
        "updated_at": SAVED,
        "fingerprint": fingerprint_of(document),
    }


async def test_a_file_that_holds_a_cleared_document_reads_as_no_document_and_brings_nothing_back() -> None:
    scene = open_store(file=file_holding(None, revision=4), old_location=house(9))

    record = await scene.store.async_read()

    assert (record.value, record.fingerprint, record.revision) == (None, None, 4)
    # The layout of before the reset stays in the old location, unread.
    assert scene.old_location.reads == 0
    assert scene.backend.saves == []


@pytest.mark.parametrize(
    ("document_id", "stored", "served"),
    [
        (SHARED_HOUSE, house(3, schema="premium-home-house-configuration"), house(3)),
        (
            DASHBOARD_REVISIONS,
            history(archived(2), schema="premium-home-dashboard-revision-history"),
            history(archived(2)),
        ),
    ],
)
async def test_a_file_under_a_schema_name_from_before_1_0_is_served_under_today_s_and_left_as_it_is(
    document_id: str, stored: dict[str, Any], served: dict[str, Any]
) -> None:
    scene = open_store(document_id, file=file_holding(stored, revision=3))

    record = await scene.store.async_read()

    assert record.value == served
    assert record.fingerprint == fingerprint_of(served)
    # Reading never rewrites the file: a deploy that is rolled back finds it as it was.
    assert scene.backend.saves == []
    assert scene.backend.stored == file_holding(stored, revision=3)


async def test_the_write_after_such_a_read_puts_today_s_schema_name_in_the_file() -> None:
    scene = open_store(file=file_holding(house(3, schema="premium-home-house-configuration"), revision=3))
    read = await scene.store.async_read()

    outcome = await scene.store.async_write(house(4), read.fingerprint, ADMIN)

    assert outcome.status == "saved"
    assert scene.backend.stored["value"] == house(4)


async def test_a_field_an_early_beta_wrote_into_the_file_is_ignored_and_gone_after_the_next_write() -> None:
    scene = open_store(file={**file_holding(house()), "legacy_fingerprint": "0f" * 32})

    read = await scene.store.async_read()
    await scene.store.async_write(house(2), read.fingerprint, ADMIN)

    assert read.value == house()
    assert sorted(scene.backend.stored) == ["revision", "updated_at", "updated_by", "value"]


@pytest.mark.parametrize(
    ("file", "problem"),
    [
        pytest.param(["not", "an", "object"], "the stored shared_house file is damaged", id="a file that is a list"),
        pytest.param(
            file_holding({"schema": "casaui-house-configuration", "version": 1}),
            "the stored shared_house document is damaged",
            id="a document with most of itself missing",
        ),
        pytest.param(file_holding(apps()), "the stored shared_house document is damaged", id="another document"),
    ],
)
async def test_a_damaged_file_is_refused_and_never_replaced(file: Any, problem: str) -> None:
    scene = open_store(file=file, old_location=house(9))

    with pytest.raises(InvalidDocumentError) as read_refusal:
        await scene.store.async_read()
    # Not by a new document and not by a reset either: someone has to look at the file.
    for value in (house(), None):
        with pytest.raises(InvalidDocumentError):
            await scene.store.async_write(value, None, ADMIN)

    assert str(read_refusal.value) == problem
    assert scene.backend.saves == []
    assert scene.backend.stored == file
    assert scene.old_location.reads == 0


@pytest.mark.xfail(
    strict=True,
    raises=TypeError,
    reason=(
        "Known defect: upgrade_legacy_schema looks the schema up in a dict, so a stored document whose schema is "
        "a list or an object raises TypeError (unhashable type) where a damaged file should be reported "
        "(shared_store.py line 143, reached from line 418)"
    ),
)
@pytest.mark.parametrize("schema", [[], {}], ids=["a list", "an object"])
async def test_a_file_whose_document_has_a_schema_that_is_not_text_is_reported_as_damaged(schema: Any) -> None:
    scene = open_store(file=file_holding(house(schema=schema)))

    with pytest.raises(InvalidDocumentError):
        await scene.store.async_read()


@pytest.mark.parametrize("count", [True, -1, "7", 7.0, None], ids=["true", "negative", "text", "7.0", "nothing"])
async def test_a_file_whose_own_count_is_not_a_whole_number_counts_from_zero_and_keeps_its_document(
    count: Any,
) -> None:
    scene = open_store(file={**file_holding(house()), "revision": count})

    record = await scene.store.async_read()

    assert (record.revision, record.value) == (0, house())


async def test_a_file_that_does_not_say_when_or_by_whom_it_was_written_reads_as_unknown() -> None:
    scene = open_store(file={"value": house(), "revision": 2, "updated_at": 1772442000, "updated_by": ["user-alex"]})

    record = await scene.store.async_read()

    assert (record.updated_at, record.updated_by) == (None, None)
    assert (record.revision, record.value) == (2, house())


async def test_a_file_that_cannot_be_read_is_not_taken_for_a_missing_one_and_is_tried_again() -> None:
    scene = open_store(file=file_holding(house()), old_location=house(9))
    scene.backend.load_error = OSError("the disk did not answer")

    with pytest.raises(OSError, match="the disk did not answer"):
        await scene.store.async_read()
    scene.backend.load_error = None
    record = await scene.store.async_read()

    assert record.value == house()
    assert scene.backend.loads == 2
    # Nothing was imported over the file meanwhile.
    assert (scene.old_location.reads, scene.backend.saves) == (0, [])


# ── Writing: what is refused before anything is read ─────────────────────────


@pytest.mark.parametrize("document_id", DOCUMENT_IDS)
@pytest.mark.parametrize("user", [MEMBER, None], ids=["a member of the house", "nobody"])
async def test_only_an_administrator_may_write_and_a_refusal_reads_nothing(
    document_id: str, user: FakeUser | None
) -> None:
    scene = open_store(document_id, old_location=SAMPLES[document_id])

    refusals = []
    # A new document and a clear alike.
    for value in (SAMPLES[document_id], None):
        with pytest.raises(DocumentPermissionError) as refusal:
            await scene.store.async_write(value, None, user)  # type: ignore[arg-type]
        refusals.append(str(refusal.value))

    assert refusals == ["Unauthorized: only a Home Assistant administrator can change this shared document."] * 2
    assert nothing_was_touched(scene)


async def test_a_member_is_told_about_the_permission_before_the_shape() -> None:
    scene = open_store()

    with pytest.raises(DocumentPermissionError):
        await scene.store.async_write({"anything": "at all"}, None, MEMBER)


async def test_a_document_whose_spec_lets_members_write_takes_a_member_s_write() -> None:
    # No document is like that today; the permissions work (roadmap item 4) may open one.
    open_to_members = replace(DOCUMENT_SPECS[APP_CONFIGURATIONS], write_requires_admin=False)
    backend = FakeBackend()
    store = SharedDocumentStore(open_to_members, backend, clock=FakeClock().iso)

    outcome = await store.async_write(apps(), None, MEMBER)

    assert outcome.status == "saved"
    assert backend.stored["updated_by"] == "user-sam"


@pytest.mark.parametrize(
    ("document_id", "value"),
    [
        pytest.param(SHARED_HOUSE, house(dashboard={"sections": []}), id="a house without its widgets"),
        pytest.param(SHARED_HOUSE, apps(), id="the app configurations sent as the house"),
        pytest.param(DASHBOARD_REVISIONS, history(*[archived(n) for n in range(1, 6)]), id="five archived layouts"),
        pytest.param(DASHBOARD_REVISIONS, history(archived(3), archived(3)), id="one revision archived twice"),
        pytest.param(APP_CONFIGURATIONS, apps(True), id="revision true"),
        pytest.param(APP_CONFIGURATIONS, {}, id="an empty object"),
    ],
)
async def test_a_document_of_the_wrong_shape_is_refused_before_anything_is_read(
    document_id: str, value: dict[str, Any]
) -> None:
    scene = open_store(document_id, old_location=SAMPLES[document_id])

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(value, None, ADMIN)

    assert str(refusal.value) == f"this is not a valid {document_id} document"
    assert nothing_was_touched(scene)


async def test_a_document_of_exactly_one_mebibyte_is_stored_and_one_byte_more_is_refused_unread() -> None:
    scene = open_store(APP_CONFIGURATIONS)

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(padded_to(1_048_577), None, ADMIN)
    untouched = nothing_was_touched(scene)
    outcome = await scene.store.async_write(padded_to(1_048_576), None, ADMIN)

    assert str(refusal.value) == "the document is 1048577 bytes, above the 1048576 byte limit"
    assert untouched
    assert outcome.status == "saved"


async def test_the_limit_counts_bytes_so_letters_outside_ascii_weigh_more() -> None:
    # 600,000 letters of two bytes each: under the limit counted as characters, over it as UTF-8.
    document = apps(apps={"notes": "ă" * 600_000})
    scene = open_store(APP_CONFIGURATIONS)

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(document, None, ADMIN)

    assert len(canonical_json(document)) < 1_048_576
    assert str(refusal.value).endswith(" bytes, above the 1048576 byte limit")


async def test_a_document_json_cannot_hold_is_refused_before_anything_is_read() -> None:
    scene = open_store(APP_CONFIGURATIONS)

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(apps(apps={"climate": {"target": math.nan}}), None, ADMIN)

    assert str(refusal.value).startswith("the document cannot be stored as JSON: ")
    assert nothing_was_touched(scene)


@pytest.mark.xfail(
    strict=True,
    raises=TypeError,
    reason=(
        "Known defect: upgrade_legacy_schema looks the schema up in a dict before the shape is checked, so a "
        "document whose schema is a list or an object raises TypeError (unhashable type) instead of being "
        "refused as invalid; over the websocket that is unknown_error and a traceback in the log "
        "(shared_store.py line 143, reached from line 364)"
    ),
)
@pytest.mark.parametrize("schema", [[], {}], ids=["a list", "an object"])
async def test_a_document_whose_schema_is_not_text_is_refused_as_invalid(schema: Any) -> None:
    scene = open_store()

    with pytest.raises(InvalidDocumentError):
        await scene.store.async_write(house(schema=schema), None, ADMIN)


# ── Writing: compare-and-set ─────────────────────────────────────────────────


async def test_the_first_document_of_a_house_is_written_against_no_fingerprint() -> None:
    scene = open_store()
    scene.clock.advance(60)

    outcome = await scene.store.async_write(house(1), None, ADMIN)

    written_at = "2026-03-02T09:01:00+00:00"
    assert outcome.status == "saved"
    assert outcome.record == DocumentRecord(
        value=house(1), revision=1, updated_at=written_at, updated_by="user-alex", fingerprint=fingerprint_of(house(1))
    )
    # The first access saved the empty import record; the write is the one save after it.
    assert scene.backend.saves == [
        EMPTY_FILE,
        {"value": house(1), "revision": 1, "updated_at": written_at, "updated_by": "user-alex"},
    ]


async def test_each_write_names_the_fingerprint_before_it_and_the_file_holds_the_last_one() -> None:
    scene = open_store()

    first = await scene.store.async_write(house(1), None, ADMIN)
    second = await scene.store.async_write(house(2, rooms={"hall": {}}), first.record.fingerprint, ADMIN)
    third = await scene.store.async_write(house(3, rooms={}), second.record.fingerprint, ADMIN)

    assert [outcome.status for outcome in (first, second, third)] == ["saved", "saved", "saved"]
    assert [outcome.record.revision for outcome in (first, second, third)] == [1, 2, 3]
    assert await scene.store.async_read() == third.record
    assert await after_a_restart(scene).async_read() == third.record


@pytest.mark.parametrize(
    "based_on",
    [
        pytest.param(fingerprint_of(house(1)), id="the revision before"),
        pytest.param(None, id="no document at all"),
        pytest.param(fingerprint_of(apps()), id="some other document"),
    ],
)
async def test_a_write_based_on_what_is_no_longer_stored_is_a_conflict_and_saves_nothing(
    based_on: str | None,
) -> None:
    scene = open_store(file=file_holding(house(2), revision=2))
    current = await opened(scene)

    outcome = await scene.store.async_write(house(3, rooms={"hall": {}}), based_on, ADMIN)

    assert outcome.status == "conflict"
    # The writer gets what is stored, to merge with.
    assert outcome.record == current
    assert scene.backend.saves == []
    assert await scene.store.async_read() == current


async def test_on_an_empty_store_a_stale_write_adds_no_save_to_the_import_record() -> None:
    scene = open_store()

    outcome = await scene.store.async_write(house(1), fingerprint_of(house(5)), ADMIN)

    assert outcome.status == "conflict"
    assert (outcome.record.value, outcome.record.fingerprint, outcome.record.revision) == (None, None, 0)
    assert scene.backend.saves == [EMPTY_FILE]


async def test_a_write_based_on_a_document_someone_cleared_meanwhile_is_a_conflict() -> None:
    scene = open_store(file=file_holding(None, revision=5))

    outcome = await scene.store.async_write(house(3), fingerprint_of(house(2)), ADMIN)

    assert outcome.status == "conflict"
    assert (outcome.record.value, outcome.record.revision) == (None, 5)
    assert scene.backend.saves == []


async def test_a_stale_write_is_a_conflict_whatever_revision_it_carries() -> None:
    scene = open_store(file=file_holding(house(2), revision=2))

    # Revision 9 would be refused as invalid had the fingerprint matched.
    outcome = await scene.store.async_write(house(9), None, ADMIN)

    assert outcome.status == "conflict"


@pytest.mark.parametrize(
    ("document_id", "sample"),
    [(SHARED_HOUSE, house), (APP_CONFIGURATIONS, apps)],
    ids=["shared_house", "app_configurations"],
)
@pytest.mark.parametrize(
    "offered", [1, 2, 4], ids=["an older revision", "the stored revision again", "a revision skipped"]
)
async def test_a_document_must_carry_the_revision_after_the_stored_one(
    document_id: str, sample: Callable[[int], dict[str, Any]], offered: int
) -> None:
    scene = open_store(document_id, file=file_holding(sample(2), revision=2))
    current = await opened(scene)

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(sample(offered), current.fingerprint, ADMIN)

    assert str(refusal.value) == "the document revision must be 3, the one after the stored document"
    assert scene.backend.saves == []
    assert await scene.store.async_read() == current


async def test_the_first_document_of_a_house_must_be_revision_1() -> None:
    scene = open_store()
    await opened(scene)

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(house(2), None, ADMIN)

    assert str(refusal.value) == "the document revision must be 1, the one after the stored document"
    assert scene.backend.saves == []


async def test_the_document_s_revision_and_the_store_s_count_rise_side_by_side() -> None:
    # Revision 3 of the layout, in a file that was written seven times (a reset among them).
    scene = open_store(file=file_holding(house(3), revision=7))
    current = await scene.store.async_read()

    outcome = await scene.store.async_write(house(4), current.fingerprint, ADMIN)

    assert outcome.status == "saved"
    assert (outcome.record.value["revision"], outcome.record.revision) == (4, 8)


async def test_the_archive_carries_no_revision_and_needs_only_the_fingerprint() -> None:
    scene = open_store(DASHBOARD_REVISIONS)

    first = await scene.store.async_write(history(archived(1)), None, ADMIN)
    second = await scene.store.async_write(history(archived(1), archived(2)), first.record.fingerprint, ADMIN)

    assert (first.status, second.status) == ("saved", "saved")
    assert second.record.revision == 2
    assert scene.backend.stored["value"] == history(archived(1), archived(2))


async def test_writing_no_value_clears_the_document_and_counts_as_a_change() -> None:
    scene = open_store(file=file_holding(house(2), revision=2))
    current = await opened(scene)

    outcome = await scene.store.async_write(None, current.fingerprint, ADMIN)

    assert outcome.status == "saved"
    assert outcome.record == DocumentRecord(
        value=None, revision=3, updated_at=NOW, updated_by="user-alex", fingerprint=None
    )
    assert scene.backend.saves == [{"value": None, "revision": 3, "updated_at": NOW, "updated_by": "user-alex"}]


async def test_a_clear_based_on_what_is_no_longer_stored_is_a_conflict_too() -> None:
    scene = open_store(file=file_holding(house(2), revision=2))
    current = await opened(scene)

    outcome = await scene.store.async_write(None, fingerprint_of(house(1)), ADMIN)

    assert (outcome.status, outcome.record) == ("conflict", current)
    assert scene.backend.saves == []


async def test_clearing_a_document_that_was_never_there_is_saved_as_a_change() -> None:
    scene = open_store()

    outcome = await scene.store.async_write(None, None, ADMIN)

    assert (outcome.status, outcome.record.value, outcome.record.revision) == ("saved", None, 1)
    assert scene.backend.saves == [
        EMPTY_FILE,
        {"value": None, "revision": 1, "updated_at": NOW, "updated_by": "user-alex"},
    ]


async def test_after_a_clear_the_next_document_starts_again_at_revision_1() -> None:
    scene = open_store(file=file_holding(house(6), revision=6))
    current = await scene.store.async_read()
    await scene.store.async_write(None, current.fingerprint, ADMIN)

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(house(7), None, ADMIN)
    outcome = await scene.store.async_write(house(1), None, ADMIN)

    assert str(refusal.value) == "the document revision must be 1, the one after the stored document"
    assert outcome.status == "saved"
    # The store's own count goes on: the file, the clear, the new document.
    assert outcome.record.revision == 8


@pytest.mark.parametrize(
    ("document_id", "sent", "stored"),
    [
        (SHARED_HOUSE, house(1, schema="premium-home-house-configuration"), house(1)),
        (
            DASHBOARD_REVISIONS,
            history(archived(1), schema="premium-home-dashboard-revision-history"),
            history(archived(1)),
        ),
    ],
)
async def test_a_write_under_a_schema_name_from_before_1_0_is_stored_under_today_s(
    document_id: str, sent: dict[str, Any], stored: dict[str, Any]
) -> None:
    # A page that was not reloaded since the update still writes the old name.
    scene = open_store(document_id)
    as_sent = dict(sent)

    outcome = await scene.store.async_write(sent, None, ADMIN)

    assert outcome.status == "saved"
    assert outcome.record.value == stored
    assert outcome.record.fingerprint == fingerprint_of(stored)
    assert scene.backend.stored["value"] == stored
    # The sender's own document is not changed under it.
    assert sent == as_sent


async def test_what_is_stored_is_a_copy_so_a_later_change_to_the_sender_s_document_does_not_reach_it() -> None:
    scene = open_store()
    sent = house(1)

    outcome = await scene.store.async_write(sent, None, ADMIN)
    sent["rooms"]["kitchen"] = {"icon": "stove"}

    record = await scene.store.async_read()
    assert record.value == house(1)
    assert record.fingerprint == outcome.record.fingerprint == fingerprint_of(house(1))


async def test_a_save_that_fails_leaves_the_document_as_it_was() -> None:
    scene = open_store(file=file_holding(house(1)))
    current = await opened(scene)
    scene.backend.save_error = OSError("the disk is full")

    with pytest.raises(OSError, match="the disk is full"):
        await scene.store.async_write(house(2), current.fingerprint, ADMIN)
    after_the_failure = await scene.store.async_read()
    # The store did not run ahead of its file, so the same write goes through once the disk is back.
    scene.backend.save_error = None
    outcome = await scene.store.async_write(house(2), current.fingerprint, ADMIN)

    assert after_the_failure == current
    assert outcome.status == "saved"
    assert scene.backend.saves == [{"value": house(2), "revision": 2, "updated_at": NOW, "updated_by": "user-alex"}]


async def test_a_store_that_is_given_no_clock_stamps_its_writes_with_the_time_in_utc() -> None:
    store = SharedDocumentStore(DOCUMENT_SPECS[SHARED_HOUSE], FakeBackend())

    outcome = await store.async_write(house(1), None, ADMIN)

    stamp = datetime.fromisoformat(outcome.record.updated_at or "")
    assert stamp.utcoffset() == timedelta(0)
    # Within minutes of now, and no closer: a machine's clock may be stepped while the tests run.
    assert abs(datetime.now(timezone.utc) - stamp) < timedelta(minutes=5)


# ── The one-time import from the old location ────────────────────────────────


async def test_a_document_in_the_old_location_is_taken_over_and_saved_once() -> None:
    scene = open_store(old_location=house(7))

    record = await scene.store.async_read()
    await scene.store.async_read()

    # Nobody wrote it through this store, so it has no writer; it is the store's first revision.
    assert record == DocumentRecord(
        value=house(7), revision=1, updated_at=NOW, updated_by=None, fingerprint=fingerprint_of(house(7))
    )
    assert scene.backend.saves == [{"value": house(7), "revision": 1, "updated_at": NOW, "updated_by": None}]
    assert scene.old_location.reads == 1


@pytest.mark.parametrize("document_id", DOCUMENT_IDS)
async def test_each_of_the_three_documents_is_imported(document_id: str) -> None:
    scene = open_store(document_id, old_location=SAMPLES[document_id])

    record = await scene.store.async_read()

    assert record.value == SAMPLES[document_id]
    assert scene.backend.stored["value"] == SAMPLES[document_id]


async def test_after_a_restart_the_old_location_is_not_read_again() -> None:
    scene = open_store(old_location=house(7))
    await scene.store.async_read()
    # Whatever the old key holds later, an older release writing to it for one.
    scene.old_location.value = house(8, rooms={"hall": {}})

    record = await after_a_restart(scene).async_read()

    assert record.value == house(7)
    assert scene.old_location.reads == 1


async def test_once_a_house_was_seen_empty_a_document_that_turns_up_in_the_old_location_is_not_imported() -> None:
    scene = open_store()
    await scene.store.async_read()
    scene.old_location.value = house(7)

    record = await after_a_restart(scene).async_read()

    assert record.value is None
    assert scene.old_location.reads == 1


@pytest.mark.parametrize(
    ("document_id", "old", "imported"),
    [
        (SHARED_HOUSE, house(7, schema="premium-home-house-configuration"), house(7)),
        (
            DASHBOARD_REVISIONS,
            history(archived(6), schema="premium-home-dashboard-revision-history"),
            history(archived(6)),
        ),
    ],
)
async def test_an_imported_document_from_before_1_0_is_saved_under_today_s_schema_name(
    document_id: str, old: dict[str, Any], imported: dict[str, Any]
) -> None:
    scene = open_store(document_id, old_location=old)

    record = await scene.store.async_read()

    assert record.value == imported
    assert record.fingerprint == fingerprint_of(imported)
    assert scene.backend.saves == [{"value": imported, "revision": 1, "updated_at": NOW, "updated_by": None}]


async def test_the_write_after_an_import_carries_the_imported_revision_plus_one() -> None:
    scene = open_store(old_location=house(7))
    imported = await scene.store.async_read()

    with pytest.raises(InvalidDocumentError) as refusal:
        await scene.store.async_write(house(2), imported.fingerprint, ADMIN)
    outcome = await scene.store.async_write(house(8), imported.fingerprint, ADMIN)

    assert str(refusal.value) == "the document revision must be 8, the one after the stored document"
    assert (outcome.status, outcome.record.revision) == ("saved", 2)


@pytest.mark.parametrize(
    "old",
    [
        pytest.param({"schema": "casaui-house-configuration", "version": 1}, id="most of a document missing"),
        pytest.param("the layout", id="text"),
        pytest.param(apps(), id="another document"),
        pytest.param(house(revision=True), id="a document whose revision is true"),
        pytest.param(house(rooms={"hall": {"level": math.nan}}), id="a document JSON cannot hold"),
        pytest.param(house(schema=["casaui-house-configuration"]), id="a document whose schema is a list"),
    ],
)
async def test_what_the_old_location_holds_is_imported_only_if_it_is_a_valid_document(
    old: Any, caplog: pytest.LogCaptureFixture
) -> None:
    scene = open_store(old_location=old)

    record = await scene.store.async_read()

    assert record == DocumentRecord(value=None, revision=0, updated_at=None, updated_by=None, fingerprint=None)
    assert scene.backend.saves == [EMPTY_FILE]
    assert warnings(caplog) == [NOT_VALID_IN_THE_OLD_LOCATION]


async def test_the_size_limit_is_for_writes_and_a_larger_document_in_the_old_location_is_imported_whole() -> None:
    # Nothing limited the frontend system data, and dropping a house's document at
    # the import would be worse than keeping a large one.
    oversized = padded_to(1_048_577)
    scene = open_store(APP_CONFIGURATIONS, old_location=oversized)

    imported = await scene.store.async_read()
    # What follows from it: no edit of that document is saved until it is back under the limit.
    with pytest.raises(InvalidDocumentError, match="is 1048577 bytes, above the 1048576 byte limit"):
        await scene.store.async_write({**oversized, "revision": 2}, imported.fingerprint, ADMIN)

    assert imported.value == oversized
    assert scene.backend.stored["value"] == oversized


async def test_an_empty_old_location_and_a_valid_one_are_imported_without_a_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    await open_store().store.async_read()
    await open_store(old_location=house(7)).store.async_read()

    assert warnings(caplog) == []


async def test_while_the_old_location_cannot_be_read_nothing_is_saved_and_the_next_access_tries_again() -> None:
    scene = open_store(old_location=house(7))
    scene.old_location.error = OSError("the frontend storage is still loading")

    with pytest.raises(LegacyUnavailableError) as refusal:
        await scene.store.async_read()
    saved_meanwhile = list(scene.backend.saves)
    scene.old_location.error = None
    record = await scene.store.async_read()

    assert str(refusal.value) == (
        "The shared_house document could not be read from the frontend system data to import it into "
        "Casa UI's store: the frontend storage is still loading"
    )
    # Starting empty there would have hidden the house's dashboard behind a fresh setup.
    assert saved_meanwhile == []
    assert record.value == house(7)
    assert scene.old_location.reads == 2


@pytest.mark.parametrize("value", [house(1), None], ids=["a new document", "a clear"])
async def test_a_write_is_refused_as_well_while_the_old_location_cannot_be_read(value: dict[str, Any] | None) -> None:
    scene = open_store(old_location=house(7))
    scene.old_location.error = OSError("the frontend storage is still loading")

    with pytest.raises(LegacyUnavailableError):
        await scene.store.async_write(value, None, ADMIN)

    assert scene.backend.saves == []


async def test_an_import_that_could_not_be_saved_is_made_again_at_the_next_access() -> None:
    scene = open_store(old_location=house(7))
    scene.backend.save_error = OSError("the disk is full")

    with pytest.raises(OSError, match="the disk is full"):
        await scene.store.async_read()
    scene.backend.save_error = None
    record = await scene.store.async_read()

    assert record.value == house(7)
    assert scene.old_location.reads == 2
    assert scene.backend.saves == [{"value": house(7), "revision": 1, "updated_at": NOW, "updated_by": None}]


async def test_an_old_location_made_of_one_coroutine_function_is_read_through_it() -> None:
    asked = 0

    async def read() -> Any:
        nonlocal asked
        asked += 1
        return house(7)

    store = SharedDocumentStore(
        DOCUMENT_SPECS[SHARED_HOUSE], FakeBackend(), CallbackLegacyLocation(read), clock=FakeClock().iso
    )

    record = await store.async_read()

    assert record.value == house(7)
    assert asked == 1


# ── Two devices at once ──────────────────────────────────────────────────────


async def test_of_two_devices_that_edited_one_revision_one_is_saved_and_the_other_gets_that_document_back() -> None:
    scene = open_store(backend=SlowBackend(file_holding(house(1))))
    based_on = (await opened(scene)).fingerprint
    from_the_kitchen = house(2, rooms={"kitchen": {"icon": "stove"}})
    from_the_hall = house(2, rooms={"hall": {"icon": "coat"}})

    outcomes = await asyncio.gather(
        scene.store.async_write(from_the_kitchen, based_on, ADMIN),
        scene.store.async_write(from_the_hall, based_on, ADMIN),
    )

    by_status = {outcome.status: outcome for outcome in outcomes}
    assert sorted(by_status) == ["conflict", "saved"]
    winner = by_status["saved"].record
    assert winner.value in (from_the_kitchen, from_the_hall)
    # The other device gets the winner's document to merge with, and nothing of its own was saved.
    assert by_status["conflict"].record == winner
    assert [save["value"] for save in scene.backend.saves] == [winner.value]


async def test_two_devices_that_open_a_new_house_at_once_import_it_once() -> None:
    scene = open_store(old_location=house(7), backend=SlowBackend())

    first, second = await asyncio.gather(scene.store.async_read(), scene.store.async_read())

    assert first == second
    assert first.value == house(7)
    assert (scene.backend.loads, scene.old_location.reads, len(scene.backend.saves)) == (1, 1, 1)
