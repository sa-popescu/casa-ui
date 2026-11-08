"""The devices' websocket commands: what each one answers, and who may send it.

Three people can sign in: an administrator, Sam (a member of the house) and a
read-only user. The house has two devices before each test: the kitchen
tablet, with a camera stream chosen, and the hall phone, without one.

WHO_MAY, just below, is the one place that says who may send what. Every other
test here is about what a command does, and sends it as an administrator (or as
the tablet itself, where Sam is signed in), so a change of permissions edits
the table and not the tests under it.

Time inside devices.py stands still in every test here (the `clock` fixture),
so whether a device reads as online never depends on how long the machine took.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable
from dataclasses import dataclass
from datetime import timedelta
import time
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

import aiohttp
import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    MockUser,
    async_fire_time_changed,
    flush_store,
)
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.components import websocket_api
from homeassistant.components.websocket_api.const import DATA_CONNECTIONS
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from custom_components.casaui import devices as devices_module
from custom_components.casaui.const import DOMAIN
from custom_components.casaui.devices import (
    CAMERA_OFFER_TYPE,
    CAMERA_SET_TYPE,
    CAMERA_STREAMS_TYPE,
    COMMAND_TYPE,
    FORGET_TYPE,
    LINK_MUSIC_TYPE,
    LIST_TYPE,
    LOG_STORAGE_KEY,
    LOG_TYPE,
    MA_CONF_PLAYERS,
    MA_DOMAIN,
    MA_HASS_PLAYERS,
    MAX_DEVICES,
    MAX_SDP_LENGTH,
    NOTE_TYPE,
    ONLINE_SECONDS,
    POLL_TYPE,
    REGISTER_TYPE,
    REMOTE_COMMANDS,
    SEEN_TYPE,
    STATE_TYPE,
    STORAGE_KEY,
    DevicesController,
    clean_state,
    unique_id,
)

if TYPE_CHECKING:
    # For the annotations only. At run time `conftest` may be another folder's.
    from conftest import FakeTime

# A device is online for 30 seconds after it was heard from, and a slow reply
# may take as long before a test gives up on it: the clock moves only when told.
pytestmark = pytest.mark.usefixtures("clock")

ALLOWED = "allowed"
ADMINISTRATOR, MEMBER, READ_ONLY = "administrator", "member", "read-only user"
ROLES = (ADMINISTRATOR, MEMBER, READ_ONLY)

# Who may send what, TODAY: answered (ALLOWED) or the error code of the refusal.
#
# The table records the posture, it does not make it right. As it stands any
# signed-in user, a read-only one included, may:
#   - send every remote command but camera_on to any device: a black screen, a
#     dimmed one, a lock, a message, a reload, another page, another name;
#   - rename a device by registering its id again, and register new ones until
#     the house is full;
#   - poll with another device's id, and so take the commands waiting for it
#     (a "play" among them carries the relay path of what it was asked to play);
#   - report a state for another device, which also shows it as online;
#   - hand a camera offer for any device that has a stream;
#   - add any device's media player to Music Assistant.
# The permissions work (roadmap item 4) edits this table in the same change.
#
# fmt: off
WHO_MAY: dict[str, tuple[str, str, str]] = {
    # what is asked                   administrator  member           read-only user
    "register a new device":         (ALLOWED,       ALLOWED,         ALLOWED),
    "register a known device again": (ALLOWED,       ALLOWED,         ALLOWED),
    "poll":                          (ALLOWED,       ALLOWED,         ALLOWED),
    "state":                         (ALLOWED,       ALLOWED,         ALLOWED),
    "list":                          (ALLOWED,       ALLOWED,         ALLOWED),
    "forget":                        (ALLOWED,       "unauthorized",  "unauthorized"),
    "link_music":                    (ALLOWED,       ALLOWED,         ALLOWED),
    "camera_streams":                (ALLOWED,       "unauthorized",  "unauthorized"),
    "camera_set":                    (ALLOWED,       "unauthorized",  "unauthorized"),
    "camera_offer":                  (ALLOWED,       ALLOWED,         ALLOWED),
    "command reload":                (ALLOWED,       ALLOWED,         ALLOWED),
    "command navigate":              (ALLOWED,       ALLOWED,         ALLOWED),
    "command message":               (ALLOWED,       ALLOWED,         ALLOWED),
    "command sleep":                 (ALLOWED,       ALLOWED,         ALLOWED),
    "command wake":                  (ALLOWED,       ALLOWED,         ALLOWED),
    "command black":                 (ALLOWED,       ALLOWED,         ALLOWED),
    "command dim":                   (ALLOWED,       ALLOWED,         ALLOWED),
    "command lock":                  (ALLOWED,       ALLOWED,         ALLOWED),
    "command unlock":                (ALLOWED,       ALLOWED,         ALLOWED),
    "command rename":                (ALLOWED,       ALLOWED,         ALLOWED),
    "command camera_on":             (ALLOWED,       "device_failed", "device_failed"),
    "command camera_off":            (ALLOWED,       ALLOWED,         ALLOWED),
    "command recovery":              (ALLOWED,       ALLOWED,         ALLOWED),
    "seen":                          (ALLOWED,       ALLOWED,         ALLOWED),
    "note":                          (ALLOWED,       ALLOWED,         ALLOWED),
    "log":                           (ALLOWED,       ALLOWED,         ALLOWED),
}
# fmt: on

# The two devices of the house, and one that never registered.
KITCHEN = "0123456789abcdef0123456789abcdef"
HALL = "fedcba9876543210fedcba9876543210"
LAPTOP = "abcdefabcdefabcdefabcdefabcdefab"

# go2rtc where the WebRTC Camera integration runs it, and a WebRTC offer and answer.
GO2RTC = "http://localhost:1984"
OFFER = "v=0\r\no=- 1 2 IN IP4 192.0.2.10\r\n"
ANSWER = "v=0\r\no=- 3 4 IN IP4 192.0.2.11\r\n"
# What go2rtc lists: three streams a browser may publish into (one with an empty
# list of producers, one with no list at all, one being published into right
# now), a camera's own stream, and a name no device may choose. The three are
# in no order of their names, neither forwards nor backwards.
GO2RTC_STREAMS: dict[str, Any] = {
    "tablet_camera": {"producers": []},
    "attic_camera": {"producers": None},
    "hall_camera": {"producers": [{"type": "WebRTC/WHIP passive producer"}]},
    "front_door": {"producers": [{"url": "rtsp://192.0.2.20:554/live"}]},
    "Nursery Cam": {"producers": []},
}

# A reply that does not come within this many seconds fails the test instead of hanging it.
ANSWER_WITHIN = 30
# A poll's wait in the tests where something else must end it; far longer than ANSWER_WITHIN.
LONG_POLL_WAIT = 120

# One example of each remote command, with the field it carries.
COMMAND_EXAMPLES: dict[str, dict[str, Any]] = {
    "reload": {},
    "navigate": {"route": "/media?tab=radio"},
    "message": {"text": "Dinner is ready"},
    "sleep": {},
    "wake": {},
    "black": {},
    "dim": {"level": 40},
    "lock": {"seconds": 60},
    "unlock": {},
    "rename": {"name": "Hall tablet"},
    "camera_on": {},
    "camera_off": {},
    "recovery": {"enabled": False},
}


# ── The messages ─────────────────────────────────────────────────────────────


def register(device_id: str, name: str) -> dict[str, Any]:
    return {"type": REGISTER_TYPE, "device_id": device_id, "name": name}


def poll(device_id: str, state: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"type": POLL_TYPE, "device_id": device_id, "state": state or {}}


def report(device_id: str, state: dict[str, Any]) -> dict[str, Any]:
    return {"type": STATE_TYPE, "device_id": device_id, "state": state}


def command(name: str, /, *, device_id: str = KITCHEN, **fields: Any) -> dict[str, Any]:
    # `name` is taken by position only, because rename carries a field called name.
    return {"type": COMMAND_TYPE, "device_id": device_id, "command": name, **fields}


def forget(device_id: str) -> dict[str, Any]:
    return {"type": FORGET_TYPE, "device_id": device_id}


def link_music(device_id: str) -> dict[str, Any]:
    return {"type": LINK_MUSIC_TYPE, "device_id": device_id}


def camera_set(device_id: str, stream: str | None) -> dict[str, Any]:
    return {"type": CAMERA_SET_TYPE, "device_id": device_id, "stream": stream}


def camera_offer(device_id: str, sdp: str = OFFER) -> dict[str, Any]:
    return {"type": CAMERA_OFFER_TYPE, "device_id": device_id, "sdp": sdp}


def seen(device_id: str, message_id: str) -> dict[str, Any]:
    return {"type": SEEN_TYPE, "device_id": device_id, "message_id": message_id}


def note(device_id: str, offline_seconds: int, event: str = "recovered") -> dict[str, Any]:
    return {"type": NOTE_TYPE, "device_id": device_id, "event": event, "offline_seconds": offline_seconds}


def log(device_id: str) -> dict[str, Any]:
    return {"type": LOG_TYPE, "device_id": device_id}


LIST: dict[str, Any] = {"type": LIST_TYPE}
CAMERA_STREAMS: dict[str, Any] = {"type": CAMERA_STREAMS_TYPE}


async def ask(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    """Sends one message and answers Home Assistant's reply to it."""
    # A copy: the client writes the message's id into what it is given.
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=ANSWER_WITHIN)


async def answered(client: MockHAClientWebSocket, message: dict[str, Any]) -> Any:
    """What a request was answered with; fails when it was refused."""
    reply = await ask(client, message)
    assert reply["success"], f"refused: {reply['error']}"
    return reply["result"]


async def refused(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, str]:
    """The error a request was refused with, its code and message; fails when it was answered."""
    reply = await ask(client, message)
    assert not reply["success"], f"answered: {reply['result']}"
    return reply["error"]


def outcome(reply: dict[str, Any]) -> str:
    """How a request ended, in the table's words: ALLOWED, or the error code of the refusal."""
    return ALLOWED if reply["success"] else reply["error"]["code"]


async def outcomes(client: MockHAClientWebSocket, messages: dict[str, dict[str, Any]]) -> dict[str, str]:
    """How each of these requests ended, by its label, sent one after the other."""
    return {label: outcome(await ask(client, message)) for label, message in messages.items()}


async def next_answer(client: MockHAClientWebSocket) -> Any:
    """The answer to a request that was sent earlier and left waiting."""
    reply = await client.receive_json(timeout=ANSWER_WITHIN)
    assert reply["success"], f"refused: {reply['error']}"
    return reply["result"]


async def listed(client: MockHAClientWebSocket) -> dict[str, dict[str, Any]]:
    """The devices as the list command describes them, by device id."""
    return {device["device_id"]: device for device in (await answered(client, LIST))["devices"]}


async def until(happened: Callable[[], bool]) -> None:
    """Waits until something is so inside Home Assistant; fails after ANSWER_WITHIN seconds."""
    async with asyncio.timeout(ANSWER_WITHIN):
        while not happened():
            await asyncio.sleep(0.001)


async def until_polling(devices: DevicesController, device_id: str) -> None:
    """Waits until a poll sent for this device has reached Home Assistant and waits there."""
    await until(lambda: devices.runtime(device_id).waiter is not None)


# ── Music Assistant, as far as linking a device goes ─────────────────────────


class FakeMusicAssistant:
    """What devices.py asks of Music Assistant's client when it links a device, and no more."""

    def __init__(self) -> None:
        # Its players by id; a Home Assistant player's id is the entity id.
        self.players: dict[str, Any] = {}
        # The settings of its "Home Assistant players" provider; none while it is not set up.
        self.provider_configs: list[SimpleNamespace] = []
        # Every save, oldest first: the values, and the provider instance they were saved under.
        self.saved: list[tuple[dict[str, Any], str | None]] = []
        # What saving the settings ends in when it is not to succeed.
        self.save_error: Exception | None = None
        # Set it to make the settings never come, as from a server that hangs.
        self.never_answers = False
        # Whether somebody is waiting for the settings right now.
        self.asked = False

    @property
    def config(self) -> FakeMusicAssistant:
        """The client keeps its settings calls under `config`; here they are on the fake itself."""
        return self

    async def get_provider_configs(self, provider_domain: str, include_values: bool) -> list[SimpleNamespace]:
        assert (provider_domain, include_values) == (MA_HASS_PLAYERS, True)
        if self.never_answers:
            self.asked = True
            try:
                # Nobody sets it: the wait ends only when the one who asked gives up.
                await asyncio.Event().wait()
            finally:
                self.asked = False
        return self.provider_configs

    async def save_provider_config(
        self, provider_domain: str, values: dict[str, Any], instance_id: str | None = None
    ) -> None:
        assert provider_domain == MA_HASS_PLAYERS
        if self.save_error is not None:
            raise self.save_error
        self.saved.append((values, instance_id))


def players_provider(*entity_ids: str) -> SimpleNamespace:
    """The settings of Music Assistant's "Home Assistant players" provider with these entities chosen."""
    return SimpleNamespace(
        instance_id="hass_players--sample", values={MA_CONF_PLAYERS: SimpleNamespace(value=list(entity_ids))}
    )


def add_media_player(hass: HomeAssistant, device_id: str, object_id: str) -> str:
    """Puts a device's media player in the entity registry, as the config entry's platform does.

    Answers its entity id. The `devices` fixture runs without the entry, so no
    device has entities unless a test adds one.
    """
    registry = er.async_get(hass)
    return registry.async_get_or_create(
        "media_player", DOMAIN, unique_id(device_id), suggested_object_id=object_id
    ).entity_id


# ── The requests behind the table ────────────────────────────────────────────


@dataclass(frozen=True)
class Scene:
    """Everything a request can leave its mark on."""

    devices: DevicesController
    go2rtc: AiohttpClientMocker
    music: FakeMusicAssistant


@dataclass(frozen=True)
class Request:
    """One row of WHO_MAY: what is sent, and how to see afterwards whether it was done.

    `done` is None for a question that changes nothing.
    """

    message: dict[str, Any]
    done: Callable[[Scene], bool] | None


# The id of the message the scene's kitchen tablet was sent last.
SCENE_MESSAGE = "0123456789abcdef"


def queued(name: str) -> Callable[[Scene], bool]:
    """Whether a command of this name waits for the kitchen tablet."""
    return lambda scene: any(waiting["command"] == name for waiting in scene.devices.runtime(KITCHEN).queue)


REQUESTS: dict[str, Request] = {
    "register a new device": Request(
        register(LAPTOP, "Attic laptop"),
        lambda scene: LAPTOP in scene.devices.devices,
    ),
    "register a known device again": Request(
        register(KITCHEN, "Pantry tablet"),
        lambda scene: scene.devices.devices[KITCHEN]["name"] == "Pantry tablet",
    ),
    # Something waits for the tablet in the scene; whoever polls takes it.
    "poll": Request(poll(KITCHEN), lambda scene: scene.devices.runtime(KITCHEN).queue == []),
    "state": Request(report(KITCHEN, {"playback": "playing"}), lambda scene: scene.devices.is_online(KITCHEN)),
    "list": Request(LIST, None),
    "forget": Request(forget(KITCHEN), lambda scene: KITCHEN not in scene.devices.devices),
    "link_music": Request(link_music(KITCHEN), lambda scene: scene.music.saved != []),
    "camera_streams": Request(CAMERA_STREAMS, lambda scene: scene.go2rtc.call_count > 0),
    "camera_set": Request(
        camera_set(KITCHEN, "hall_camera"),
        lambda scene: scene.devices.devices[KITCHEN].get("camera_stream") == "hall_camera",
    ),
    "camera_offer": Request(camera_offer(KITCHEN), lambda scene: scene.go2rtc.call_count > 0),
    **{f"command {name}": Request(command(name, **fields), queued(name)) for name, fields in COMMAND_EXAMPLES.items()},
    # The scene's tablet was sent a message whose id is SCENE_MESSAGE.
    "seen": Request(
        seen(KITCHEN, SCENE_MESSAGE),
        lambda scene: (scene.devices.runtime(KITCHEN).last_message or {}).get("seen_at") is not None,
    ),
    "note": Request(
        note(KITCHEN, 300),
        lambda scene: any(event["cause"] == "recovered" for event in scene.devices.log.get(KITCHEN, [])),
    ),
    "log": Request(log(KITCHEN), None),
}


# ── The people, the house and what it talks to ───────────────────────────────


@pytest.fixture
def stored_devices() -> dict[str, Any]:
    """The house before each test: the kitchen tablet with a camera stream, the hall phone without."""
    return {
        "devices": {
            KITCHEN: {"name": "Kitchen tablet", "camera_stream": "tablet_camera"},
            HALL: {"name": "Hall phone"},
        }
    }


def steady_token(hass: HomeAssistant, user: MockUser) -> str:
    """An access token for the user's one session, stamped a minute ago.

    Home Assistant stamps a token with the system clock and refuses one that is
    stamped more than ten seconds ahead of it. Where that clock steps back and
    forth (the WSL these tests run in on the laptop does, by half a minute), a
    token made just before a step back is refused just after it, and the test
    ends in "auth_invalid" before it has started. A token stamped a minute ago
    is good on both sides of such a step.
    """
    (session,) = user.refresh_tokens.values()
    with patch("time.time", return_value=time.time() - 60):
        return hass.auth.async_create_access_token(session)


SignIn = Callable[[str], Awaitable[MockHAClientWebSocket]]


@pytest.fixture
def sign_in(
    hass: HomeAssistant,
    devices: DevicesController,
    hass_ws_client: WebSocketGenerator,
    hass_admin_user: MockUser,
    hass_access_token: str,
    member_user: MockUser,
    member_token: str,
    hass_read_only_user: MockUser,
    hass_read_only_access_token: str,
) -> SignIn:
    """Opens a websocket connection for one of the three: `client = await sign_in(MEMBER)`.

    The harness's three token fixtures are taken for what they do, not for
    their value: each gives its user the session steady_token signs in with.
    """
    users = {ADMINISTRATOR: hass_admin_user, MEMBER: member_user, READ_ONLY: hass_read_only_user}

    async def connect(role: str) -> MockHAClientWebSocket:
        return await hass_ws_client(hass, steady_token(hass, users[role]))

    return connect


@pytest.fixture
async def administrator(sign_in: SignIn) -> MockHAClientWebSocket:
    """An administrator's connection (the harness's own user)."""
    return await sign_in(ADMINISTRATOR)


@pytest.fixture
async def member(sign_in: SignIn) -> MockHAClientWebSocket:
    """Sam's connection: a member of the house, not an administrator."""
    return await sign_in(MEMBER)


@pytest.fixture
async def tablet(sign_in: SignIn) -> MockHAClientWebSocket:
    """The kitchen tablet's own connection, the one it polls on. Sam is signed in there."""
    return await sign_in(MEMBER)


@pytest.fixture
def go2rtc(aioclient_mock: AiohttpClientMocker) -> AiohttpClientMocker:
    """go2rtc at its usual address: it lists GO2RTC_STREAMS and takes a WebRTC offer."""
    aioclient_mock.get(f"{GO2RTC}/api/streams", json=GO2RTC_STREAMS)
    aioclient_mock.post(f"{GO2RTC}/api/webrtc", text=ANSWER)
    return aioclient_mock


@pytest.fixture
async def music(hass: HomeAssistant) -> AsyncGenerator[FakeMusicAssistant]:
    """Music Assistant the way devices.py finds it: a loaded config entry that holds the client."""
    mass = FakeMusicAssistant()
    entry = MockConfigEntry(domain=MA_DOMAIN, title="Music Assistant", state=ConfigEntryState.LOADED)
    entry.runtime_data = SimpleNamespace(mass=mass)
    entry.add_to_hass(hass)
    yield mass
    # Nothing was loaded for this entry, so there is nothing for Home Assistant to unload at the end.
    entry.mock_state(hass, ConfigEntryState.NOT_LOADED)


@pytest.fixture
async def kitchen_player(hass: HomeAssistant, devices: DevicesController) -> str:
    """The entity id of the kitchen tablet's media player."""
    return add_media_player(hass, KITCHEN, "casa_ui_kitchen_tablet")


@pytest.fixture
async def scene(
    devices: DevicesController, go2rtc: AiohttpClientMocker, music: FakeMusicAssistant, kitchen_player: str
) -> Scene:
    """The house with everything a request of the table may reach.

    go2rtc and Music Assistant answer, the kitchen tablet has its media player,
    and that player's last request still waits for the tablet.
    """
    relay_path = devices.relay_path(KITCHEN, "http://192.0.2.10:8097/flow.mp3")
    devices.send(KITCHEN, {"command": "play", "url": relay_path, "title": "Morning news", "artist": None})
    devices.runtime(KITCHEN).last_message = {
        "id": SCENE_MESSAGE,
        "text": "Dinner is ready",
        "from": "Sam",
        "sent_at": 1772442000,
        "seen_at": None,
    }
    return Scene(devices, go2rtc, music)


# ── Who may send what ────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("asked", "role"),
    [pytest.param(asked, role, id=f"{asked} as {role}") for asked in WHO_MAY for role in ROLES],
)
async def test_a_request_is_answered_or_refused_as_the_table_says(
    asked: str, role: str, scene: Scene, sign_in: SignIn
) -> None:
    expected = WHO_MAY[asked][ROLES.index(role)]
    request = REQUESTS[asked]
    client = await sign_in(role)

    reply = await ask(client, request.message)

    assert outcome(reply) == expected
    # An answer means the thing was done, and a refusal that nothing was.
    if request.done is not None:
        assert request.done(scene) is (expected == ALLOWED)


async def test_the_table_has_a_row_for_every_command_the_devices_take(
    hass: HomeAssistant, devices: DevicesController
) -> None:
    registered = {name for name in hass.data[websocket_api.DOMAIN] if name.startswith("casaui/device/")}
    sent = [request.message for request in REQUESTS.values()]

    assert set(WHO_MAY) == set(REQUESTS)
    assert {message["type"] for message in sent} == registered
    assert {message["command"] for message in sent if message["type"] == COMMAND_TYPE} == set(REMOTE_COMMANDS)


# ── Remote commands: what is queued for the device ───────────────────────────


async def test_commands_that_carry_nothing_are_queued_as_their_name_alone(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    names = ["reload", "sleep", "wake", "black", "unlock", "camera_on", "camera_off"]

    for name in names:
        await answered(administrator, command(name))

    assert devices.runtime(KITCHEN).queue == [{"command": name} for name in names]


async def test_camera_on_from_someone_who_is_not_an_administrator_is_refused_with_the_reason(
    member: MockHAClientWebSocket, devices: DevicesController
) -> None:
    # The table says who is refused. The words are pinned here, because
    # device_failed is also the code of a command that lacks its field.
    error = await refused(member, command("camera_on"))

    assert error == {"code": "device_failed", "message": "Only an administrator may ask for a device's camera."}
    assert devices.runtime(KITCHEN).queue == []


async def test_navigate_queues_the_route(administrator: MockHAClientWebSocket, devices: DevicesController) -> None:
    await answered(administrator, command("navigate", route="/media?tab=radio"))

    assert devices.runtime(KITCHEN).queue == [{"command": "navigate", "route": "/media?tab=radio"}]


async def test_a_message_queues_its_trimmed_text_and_who_sent_it(
    administrator: MockHAClientWebSocket, devices: DevicesController, hass_admin_user: MockUser
) -> None:
    answer = await answered(administrator, command("message", text="  Dinner is ready "))

    assert devices.runtime(KITCHEN).queue == [
        {
            "command": "message",
            "text": "Dinner is ready",
            "from": hass_admin_user.name,
            "keep": False,
            "chime": False,
            "id": answer["message_id"],
        }
    ]


@pytest.mark.parametrize(
    ("name", "shown"),
    [
        pytest.param("Sam", "Sam", id="a name"),
        pytest.param("S" + "a" * 68 + "m", "S" + "a" * 59, id="a name of 70 characters"),
        pytest.param("Sam\tof the\nattic", "Sam of the attic", id="a name across lines"),
        pytest.param("   ", None, id="a name of spaces"),
        pytest.param(None, None, id="no name"),
    ],
)
async def test_a_message_shows_its_senders_name_on_one_line_and_cut_to_60_characters(
    name: str | None,
    shown: str | None,
    member: MockHAClientWebSocket,
    member_user: MockUser,
    devices: DevicesController,
) -> None:
    # The name a user has in Home Assistant is whatever an administrator typed there.
    member_user.name = name

    await answered(member, command("message", text="Dinner is ready"))

    assert devices.runtime(KITCHEN).queue[0]["from"] == shown


async def test_a_message_stays_on_screen_only_when_keep_is_true(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    await answered(administrator, command("message", text="Without keep"))
    await answered(administrator, command("message", text="Keep is true", keep=True))
    # The bridge refuses a keep that is false; Home Assistant's websocket takes it.
    await answered(administrator, command("message", text="Keep is false", keep=False))

    assert [(waiting["text"], waiting["keep"]) for waiting in devices.runtime(KITCHEN).queue] == [
        ("Without keep", False),
        ("Keep is true", True),
        ("Keep is false", False),
    ]


async def test_dim_lock_and_rename_queue_their_one_field(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    # Not dimmed at all is a level too, and so are both ends of each range.
    sent = [
        ("dim", "level", 40),
        ("dim", "level", 0),
        ("dim", "level", 90),
        ("lock", "seconds", 5),
        ("lock", "seconds", 600),
        ("rename", "name", "Hall tablet"),
    ]

    for name, field, value in sent:
        await answered(administrator, command(name, **{field: value}))

    assert devices.runtime(KITCHEN).queue == [{"command": name, field: value} for name, field, value in sent]


async def test_a_text_of_300_characters_and_a_name_of_60_are_the_longest_that_pass(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    # One character more of each is among the refused shapes further down.
    text, name = "t" * 300, "n" * 60

    await answered(administrator, command("message", text=text))
    await answered(administrator, command("rename", name=name))
    description = await answered(administrator, register(LAPTOP, name))

    message, rename = devices.runtime(KITCHEN).queue
    assert (message["text"], rename["name"]) == (text, name)
    assert description["name"] == name


async def test_a_command_without_its_field_is_refused_and_not_queued(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    errors = {
        name: await refused(administrator, command(name)) for name in ("navigate", "message", "dim", "lock", "rename")
    }

    assert errors == {
        "navigate": {"code": "device_failed", "message": "A route is needed."},
        "message": {"code": "device_failed", "message": "A text is needed."},
        "dim": {"code": "device_failed", "message": "A level is needed."},
        "lock": {"code": "device_failed", "message": "A seconds is needed."},
        "rename": {"code": "device_failed", "message": "A name is needed."},
    }
    assert devices.runtime(KITCHEN).queue == []


async def test_a_field_of_another_command_is_accepted_and_not_passed_on(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    """The bridge and the app refuse these shapes.

    Home Assistant's websocket takes them from any other client, and the
    integration queues the command with its own field only.
    """
    await answered(administrator, command("reload", route="/media"))
    await answered(administrator, command("black", level=50))
    await answered(administrator, command("sleep", text="Good night"))
    await answered(administrator, command("wake", keep=True, name="Hall tablet"))
    await answered(administrator, command("dim", level=40, seconds=60, route="/media", text="Good night"))

    assert devices.runtime(KITCHEN).queue == [
        {"command": "reload"},
        {"command": "black"},
        {"command": "sleep"},
        {"command": "wake"},
        {"command": "dim", "level": 40},
    ]


NOT_A_COMMAND: dict[str, dict[str, Any]] = {
    "dim above 90": command("dim", level=91),
    "dim by a fraction": command("dim", level=12.5),
    "dim below 0": command("dim", level=-1),
    "dim as text": command("dim", level="40"),
    "dim as a yes": command("dim", level=True),
    "lock for 4 seconds": command("lock", seconds=4),
    "lock for 601 seconds": command("lock", seconds=601),
    "a protocol-relative route": command("navigate", route="//x"),
    "another site": command("navigate", route="https://example.com"),
    "a parent folder": command("navigate", route="/../x"),
    "301 characters of text": command("message", text="x" * 301),
    "an empty message": command("message", text="  "),
    "keep as text": command("message", text="Dinner is ready", keep="yes"),
    "a name of 61 characters": command("rename", name="x" * 61),
    "a command nobody knows": command("shutdown"),
    # What the media player sends a device is not for a user to send.
    "the media player's own command": command("play"),
    "a field nobody knows": command("reload", url="/api/x"),
    "a short device id": command("reload", device_id="abc"),
    "a device id in capitals": command("reload", device_id=KITCHEN.upper()),
}


async def test_commands_outside_what_is_allowed_are_invalid_format_and_none_is_queued(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    ended = await outcomes(administrator, NOT_A_COMMAND)

    assert ended == dict.fromkeys(NOT_A_COMMAND, "invalid_format")
    assert devices.runtime(KITCHEN).queue == []


async def test_a_rename_reaches_the_list_only_when_the_device_registers_under_its_new_name(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    await answered(administrator, command("rename", name="Pantry tablet"))
    # The device keeps its own name: until it has taken the command, nothing changed.
    assert (await listed(administrator))[KITCHEN]["name"] == "Kitchen tablet"

    taken = await answered(tablet, poll(KITCHEN))
    await answered(tablet, register(KITCHEN, taken["commands"][0]["name"]))

    assert taken == {"commands": [{"command": "rename", "name": "Pantry tablet"}]}
    assert (await listed(administrator))[KITCHEN]["name"] == "Pantry tablet"


# ── Online or not ────────────────────────────────────────────────────────────


async def test_a_command_says_whether_the_device_is_online_to_take_it(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    before = await answered(administrator, command("wake"))
    await answered(tablet, poll(KITCHEN))
    after = await answered(administrator, command("sleep"))

    assert before == {"device_id": KITCHEN, "online": False}
    assert after == {"device_id": KITCHEN, "online": True}


async def test_today_a_command_for_a_device_that_is_away_waits_in_its_queue_until_it_is_back(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    """Today's rule, and the one about to change: the command waits, with no limit on the wait.

    The owner has decided that a command for a device that is away will be
    refused instead of waiting in its queue. Until that is built this test
    pins what happens today, and the change rewrites it: the answer below
    becomes a refusal and nothing is queued.

    That change reaches further than this test. The tests above that queue a
    command for a tablet nobody has heard from yet, the "online: False" answer
    of the test just before this one, and the scene of the table all count on
    today's rule, and will need the tablet online first.
    """
    await answered(tablet, poll(KITCHEN))
    clock.advance(ONLINE_SECONDS)

    answer = await answered(administrator, command("black"))

    assert answer == {"device_id": KITCHEN, "online": False}
    assert devices.runtime(KITCHEN).queue == [{"command": "black"}]
    # Six hours on, the screen still goes black the moment the tablet is back.
    clock.advance(6 * 60 * 60)
    assert await answered(tablet, poll(KITCHEN)) == {"commands": [{"command": "black"}]}


# ── Registering, the list and what a device says about itself ────────────────


async def test_devices_that_never_reported_are_listed_offline_and_without_a_state(
    administrator: MockHAClientWebSocket,
) -> None:
    quiet = {
        "entity_id": None,
        "music_player": None,
        "online": False,
        "seen_at": None,
        "state": None,
        "title": None,
        "last_message": None,
    }

    assert await answered(administrator, LIST) == {
        "devices": [
            {"device_id": HALL, "name": "Hall phone", "camera_stream": None, **quiet},
            {"device_id": KITCHEN, "name": "Kitchen tablet", "camera_stream": "tablet_camera", **quiet},
        ]
    }


async def test_registering_a_new_device_answers_its_description_and_adds_it_to_the_list(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    description = await answered(tablet, register(LAPTOP, "  Attic laptop "))

    assert description == {
        "device_id": LAPTOP,
        "name": "Attic laptop",
        "entity_id": None,
        "music_player": None,
        "online": False,
        "camera_stream": None,
        "seen_at": None,
        "state": None,
        "title": None,
        "last_message": None,
    }
    assert (await listed(administrator))[LAPTOP] == description


async def test_the_list_is_in_the_order_of_the_names_whatever_their_case(
    administrator: MockHAClientWebSocket,
) -> None:
    await answered(administrator, register(LAPTOP, "attic laptop"))

    names = [device["name"] for device in (await answered(administrator, LIST))["devices"]]

    assert names == ["attic laptop", "Hall phone", "Kitchen tablet"]


async def test_registering_a_known_device_under_another_name_renames_it(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    description = await answered(tablet, register(KITCHEN, "Pantry tablet"))

    devices_now = await listed(administrator)
    assert description["name"] == "Pantry tablet"
    # It is still the same device: no third one appeared, and its camera stream stayed with it.
    assert len(devices_now) == 2
    assert devices_now[KITCHEN]["camera_stream"] == "tablet_camera"


FULL_HOUSE = {"devices": {f"{number:032x}": {"name": f"Tablet {number + 1}"} for number in range(MAX_DEVICES)}}


@pytest.mark.parametrize("stored_devices", [FULL_HOUSE])
async def test_a_full_house_refuses_one_device_more_but_lets_a_known_one_register_again(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    known = f"{0:032x}"

    error = await refused(administrator, register(LAPTOP, "Attic laptop"))
    description = await answered(administrator, register(known, "Pantry tablet"))

    assert error["code"] == "too_many_devices"
    assert LAPTOP not in devices.devices
    assert description["name"] == "Pantry tablet"


async def test_a_reported_state_shows_the_device_online_with_what_it_said_and_when(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, clock: FakeTime
) -> None:
    said = {
        "playback": "playing",
        "volume": 0.6,
        "muted": False,
        "position": 12.5,
        "duration": None,
        "audio": True,
        "visible": True,
        "page": "/media",
        "battery": 81,
        "charging": False,
        "screen": "black",
        "app": "installed",
        "camera": "live",
        "dim": 40,
        "locked": True,
        "recovery": True,
        "version": "1.6.0",
    }

    answer = await answered(tablet, report(KITCHEN, said))

    kitchen = (await listed(administrator))[KITCHEN]
    assert answer == {"device_id": KITCHEN}
    assert kitchen["online"] is True
    assert kitchen["state"] == said
    assert kitchen["seen_at"] == round(clock.time())


async def test_what_a_device_says_wrongly_or_beyond_the_known_keys_is_dropped(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    said = {"playback": "rewinding", "volume": 4, "screen": "off", "page": {"a": 1}, "location": "kitchen"}

    await answered(tablet, report(KITCHEN, said))

    state = (await listed(administrator))[KITCHEN]["state"]
    # Nothing of it was usable, so the device reads as one that said nothing:
    # the sixteen defaults, and no "location" among them.
    assert state == clean_state(None)


async def test_a_device_that_went_quiet_is_listed_offline_but_keeps_when_it_was_last_seen(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {"playback": "playing"}))
    seen_at = round(clock.time())

    clock.advance(ONLINE_SECONDS)

    kitchen = (await listed(administrator))[KITCHEN]
    assert (kitchen["online"], kitchen["state"]) == (False, None)
    assert kitchen["seen_at"] == seen_at


async def test_the_list_names_a_devices_media_player_and_its_music_assistant_player(
    hass: HomeAssistant, administrator: MockHAClientWebSocket, kitchen_player: str
) -> None:
    before = (await listed(administrator))[KITCHEN]
    # Music Assistant makes a player of its own, whose unique id is the entity it plays on.
    music_player = er.async_get(hass).async_get_or_create("media_player", MA_DOMAIN, kitchen_player).entity_id

    after = (await listed(administrator))[KITCHEN]

    assert (before["entity_id"], before["music_player"]) == (kitchen_player, None)
    assert (after["entity_id"], after["music_player"]) == (kitchen_player, music_player)


# ── The poll ─────────────────────────────────────────────────────────────────


async def test_a_poll_answers_the_commands_that_waited_in_their_order_and_only_once(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    await answered(administrator, command("wake"))
    await answered(administrator, command("dim", level=40))

    first = await answered(tablet, poll(KITCHEN))
    second = await answered(tablet, poll(KITCHEN))

    assert first == {"commands": [{"command": "wake"}, {"command": "dim", "level": 40}]}
    # Nothing waited the second time, so it came back empty after its wait.
    assert second == {"commands": []}


async def test_a_poll_also_tells_how_the_device_is_doing(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    await answered(tablet, poll(KITCHEN, {"screen": "screensaver", "battery": 81, "location": "kitchen"}))

    kitchen = (await listed(administrator))[KITCHEN]
    assert kitchen["online"] is True
    # What it said among the known keys, and nothing of the rest.
    assert kitchen["state"] == {**clean_state(None), "screen": "screensaver", "battery": 81}


async def test_a_command_sent_while_the_device_waits_ends_its_poll_at_once(
    administrator: MockHAClientWebSocket,
    tablet: MockHAClientWebSocket,
    devices: DevicesController,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Only the command can end this poll in time: its own wait is far longer.
    monkeypatch.setattr(devices_module, "POLL_WAIT_SECONDS", LONG_POLL_WAIT)
    await tablet.send_json_auto_id(poll(KITCHEN))
    await until_polling(devices, KITCHEN)

    sent = await answered(administrator, command("navigate", route="/media"))

    assert sent == {"device_id": KITCHEN, "online": True}
    assert await next_answer(tablet) == {"commands": [{"command": "navigate", "route": "/media"}]}
    assert devices.runtime(KITCHEN).queue == []


async def test_a_second_poll_for_a_device_ends_the_first_and_gets_the_next_command(
    administrator: MockHAClientWebSocket,
    tablet: MockHAClientWebSocket,
    member: MockHAClientWebSocket,
    devices: DevicesController,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(devices_module, "POLL_WAIT_SECONDS", LONG_POLL_WAIT)
    await tablet.send_json_auto_id(poll(KITCHEN))
    await until_polling(devices, KITCHEN)

    # A second tab on the same device, or anyone who polls with its id.
    await member.send_json_auto_id(poll(KITCHEN))
    first = await next_answer(tablet)
    await answered(administrator, command("wake"))

    assert first == {"commands": []}
    assert await next_answer(member) == {"commands": [{"command": "wake"}]}


class CommandLost(Exception):
    """What the known defect below looks like, and nothing else that can go wrong in its test.

    The mark expects this alone. A failed assertion (a sign-in that did not
    work, a command that was refused) stays a failure and is not taken for the
    defect.
    """


async def test_a_command_sent_after_the_device_lost_its_connection_waits_for_it_to_come_back(
    hass: HomeAssistant,
    administrator: MockHAClientWebSocket,
    tablet: MockHAClientWebSocket,
    sign_in: SignIn,
    devices: DevicesController,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with monkeypatch.context() as longer:
        # This poll is left waiting, as one is for up to ten seconds outside the tests.
        longer.setattr(devices_module, "POLL_WAIT_SECONDS", LONG_POLL_WAIT)
        await tablet.send_json_auto_id(poll(KITCHEN))
        await until_polling(devices, KITCHEN)
    connections = hass.data[DATA_CONNECTIONS]
    # The page is reloaded, or the tablet leaves the network.
    await tablet.close()
    await until(lambda: hass.data[DATA_CONNECTIONS] < connections)

    await answered(administrator, command("black"))
    back = await sign_in(MEMBER)
    taken = await answered(back, poll(KITCHEN))

    if taken == {"commands": []}:
        raise CommandLost("the poll of the closed connection took the command and answered nobody")
    assert taken == {"commands": [{"command": "black"}]}


# ── Forgetting a device ──────────────────────────────────────────────────────


async def test_forgetting_the_devices_empties_the_list_and_the_stored_file(
    administrator: MockHAClientWebSocket, devices: DevicesController, hass_storage: dict[str, Any]
) -> None:
    answer = await answered(administrator, forget(KITCHEN))
    left = await answered(administrator, LIST)
    await answered(administrator, forget(HALL))

    assert answer == {"device_id": KITCHEN}
    assert [device["name"] for device in left["devices"]] == ["Hall phone"]
    assert await answered(administrator, LIST) == {"devices": []}
    # A forgotten device is like one that never registered: it cannot be forgotten again.
    assert (await refused(administrator, forget(KITCHEN)))["code"] == "unknown_device"
    await flush_store(devices._store)
    assert hass_storage[STORAGE_KEY]["data"] == {"devices": {}}


async def test_forgetting_a_device_removes_its_media_player(
    hass: HomeAssistant, administrator: MockHAClientWebSocket, kitchen_player: str
) -> None:
    await answered(administrator, forget(KITCHEN))

    assert er.async_get(hass).async_get(kitchen_player) is None


async def test_forgetting_a_device_ends_its_waiting_poll_and_refuses_its_next_one(
    administrator: MockHAClientWebSocket,
    tablet: MockHAClientWebSocket,
    devices: DevicesController,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Only the forgetting can end this poll in time: its own wait is far longer.
    monkeypatch.setattr(devices_module, "POLL_WAIT_SECONDS", LONG_POLL_WAIT)
    await tablet.send_json_auto_id(poll(KITCHEN))
    await until_polling(devices, KITCHEN)

    await answered(administrator, forget(KITCHEN))

    assert await next_answer(tablet) == {"commands": []}
    # This is how the page learns that it was forgotten.
    assert (await refused(tablet, poll(KITCHEN)))["code"] == "unknown_device"


# ── A device nobody registered, and requests of the wrong shape ──────────────


async def test_a_device_that_never_registered_is_an_unknown_device_to_every_command(
    administrator: MockHAClientWebSocket, devices: DevicesController, aioclient_mock: AiohttpClientMocker
) -> None:
    messages = {
        "command": command("reload", device_id=LAPTOP),
        "poll": poll(LAPTOP),
        "state": report(LAPTOP, {"playback": "playing"}),
        "forget": forget(LAPTOP),
        "link_music": link_music(LAPTOP),
        "camera_set": camera_set(LAPTOP, None),
        "camera_offer": camera_offer(LAPTOP),
    }

    errors = {label: await refused(administrator, message) for label, message in messages.items()}

    assert errors == dict.fromkeys(messages, {"code": "unknown_device", "message": "This device is not registered."})
    assert LAPTOP not in devices.devices
    # go2rtc was not asked about a camera nobody has.
    assert aioclient_mock.call_count == 0


WRONG_SHAPES: dict[str, dict[str, Any]] = {
    "register a short id": register("abc", "Attic laptop"),
    "register an id in capitals": register(LAPTOP.upper(), "Attic laptop"),
    "register a name of 61 characters": register(LAPTOP, "x" * 61),
    "register without a name": register(LAPTOP, "   "),
    "register a name across lines": register(LAPTOP, "Attic\nlaptop"),
    "register an entity": {**register(LAPTOP, "Attic laptop"), "entity_id": "media_player.x"},
    # Every command that names a device takes a whole device id and nothing shorter.
    "poll for a short id": poll("abc"),
    "state for a short id": report("abc", {}),
    "forget a short id": forget("abc"),
    "link a short id": link_music("abc"),
    "camera set for a short id": camera_set("abc", None),
    "an offer for a short id": camera_offer("abc"),
    "poll without a state": {"type": POLL_TYPE, "device_id": KITCHEN},
    "poll with a list as state": {"type": POLL_TYPE, "device_id": KITCHEN, "state": []},
    "poll with a wait of its own": {**poll(KITCHEN), "wait": 60},
    "a state that is text": {"type": STATE_TYPE, "device_id": KITCHEN, "state": "playing"},
    "list one device": {**LIST, "device_id": KITCHEN},
    "forget everything": {"type": FORGET_TYPE},
    "link another entity": {**link_music(KITCHEN), "entity_id": "media_player.tv"},
    "camera streams of a device": {**CAMERA_STREAMS, "device_id": KITCHEN},
    "camera set without a stream": {"type": CAMERA_SET_TYPE, "device_id": KITCHEN},
    "camera set to an address": camera_set(KITCHEN, "rtsp://192.0.2.20/live"),
    "camera set to a name with capitals": camera_set(KITCHEN, "Nursery Cam"),
    "an offer that is no session description": camera_offer(KITCHEN, "hello"),
    "an offer one character too long": camera_offer(KITCHEN, "v=0" + "x" * (MAX_SDP_LENGTH - 2)),
    # The stream is the one an administrator chose for the device, never the offer's.
    "an offer naming a stream": {**camera_offer(KITCHEN), "stream": "front_door"},
}


async def test_requests_of_the_wrong_shape_are_invalid_format_and_change_nothing(
    administrator: MockHAClientWebSocket,
    devices: DevicesController,
    stored_devices: dict[str, Any],
    go2rtc: AiohttpClientMocker,
) -> None:
    ended = await outcomes(administrator, WRONG_SHAPES)

    assert ended == dict.fromkeys(WRONG_SHAPES, "invalid_format")
    assert devices.devices == stored_devices["devices"]
    assert not devices.is_online(KITCHEN)
    assert go2rtc.call_count == 0


# ── A device's camera ────────────────────────────────────────────────────────


async def test_camera_streams_are_the_go2rtc_streams_a_device_may_publish_into(
    administrator: MockHAClientWebSocket, go2rtc: AiohttpClientMocker
) -> None:
    answer = await answered(administrator, CAMERA_STREAMS)

    # By name; not the camera's own stream, and not the one whose name a device cannot choose.
    assert answer == {"streams": ["attic_camera", "hall_camera", "tablet_camera"]}
    assert str(go2rtc.mock_calls[0][1]) == f"{GO2RTC}/api/streams"


async def test_go2rtc_is_asked_at_the_address_the_webrtc_integration_keeps(
    hass: HomeAssistant, administrator: MockHAClientWebSocket, aioclient_mock: AiohttpClientMocker
) -> None:
    hass.data["webrtc"] = "http://192.0.2.30:1984/"
    aioclient_mock.get("http://192.0.2.30:1984/api/streams", json={"cellar_camera": {"producers": []}})

    answer = await answered(administrator, CAMERA_STREAMS)

    assert answer == {"streams": ["cellar_camera"]}
    assert str(aioclient_mock.mock_calls[0][1]) == "http://192.0.2.30:1984/api/streams"


@pytest.mark.parametrize(
    "kept",
    [
        pytest.param(object(), id="something that is not an address"),
        pytest.param("", id="an empty text"),
    ],
)
async def test_go2rtc_is_asked_at_its_usual_address_when_no_address_is_kept_for_it(
    kept: object, hass: HomeAssistant, administrator: MockHAClientWebSocket, go2rtc: AiohttpClientMocker
) -> None:
    hass.data["webrtc"] = kept

    answer = await answered(administrator, CAMERA_STREAMS)

    assert answer == {"streams": ["attic_camera", "hall_camera", "tablet_camera"]}
    assert str(go2rtc.mock_calls[0][1]) == f"{GO2RTC}/api/streams"


@pytest.mark.parametrize(
    "go2rtc_says",
    [
        pytest.param({"exc": aiohttp.ClientConnectionError()}, id="no connection"),
        pytest.param({"exc": TimeoutError()}, id="no answer in time"),
        # With its streams all the same: it is the status that counts.
        pytest.param({"status": 500, "json": GO2RTC_STREAMS}, id="an error"),
        pytest.param({"text": "<html>"}, id="something that is not JSON"),
    ],
)
async def test_camera_streams_fail_when_go2rtc_does_not_answer(
    go2rtc_says: dict[str, Any], administrator: MockHAClientWebSocket, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"{GO2RTC}/api/streams", **go2rtc_says)

    error = await refused(administrator, CAMERA_STREAMS)

    assert error == {"code": "device_failed", "message": "go2rtc does not answer."}


async def test_camera_streams_are_none_when_go2rtc_answers_something_else_than_its_streams(
    administrator: MockHAClientWebSocket, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"{GO2RTC}/api/streams", json=["tablet_camera"])

    assert await answered(administrator, CAMERA_STREAMS) == {"streams": []}


async def test_choosing_a_camera_stream_keeps_it_with_the_device(
    administrator: MockHAClientWebSocket,
    devices: DevicesController,
    go2rtc: AiohttpClientMocker,
    hass_storage: dict[str, Any],
) -> None:
    description = await answered(administrator, camera_set(HALL, "hall_camera"))

    assert (description["device_id"], description["camera_stream"]) == (HALL, "hall_camera")
    assert (await listed(administrator))[HALL]["camera_stream"] == "hall_camera"
    await flush_store(devices._store)
    assert hass_storage[STORAGE_KEY]["data"]["devices"][HALL] == {"name": "Hall phone", "camera_stream": "hall_camera"}


async def test_a_stream_go2rtc_does_not_offer_to_publish_into_cannot_be_chosen(
    administrator: MockHAClientWebSocket, devices: DevicesController, go2rtc: AiohttpClientMocker
) -> None:
    a_cameras_own = await refused(administrator, camera_set(HALL, "front_door"))
    not_in_go2rtc = await refused(administrator, camera_set(HALL, "garden_camera"))

    assert a_cameras_own == {"code": "device_failed", "message": "go2rtc has no such push stream."}
    assert not_in_go2rtc == a_cameras_own
    assert "camera_stream" not in devices.devices[HALL]


async def test_a_stream_cannot_be_chosen_while_go2rtc_does_not_answer(
    administrator: MockHAClientWebSocket, devices: DevicesController, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"{GO2RTC}/api/streams", exc=aiohttp.ClientConnectionError())

    error = await refused(administrator, camera_set(HALL, "hall_camera"))

    assert error == {"code": "device_failed", "message": "go2rtc does not answer."}
    assert "camera_stream" not in devices.devices[HALL]


async def test_clearing_the_camera_stream_needs_no_go2rtc(
    administrator: MockHAClientWebSocket,
    devices: DevicesController,
    aioclient_mock: AiohttpClientMocker,
    hass_storage: dict[str, Any],
) -> None:
    description = await answered(administrator, camera_set(KITCHEN, None))

    assert description["camera_stream"] is None
    assert aioclient_mock.call_count == 0
    await flush_store(devices._store)
    assert hass_storage[STORAGE_KEY]["data"]["devices"][KITCHEN] == {"name": "Kitchen tablet"}


async def test_a_camera_offer_goes_to_go2rtc_for_the_devices_stream_and_its_answer_comes_back(
    administrator: MockHAClientWebSocket, go2rtc: AiohttpClientMocker
) -> None:
    answer = await answered(administrator, camera_offer(KITCHEN))

    method, url, body, headers = go2rtc.mock_calls[0]
    assert answer == {"sdp": ANSWER}
    assert (method.upper(), str(url)) == ("POST", f"{GO2RTC}/api/webrtc?dst=tablet_camera")
    assert body == OFFER
    assert headers == {"Content-Type": "application/sdp"}


async def test_a_camera_offer_for_a_device_without_a_stream_fails_before_go2rtc_is_asked(
    administrator: MockHAClientWebSocket, go2rtc: AiohttpClientMocker
) -> None:
    error = await refused(administrator, camera_offer(HALL))

    assert error == {"code": "device_failed", "message": "This device has no camera stream."}
    assert go2rtc.call_count == 0


async def test_an_offer_and_an_answer_of_exactly_the_longest_length_pass(
    administrator: MockHAClientWebSocket, aioclient_mock: AiohttpClientMocker
) -> None:
    # One character more of either is refused: the offer among the wrong
    # shapes above, the answer among go2rtc's refusals below.
    longest_offer = "v=0" + "x" * (MAX_SDP_LENGTH - 3)
    longest_answer = "v=0" + "y" * (MAX_SDP_LENGTH - 3)
    aioclient_mock.post(f"{GO2RTC}/api/webrtc", text=longest_answer)

    assert await answered(administrator, camera_offer(KITCHEN, longest_offer)) == {"sdp": longest_answer}
    assert aioclient_mock.mock_calls[0][2] == longest_offer


async def test_go2rtc_may_answer_an_offer_with_created(
    administrator: MockHAClientWebSocket, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(f"{GO2RTC}/api/webrtc", status=201, text=ANSWER)

    assert await answered(administrator, camera_offer(KITCHEN)) == {"sdp": ANSWER}


@pytest.mark.parametrize(
    ("go2rtc_says", "reason"),
    [
        pytest.param({"status": 500, "text": ANSWER}, "go2rtc refused the camera.", id="an error"),
        pytest.param({"text": "stream not found"}, "go2rtc refused the camera.", id="no session description"),
        pytest.param(
            {"text": "v=0" + "x" * (MAX_SDP_LENGTH - 2)},
            "go2rtc refused the camera.",
            id="an answer one character too long",
        ),
        pytest.param({"exc": aiohttp.ClientConnectionError()}, "go2rtc does not answer.", id="no connection"),
        pytest.param({"exc": TimeoutError()}, "go2rtc does not answer.", id="no answer in time"),
    ],
)
async def test_a_camera_offer_fails_when_go2rtc_refuses_it_or_does_not_answer(
    go2rtc_says: dict[str, Any],
    reason: str,
    administrator: MockHAClientWebSocket,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    aioclient_mock.post(f"{GO2RTC}/api/webrtc", **go2rtc_says)

    error = await refused(administrator, camera_offer(KITCHEN))

    assert error == {"code": "device_failed", "message": reason}


# ── Linking a device to Music Assistant ──────────────────────────────────────


async def test_linking_adds_the_devices_media_player_to_the_players_music_assistant_has(
    administrator: MockHAClientWebSocket, music: FakeMusicAssistant, kitchen_player: str
) -> None:
    music.provider_configs = [players_provider("media_player.living_room")]

    description = await answered(administrator, link_music(KITCHEN))

    assert music.saved == [
        ({MA_CONF_PLAYERS: ["media_player.living_room", kitchen_player]}, "hass_players--sample")
    ]
    assert (description["device_id"], description["entity_id"]) == (KITCHEN, kitchen_player)


async def test_linking_sets_up_the_home_assistant_players_of_music_assistant_when_it_has_none(
    administrator: MockHAClientWebSocket, music: FakeMusicAssistant, kitchen_player: str
) -> None:
    await answered(administrator, link_music(KITCHEN))

    assert music.saved == [({MA_CONF_PLAYERS: [kitchen_player]}, None)]


async def test_linking_a_device_music_assistant_already_plays_on_saves_nothing(
    administrator: MockHAClientWebSocket, music: FakeMusicAssistant, kitchen_player: str
) -> None:
    music.players[kitchen_player] = SimpleNamespace(player_id=kitchen_player)

    description = await answered(administrator, link_music(KITCHEN))

    assert description["entity_id"] == kitchen_player
    assert music.saved == []


async def test_linking_a_device_already_among_the_chosen_players_saves_nothing(
    administrator: MockHAClientWebSocket, music: FakeMusicAssistant, kitchen_player: str
) -> None:
    music.provider_configs = [players_provider("media_player.living_room", kitchen_player)]

    await answered(administrator, link_music(KITCHEN))

    assert music.saved == []


async def test_linking_fails_when_music_assistant_is_not_set_up(
    administrator: MockHAClientWebSocket, kitchen_player: str
) -> None:
    error = await refused(administrator, link_music(KITCHEN))

    assert error == {"code": "device_failed", "message": "Music Assistant is not set up or not running."}


async def test_a_refusal_of_music_assistant_is_reported_as_link_failed(
    administrator: MockHAClientWebSocket, music: FakeMusicAssistant, kitchen_player: str
) -> None:
    music.save_error = RuntimeError("the provider could not be loaded")

    error = await refused(administrator, link_music(KITCHEN))

    assert error["code"] == "link_failed"
    assert "the provider could not be loaded" in error["message"]


async def test_music_assistant_is_given_half_a_minute_to_answer_and_no_longer(
    hass: HomeAssistant, administrator: MockHAClientWebSocket, music: FakeMusicAssistant, kitchen_player: str
) -> None:
    music.never_answers = True
    await administrator.send_json_auto_id(link_music(KITCHEN))
    await until(lambda: music.asked)

    # The 30 seconds are not waited for. Home Assistant's time is moved instead, as its
    # own tests do: to 20 seconds from now, when the command still waits, and then to 40.
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=20))
    await hass.async_block_till_done()
    still_asked_after_20_seconds = music.asked
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=40))
    reply = await administrator.receive_json(timeout=ANSWER_WITHIN)

    assert still_asked_after_20_seconds
    assert reply.get("error") == {"code": "device_failed", "message": "Music Assistant did not answer in time."}
    assert not music.asked
    assert music.saved == []


async def test_linking_waits_for_the_media_player_of_a_device_that_registered_a_moment_ago(
    hass: HomeAssistant,
    administrator: MockHAClientWebSocket,
    music: FakeMusicAssistant,
    devices: DevicesController,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    looks: list[str] = []
    describe = devices.describe

    def watched(device_id: str) -> dict[str, Any]:
        looks.append(device_id)
        return describe(device_id)

    # Only counted, to know when the command has looked for the player and found none.
    monkeypatch.setattr(devices, "describe", watched)
    await administrator.send_json_auto_id(link_music(HALL))
    await until(lambda: len(looks) >= 2)

    player = add_media_player(hass, HALL, "casa_ui_hall_phone")

    assert (await next_answer(administrator))["entity_id"] == player
    assert music.saved == [({MA_CONF_PLAYERS: [player]}, None)]


async def test_linking_a_device_that_has_no_media_player_fails_after_waiting_for_one(
    administrator: MockHAClientWebSocket, music: FakeMusicAssistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Twenty looks, a quarter of a second apart when not shortened here.
    monkeypatch.setattr(devices_module, "ENTITY_WAIT_SECONDS", 0)

    error = await refused(administrator, link_music(HALL))

    assert error == {"code": "device_failed", "message": "This device has no media player yet."}
    assert music.saved == []


# ── Messages: their id, the chime and "Seen" ─────────────────────────────────


async def test_a_message_is_answered_with_its_id_and_listed_as_the_devices_last_one_not_yet_seen(
    administrator: MockHAClientWebSocket, hass_admin_user: MockUser, clock: FakeTime
) -> None:
    answer = await answered(administrator, command("message", text="Dinner is ready", keep=True))

    assert set(answer) == {"device_id", "online", "message_id"}
    assert len(answer["message_id"]) == 16
    assert (await listed(administrator))[KITCHEN]["last_message"] == {
        "id": answer["message_id"],
        "text": "Dinner is ready",
        "from": hass_admin_user.name,
        "sent_at": round(clock.time()),
        "seen_at": None,
    }


async def test_each_message_has_an_id_of_its_own_and_only_the_last_one_is_listed(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    first = await answered(administrator, command("message", text="Dinner is ready"))
    second = await answered(administrator, command("message", text="Come down"))

    assert first["message_id"] != second["message_id"]
    assert [waiting["id"] for waiting in devices.runtime(KITCHEN).queue] == [first["message_id"], second["message_id"]]
    assert (await listed(administrator))[KITCHEN]["last_message"]["text"] == "Come down"


async def test_a_message_rings_only_when_chime_is_true(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    await answered(administrator, command("message", text="Quietly"))
    await answered(administrator, command("message", text="With a sound", chime=True))

    assert [(waiting["text"], waiting["chime"]) for waiting in devices.runtime(KITCHEN).queue] == [
        ("Quietly", False),
        ("With a sound", True),
    ]


async def test_seen_is_listed_with_its_time_once_and_stays_at_the_first_tap(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, clock: FakeTime
) -> None:
    message_id = (await answered(administrator, command("message", text="Dinner is ready")))["message_id"]
    clock.advance(40)
    first = await answered(tablet, seen(KITCHEN, message_id))
    clock.advance(5)
    again = await answered(tablet, seen(KITCHEN, message_id))

    assert first == again == {"device_id": KITCHEN, "message_id": message_id, "seen_at": round(clock.time()) - 5}
    assert (await listed(administrator))[KITCHEN]["last_message"]["seen_at"] == round(clock.time()) - 5


async def test_seen_for_a_message_that_is_not_the_last_one_is_refused_and_marks_nothing(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket
) -> None:
    first = (await answered(administrator, command("message", text="Dinner is ready")))["message_id"]
    await answered(administrator, command("message", text="Come down"))

    error = await refused(tablet, seen(KITCHEN, first))

    assert error["code"] == "unknown_message"
    assert (await listed(administrator))[KITCHEN]["last_message"]["seen_at"] is None


@pytest.mark.parametrize(
    "message_id",
    ["0123456789ABCDEF", "0123456789abcde", "0123456789abcdef0", "", None, 7],
    ids=["capitals", "15 characters", "17 characters", "empty", "null", "a number"],
)
async def test_seen_needs_an_id_of_16_lowercase_hexadecimal_characters(
    message_id: Any, tablet: MockHAClientWebSocket
) -> None:
    error = await refused(tablet, {"type": SEEN_TYPE, "device_id": KITCHEN, "message_id": message_id})

    assert error["code"] == "invalid_format"


# ── The recovery switch ──────────────────────────────────────────────────────


async def test_recovery_queues_whether_it_is_on(administrator: MockHAClientWebSocket, devices: DevicesController) -> None:
    await answered(administrator, command("recovery", enabled=False))
    await answered(administrator, command("recovery", enabled=True))

    assert devices.runtime(KITCHEN).queue == [
        {"command": "recovery", "enabled": False},
        {"command": "recovery", "enabled": True},
    ]


async def test_recovery_without_enabled_or_with_a_word_for_it_is_refused(
    administrator: MockHAClientWebSocket, devices: DevicesController
) -> None:
    missing = await refused(administrator, command("recovery"))
    word = await refused(administrator, command("recovery", enabled="yes"))

    assert (missing["code"], word["code"]) == ("device_failed", "invalid_format")
    assert devices.runtime(KITCHEN).queue == []


# ── The connection log ───────────────────────────────────────────────────────


async def went_quiet(devices: DevicesController, clock: FakeTime) -> None:
    """Lets the devices' time to answer run out, and the presence check see it."""
    clock.advance(ONLINE_SECONDS + 1)
    devices.async_check_presence()


async def test_a_screen_that_goes_quiet_alone_is_logged_from_when_it_was_last_heard_without_a_cause(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {"playback": "idle"}))
    heard_at = clock.time()
    await went_quiet(devices, clock)

    events = (await answered(administrator, log(KITCHEN)))["events"]

    assert events == [
        {"at": heard_at, "kind": "online", "cause": None, "seconds": None},
        {"at": heard_at, "kind": "offline", "cause": "unknown", "seconds": None},
    ]


async def test_screens_that_go_quiet_together_lost_the_network_both(
    tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {}))
    clock.advance(20)
    await answered(tablet, report(HALL, {}))
    await went_quiet(devices, clock)

    assert [devices.log[device][-1]["cause"] for device in (KITCHEN, HALL)] == ["network", "network"]


async def test_a_screen_that_last_said_it_was_hidden_went_quiet_for_that(
    tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {"visible": False, "screen": "hidden"}))
    await went_quiet(devices, clock)

    assert devices.log[KITCHEN][-1]["cause"] == "hidden"


async def test_a_screen_asked_to_reload_went_quiet_for_that(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {}))
    await answered(administrator, command("reload"))
    await went_quiet(devices, clock)

    assert devices.log[KITCHEN][-1]["cause"] == "reload"


async def test_screens_still_connected_when_home_assistant_stops_lose_it_for_that_and_nothing_more_is_logged(
    hass: HomeAssistant, tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {}))
    devices.async_on_stop()
    await went_quiet(devices, clock)

    assert [(event["kind"], event["cause"]) for event in devices.log[KITCHEN]] == [("online", None), ("offline", "restart")]
    assert HALL not in devices.log


async def test_a_note_of_recovery_marks_the_return_it_follows(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime
) -> None:
    await answered(tablet, report(KITCHEN, {}))
    await went_quiet(devices, clock)
    clock.advance(600)
    await answered(tablet, report(KITCHEN, {}))
    clock.advance(3)
    await answered(tablet, note(KITCHEN, 640))

    back = (await answered(administrator, log(KITCHEN)))["events"][-1]

    assert (back["kind"], back["cause"], back["seconds"]) == ("online", "recovered", 640)


async def test_a_note_with_another_event_is_refused(tablet: MockHAClientWebSocket) -> None:
    error = await refused(tablet, note(KITCHEN, 30, event="crashed"))

    assert error["code"] == "invalid_format"


async def test_the_log_is_kept_in_a_file_of_its_own_and_loaded_at_the_next_start(
    hass: HomeAssistant, tablet: MockHAClientWebSocket, devices: DevicesController, clock: FakeTime,
    hass_storage: dict[str, Any],
) -> None:
    await answered(tablet, report(KITCHEN, {}))
    await went_quiet(devices, clock)
    await flush_store(devices._log_store)

    after_restart = DevicesController(hass)
    await after_restart.async_load()

    assert after_restart.log[KITCHEN] == devices.log[KITCHEN]
    assert "log" not in hass_storage[STORAGE_KEY]["data"]
    assert hass_storage[LOG_STORAGE_KEY]["data"]["log"][KITCHEN] == devices.log[KITCHEN]


async def test_forgetting_a_device_forgets_its_log(
    administrator: MockHAClientWebSocket, tablet: MockHAClientWebSocket, devices: DevicesController
) -> None:
    await answered(tablet, report(KITCHEN, {}))
    await answered(administrator, forget(KITCHEN))

    assert KITCHEN not in devices.log
