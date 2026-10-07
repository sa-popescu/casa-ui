"""The devices' controller: who is registered, what waits for them, and who is there.

DevicesController is driven directly, without the websocket commands above it
and without the config entry and its entities. The last test is the exception:
it needs a real connection to close. Time inside devices.py is the `clock`
fixture and moves only when a test says so. A waiting poll is the one thing on
real time: 0.05 s in most tests, and a minute in those marked `patient_polls`,
where a poll that answers was ended by something, not by time.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import timedelta
from typing import TYPE_CHECKING, Any

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed, flush_store
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from homeassistant.components.websocket_api.const import SIGNAL_WEBSOCKET_DISCONNECTED
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.util import dt as dt_util

from custom_components.casaui import devices as devices_module
from custom_components.casaui.const import DOMAIN
from custom_components.casaui.devices import DeviceLimitError, DevicesController, UnknownDeviceError, clean_state

if TYPE_CHECKING:
    # For the annotations only. At run time `conftest` may be another folder's.
    from conftest import FakeTime

# Ids as a browser makes them: 32 hexadecimal characters.
KITCHEN_TABLET = "0123456789abcdef0123456789abcdef"
HALL_PHONE = "fedcba9876543210fedcba9876543210"
ATTIC_LAPTOP = "00112233445566778899aabbccddeeff"
NEVER_REGISTERED = "ffffffffffffffffffffffffffffffff"

# The devices' file under .storage and the version Home Assistant writes into
# it. Written out here, not taken from devices.py: houses that run Casa UI have
# this file, so another name, or another version without a migration, would
# lose their devices at the next update.
DEVICES_FILE = "casaui_devices"
DEVICES_FILE_VERSION = 1

# Commands as the websocket command queues them.
RELOAD = {"command": "reload"}
BLACK = {"command": "black"}
LOCK = {"command": "lock", "seconds": 60}

# What a media player was asked to play: stream servers on the local network.
FLOW = "http://192.0.2.10:8097/flow.mp3"
NEXT_TRACK = "http://192.0.2.10:8097/next.mp3"
RADIO = "http://192.0.2.20:8097/radio.mp3"

DAY = 24 * 60 * 60
TWELVE_HOURS = 12 * 60 * 60

# Longer than any test may take: a poll that answers under this wait was ended
# by a command, a newer poll or a forget.
PATIENT_WAIT_SECONDS = 60
# How long a test waits for an answer that is due at once. Only a failing test
# waits this long.
ANSWER_WITHIN_SECONDS = 5

Commands = list[dict[str, Any]]
Ask = Callable[[DevicesController], object]


def said(**fields: Any) -> dict[str, Any]:
    """What a device says about itself, cleaned as the websocket commands clean it."""
    return clean_state(fields)


def described_offline(device_id: str, name: str, camera_stream: str | None = None) -> dict[str, Any]:
    """How a device is described while nothing was heard from it since the last start."""
    return {
        "device_id": device_id,
        "name": name,
        "entity_id": None,
        "music_player": None,
        "online": False,
        "camera_stream": camera_stream,
        "seen_at": None,
        "state": None,
        "title": None,
    }


def stored_with(device_id: str, record: Any) -> dict[str, Any]:
    """A stored file with the hall phone, which is in order, and one more record."""
    return {"devices": {HALL_PHONE: {"name": "Hall phone"}, device_id: record}}


def numbered(index: int) -> str:
    """The id of one device among many."""
    return f"{index:032x}"


def listen(devices: DevicesController, device_id: str) -> list[str]:
    """Listens as an entity of the device does; the list grows by one with every notice."""
    notices: list[str] = []
    devices.add_listener(device_id, lambda: notices.append(device_id))
    return notices


def token_of(path: str) -> str:
    """The token at the end of a relay path."""
    prefix = "/api/casaui/device/stream/"
    assert path.startswith(prefix), path
    return path.removeprefix(prefix)


async def saved(devices: DevicesController, hass_storage: dict[str, Any]) -> dict[str, Any] | None:
    """What .storage/casaui_devices holds once every pending save is written; None for no file."""
    await flush_store(devices._store)
    stored = hass_storage.get(DEVICES_FILE)
    return None if stored is None else stored["data"]


async def remove_the_file(devices: DevicesController, hass_storage: dict[str, Any]) -> None:
    """Writes what is pending and removes the file: `saved` is then None until something saves again.

    A save is written a second after it was asked for, with the data of that
    moment. One still pending from an earlier step would hide that the step
    under test saved nothing.
    """
    await flush_store(devices._store)
    hass_storage.pop(DEVICES_FILE, None)


async def start_poll(devices: DevicesController, device_id: str) -> asyncio.Task[Commands]:
    """Starts a device's poll and lets it run until it has answered or is waiting."""
    poll = asyncio.create_task(devices.async_poll(device_id, said()))
    await asyncio.sleep(0)
    return poll


async def answer_of(poll: asyncio.Task[Commands]) -> Commands:
    """What a poll answers. One that still waits when it should not fails the test instead of hanging it."""
    return await asyncio.wait_for(poll, timeout=ANSWER_WITHIN_SECONDS)


async def poll_once(devices: DevicesController, device_id: str, state: dict[str, Any] | None = None) -> Commands:
    """What one poll of a device answers, from its start to its end.

    No test awaits `async_poll` by itself: a wait that never ended would then
    hang the whole run instead of failing one test.
    """
    return await asyncio.wait_for(
        devices.async_poll(device_id, said() if state is None else state), timeout=ANSWER_WITHIN_SECONDS
    )


async def until(holds: Callable[[], bool]) -> None:
    """Waits until something that happens on the server's side has happened; fails the test when it never does."""
    async with asyncio.timeout(ANSWER_WITHIN_SECONDS):
        while not holds():
            await asyncio.sleep(0.01)


@pytest.fixture
async def tablet(devices: DevicesController) -> str:
    """The kitchen tablet, registered and not heard from yet; answers its id."""
    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")
    return KITCHEN_TABLET


@pytest.fixture
async def phone(devices: DevicesController) -> str:
    """The hall phone, registered and not heard from yet; answers its id."""
    devices.async_register(HALL_PHONE, "Hall phone")
    return HALL_PHONE


@pytest.fixture
async def full_house(devices: DevicesController) -> list[str]:
    """32 registered devices, the most there can be; answers their ids."""
    ids = [numbered(index) for index in range(1, 33)]
    for index, device_id in enumerate(ids, start=1):
        devices.async_register(device_id, f"Tablet {index}")
    return ids


@pytest.fixture
def patient_polls(devices: DevicesController, monkeypatch: pytest.MonkeyPatch) -> None:
    """A waiting poll would wait a minute: when it answers, something ended it, not time.

    Depends on `devices` so that it comes after that fixture's short wait.
    """
    monkeypatch.setattr(devices_module, "POLL_WAIT_SECONDS", PATIENT_WAIT_SECONDS)


# ── What the file holds when Home Assistant starts ───────────────────────────


@pytest.mark.parametrize(
    "stored_devices",
    [
        pytest.param(
            {
                "devices": {
                    KITCHEN_TABLET: {"name": "Kitchen tablet", "camera_stream": "kitchen_tablet"},
                    HALL_PHONE: {"name": "Hall phone"},
                }
            },
            id="a tablet with a camera stream and a phone",
        )
    ],
)
async def test_stored_devices_are_known_after_a_restart_and_offline_until_they_ask(devices: DevicesController) -> None:
    assert devices.describe_all() == [
        described_offline(HALL_PHONE, "Hall phone"),
        described_offline(KITCHEN_TABLET, "Kitchen tablet", camera_stream="kitchen_tablet"),
    ]


@pytest.mark.parametrize(
    "stored_devices",
    [
        # An id is 32 characters, each of them 0 to 9 or a to f, and nothing after them.
        pytest.param(stored_with(KITCHEN_TABLET[:31], {"name": "Kitchen tablet"}), id="an id of 31 characters"),
        pytest.param(stored_with(KITCHEN_TABLET + "0", {"name": "Kitchen tablet"}), id="an id of 33 characters"),
        pytest.param(stored_with(KITCHEN_TABLET[:31] + "g", {"name": "Kitchen tablet"}), id="an id with a g in it"),
        pytest.param(stored_with(KITCHEN_TABLET.upper(), {"name": "Kitchen tablet"}), id="an id in capitals"),
        pytest.param(stored_with(KITCHEN_TABLET + "\n", {"name": "Kitchen tablet"}), id="an id and a line break"),
        pytest.param(stored_with(KITCHEN_TABLET, {"name": ""}), id="an empty name"),
        pytest.param(stored_with(KITCHEN_TABLET, {"name": " \n "}), id="a name of blanks"),
        pytest.param(stored_with(KITCHEN_TABLET, {}), id="no name"),
        pytest.param(stored_with(KITCHEN_TABLET, {"name": 7}), id="a name that is a number"),
        pytest.param(stored_with(KITCHEN_TABLET, "Kitchen tablet"), id="a record that is text"),
        pytest.param(stored_with(KITCHEN_TABLET, None), id="a record that is null"),
    ],
)
async def test_a_stored_record_that_is_not_a_device_is_left_out_and_its_neighbour_stays(
    devices: DevicesController,
) -> None:
    assert devices.devices == {HALL_PHONE: {"name": "Hall phone"}}


@pytest.mark.parametrize(
    "stored_devices",
    [
        pytest.param(
            stored_with(KITCHEN_TABLET, {"name": "Kitchen tablet", "camera_stream": "Bad Stream"}),
            id="capitals and a space",
        ),
        pytest.param(
            stored_with(KITCHEN_TABLET, {"name": "Kitchen tablet", "camera_stream": "k" * 41}), id="41 characters"
        ),
        pytest.param(stored_with(KITCHEN_TABLET, {"name": "Kitchen tablet", "camera_stream": 7}), id="a number"),
        pytest.param(
            stored_with(KITCHEN_TABLET, {"name": "Kitchen tablet", "camera_stream": "kitchen_tablet\n"}),
            id="a line break after it",
        ),
    ],
)
async def test_a_bad_camera_stream_in_the_file_is_dropped_and_its_device_stays(devices: DevicesController) -> None:
    assert devices.devices[KITCHEN_TABLET] == {"name": "Kitchen tablet"}


@pytest.mark.parametrize(
    "stored_devices",
    [
        pytest.param(
            stored_with(KITCHEN_TABLET, {"name": "K" * 60, "camera_stream": "k" * 40}),
            id="a name of 60 characters and a stream of 40",
        )
    ],
)
async def test_the_longest_name_and_the_longest_camera_stream_are_kept_whole(devices: DevicesController) -> None:
    assert devices.devices[KITCHEN_TABLET] == {"name": "K" * 60, "camera_stream": "k" * 40}


@pytest.mark.parametrize(
    ("stored_devices", "name"),
    [
        pytest.param(stored_with(KITCHEN_TABLET, {"name": "  Kitchen\ntablet  "}), "Kitchen tablet", id="two lines"),
        pytest.param(stored_with(KITCHEN_TABLET, {"name": "K" * 61}), "K" * 60, id="61 characters"),
    ],
)
async def test_a_stored_name_is_tidied_where_a_registration_would_be_refused(
    devices: DevicesController, name: str
) -> None:
    assert devices.devices[KITCHEN_TABLET] == {"name": name}


@pytest.mark.parametrize(
    "stored_devices",
    [
        pytest.param(
            stored_with(KITCHEN_TABLET, {"name": "Kitchen tablet", "owner": "person.sam", "online": True}),
            id="an owner and an online flag",
        )
    ],
)
async def test_only_the_name_and_the_camera_stream_of_a_stored_record_are_kept(devices: DevicesController) -> None:
    assert devices.devices[KITCHEN_TABLET] == {"name": "Kitchen tablet"}


@pytest.mark.parametrize(
    "stored_devices",
    [
        pytest.param({}, id="no devices in it"),
        pytest.param({"devices": [KITCHEN_TABLET]}, id="devices as a list"),
        pytest.param({"devices": None}, id="devices as null"),
        pytest.param([], id="a list where the document should be"),
    ],
)
async def test_a_file_without_a_devices_document_gives_no_devices_and_the_next_registration_writes_one(
    devices: DevicesController, hass_storage: dict[str, Any]
) -> None:
    assert devices.describe_all() == []

    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")

    assert await saved(devices, hass_storage) == {"devices": {KITCHEN_TABLET: {"name": "Kitchen tablet"}}}


@pytest.mark.parametrize(
    "stored_devices",
    [
        pytest.param(
            {"devices": {numbered(index): {"name": f"Tablet {index}"} for index in range(1, 35)}}, id="34 devices"
        )
    ],
)
async def test_a_file_with_more_devices_than_the_limit_keeps_them_all_and_takes_no_new_one(
    devices: DevicesController,
) -> None:
    """The limit of 32 is applied when a device registers, not when the file is read."""
    assert len(devices.devices) == 34

    with pytest.raises(DeviceLimitError):
        devices.async_register(KITCHEN_TABLET, "Kitchen tablet")


async def test_what_one_start_saved_the_next_start_loads(
    hass: HomeAssistant, devices: DevicesController, tablet: str, phone: str
) -> None:
    devices.async_set_camera_stream(tablet, "kitchen_tablet")
    await flush_store(devices._store)

    after_restart = DevicesController(hass)
    await after_restart.async_load()

    assert after_restart.devices == {
        tablet: {"name": "Kitchen tablet", "camera_stream": "kitchen_tablet"},
        phone: {"name": "Hall phone"},
    }


async def test_the_file_is_read_once_per_start(devices: DevicesController, hass_storage: dict[str, Any]) -> None:
    # A file that appears while Home Assistant runs, as one put back from a backup would.
    hass_storage[DEVICES_FILE] = {
        "version": DEVICES_FILE_VERSION,
        "minor_version": 1,
        "key": DEVICES_FILE,
        "data": {"devices": {HALL_PHONE: {"name": "Hall phone"}}},
    }

    await devices.async_load()

    assert devices.describe_all() == []


# ── Registering ──────────────────────────────────────────────────────────────


async def test_a_new_device_is_described_as_offline_with_no_state(devices: DevicesController) -> None:
    assert devices.describe_all() == []

    described = devices.async_register(KITCHEN_TABLET, "Kitchen tablet")

    assert described == described_offline(KITCHEN_TABLET, "Kitchen tablet")
    assert devices.describe_all() == [described]


async def test_a_new_device_is_saved_under_its_id_in_the_file_installed_houses_have(
    devices: DevicesController, hass_storage: dict[str, Any]
) -> None:
    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")
    await flush_store(devices._store)

    # The whole file, with what Home Assistant puts around the document.
    assert hass_storage[DEVICES_FILE] == {
        "version": DEVICES_FILE_VERSION,
        "minor_version": 1,
        "key": DEVICES_FILE,
        "data": {"devices": {KITCHEN_TABLET: {"name": "Kitchen tablet"}}},
    }


async def test_home_assistant_writes_the_file_by_itself_a_second_after_a_change(
    hass: HomeAssistant, devices: DevicesController, hass_storage: dict[str, Any]
) -> None:
    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")
    # Not at once: the write waits, so that several changes in a row are one
    # write. A write that was due at once would be made within these turns of
    # the event loop, and they take far less than the second it waits.
    for _turn in range(3):
        await hass.async_block_till_done()
    assert DEVICES_FILE not in hass_storage

    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=1))
    await hass.async_block_till_done()

    assert hass_storage[DEVICES_FILE]["data"] == {"devices": {KITCHEN_TABLET: {"name": "Kitchen tablet"}}}


async def test_the_entity_platforms_are_told_once_about_a_new_device(devices: DevicesController) -> None:
    added: list[str] = []
    devices.add_added_callback(added.append)

    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")
    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")
    devices.async_register(KITCHEN_TABLET, "Pantry tablet")

    assert added == [KITCHEN_TABLET]


async def test_a_platform_that_was_unloaded_is_not_told_about_new_devices(devices: DevicesController) -> None:
    added: list[str] = []
    stop = devices.add_added_callback(added.append)

    stop()
    # A second call does no harm.
    stop()
    devices.async_register(KITCHEN_TABLET, "Kitchen tablet")

    assert added == []


async def test_registering_again_with_the_same_name_saves_nothing_and_tells_no_one(
    devices: DevicesController, hass_storage: dict[str, Any], tablet: str
) -> None:
    notices = listen(devices, tablet)
    await remove_the_file(devices, hass_storage)

    described = devices.async_register(tablet, "Kitchen tablet")

    assert described == described_offline(tablet, "Kitchen tablet")
    assert await saved(devices, hass_storage) is None
    assert notices == []


async def test_a_new_name_is_saved_and_told_to_the_device_s_listeners(
    devices: DevicesController, hass_storage: dict[str, Any], tablet: str
) -> None:
    notices = listen(devices, tablet)
    await remove_the_file(devices, hass_storage)

    described = devices.async_register(tablet, "Pantry tablet")

    assert described == described_offline(tablet, "Pantry tablet")
    assert await saved(devices, hass_storage) == {"devices": {tablet: {"name": "Pantry tablet"}}}
    assert notices == [tablet]


async def test_a_new_name_leaves_the_device_s_camera_stream_as_it_was(devices: DevicesController, tablet: str) -> None:
    devices.async_set_camera_stream(tablet, "kitchen_tablet")

    described = devices.async_register(tablet, "Pantry tablet")

    assert described["camera_stream"] == "kitchen_tablet"


async def test_the_33rd_device_is_refused_and_nothing_changes(
    devices: DevicesController, hass_storage: dict[str, Any], full_house: list[str]
) -> None:
    added: list[str] = []
    devices.add_added_callback(added.append)
    await remove_the_file(devices, hass_storage)

    with pytest.raises(DeviceLimitError) as refused:
        devices.async_register(numbered(33), "One too many")

    assert refused.value.code == "too_many_devices"
    assert set(devices.devices) == set(full_house)
    assert added == []
    assert await saved(devices, hass_storage) is None


async def test_a_full_house_can_still_rename_a_device_it_knows(
    devices: DevicesController, full_house: list[str]
) -> None:
    described = devices.async_register(full_house[0], "Kitchen tablet")

    assert described["name"] == "Kitchen tablet"


async def test_forgetting_a_device_makes_room_for_a_new_one(devices: DevicesController, full_house: list[str]) -> None:
    devices.async_forget(full_house[0])

    described = devices.async_register(numbered(33), "Newcomer")

    assert described == described_offline(numbered(33), "Newcomer")


async def test_devices_are_listed_by_name_whatever_the_case(devices: DevicesController) -> None:
    devices.async_register(KITCHEN_TABLET, "kitchen tablet")
    devices.async_register(HALL_PHONE, "Hall phone")
    devices.async_register(ATTIC_LAPTOP, "attic laptop")

    assert [entry["name"] for entry in devices.describe_all()] == ["attic laptop", "Hall phone", "kitchen tablet"]


async def test_a_device_is_described_with_its_media_player_and_once_linked_its_music_assistant_player(
    devices: DevicesController, entity_registry: er.EntityRegistry, tablet: str
) -> None:
    # Made by hand, as the media player platform makes it once the config entry runs.
    player = entity_registry.async_get_or_create("media_player", DOMAIN, f"casaui_device_{tablet}")

    assert devices.describe(tablet)["entity_id"] == player.entity_id
    assert devices.describe(tablet)["music_player"] is None

    # Music Assistant knows a Home Assistant player by that player's entity id.
    linked = entity_registry.async_get_or_create("media_player", "music_assistant", player.entity_id)

    assert devices.describe(tablet)["music_player"] == linked.entity_id


@pytest.mark.parametrize(
    "ask",
    [
        pytest.param(lambda devices: devices.describe(NEVER_REGISTERED), id="describe it"),
        pytest.param(lambda devices: devices.send(NEVER_REGISTERED, RELOAD), id="send it a command"),
        pytest.param(lambda devices: devices.async_report(NEVER_REGISTERED, said()), id="report as it"),
        pytest.param(lambda devices: devices.async_forget(NEVER_REGISTERED), id="forget it"),
        pytest.param(
            lambda devices: devices.async_set_camera_stream(NEVER_REGISTERED, "kitchen_tablet"),
            id="give it a camera stream",
        ),
    ],
)
async def test_a_device_nobody_registered_is_refused_as_unknown(
    devices: DevicesController, tablet: str, ask: Ask
) -> None:
    with pytest.raises(UnknownDeviceError) as refused:
        ask(devices)

    assert refused.value.code == "unknown_device"
    # The app knows this refusal by these words, not by its code, and registers
    # again when it reads them (DeviceAgent.tsx, isUnknownDevice).
    assert "not registered" in str(refused.value)
    assert list(devices.devices) == [tablet]


# ── Who hears about a device ─────────────────────────────────────────────────


async def test_a_listener_hears_about_its_own_device_only(devices: DevicesController, tablet: str, phone: str) -> None:
    tablet_notices = listen(devices, tablet)
    phone_notices = listen(devices, phone)

    devices.async_report(tablet, said())

    assert (tablet_notices, phone_notices) == ([tablet], [])


async def test_a_listener_that_left_is_not_told_any_more(devices: DevicesController, tablet: str) -> None:
    notices: list[str] = []
    leave = devices.add_listener(tablet, lambda: notices.append(tablet))
    devices.async_report(tablet, said())

    leave()
    devices.async_report(tablet, said())

    assert notices == [tablet]


# ── Commands and the queue ───────────────────────────────────────────────────


@pytest.mark.parametrize(("sent_count", "lost"), [(20, 0), (21, 1), (25, 5)])
async def test_only_the_last_20_commands_wait_for_a_device_in_the_order_they_were_sent(
    devices: DevicesController, tablet: str, sent_count: int, lost: int
) -> None:
    sent = [
        {"command": "message", "text": f"Message {number}", "from": "Sam", "keep": False}
        for number in range(1, sent_count + 1)
    ]
    # The tablet is there. What a command for a device that is away does is the
    # rule about to change, and only the two tests named `today` below pin it.
    devices.async_report(tablet, said())

    for command in sent:
        devices.send(tablet, command)

    assert await poll_once(devices, tablet) == sent[lost:]


async def test_today_a_command_for_an_offline_device_waits_for_it_however_long_it_is_away(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    """Pins what the code does today, and this rule is about to change: nothing is refused and nothing expires.

    The owner has decided that a command for a device that is away will be
    refused instead of waiting for it (the device commands stage of the
    roadmap). This test changes with that work: the second `send` will then be
    refused, and what becomes of BLACK, sent while the tablet was there, is for
    that work to say. Today only two things end a command that waits: twenty
    newer ones, and a restart of Home Assistant (two tests below).
    """
    devices.async_report(tablet, said())
    devices.send(tablet, BLACK)
    clock.advance(DAY)
    devices.async_check_presence()
    assert devices.describe(tablet)["online"] is False

    devices.send(tablet, LOCK)
    clock.advance(DAY)

    assert await poll_once(devices, tablet) == [BLACK, LOCK]


async def test_today_a_command_for_a_device_that_never_asked_waits_for_its_first_poll(
    devices: DevicesController, tablet: str
) -> None:
    """Today's behaviour, about to change with the same decision: this `send` will be refused, the tablet is away."""
    devices.send(tablet, RELOAD)

    assert devices.describe(tablet)["online"] is False
    assert await poll_once(devices, tablet) == [RELOAD]


async def test_commands_that_wait_are_not_saved_so_a_restart_of_home_assistant_loses_them(
    hass: HomeAssistant, devices: DevicesController, hass_storage: dict[str, Any], tablet: str
) -> None:
    """What waits for a device is kept in memory only. The rule that is about to change does not touch this."""
    devices.async_report(tablet, said())
    devices.send(tablet, BLACK)

    assert await saved(devices, hass_storage) == {"devices": {tablet: {"name": "Kitchen tablet"}}}
    after_restart = DevicesController(hass)
    await after_restart.async_load()
    assert await poll_once(after_restart, tablet) == []


# ── Polling ──────────────────────────────────────────────────────────────────


async def test_a_poll_answers_what_waits_at_once_and_the_next_poll_has_nothing(
    devices: DevicesController, tablet: str
) -> None:
    devices.async_report(tablet, said())
    devices.send(tablet, RELOAD)
    devices.send(tablet, BLACK)

    poll = await start_poll(devices, tablet)

    # Done after one turn of the event loop: it did not wait.
    assert poll.done()
    assert poll.result() == [RELOAD, BLACK]
    assert await poll_once(devices, tablet) == []


async def test_a_poll_with_nothing_waiting_waits_and_then_answers_empty(
    devices: DevicesController, tablet: str
) -> None:
    poll = await start_poll(devices, tablet)

    assert not poll.done()
    assert await answer_of(poll) == []


@pytest.mark.usefixtures("patient_polls")
async def test_a_command_sent_while_a_poll_waits_answers_that_poll_at_once(
    devices: DevicesController, tablet: str
) -> None:
    poll = await start_poll(devices, tablet)

    devices.send(tablet, RELOAD)

    assert await answer_of(poll) == [RELOAD]
    # Handed over once: nothing is left for the next poll.
    assert devices.runtime(tablet).queue == []


@pytest.mark.usefixtures("patient_polls")
async def test_two_commands_sent_before_the_waiting_poll_runs_again_arrive_together(
    devices: DevicesController, tablet: str
) -> None:
    poll = await start_poll(devices, tablet)

    # The first has already woken the poll when the second is sent.
    devices.send(tablet, RELOAD)
    devices.send(tablet, BLACK)

    assert await answer_of(poll) == [RELOAD, BLACK]


@pytest.mark.usefixtures("patient_polls")
async def test_a_command_ends_only_the_poll_of_the_device_it_is_for(
    devices: DevicesController, tablet: str, phone: str
) -> None:
    tablet_poll = await start_poll(devices, tablet)
    phone_poll = await start_poll(devices, phone)

    devices.send(tablet, RELOAD)

    assert await answer_of(tablet_poll) == [RELOAD]
    assert not phone_poll.done()
    devices.send(phone, BLACK)
    assert await answer_of(phone_poll) == [BLACK]


@pytest.mark.usefixtures("patient_polls")
async def test_a_second_poll_ends_the_first_empty_and_is_the_one_that_gets_the_next_command(
    devices: DevicesController, tablet: str
) -> None:
    first = await start_poll(devices, tablet)

    second = await start_poll(devices, tablet)

    assert await answer_of(first) == []
    assert not second.done()
    devices.send(tablet, RELOAD)
    assert await answer_of(second) == [RELOAD]


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "Known defect: a command sent in the same turn of the event loop in which a second poll takes over is "
        "answered by the older poll, the one that was just told to end, because that poll empties the queue when "
        "it runs again (devices.py, async_poll, line 443). Where the older request belongs to a page that is gone, "
        "which is why a second poll arrives after a reload, the command is lost."
    ),
)
@pytest.mark.usefixtures("patient_polls")
async def test_a_command_sent_as_a_second_poll_takes_over_goes_to_the_second_poll(
    devices: DevicesController, tablet: str
) -> None:
    first = await start_poll(devices, tablet)
    # The second poll has told the first to end, and the first has not run again yet.
    second = await start_poll(devices, tablet)

    devices.send(tablet, RELOAD)
    answers = [await answer_of(first), await answer_of(second)]

    assert answers == [[], [RELOAD]]


@pytest.mark.usefixtures("patient_polls")
async def test_forgetting_a_device_ends_its_waiting_poll_empty(devices: DevicesController, tablet: str) -> None:
    poll = await start_poll(devices, tablet)

    devices.async_forget(tablet)

    assert await answer_of(poll) == []


@pytest.mark.usefixtures("patient_polls")
async def test_a_command_sent_just_before_its_device_is_forgotten_is_not_handed_to_the_waiting_poll(
    devices: DevicesController, tablet: str
) -> None:
    poll = await start_poll(devices, tablet)

    # Both before the poll runs again: the command woke it, and then its device was gone.
    devices.send(tablet, RELOAD)
    devices.async_forget(tablet)

    assert await answer_of(poll) == []


async def test_a_poll_from_a_device_nobody_registered_is_refused_without_waiting(devices: DevicesController) -> None:
    poll = await start_poll(devices, NEVER_REGISTERED)

    assert poll.done()
    # The words a forgotten device's page reads before it registers again.
    with pytest.raises(UnknownDeviceError, match="not registered"):
        poll.result()


async def test_a_poll_says_how_the_device_is_like_a_report_does(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    notices = listen(devices, tablet)

    await poll_once(devices, tablet, said(playback="paused", battery=64))

    described = devices.describe(tablet)
    assert described["online"] is True
    assert described["state"] == said(playback="paused", battery=64)
    assert described["seen_at"] == round(clock.time())
    assert notices == [tablet]


async def test_a_poll_that_waited_counts_as_heard_when_it_ends_not_when_it_began(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    poll = await start_poll(devices, tablet)
    clock.advance(10)
    assert await answer_of(poll) == []

    clock.advance(29)
    # 39 seconds after the poll began, 29 after it ended.
    assert devices.is_online(tablet) is True
    clock.advance(1)
    assert devices.is_online(tablet) is False


# ── Who is there ─────────────────────────────────────────────────────────────


async def test_a_report_brings_a_device_online_with_what_it_said(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    notices = listen(devices, tablet)

    devices.async_report(tablet, said(playback="playing", volume=0.4, battery=80))

    described = devices.describe(tablet)
    assert described["online"] is True
    assert described["state"] == said(playback="playing", volume=0.4, battery=80)
    assert described["seen_at"] == round(clock.time())
    assert notices == [tablet]


@pytest.mark.parametrize(("quiet_for", "online"), [(29, True), (29.9, True), (30, False)])
async def test_a_device_is_online_until_30_seconds_after_it_was_last_heard(
    devices: DevicesController, clock: FakeTime, tablet: str, quiet_for: float, online: bool
) -> None:
    devices.async_report(tablet, said())

    clock.advance(quiet_for)

    assert devices.is_online(tablet) is online
    assert devices.describe(tablet)["online"] is online


async def test_a_device_that_went_quiet_is_described_without_state_or_title_but_keeps_when_it_was_seen(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    devices.async_report(tablet, said(playback="playing"))
    # As the media player keeps what it was last asked to play.
    devices.runtime(tablet).media = {"title": "Morning news"}
    seen_at = round(clock.time())
    assert devices.describe(tablet)["title"] == "Morning news"

    clock.advance(30)

    described = devices.describe(tablet)
    assert (described["online"], described["state"], described["title"]) == (False, None, None)
    assert described["seen_at"] == seen_at


async def test_the_presence_check_empties_a_quiet_device_and_tells_its_listeners_once(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    devices.async_report(tablet, said(playback="playing", volume=0.4))
    runtime = devices.runtime(tablet)
    runtime.media = {"title": "Morning news"}
    token = token_of(devices.relay_path(tablet, FLOW))
    notices = listen(devices, tablet)
    clock.advance(30)

    devices.async_check_presence()
    devices.async_check_presence()

    assert notices == [tablet]
    assert runtime.online is False
    # Back to what a device that was never heard has: idle, no volume, no battery.
    assert runtime.state == said()
    assert runtime.media == {}
    assert devices.stream_url(token) is None


async def test_the_presence_check_tells_every_device_that_went_quiet(
    devices: DevicesController, clock: FakeTime, tablet: str, phone: str
) -> None:
    devices.async_report(tablet, said())
    devices.async_report(phone, said())
    tablet_notices = listen(devices, tablet)
    phone_notices = listen(devices, phone)
    clock.advance(30)

    devices.async_check_presence()

    assert (tablet_notices, phone_notices) == ([tablet], [phone])


async def test_the_presence_check_leaves_alone_a_device_that_still_asks_and_one_never_heard(
    devices: DevicesController, clock: FakeTime, tablet: str, phone: str
) -> None:
    devices.async_report(tablet, said(playback="playing"))
    devices.runtime(tablet).media = {"title": "Morning news"}
    token = token_of(devices.relay_path(tablet, FLOW))
    tablet_notices = listen(devices, tablet)
    phone_notices = listen(devices, phone)
    clock.advance(29)

    devices.async_check_presence()

    assert (tablet_notices, phone_notices) == ([], [])
    assert devices.describe(tablet)["state"] == said(playback="playing")
    assert devices.describe(tablet)["title"] == "Morning news"
    assert devices.stream_url(token) == FLOW


async def test_home_assistant_runs_the_presence_check_by_itself(
    hass: HomeAssistant, devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    devices.async_report(tablet, said(playback="playing"))
    notices = listen(devices, tablet)
    clock.advance(30)

    # The check runs every 15 seconds.
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=16))
    await hass.async_block_till_done()

    assert notices == [tablet]
    assert devices.runtime(tablet).online is False


async def test_a_device_that_asks_again_after_being_away_is_online_with_what_it_says_now(
    devices: DevicesController, clock: FakeTime, tablet: str
) -> None:
    devices.async_report(tablet, said(playback="playing"))
    devices.runtime(tablet).media = {"title": "Morning news"}
    clock.advance(30)
    devices.async_check_presence()
    notices = listen(devices, tablet)

    devices.async_report(tablet, said(screen="black"))

    described = devices.describe(tablet)
    assert described["online"] is True
    assert described["state"] == said(screen="black")
    # What it played before it went away does not come back.
    assert described["title"] is None
    assert notices == [tablet]


# ── The relay token ──────────────────────────────────────────────────────────


async def test_a_relay_path_serves_the_address_it_was_made_for(devices: DevicesController, tablet: str) -> None:
    path = devices.relay_path(tablet, FLOW)

    assert devices.stream_url(token_of(path)) == FLOW


async def test_a_relay_token_is_long_and_new_every_time(devices: DevicesController, tablet: str, phone: str) -> None:
    tokens = {token_of(devices.relay_path(device_id, FLOW)) for device_id in (tablet, phone, tablet, phone)}

    assert len(tokens) == 4
    # 32 random bytes, written in 43 characters.
    assert all(len(token) >= 43 for token in tokens)


async def test_the_next_thing_played_replaces_the_device_s_relay_token(devices: DevicesController, tablet: str) -> None:
    old = token_of(devices.relay_path(tablet, FLOW))

    new = token_of(devices.relay_path(tablet, NEXT_TRACK))

    assert devices.stream_url(old) is None
    assert devices.stream_url(new) == NEXT_TRACK


async def test_another_device_s_relay_token_stays_when_one_plays_something_new(
    devices: DevicesController, tablet: str, phone: str
) -> None:
    phone_token = token_of(devices.relay_path(phone, RADIO))
    devices.relay_path(tablet, FLOW)

    devices.relay_path(tablet, NEXT_TRACK)

    assert devices.stream_url(phone_token) == RADIO


@pytest.mark.parametrize(
    ("age", "address"),
    [
        pytest.param(TWELVE_HOURS, FLOW, id="still served at 12 hours to the second"),
        pytest.param(TWELVE_HOURS + 1, None, id="gone a second later"),
    ],
)
async def test_a_relay_token_dies_after_12_hours(
    devices: DevicesController, clock: FakeTime, tablet: str, age: int, address: str | None
) -> None:
    token = token_of(devices.relay_path(tablet, FLOW))

    clock.advance(age)

    assert devices.stream_url(token) == address


# ── A device's camera stream ─────────────────────────────────────────────────


async def test_a_chosen_camera_stream_is_described_saved_and_told_to_the_listeners(
    devices: DevicesController, hass_storage: dict[str, Any], tablet: str
) -> None:
    notices = listen(devices, tablet)
    await remove_the_file(devices, hass_storage)

    described = devices.async_set_camera_stream(tablet, "kitchen_tablet")

    assert described["camera_stream"] == "kitchen_tablet"
    assert await saved(devices, hass_storage) == {
        "devices": {tablet: {"name": "Kitchen tablet", "camera_stream": "kitchen_tablet"}}
    }
    assert notices == [tablet]


async def test_taking_the_camera_stream_away_removes_it_from_the_file(
    devices: DevicesController, hass_storage: dict[str, Any], tablet: str
) -> None:
    devices.async_set_camera_stream(tablet, "kitchen_tablet")
    await remove_the_file(devices, hass_storage)

    described = devices.async_set_camera_stream(tablet, None)

    assert described["camera_stream"] is None
    assert await saved(devices, hass_storage) == {"devices": {tablet: {"name": "Kitchen tablet"}}}


# ── Forgetting ───────────────────────────────────────────────────────────────


async def test_a_forgotten_device_is_gone_from_the_list_and_from_the_file(
    devices: DevicesController, hass_storage: dict[str, Any], tablet: str, phone: str
) -> None:
    await remove_the_file(devices, hass_storage)

    devices.async_forget(tablet)

    assert devices.describe_all() == [described_offline(phone, "Hall phone")]
    assert await saved(devices, hass_storage) == {"devices": {phone: {"name": "Hall phone"}}}
    with pytest.raises(UnknownDeviceError):
        devices.send(tablet, RELOAD)


async def test_forgetting_a_device_ends_its_relay_token_and_leaves_another_device_s(
    devices: DevicesController, tablet: str, phone: str
) -> None:
    tablet_token = token_of(devices.relay_path(tablet, FLOW))
    phone_token = token_of(devices.relay_path(phone, RADIO))

    devices.async_forget(tablet)

    assert devices.stream_url(tablet_token) is None
    assert devices.stream_url(phone_token) == RADIO


async def test_a_forgotten_device_that_registers_again_starts_with_nothing_waiting(
    devices: DevicesController, tablet: str
) -> None:
    added: list[str] = []
    devices.add_added_callback(added.append)
    devices.async_report(tablet, said(playback="playing"))
    devices.send(tablet, BLACK)
    devices.async_forget(tablet)

    described = devices.async_register(tablet, "Kitchen tablet")

    assert described == described_offline(tablet, "Kitchen tablet")
    # It is a new device to the entity platforms as well.
    assert added == [tablet]
    assert await poll_once(devices, tablet) == []


async def test_forgetting_a_device_removes_its_media_player_by_itself_not_through_the_device_registry(
    devices: DevicesController, entity_registry: er.EntityRegistry, tablet: str, phone: str
) -> None:
    # Made by hand, and tied to no entry in the device registry: Home Assistant
    # removes the entities of a registry entry that goes, which would hide a
    # media player that forgetting left behind.
    tablet_player = entity_registry.async_get_or_create("media_player", DOMAIN, f"casaui_device_{tablet}")
    phone_player = entity_registry.async_get_or_create("media_player", DOMAIN, f"casaui_device_{phone}")

    devices.async_forget(tablet)

    assert entity_registry.async_get(tablet_player.entity_id) is None
    assert entity_registry.async_get(phone_player.entity_id) is not None


async def test_forgetting_a_device_removes_its_entry_in_the_device_registry_and_leaves_another_device_s(
    hass: HomeAssistant, devices: DevicesController, device_registry: dr.DeviceRegistry, tablet: str, phone: str
) -> None:
    # Made by hand, as the entity platforms make them once the config entry runs.
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    of_the_tablet = device_registry.async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, f"browser_{tablet}")}
    )
    of_the_phone = device_registry.async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, f"browser_{phone}")}
    )

    devices.async_forget(tablet)

    assert device_registry.async_get(of_the_tablet.id) is None
    assert device_registry.async_get(of_the_phone.id) is not None


# ── A poll and the page that sent it ─────────────────────────────────────────


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "Known defect: a waiting poll outlives the page that sent it. When the page's connection closes, the poll "
        "keeps waiting for up to POLL_WAIT_SECONDS (devices.py, _ws_poll, lines 604-610: nothing ends it), so a "
        "command sent in that time is taken out of the queue by async_poll (line 443) and answered to a connection "
        "that is closed. The command is lost, and whoever sent it was told the device is online (line 673)."
    ),
)
@pytest.mark.usefixtures("patient_polls")
async def test_a_command_sent_after_the_page_of_a_waiting_poll_closed_still_waits_for_the_device(
    hass: HomeAssistant, devices: DevicesController, hass_ws_client: WebSocketGenerator, tablet: str
) -> None:
    """Through the websocket command, since the poll and its connection meet there."""
    runtime = devices.runtime(tablet)
    gone = asyncio.Event()

    @callback
    def page_is_gone() -> None:
        gone.set()

    async_dispatcher_connect(hass, SIGNAL_WEBSOCKET_DISCONNECTED, page_is_gone)
    page = await hass_ws_client(hass)
    await page.send_json_auto_id({"type": "casaui/device/poll", "device_id": tablet, "state": {}})
    await until(lambda: runtime.waiter is not None)
    await page.close()
    await asyncio.wait_for(gone.wait(), timeout=ANSWER_WITHIN_SECONDS)

    devices.send(tablet, BLACK)
    # Whatever was still waiting for the page that left has had its turn.
    await until(lambda: runtime.waiter is None)

    assert runtime.queue == [BLACK]
