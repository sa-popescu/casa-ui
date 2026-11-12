"""The shared documents over the websocket and their files.

casaui/config/get and casaui/config/set are how every device of the house
reads and writes the dashboard layout (shared_house), the archive of its
earlier layouts (dashboard_revisions) and the app configurations
(app_configurations). Three people can sign in: an administrator, Sam (a
member of the house) and a read-only user. Everyone reads; today only an
administrator writes.

The rules of the store itself (shapes, revisions, compare-and-set) are tested
without Home Assistant in tests/python/plain/test_shared_store.py. Here: what
the two commands answer on the wire, what lands in the files under .storage,
and that Home Assistant's frontend system data, where releases before
0.1.0-beta.28 kept the documents and releases before 1.0 kept the dashboard
reset marker under another key, is neither read nor written.

The command names, the file names, the old keys and the refusals' wording are
written out as literals: the app reads the same ones (src/services/
haSharedDocuments.ts tells an "unauthorized" answer from a missing integration
by the words in the message), so a change on one side fails here.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Generator
import copy
import hashlib
import json
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser, flush_store
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.components.frontend import storage as frontend_storage
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.storage import Store
from homeassistant.setup import async_setup_component
from homeassistant.util.file import WriteError
from homeassistant.util.json import SerializationError

from custom_components.casaui.shared_config import async_register_shared_config

if TYPE_CHECKING:
    # For the annotations only. At run time `conftest` may be another folder's.
    from conftest import SetupCasaUi

DOCUMENTS = ("shared_house", "dashboard_revisions", "app_configurations")
# The file under .storage that holds each document.
FILES = {
    "shared_house": "casaui_shared_house",
    "dashboard_revisions": "casaui_dashboard_revisions",
    "app_configurations": "casaui_app_configurations",
}
# The key of the frontend system data each document lived under before 0.1.0-beta.28.
# A house that ran those releases still has them; nothing reads them any more.
OLD_KEYS = {
    "shared_house": "premium-home.shared-house.v1",
    "dashboard_revisions": "premium-home.dashboard-revisions.v1",
    "app_configurations": "casaui.app-configurations.v1",
}
# Home Assistant's own file for the frontend system data.
SYSTEM_DATA = "frontend.system_data"
# The dashboard reset marker's key there, which the panel bridge reads and
# writes, and the one releases before 1.0 used for it.
MARKER_KEY = "casaui.dashboard-reset.v1"
OLD_MARKER_KEY = "premium-home.dashboard-reset.v1"

MEMBER, READ_ONLY = "a member of the house", "a read-only user"

UNAUTHORIZED = {
    "code": "unauthorized",
    "message": "Unauthorized: only a Home Assistant administrator can change this shared document.",
}
# The words every refusal of the store itself carries. A message the command's
# own check turns away (a value that is no object, a malformed fingerprint) is
# answered with the same code, invalid_format, but without them.
REFUSED_BY_THE_STORE = "document was refused: "

# When the app last edited a sample document, as a browser writes the time.
EDITED = "2026-03-01T18:30:00.000Z"
# When the store saved a file that is already there as a test starts.
SAVED = "2026-03-01T18:30:01+00:00"
# The file a new house's first read saves: no document, never written.
EMPTY_FILE: dict[str, Any] = {"value": None, "revision": 0, "updated_at": None, "updated_by": None}

# A dashboard reset under way, as the app leaves it in the frontend system data.
MARKER: dict[str, Any] = {
    "schema": "casaui-dashboard-reset",
    "version": 1,
    "resetId": "reset-m8k2p1-4f7a9c2e",
    "status": "pending",
    "requestedAt": EDITED,
    "requestedByUserId": "user-alex",
}

# A reply that does not come within this many seconds fails the test instead of hanging it.
ANSWER_WITHIN = 30

# Time stands still in this file, at one known moment, so every document is
# stamped with it. It also keeps the sign-in honest on a machine whose clock is
# stepped while the tests run (the one in WSL is, against its Windows host): a
# token made just before a step back looks as if it came from the future, and
# Home Assistant answers auth_invalid. real_asyncio leaves the event loop's own
# timers running, so a reply that never comes still fails the test in time.
NOW = "2026-03-02T09:00:00+00:00"
pytestmark = pytest.mark.freeze_time(NOW, real_asyncio=True)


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


def archived(revision: int) -> dict[str, Any]:
    """One earlier layout as the archive keeps it."""
    return {
        "revision": revision,
        "createdAt": EDITED,
        "createdByUserId": "user-alex",
        "dashboard": {"sections": [], "widgets": []},
    }


def history(*revisions: int, **changes: Any) -> dict[str, Any]:
    """A valid dashboard_revisions document holding these earlier revisions."""
    return {
        "schema": "casaui-dashboard-revision-history",
        "version": 1,
        "updatedAt": EDITED,
        "entries": [archived(revision) for revision in revisions],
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
    "shared_house": house(),
    "dashboard_revisions": history(1, 2),
    "app_configurations": apps(),
}


def nested(depth: int) -> dict[str, Any]:
    """An object inside an object inside an object, `depth` of them under the outermost."""
    outermost: dict[str, Any] = {}
    innermost = outermost
    for _ in range(depth):
        innermost["inside"] = {}
        innermost = innermost["inside"]
    return outermost


def fingerprint(document: dict[str, Any]) -> str:
    """The SHA-256 of a document's canonical JSON, worked out here and not by the store."""
    text = json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ── The messages and their answers ───────────────────────────────────────────


def get(document: str) -> dict[str, Any]:
    return {"type": "casaui/config/get", "document": document}


def put(document: str, value: dict[str, Any] | None, based_on: str | None) -> dict[str, Any]:
    """A write of `value` (None clears) by someone who last saw the document with this fingerprint."""
    return {"type": "casaui/config/set", "document": document, "value": value, "expected_fingerprint": based_on}


def nothing_stored(document: str) -> dict[str, Any]:
    """What a read answers while the house has no such document and never had one."""
    return {"document": document, "value": None, "revision": 0, "updated_at": None, "fingerprint": None}


async def ask(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    """Sends one message and answers Home Assistant's reply to it."""
    # A copy: the client writes the message's id into what it is given.
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=ANSWER_WITHIN)


async def answered(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    """What a request was answered with; fails when it was refused."""
    reply = await ask(client, message)
    assert reply["success"], f"refused: {reply['error']}"
    return reply["result"]


async def refused(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, str]:
    """The error a request was refused with, its code and message; fails when it was answered."""
    reply = await ask(client, message)
    assert not reply["success"], f"answered: {reply['result']}"
    return reply["error"]


# ── The files ────────────────────────────────────────────────────────────────


def put_file(hass_storage: dict[str, Any], key: str, data: Any) -> None:
    """Puts a file under .storage as Home Assistant keeps one, before anything reads it."""
    hass_storage[key] = {"version": 1, "minor_version": 1, "key": key, "data": copy.deepcopy(data)}


def file_holding(value: Any, *, revision: int = 1) -> dict[str, Any]:
    """What a document's file holds after the store wrote it some time before the test."""
    return {"value": value, "revision": revision, "updated_at": SAVED, "updated_by": "user-alex"}


async def system_data(hass: HomeAssistant, hass_storage: dict[str, Any]) -> tuple[dict[str, Any], Any]:
    """The frontend system data as Home Assistant holds it now, and as its file is once written out.

    The second is None while there is no file.
    """
    system_store = await frontend_storage.async_system_store(hass)
    await flush_store(system_store._store)
    return system_store.data, hass_storage.get(SYSTEM_DATA, {}).get("data")


StoreWrite = Callable[[Store[Any], dict[str, Any]], Awaitable[None]]


def failing_as_the_real_store_does(harness_write: StoreWrite) -> StoreWrite:
    """The harness's stand-in for Store._async_write_data, failing the way the real one fails.

    Data that cannot be made into JSON makes the harness's stand-in raise the
    encoder's TypeError, which reaches the caller. The real one raises
    SerializationError for it (helpers/json.py, prepare_save_json), and Store
    logs that and does not pass it on.
    """

    async def write(store: Store[Any], data: dict[str, Any]) -> None:
        try:
            await harness_write(store, data)
        except TypeError as error:
            raise SerializationError(str(error)) from error

    return write


# ── The fixtures ─────────────────────────────────────────────────────────────


@pytest.fixture
async def shared_documents(hass: HomeAssistant) -> None:
    """The three stores and the two commands, registered without the config entry.

    What async_setup_entry does for the shared documents and nothing more, so
    it is quick. A file a test puts in hass_storage is read at the first
    command, not here.
    """
    assert await async_setup_component(hass, "websocket_api", {})
    async_register_shared_config(hass)


@pytest.fixture
async def admin(
    hass: HomeAssistant, shared_documents: None, hass_ws_client: WebSocketGenerator
) -> MockHAClientWebSocket:
    """A websocket connection of the administrator."""
    return await hass_ws_client(hass)


@pytest.fixture
async def not_an_administrator(
    request: pytest.FixtureRequest,
    hass: HomeAssistant,
    shared_documents: None,
    hass_ws_client: WebSocketGenerator,
    member_token: str,
    hass_read_only_access_token: str,
) -> MockHAClientWebSocket:
    """A websocket connection of Sam or of the read-only user, whichever the test's parameter names."""
    token = {MEMBER: member_token, READ_ONLY: hass_read_only_access_token}[request.param]
    return await hass_ws_client(hass, token)


EITHER_OF_THE_OTHERS = pytest.mark.parametrize("not_an_administrator", [MEMBER, READ_ONLY], indirect=True)


@pytest.fixture
def no_frontend_system_data() -> Generator[None]:
    """Home Assistant's frontend system data fails to load for the whole test, as an unreadable file would."""
    with patch.object(
        frontend_storage.SystemStore,
        "async_load",
        side_effect=HomeAssistantError("the frontend storage did not load"),
    ):
        yield


# ── Reading ──────────────────────────────────────────────────────────────────


@EITHER_OF_THE_OTHERS
@pytest.mark.parametrize("document", DOCUMENTS)
async def test_a_document_nobody_wrote_reads_as_nothing_for_anyone_signed_in(
    not_an_administrator: MockHAClientWebSocket, document: str
) -> None:
    assert await answered(not_an_administrator, get(document)) == nothing_stored(document)


@pytest.mark.parametrize("document", DOCUMENTS)
async def test_the_first_read_creates_the_document_s_file_empty(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], document: str
) -> None:
    await answered(admin, get(document))

    # From here on every read of this document loads that file.
    assert hass_storage[FILES[document]] == {
        "version": 1,
        "minor_version": 1,
        "key": FILES[document],
        "data": EMPTY_FILE,
    }


@EITHER_OF_THE_OTHERS
async def test_everyone_signed_in_reads_what_the_administrator_stored(
    admin: MockHAClientWebSocket, not_an_administrator: MockHAClientWebSocket
) -> None:
    saved = await answered(admin, put("shared_house", house(1), None))

    read = await answered(not_an_administrator, get("shared_house"))

    assert read["value"] == house(1)
    assert {"status": "saved", **read} == saved


@pytest.mark.parametrize("name", ["notifications", "premium-home.shared-house.v1", "casaui_shared_house", ""])
async def test_a_document_that_is_not_one_of_the_three_can_be_neither_read_nor_written(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], name: str
) -> None:
    read = await refused(admin, get(name))
    written = await refused(admin, put(name, house(1), None))

    assert (read["code"], written["code"]) == ("invalid_format", "invalid_format")
    assert not [key for key in hass_storage if key.startswith("casaui_")]


# ── Who may write ────────────────────────────────────────────────────────────


@EITHER_OF_THE_OTHERS
@pytest.mark.parametrize("document", DOCUMENTS)
async def test_only_an_administrator_may_write_or_clear_and_a_refusal_touches_nothing(
    not_an_administrator: MockHAClientWebSocket, hass_storage: dict[str, Any], document: str
) -> None:
    written = await refused(not_an_administrator, put(document, SAMPLES[document], None))
    cleared = await refused(not_an_administrator, put(document, None, None))

    assert (written, cleared) == (UNAUTHORIZED, UNAUTHORIZED)
    # Refused before anything was read: not even the empty file a first read saves was made.
    assert FILES[document] not in hass_storage


@EITHER_OF_THE_OTHERS
async def test_someone_who_may_not_write_is_told_so_whatever_they_send(
    not_an_administrator: MockHAClientWebSocket,
) -> None:
    # The permission is answered first, so the shape of a document tells them nothing.
    assert await refused(not_an_administrator, put("shared_house", {"anything": "at all"}, None)) == UNAUTHORIZED


# ── An administrator writes ──────────────────────────────────────────────────


async def test_the_first_write_is_saved_and_answered_with_the_document_and_its_fingerprint(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], hass_admin_user: MockUser
) -> None:
    answer = await answered(admin, put("shared_house", house(1), None))

    # Who wrote is kept in the file and not sent to the devices.
    assert answer == {
        "status": "saved",
        "document": "shared_house",
        "value": house(1),
        "revision": 1,
        "updated_at": NOW,
        "fingerprint": fingerprint(house(1)),
    }
    assert hass_storage["casaui_shared_house"]["data"] == {
        "value": house(1),
        "revision": 1,
        "updated_at": NOW,
        "updated_by": hass_admin_user.id,
    }


@pytest.mark.parametrize("document", DOCUMENTS)
async def test_each_of_the_three_documents_is_written_to_its_own_file(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], document: str
) -> None:
    answer = await answered(admin, put(document, SAMPLES[document], None))

    assert (answer["status"], answer["fingerprint"]) == ("saved", fingerprint(SAMPLES[document]))
    assert hass_storage[FILES[document]]["data"]["value"] == SAMPLES[document]
    assert [key for key in hass_storage if key.startswith("casaui_")] == [FILES[document]]


async def test_a_write_based_on_an_older_document_is_a_conflict_answered_with_the_stored_one(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any]
) -> None:
    put_file(hass_storage, "casaui_shared_house", file_holding(house(2), revision=2))

    answer = await answered(admin, put("shared_house", house(2, rooms={"hall": {}}), fingerprint(house(1))))

    assert answer == {
        "status": "conflict",
        "document": "shared_house",
        "value": house(2),
        "revision": 2,
        "updated_at": SAVED,
        "fingerprint": fingerprint(house(2)),
    }
    assert hass_storage["casaui_shared_house"]["data"] == file_holding(house(2), revision=2)


async def test_two_tablets_that_edited_the_same_layout_do_not_overwrite_each_other(
    hass: HomeAssistant, shared_documents: None, hass_ws_client: WebSocketGenerator
) -> None:
    kitchen, hall = await hass_ws_client(hass), await hass_ws_client(hass)
    first = await answered(kitchen, put("shared_house", house(1), None))
    seen_by_both = first["fingerprint"]

    from_the_kitchen = await answered(kitchen, put("shared_house", house(2, rooms={"kitchen": {}}), seen_by_both))
    from_the_hall = await answered(hall, put("shared_house", house(2, rooms={"hall": {}}), seen_by_both))
    # The hall tablet merges its edit into what it was answered with, and writes on top of that.
    merged = house(3, rooms={"kitchen": {}, "hall": {}})
    after_the_merge = await answered(hall, put("shared_house", merged, from_the_hall["fingerprint"]))

    assert (from_the_kitchen["status"], from_the_hall["status"]) == ("saved", "conflict")
    assert from_the_hall["value"] == house(2, rooms={"kitchen": {}})
    assert after_the_merge["status"] == "saved"
    assert (await answered(kitchen, get("shared_house")))["value"] == merged


# Two writes that overlap in time are in the plain tests, over a file that takes a
# moment. They cannot overlap here: the harness's storage never gives way to
# another task, so one command is over before the next one starts, whenever it
# was sent.


async def test_a_null_value_clears_the_document(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], hass_admin_user: MockUser
) -> None:
    put_file(hass_storage, "casaui_shared_house", file_holding(house(2), revision=2))

    answer = await answered(admin, put("shared_house", None, fingerprint(house(2))))

    assert answer == {
        "status": "saved",
        "document": "shared_house",
        "value": None,
        "revision": 3,
        "updated_at": NOW,
        "fingerprint": None,
    }
    assert hass_storage["casaui_shared_house"]["data"] == {
        "value": None,
        "revision": 3,
        "updated_at": NOW,
        "updated_by": hass_admin_user.id,
    }
    # A reset leaves the document empty: nothing comes back from anywhere at the next read.
    assert (await answered(admin, get("shared_house")))["value"] is None


@pytest.mark.parametrize(
    ("document", "value", "why"),
    [
        pytest.param(
            "shared_house",
            house(dashboard={"sections": []}),
            "this is not a valid shared_house document",
            id="a layout without its widgets",
        ),
        pytest.param(
            "shared_house", apps(), "this is not a valid shared_house document", id="another document's content"
        ),
        pytest.param(
            "shared_house",
            house(1, schema="premium-home-house-configuration"),
            "this is not a valid shared_house document",
            id="the schema name from before 1.0",
        ),
        pytest.param(
            "dashboard_revisions",
            history(1, 2, 3, 4, 5),
            "this is not a valid dashboard_revisions document",
            id="five archived layouts",
        ),
        pytest.param(
            "app_configurations",
            apps(2),
            "the document revision must be 1, the one after the stored document",
            id="a first document that is not revision 1",
        ),
    ],
)
async def test_a_document_the_store_refuses_is_answered_as_invalid_format_with_the_reason(
    admin: MockHAClientWebSocket, document: str, value: dict[str, Any], why: str
) -> None:
    error = await refused(admin, put(document, value, None))

    assert error == {"code": "invalid_format", "message": f"The {document} document was refused: {why}"}
    assert await answered(admin, get(document)) == nothing_stored(document)


async def test_a_document_over_one_mebibyte_is_refused(admin: MockHAClientWebSocket) -> None:
    too_big = apps(apps={"notes": "x" * 1_048_576})
    size = len(json.dumps(too_big, sort_keys=True, separators=(",", ":")).encode("utf-8"))

    error = await refused(admin, put("app_configurations", too_big, None))

    assert error == {
        "code": "invalid_format",
        "message": (
            f"The app_configurations document was refused: the document is {size} bytes, "
            "above the 1048576 byte limit"
        ),
    }


@pytest.mark.parametrize(
    "change",
    [
        pytest.param({"expected_fingerprint": "not-a-fingerprint"}, id="a fingerprint that is a word"),
        pytest.param({"expected_fingerprint": "0f" * 31 + "0"}, id="a fingerprint of 63 characters"),
        pytest.param({"expected_fingerprint": "0f" * 32 + "0"}, id="a fingerprint of 65 characters"),
        pytest.param({"expected_fingerprint": "0F" * 32}, id="a fingerprint in capitals"),
        pytest.param({"expected_fingerprint": 42}, id="a fingerprint that is a number"),
        pytest.param(
            {"expected_fingerprint": "0f" * 32 + "\n"},
            id="a fingerprint followed by a line break",
            marks=pytest.mark.xfail(
                strict=True,
                raises=AssertionError,
                reason=(
                    "Known defect: FINGERPRINT_REGEX ends in $, which in Python also matches just before a "
                    "line break at the end, so 64 characters and a line break pass the command's check and reach "
                    "the store (shared_config.py line 41). No harm follows: nothing stored has that fingerprint, "
                    "so the write ends as a conflict. The panel bridge's own check refuses it"
                ),
            ),
        ),
        pytest.param({"value": [house(1)]}, id="a list as the value"),
        pytest.param({"value": "the layout"}, id="text as the value"),
        pytest.param({"force": True}, id="a field the command does not have"),
    ],
)
async def test_a_write_that_is_not_one_whole_document_with_a_fingerprint_never_reaches_the_store(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], change: dict[str, Any]
) -> None:
    error = await refused(admin, {**put("shared_house", house(1), None), **change})

    assert error["code"] == "invalid_format"
    # The store would refuse a value that is no object too, with the same code: this
    # refusal has to be the command's own, made before the store is asked.
    assert REFUSED_BY_THE_STORE not in error["message"]
    assert "casaui_shared_house" not in hass_storage


@pytest.mark.parametrize("field", ["value", "expected_fingerprint"])
async def test_a_write_must_name_both_the_value_and_the_fingerprint_it_was_based_on(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], field: str
) -> None:
    message = put("shared_house", house(1), None)
    del message[field]

    error = await refused(admin, message)

    assert error["code"] == "invalid_format"
    assert "casaui_shared_house" not in hass_storage


async def test_a_document_whose_schema_is_not_text_is_answered_as_invalid_format(
    admin: MockHAClientWebSocket,
) -> None:
    # A list here; the plain tests have the object too. What this one adds is the answer on the wire.
    error = await refused(admin, put("shared_house", house(schema=[]), None))

    assert error["code"] == "invalid_format"


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "Known defect: the store takes a document however deep its objects nest, but Home Assistant's JSON "
        "encoder (orjson) gives up at 254 levels. The file is not written, which Store only logs "
        "(helpers/storage.py, _async_handle_write_data), so the store keeps the document in memory as saved "
        "(shared_store.py lines 328-329), and no answer that carries it can be sent: the write, every read and "
        "every conflict are answered unknown_error, 'Invalid JSON in response', for every device until Home "
        "Assistant restarts. Nothing checks the depth where the size is checked (shared_store.py line 339)"
    ),
)
async def test_a_document_nested_deeper_than_home_assistant_can_write_is_refused_and_the_stored_one_stays_readable(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any]
) -> None:
    put_file(hass_storage, "casaui_app_configurations", file_holding(apps(1)))
    too_deep = apps(2, apps=nested(300))

    with patch.object(Store, "_async_write_data", new=failing_as_the_real_store_does(Store._async_write_data)):
        written = await ask(admin, put("app_configurations", too_deep, fingerprint(apps(1))))
        read = await ask(admin, get("app_configurations"))

    # The file was not written, whatever was answered.
    assert hass_storage["casaui_app_configurations"]["data"] == file_holding(apps(1))
    assert not written["success"] and written["error"]["code"] == "invalid_format"
    assert read["success"] and read["result"]["value"] == apps(1)


async def test_a_write_that_did_not_reach_the_disk_is_not_answered_as_saved(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any]
) -> None:
    put_file(hass_storage, "casaui_shared_house", file_holding(house(1)))
    read = await answered(admin, get("shared_house"))

    with patch.object(Store, "_async_write_data", side_effect=WriteError("No space left on device")):
        reply = await ask(admin, put("shared_house", house(2), read["fingerprint"]))
    later = await answered(admin, get("shared_house"))

    # Home Assistant's Store logs such a failure and returns as if it had
    # worked; the backend reads the file back and says what it found.
    assert hass_storage["casaui_shared_house"]["data"] == file_holding(house(1))
    assert not reply["success"] and reply["error"]["code"] == "home_assistant_error"
    assert later["value"] == house(1)


async def test_the_same_write_goes_through_once_the_disk_takes_it(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any]
) -> None:
    put_file(hass_storage, "casaui_shared_house", file_holding(house(1)))
    read = await answered(admin, get("shared_house"))
    with patch.object(Store, "_async_write_data", side_effect=WriteError("No space left on device")):
        await ask(admin, put("shared_house", house(2), read["fingerprint"]))

    reply = await answered(admin, put("shared_house", house(2), read["fingerprint"]))

    assert reply["status"] == "saved"
    assert hass_storage["casaui_shared_house"]["data"]["value"] == house(2)


# ── The frontend system data is left alone ───────────────────────────────────


@pytest.mark.parametrize("document", DOCUMENTS)
async def test_a_document_under_its_old_key_is_not_imported_and_the_old_key_is_left_alone(
    hass: HomeAssistant, admin: MockHAClientWebSocket, hass_storage: dict[str, Any], document: str
) -> None:
    before = {OLD_KEYS[document]: SAMPLES[document], "another.integration": {"kept": True}}
    put_file(hass_storage, SYSTEM_DATA, before)

    answer = await answered(admin, get(document))

    # 0.1.0-beta.28 to 1.8 imported a document once, when its file was missing. On the
    # one house that ran them every file was there when checked on 2026-11-12, so a
    # house without the file now is a new one.
    assert answer == nothing_stored(document)
    assert hass_storage[FILES[document]]["data"] == EMPTY_FILE
    assert await system_data(hass, hass_storage) == (before, before)


async def test_a_new_house_reads_and_writes_its_documents_while_the_frontend_system_data_cannot_be_loaded(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], no_frontend_system_data: None
) -> None:
    put_file(hass_storage, SYSTEM_DATA, {OLD_KEYS["shared_house"]: house(7)})

    read = await answered(admin, get("shared_house"))
    written = await answered(admin, put("shared_house", house(1), None))

    assert read == nothing_stored("shared_house")
    assert (written["status"], written["value"], written["revision"]) == ("saved", house(1), 1)
    assert hass_storage["casaui_shared_house"]["data"]["value"] == house(1)


async def test_a_house_that_has_its_file_does_not_look_at_the_frontend_system_data(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], no_frontend_system_data: None
) -> None:
    put_file(hass_storage, "casaui_shared_house", file_holding(house(4), revision=4))
    put_file(hass_storage, SYSTEM_DATA, {OLD_KEYS["shared_house"]: house(9)})

    answer = await answered(admin, get("shared_house"))

    assert (answer["value"], answer["revision"], answer["updated_at"]) == (house(4), 4, SAVED)


# ── Damaged files ────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("data", "why"),
    [
        pytest.param(
            file_holding({"schema": "casaui-house-configuration", "version": 1}),
            "the stored shared_house document is damaged",
            id="a document with most of itself missing",
        ),
        pytest.param(["not", "an", "object"], "the stored shared_house file is damaged", id="a file that is a list"),
        # 1.0 to 1.8 stored the current name only with a document's next write, so such a
        # file could still exist; on the one house that ran releases before 1.0, every
        # file carried the current names when checked on 2026-11-12.
        pytest.param(
            file_holding(house(3, schema="premium-home-house-configuration"), revision=3),
            "the stored shared_house document is damaged",
            id="a document under the schema name from before 1.0",
        ),
    ],
)
async def test_a_damaged_file_is_answered_as_invalid_format_and_is_never_replaced(
    admin: MockHAClientWebSocket, hass_storage: dict[str, Any], data: Any, why: str
) -> None:
    put_file(hass_storage, "casaui_shared_house", data)
    damaged = {"code": "invalid_format", "message": f"The shared_house document was refused: {why}"}

    read = await refused(admin, get("shared_house"))
    written = await refused(admin, put("shared_house", house(1), None))
    # Not by a reset either: someone has to look at the file.
    cleared = await refused(admin, put("shared_house", None, None))

    assert (read, written, cleared) == (damaged, damaged, damaged)
    assert hass_storage["casaui_shared_house"]["data"] == data


# ── Through the config entry ─────────────────────────────────────────────────


async def test_setting_up_casa_ui_neither_reads_nor_writes_the_frontend_system_data(
    hass: HomeAssistant, hass_storage: dict[str, Any], setup_casaui: SetupCasaUi
) -> None:
    # What a house that ran a release before 1.0 may still hold there: the
    # documents under their old keys and the reset marker under both names.
    before = {
        **{OLD_KEYS[document]: SAMPLES[document] for document in DOCUMENTS},
        OLD_MARKER_KEY: MARKER,
        MARKER_KEY: MARKER,
        "another.integration": {"kept": True},
    }
    put_file(hass_storage, SYSTEM_DATA, before)
    as_it_was = copy.deepcopy(hass_storage[SYSTEM_DATA])
    loads: list[Any] = []
    load = frontend_storage.SystemStore.async_load

    async def counted_load(system_store: Any) -> None:
        loads.append(system_store)
        await load(system_store)

    with patch.object(frontend_storage.SystemStore, "async_load", counted_load):
        entry = await setup_casaui()

    assert entry.state is ConfigEntryState.LOADED
    assert loads == []
    assert hass_storage[SYSTEM_DATA] == as_it_was
    assert await system_data(hass, hass_storage) == (before, before)


async def test_casa_ui_sets_up_while_the_frontend_system_data_cannot_be_loaded(
    setup_casaui: SetupCasaUi, no_frontend_system_data: None
) -> None:
    # Setup does not read it today (the test above). This keeps setup working if a
    # later step ever reads it, when the test above has to change.
    entry = await setup_casaui()

    assert entry.state is ConfigEntryState.LOADED


async def test_the_loaded_entry_answers_the_two_commands_and_a_reload_keeps_the_documents(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    hass_ws_client: WebSocketGenerator,
    member_token: str,
) -> None:
    administrator, sam = await hass_ws_client(hass), await hass_ws_client(hass, member_token)
    saved = await answered(administrator, put("app_configurations", apps(1), None))

    assert await hass.config_entries.async_reload(casaui_entry.entry_id)
    await hass.async_block_till_done()

    read = await answered(sam, get("app_configurations"))
    assert saved["status"] == "saved"
    assert (read["value"], read["fingerprint"]) == (apps(1), saved["fingerprint"])
    assert await refused(sam, put("app_configurations", apps(2), read["fingerprint"])) == UNAUTHORIZED
