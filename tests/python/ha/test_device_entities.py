"""A device's six entities in Home Assistant, and the media player among them.

A browser with Casa UI open that registered itself is a device: a media
player, a battery and a screen sensor, and three binary sensors (connected,
charging, camera live). They show what the page last reported and go
unavailable when it stops asking.

Entities are found by unique id, never by a guessed entity id: an entity id is
made from names that come from the translations.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
import json
import logging
from pathlib import Path
import time
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser, async_fire_time_changed
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker
from pytest_homeassistant_custom_component.typing import (
    ClientSessionGenerator,
    MockHAClientWebSocket,
    WebSocketGenerator,
)

from homeassistant.components import media_player
from homeassistant.components.http import ApiConfig
from homeassistant.components.media_player import MediaPlayerEntity, MediaPlayerEntityFeature
from homeassistant.core import Context, HomeAssistant, State
from homeassistant.exceptions import HomeAssistantError, Unauthorized
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.casaui import devices as devices_module
from custom_components.casaui.const import DOMAIN
from custom_components.casaui.devices import (
    FORGET_TYPE,
    LIST_TYPE,
    ONLINE_SECONDS,
    PRESENCE_CHECK,
    REGISTER_TYPE,
    SCREEN_STATES,
    STATE_TYPE,
    STREAM_URL_PREFIX,
    controller_of,
    registry_device,
    unique_id,
)

if TYPE_CHECKING:
    # For the annotations only. At run time `conftest` may be another folder's.
    from conftest import FakeTime

DEVICE_ID = "0123456789abcdef0123456789abcdef"
OTHER_DEVICE_ID = "fedcba9876543210fedcba9876543210"
# Music Assistant's stream server, somewhere on the local network.
OUTSIDE = "http://192.0.2.10:8097/flow.mp3"

# The integration as it is in the repository. Not through the package's
# __file__: the `casaui_entry` fixture points that at a temporary directory.
INTEGRATION = Path(devices_module.__file__).parent
TEXT_FILES = (
    "strings.json",
    "translations/en.json",
    "translations/fr.json",
    "translations/it.json",
    "translations/ro.json",
)

# A device's entities: the platform of each and its key, which ends its unique
# id and names it in the translations. The media player has none: it bears
# the device's own name.
ENTITIES: dict[str, tuple[str, str | None]] = {
    "player": ("media_player", None),
    "battery": ("sensor", "device_battery"),
    "screen": ("sensor", "device_screen"),
    "connected": ("binary_sensor", "device_online"),
    "charging": ("binary_sensor", "device_charging"),
    "camera": ("binary_sensor", "device_camera"),
}
# What the six read while the device says nothing: before its first report,
# and again once it went quiet.
NOTHING_REPORTED = {
    "player": "unavailable",
    "battery": "unavailable",
    "screen": "unavailable",
    "connected": "off",
    "charging": "unavailable",
    "camera": "unavailable",
}


# ── The page, and what the tests read ────────────────────────────────────────


async def ask(client: MockHAClientWebSocket, command: str, **fields: Any) -> Any:
    """Sends one websocket command and answers its result; a refusal fails the test."""
    await client.send_json_auto_id({"type": command, **fields})
    answer = await client.receive_json()
    assert answer["success"], answer
    return answer["result"]


async def report(page: MockHAClientWebSocket, *, device_id: str = DEVICE_ID, **state: Any) -> None:
    """The page says how it is, as it does with every change. What it leaves out is unknown or off."""
    await ask(page, STATE_TYPE, device_id=device_id, state=state)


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


@pytest.fixture
async def page(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    clock: FakeTime,
    hass_ws_client: WebSocketGenerator,
    hass_admin_user: MockUser,
    # Taken for what it does, not for its value: it gives the administrator the
    # session steady_token signs in with.
    hass_access_token: str,
) -> MockHAClientWebSocket:
    """Casa UI open on the kitchen tablet: registered a moment ago, nothing reported yet."""
    client = await hass_ws_client(hass, steady_token(hass, hass_admin_user))
    await ask(client, REGISTER_TYPE, device_id=DEVICE_ID, name="Kitchen tablet")
    # The entities are added by tasks the registration started.
    await hass.async_block_till_done()
    return client


@pytest.fixture
async def live_page(page: MockHAClientWebSocket) -> MockHAClientWebSocket:
    """The same page after its first report: connected, nothing playing."""
    await report(page)
    return page


def entity_id_of(hass: HomeAssistant, which: str, device_id: str = DEVICE_ID) -> str:
    """The entity id Home Assistant gave one of a device's entities, found by unique id."""
    platform, key = ENTITIES[which]
    wanted = unique_id(device_id) if key is None else f"{unique_id(device_id)}_{key}"
    entity_id = er.async_get(hass).async_get_entity_id(platform, DOMAIN, wanted)
    assert entity_id is not None, f"the device has no {which} entity"
    return entity_id


def state_of(hass: HomeAssistant, which: str, device_id: str = DEVICE_ID) -> State:
    state = hass.states.get(entity_id_of(hass, which, device_id))
    assert state is not None, f"the {which} entity has no state"
    return state


def states_of(hass: HomeAssistant, device_id: str = DEVICE_ID) -> dict[str, str]:
    """What each of a device's six entities reads now."""
    return {which: state_of(hass, which, device_id).state for which in ENTITIES}


def registered_as(hass: HomeAssistant, which: str) -> er.RegistryEntry:
    """What Home Assistant's entity registry keeps about one of the device's entities."""
    entry = er.async_get(hass).async_get(entity_id_of(hass, which))
    assert entry is not None
    return entry


def queued(hass: HomeAssistant, device_id: str = DEVICE_ID) -> list[dict[str, Any]]:
    """The commands waiting for the page's next poll, oldest first."""
    return list(controller_of(hass).runtime(device_id).queue)


async def call_player(hass: HomeAssistant, service: str, *, as_user: MockUser | None = None, **data: Any) -> None:
    """Calls one of Home Assistant's media player services on the device's player.

    With `as_user` the call is that user's, so Home Assistant checks what the
    user may do; without it the call is Home Assistant's own, as an automation's is.
    """
    await hass.services.async_call(
        "media_player",
        service,
        {"entity_id": entity_id_of(hass, "player"), **data},
        blocking=True,
        context=Context(user_id=as_user.id) if as_user else None,
    )


async def play(hass: HomeAssistant, media_id: str, *, as_user: MockUser | None = None, **data: Any) -> None:
    await call_player(
        hass, "play_media", as_user=as_user, media_content_type="music", media_content_id=media_id, **data
    )


def player_of(hass: HomeAssistant) -> MediaPlayerEntity:
    """The media player entity itself, for what a service call cannot reach."""
    player = hass.data[media_player.DATA_COMPONENT].get_entity(entity_id_of(hass, "player"))
    assert player is not None
    return player


def entity_texts(file: str) -> dict[str, Any]:
    """The `entity` part of strings.json or of one translation."""
    return json.loads((INTEGRATION / file).read_text(encoding="utf-8"))["entity"]


# ── Six entities for each device ─────────────────────────────────────────────


async def test_a_device_that_registers_gets_six_entities(hass: HomeAssistant, page: MockHAClientWebSocket) -> None:
    device = registry_device(dr.async_get(hass), DEVICE_ID)
    assert device is not None

    entries = er.async_entries_for_device(er.async_get(hass), device.id)

    # Written out: a unique id that changes leaves the old entity behind in every house.
    assert sorted((entry.domain, entry.unique_id) for entry in entries) == [
        ("binary_sensor", f"casaui_device_{DEVICE_ID}_device_camera"),
        ("binary_sensor", f"casaui_device_{DEVICE_ID}_device_charging"),
        ("binary_sensor", f"casaui_device_{DEVICE_ID}_device_online"),
        ("media_player", f"casaui_device_{DEVICE_ID}"),
        ("sensor", f"casaui_device_{DEVICE_ID}_device_battery"),
        ("sensor", f"casaui_device_{DEVICE_ID}_device_screen"),
    ]


@pytest.mark.parametrize("stored_devices", [{"devices": {DEVICE_ID: {"name": "Kitchen tablet"}}}])
async def test_a_device_kept_from_before_a_restart_has_its_entities_when_the_entry_loads(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    assert states_of(hass) == NOTHING_REPORTED


async def test_the_device_registry_shows_a_casa_ui_browser_under_the_entry(
    hass: HomeAssistant, page: MockHAClientWebSocket, casaui_entry: MockConfigEntry
) -> None:
    device = registry_device(dr.async_get(hass), DEVICE_ID)

    assert device is not None
    assert (device.name, device.manufacturer, device.model) == ("Casa UI Kitchen tablet", "Casa UI", "Browser")
    # config_entry_id, not config_entries: a device belongs to one entry, and
    # Home Assistant 2026.10 refuses the old set outright.
    assert device.config_entry_id == casaui_entry.entry_id


async def test_each_entity_is_named_after_the_device_and_the_english_text_for_what_it_shows(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    english = entity_texts("translations/en.json")

    named = {which: state_of(hass, which).attributes["friendly_name"] for which in ENTITIES}

    assert named == {
        which: "Casa UI Kitchen tablet" if key is None else f"Casa UI Kitchen tablet {english[platform][key]['name']}"
        for which, (platform, key) in ENTITIES.items()
    }


async def test_home_assistant_is_told_what_kind_of_reading_each_entity_is(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    # The kind decides the words and the icon Home Assistant shows: "Connected", "Charging", "Running".
    assert {which: registered_as(hass, which).original_device_class for which in ENTITIES} == {
        "player": None,
        "battery": "battery",
        "screen": "enum",
        "connected": "connectivity",
        "charging": "battery_charging",
        "camera": "running",
    }


async def test_battery_charging_and_connected_are_diagnostic_and_the_other_three_are_not(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    # A diagnostic entity stays off the dashboards Home Assistant makes by itself.
    diagnostic = [which for which in ENTITIES if registered_as(hass, which).entity_category == "diagnostic"]
    uncategorised = [which for which in ENTITIES if registered_as(hass, which).entity_category is None]

    assert (diagnostic, uncategorised) == (["battery", "connected", "charging"], ["player", "screen", "camera"])


async def test_each_device_has_its_own_entities_and_a_report_moves_only_its_own(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    await ask(page, REGISTER_TYPE, device_id=OTHER_DEVICE_ID, name="Hall phone")
    await hass.async_block_till_done()

    await report(page, device_id=OTHER_DEVICE_ID, playback="playing", battery=80)

    assert states_of(hass, OTHER_DEVICE_ID) == {
        "player": "playing",
        "battery": "80",
        "screen": "on",
        "connected": "on",
        "charging": "unavailable",
        "camera": "off",
    }
    assert states_of(hass) == NOTHING_REPORTED


async def test_after_a_reload_a_new_device_still_gets_each_entity_once(
    hass: HomeAssistant,
    page: MockHAClientWebSocket,
    casaui_entry: MockConfigEntry,
    caplog: pytest.LogCaptureFixture,
) -> None:
    assert await hass.config_entries.async_reload(casaui_entry.entry_id)
    await hass.async_block_till_done()

    await ask(page, REGISTER_TYPE, device_id=OTHER_DEVICE_ID, name="Hall phone")
    await hass.async_block_till_done()

    assert states_of(hass, OTHER_DEVICE_ID) == NOTHING_REPORTED
    # The first device's entities came back with the entry.
    assert states_of(hass) == NOTHING_REPORTED
    # An entity added a second time is refused by Home Assistant with an error in the log.
    assert [record.getMessage() for record in caplog.records if record.levelno >= logging.ERROR] == []


# ── What they read ───────────────────────────────────────────────────────────


async def test_before_its_first_report_a_device_is_not_connected_and_the_rest_is_unavailable(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    assert states_of(hass) == NOTHING_REPORTED


async def test_a_report_shows_on_every_entity(hass: HomeAssistant, page: MockHAClientWebSocket) -> None:
    await report(page, playback="playing", volume=0.4, screen="black", battery=56.4, camera="live")

    assert states_of(hass) == {
        "player": "playing",
        "battery": "56",
        "screen": "black",
        "connected": "on",
        # The page did not say whether it is charging.
        "charging": "unavailable",
        "camera": "on",
    }
    assert state_of(hass, "player").attributes["volume_level"] == 0.4


async def test_a_browser_that_cannot_read_its_battery_leaves_battery_and_charging_unavailable(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    # Safari and Firefox: the page reports neither.
    await report(page)

    assert states_of(hass) == {
        "player": "idle",
        "battery": "unavailable",
        "screen": "on",
        "connected": "on",
        "charging": "unavailable",
        "camera": "off",
    }


async def test_the_media_player_plays_pauses_or_idles_as_the_page_says(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    shown = []
    for playback in ("playing", "paused", "idle"):
        await report(page, playback=playback)
        shown.append(state_of(hass, "player").state)

    assert shown == ["playing", "paused", "idle"]


async def test_the_media_player_shows_the_volume_and_the_mute_of_the_page(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    await report(page, volume=0.4, muted=True)
    muted = state_of(hass, "player").attributes
    await report(page, volume=0.6)
    heard = state_of(hass, "player").attributes

    assert (muted["volume_level"], muted["is_volume_muted"]) == (0.4, True)
    assert (heard["volume_level"], heard["is_volume_muted"]) == (0.6, False)


async def test_the_battery_is_shown_in_whole_percent(hass: HomeAssistant, page: MockHAClientWebSocket) -> None:
    shown = []
    for level in (56.4, 56.6, 0, 100):
        await report(page, battery=level)
        shown.append(state_of(hass, "battery").state)

    # To the nearest whole number. Which way an exact half goes is left open.
    assert shown == ["56", "57", "0", "100"]
    # A measurement in percent: Home Assistant keeps its history as a number over time.
    described = state_of(hass, "battery").attributes
    assert (described["unit_of_measurement"], described["state_class"]) == ("%", "measurement")


async def test_charging_is_on_or_off_once_the_browser_says_which(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    await report(page, battery=80, charging=True)
    on_the_charger = state_of(hass, "charging").state
    await report(page, battery=80, charging=False)
    off_the_charger = state_of(hass, "charging").state

    assert (on_the_charger, off_the_charger) == ("on", "off")


async def test_the_camera_sensor_is_on_only_while_the_picture_is_sent(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    shown = {}
    for camera in ("live", "blocked", "off"):
        await report(page, camera=camera)
        shown[camera] = state_of(hass, "camera").state

    assert shown == {"live": "on", "blocked": "off", "off": "off"}


async def test_the_screen_sensor_shows_one_of_the_four_things_a_screen_can_show(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    shown = []
    for screen in SCREEN_STATES:
        await report(page, screen=screen)
        shown.append(state_of(hass, "screen").state)

    assert shown == ["on", "screensaver", "black", "hidden"]
    assert state_of(hass, "screen").attributes["options"] == ["on", "screensaver", "black", "hidden"]


async def test_position_and_length_show_only_while_something_plays(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    await report(page, playback="playing", position=12, duration=200)
    playing = state_of(hass, "player").attributes
    await report(page, playback="idle", position=12, duration=200)
    idle = state_of(hass, "player").attributes

    assert (playing["media_position"], playing["media_duration"]) == (12.0, 200.0)
    # When the position was true: the moment of the report. The `clock` fixture stands at this time.
    assert playing["media_position_updated_at"] == datetime(2026, 3, 2, 9, 0, tzinfo=UTC)
    shown_while_idle = ("media_position", "media_duration", "media_position_updated_at")
    assert [name for name in shown_while_idle if name in idle] == []


async def test_a_page_that_plays_without_saying_where_it_is_shows_no_position(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    # A radio stream: it has no place in the song to report.
    await report(page, playback="playing", duration=200)

    shown = state_of(hass, "player").attributes
    assert shown["media_duration"] == 200.0
    assert [name for name in ("media_position", "media_position_updated_at") if name in shown] == []


async def test_a_device_that_stops_asking_goes_unavailable_at_the_next_presence_check(
    hass: HomeAssistant, page: MockHAClientWebSocket, clock: FakeTime
) -> None:
    await report(page, playback="playing", battery=80, charging=True, camera="live")
    last_reading = states_of(hass)

    clock.advance(ONLINE_SECONDS)
    # Nothing tells the entities by itself: they keep what they last read...
    kept_until_the_check = states_of(hass)
    # ...until Home Assistant's timer runs the check, every 15 seconds.
    async_fire_time_changed(hass, dt_util.utcnow() + PRESENCE_CHECK + timedelta(seconds=1))
    await hass.async_block_till_done()

    assert kept_until_the_check == last_reading
    assert states_of(hass) == NOTHING_REPORTED


async def test_a_device_that_asks_again_reads_again(
    hass: HomeAssistant, page: MockHAClientWebSocket, clock: FakeTime
) -> None:
    await report(page, battery=80)
    clock.advance(ONLINE_SECONDS)
    controller_of(hass).async_check_presence()

    await report(page, battery=79)

    assert (state_of(hass, "connected").state, state_of(hass, "battery").state) == ("on", "79")


async def test_what_was_playing_is_forgotten_once_the_device_went_away(
    hass: HomeAssistant, live_page: MockHAClientWebSocket, clock: FakeTime
) -> None:
    await play(hass, OUTSIDE, extra={"metadata": {"title": "Morning jazz"}})
    await report(live_page, playback="playing")
    shown_before = state_of(hass, "player").attributes.get("media_title")

    clock.advance(ONLINE_SECONDS)
    controller_of(hass).async_check_presence()
    # The page is back and says it still plays, as a tab that slept does.
    await report(live_page, playback="playing")

    assert shown_before == "Morning jazz"
    assert "media_title" not in state_of(hass, "player").attributes


# ── Its name, and forgetting it ──────────────────────────────────────────────


async def test_a_new_name_from_the_page_renames_the_device_and_its_entities_keep_their_ids(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    ids_before = {which: entity_id_of(hass, which) for which in ENTITIES}

    await ask(page, REGISTER_TYPE, device_id=DEVICE_ID, name="Hall tablet")
    await hass.async_block_till_done()

    device = registry_device(dr.async_get(hass), DEVICE_ID)
    assert device is not None and device.name == "Casa UI Hall tablet"
    assert state_of(hass, "player").attributes["friendly_name"] == "Casa UI Hall tablet"
    # So an automation written against an entity id keeps working.
    assert {which: entity_id_of(hass, which) for which in ENTITIES} == ids_before


async def test_a_name_given_in_home_assistant_is_not_overwritten_by_the_page(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    registry = dr.async_get(hass)
    device = registry_device(registry, DEVICE_ID)
    assert device is not None
    registry.async_update_device(device.id, name_by_user="Bedside")

    described = await ask(page, REGISTER_TYPE, device_id=DEVICE_ID, name="Hall tablet")
    await hass.async_block_till_done()

    device = registry_device(registry, DEVICE_ID)
    assert device is not None
    assert (device.name, device.name_by_user) == ("Casa UI Kitchen tablet", "Bedside")
    assert state_of(hass, "player").attributes["friendly_name"] == "Bedside"
    # Casa UI's own list follows the page all the same.
    assert described["name"] == "Hall tablet"


async def test_forgetting_a_device_removes_its_entities_and_its_place_in_the_registry(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    entity_ids = [entity_id_of(hass, which) for which in ENTITIES]

    await ask(page, FORGET_TYPE, device_id=DEVICE_ID)
    await hass.async_block_till_done()

    registry = er.async_get(hass)
    assert registry_device(dr.async_get(hass), DEVICE_ID) is None
    assert [entity_id for entity_id in entity_ids if registry.async_get(entity_id) or hass.states.get(entity_id)] == []


async def test_a_forgotten_device_that_registers_again_has_its_six_entities_again(
    hass: HomeAssistant, page: MockHAClientWebSocket, caplog: pytest.LogCaptureFixture
) -> None:
    # A page that is still open when its device is forgotten is told so with
    # its next request, and registers again.
    await ask(page, FORGET_TYPE, device_id=DEVICE_ID)
    await hass.async_block_till_done()

    await ask(page, REGISTER_TYPE, device_id=DEVICE_ID, name="Kitchen tablet")
    await hass.async_block_till_done()
    await report(page, battery=50)

    assert states_of(hass) == {
        "player": "idle",
        "battery": "50",
        "screen": "on",
        "connected": "on",
        "charging": "unavailable",
        "camera": "off",
    }
    # An entity left behind by the forgetting would make Home Assistant refuse the new one, with an error in the log.
    assert [record.getMessage() for record in caplog.records if record.levelno >= logging.ERROR] == []


# ── The media player: what it is asked to play ───────────────────────────────


@pytest.mark.parametrize(
    "address",
    [
        OUTSIDE,
        "https://radio.example/live.aac?quality=high",
        # No address is refused today, this machine's own included: Music Assistant's
        # stream server may run on it. Which addresses a member may have Home
        # Assistant fetch is a question for the permissions work.
        "http://127.0.0.1:8095/flow.mp3",
    ],
    ids=["on the local network", "on the internet", "on this machine"],
)
async def test_an_http_address_outside_home_assistant_is_played_through_the_relay(
    hass: HomeAssistant, live_page: MockHAClientWebSocket, address: str
) -> None:
    await play(hass, address)

    (command,) = queued(hass)
    token = command["url"].removeprefix(f"{STREAM_URL_PREFIX}/")
    assert command == {"command": "play", "url": f"{STREAM_URL_PREFIX}/{token}", "title": None, "artist": None}
    # The token stands for that address.
    assert controller_of(hass).stream_url(token) == address


async def test_the_path_the_page_is_handed_plays_the_source(
    hass: HomeAssistant,
    # First, so the session Home Assistant fetches with is the mocked one.
    aioclient_mock: AiohttpClientMocker,
    live_page: MockHAClientWebSocket,
    hass_client_no_auth: ClientSessionGenerator,
) -> None:
    aioclient_mock.get(OUTSIDE, content=b"an mp3, in bytes", headers={"Content-Type": "audio/mpeg"})
    await play(hass, OUTSIDE)
    (command,) = queued(hass)

    browser = await hass_client_no_auth()
    answer = await browser.get(command["url"])

    assert (answer.status, await answer.read()) == (200, b"an mp3, in bytes")


async def test_any_member_of_the_house_may_play_on_a_device_and_a_read_only_user_may_not(
    hass: HomeAssistant, live_page: MockHAClientWebSocket, member_user: MockUser, hass_read_only_user: MockUser
) -> None:
    # Posture, for the permissions work: playing is a media player service, so
    # Home Assistant's own rule decides who may. With the relay that lets any
    # member have Home Assistant fetch an address only Home Assistant can reach.
    await play(hass, OUTSIDE, as_user=member_user)
    with pytest.raises(Unauthorized):
        await play(hass, OUTSIDE, as_user=hass_read_only_user)

    assert [command["command"] for command in queued(hass)] == ["play"]


async def test_a_path_on_home_assistant_is_signed_and_stays_a_path(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    await play(hass, "/media/local/song.mp3")

    (command,) = queued(hass)
    assert command["url"].startswith("/media/local/song.mp3?authSig=")


async def test_text_to_speech_stays_a_path_on_home_assistant(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    await play(hass, "/api/tts_proxy/sample.mp3")

    (command,) = queued(hass)
    # Home Assistant does not sign this one; signed or not, it is its own path and not the relay.
    assert command["url"].split("?")[0] == "/api/tts_proxy/sample.mp3"


async def test_a_path_a_browser_could_take_for_another_site_is_written_out_as_a_path(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    # A browser reads "/\host" as "//host", which is another site. Home
    # Assistant hands back a path with a query as it came, so the player
    # writes the path out itself before the page gets it.
    await play(hass, "/\\evil.example/song.mp3?x=1")

    (command,) = queued(hass)
    assert command["url"] == "/%5Cevil.example/song.mp3?x=1"


@pytest.mark.parametrize("setting", ["internal_url", "external_url"])
async def test_home_assistant_s_own_address_becomes_a_path_and_another_port_there_goes_through_the_relay(
    hass: HomeAssistant, live_page: MockHAClientWebSocket, setting: str
) -> None:
    setattr(hass.config, setting, "http://192.0.2.1:8123")

    await play(hass, "http://192.0.2.1:8123/media/local/song.mp3")
    await play(hass, "http://192.0.2.1:8097/flow.mp3")

    its_own, another_port = (command["url"] for command in queued(hass))
    assert its_own.startswith("/media/local/song.mp3?authSig=")
    assert another_port.startswith(f"{STREAM_URL_PREFIX}/")


@pytest.fixture
async def local_media(hass: HomeAssistant, tmp_path: Path) -> None:
    """A media folder with one song, and media_source set up to serve it.

    A fixture, so a test can ask for it before the page: media_source adds its
    own web routes, and from Home Assistant 2026.10 it can do that only before
    the first client starts the web server.
    """
    media = tmp_path / "media"
    media.mkdir()
    (media / "song.mp3").write_bytes(b"ID3")
    hass.config.media_dirs = {"local": str(media)}
    assert await async_setup_component(hass, "media_source", {})


async def test_a_media_source_id_is_resolved_to_a_signed_path_and_stays_the_content_id(
    hass: HomeAssistant, local_media: None, live_page: MockHAClientWebSocket
) -> None:
    await play(hass, "media-source://media_source/local/song.mp3")
    await report(live_page, playback="playing")

    (command,) = queued(hass)
    assert command["url"].startswith("/media/local/song.mp3?authSig=")
    assert state_of(hass, "player").attributes["media_content_id"] == "media-source://media_source/local/song.mp3"


@pytest.mark.parametrize("address", ["rtsp://192.0.2.20/stream", "library://track/12"])
async def test_an_address_that_is_not_http_or_https_cannot_be_played(
    hass: HomeAssistant, live_page: MockHAClientWebSocket, address: str
) -> None:
    with pytest.raises(HomeAssistantError, match="only http and https addresses"):
        await play(hass, address)

    assert queued(hass) == []


async def test_what_cannot_be_read_as_an_address_cannot_be_played(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    with pytest.raises(HomeAssistantError, match="not an address"):
        await play(hass, "http://[not-an-address")

    assert queued(hass) == []


# Until 1.11 these went to the signing as if they were paths and came back
# as a bare ValueError or IndexError.
@pytest.mark.parametrize(
    "media_id",
    ["spotify:track:1", "song.mp3", ""],
    ids=["another player's id", "a file name", "nothing"],
)
async def test_an_id_that_is_no_address_at_all_is_refused_in_words(
    hass: HomeAssistant, live_page: MockHAClientWebSocket, media_id: str
) -> None:
    with pytest.raises(HomeAssistantError):
        await play(hass, media_id)

    assert queued(hass) == []


# Until 1.11 a path was first made a full address and then cut back to a
# path, so it needed Home Assistant to know its own address: where it serves
# https itself and no URL is set, text to speech and local media could not
# be played on a device.
async def test_a_path_on_home_assistant_plays_where_home_assistant_does_not_know_its_own_address(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    api = hass.config.api
    assert api is not None
    hass.config.api = ApiConfig(api.local_ip, api.host, api.port, use_ssl=True)

    await play(hass, "/api/tts_proxy/sample.mp3")

    assert [command["url"].split("?")[0] for command in queued(hass)] == ["/api/tts_proxy/sample.mp3"]


# ── The media player: titles, and its other commands ─────────────────────────


async def test_the_title_and_the_artist_go_to_the_page_and_show_while_it_plays(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    await play(hass, OUTSIDE, extra={"metadata": {"title": "Morning jazz", "artist": "The Sample Trio"}})
    await report(live_page, playback="playing")

    (command,) = queued(hass)
    assert (command["title"], command["artist"]) == ("Morning jazz", "The Sample Trio")
    shown = state_of(hass, "player").attributes
    assert (shown["media_title"], shown["media_artist"]) == ("Morning jazz", "The Sample Trio")
    assert shown["media_content_id"] == OUTSIDE


async def test_the_title_stays_while_the_page_is_paused_and_goes_once_it_is_idle(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    await play(hass, OUTSIDE, extra={"metadata": {"title": "Morning jazz"}})

    shown = {}
    for playback in ("paused", "idle"):
        await report(live_page, playback=playback)
        shown[playback] = state_of(hass, "player").attributes.get("media_title")

    assert shown == {"paused": "Morning jazz", "idle": None}


async def test_a_title_from_outside_becomes_one_line_of_at_most_200_characters(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    await play(hass, OUTSIDE, extra={"metadata": {"title": "Morning\njazz " + "z" * 300, "artist": 7}})

    (command,) = queued(hass)
    assert command["title"] == ("Morning jazz " + "z" * 300)[:200]
    # Not a text: left out.
    assert command["artist"] is None


async def test_metadata_that_is_not_a_set_of_named_fields_is_left_out(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    # A text here; a list or a number goes the same way.
    await play(hass, OUTSIDE, extra={"metadata": "Morning jazz"})

    (command,) = queued(hass)
    assert (command["command"], command["title"], command["artist"]) == ("play", None, None)


async def test_stop_clears_the_title(hass: HomeAssistant, live_page: MockHAClientWebSocket) -> None:
    await play(hass, OUTSIDE, extra={"metadata": {"title": "Morning jazz"}})
    await report(live_page, playback="playing")
    (listed_while_playing,) = (await ask(live_page, LIST_TYPE))["devices"]

    await call_player(hass, "media_stop")
    # The page has not obeyed yet and still says it plays.
    await report(live_page, playback="playing")

    (listed_after_stop,) = (await ask(live_page, LIST_TYPE))["devices"]
    assert queued(hass)[-1] == {"command": "stop"}
    assert (listed_while_playing["title"], listed_after_stop["title"]) == ("Morning jazz", None)
    assert "media_title" not in state_of(hass, "player").attributes


async def test_stop_and_a_path_on_home_assistant_leave_the_earlier_relay_token_alive(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    # Pinned as it is today, for the permissions work. devices.py says the relay
    # "only serves the address the media player was last asked to play", but a
    # token ends only with the next address played through the relay, with the
    # device going away or being forgotten, or after twelve hours. A stop, or
    # playing something of Home Assistant's own, leaves the earlier address
    # within reach of whoever has the path.
    await play(hass, OUTSIDE)
    token = queued(hass)[-1]["url"].removeprefix(f"{STREAM_URL_PREFIX}/")
    controller = controller_of(hass)

    await call_player(hass, "media_stop")
    after_the_stop = controller.stream_url(token)
    await play(hass, "/api/tts_proxy/sample.mp3")
    after_the_speech = controller.stream_url(token)

    assert (after_the_stop, after_the_speech) == (OUTSIDE, OUTSIDE)


async def test_the_player_offers_play_pause_stop_volume_and_mute_and_nothing_else(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    feature = MediaPlayerEntityFeature

    assert state_of(hass, "player").attributes["supported_features"] == (
        feature.PLAY_MEDIA | feature.PLAY | feature.PAUSE | feature.STOP | feature.VOLUME_SET | feature.VOLUME_MUTE
    )


async def test_pause_resume_mute_volume_and_stop_reach_the_page_as_commands(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    await call_player(hass, "media_pause")
    await call_player(hass, "media_play")
    await call_player(hass, "volume_mute", is_volume_muted=True)
    await call_player(hass, "volume_set", volume_level=0.4)
    await call_player(hass, "media_stop")

    assert queued(hass) == [
        {"command": "pause"},
        {"command": "resume"},
        {"command": "mute", "muted": True},
        {"command": "volume", "level": 0.4},
        {"command": "stop"},
    ]


async def test_a_volume_outside_0_to_1_is_brought_back_inside(
    hass: HomeAssistant, live_page: MockHAClientWebSocket
) -> None:
    # Home Assistant's own service refuses such a volume before it gets here;
    # this is for whatever calls the player itself.
    player = player_of(hass)

    for volume in (1.7, -0.2, 0.25):
        await player.async_set_volume_level(volume)

    assert queued(hass) == [
        {"command": "volume", "level": 1.0},
        {"command": "volume", "level": 0.0},
        {"command": "volume", "level": 0.25},
    ]


# ── The media player while the device is away ────────────────────────────────
#
# Nothing a media player is asked waits for a device that is away. That is not
# so for casaui/device/command: its commands wait in the queue today, until the
# planned rule (refuse a command for a device that is away) makes the two alike.


async def test_a_service_call_for_a_device_that_is_away_is_left_out_by_home_assistant(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    # Home Assistant does not call an unavailable entity; it only notes it in its log.
    await play(hass, OUTSIDE)
    await call_player(hass, "media_pause")

    assert queued(hass) == []


async def test_the_player_itself_refuses_every_command_while_casa_ui_is_not_open(
    hass: HomeAssistant, page: MockHAClientWebSocket
) -> None:
    player = player_of(hass)
    commands: dict[str, Callable[[], Awaitable[None]]] = {
        "play this": lambda: player.async_play_media("music", OUTSIDE),
        "resume": player.async_media_play,
        "pause": player.async_media_pause,
        "stop": player.async_media_stop,
        "volume": lambda: player.async_set_volume_level(0.5),
        "mute": lambda: player.async_mute_volume(True),
    }

    refused = {}
    for name, command in commands.items():
        try:
            await command()
        except HomeAssistantError as error:
            refused[name] = str(error)

    assert refused == dict.fromkeys(commands, "Casa UI is not open on this device.")
    assert queued(hass) == []


# ── The texts Home Assistant shows for them ──────────────────────────────────


async def test_every_entity_has_a_name_in_strings_json_and_in_each_of_the_four_languages(
    hass: HomeAssistant, page: MockHAClientWebSocket, casaui_entry: MockConfigEntry
) -> None:
    # The house mode select, the consumables' sensor and a device's six.
    entries = er.async_entries_for_config_entry(er.async_get(hass), casaui_entry.entry_id)
    keyed = sorted((entry.domain, entry.translation_key) for entry in entries if entry.translation_key)

    missing = [
        f"{file}: entity.{platform}.{key}.name"
        for file in TEXT_FILES
        for platform, key in keyed
        if not str(entity_texts(file).get(platform, {}).get(key, {}).get("name", "")).strip()
    ]

    assert missing == []
    # Only the media player goes without a key: it bears the device's own name.
    assert [entry.unique_id for entry in entries if not entry.translation_key] == [unique_id(DEVICE_ID)]


@pytest.mark.parametrize("file", TEXT_FILES)
def test_the_screen_sensor_has_a_text_for_each_thing_a_screen_can_show(file: str) -> None:
    texts = entity_texts(file)["sensor"]["device_screen"]["state"]

    assert sorted(texts) == sorted(SCREEN_STATES)
    assert [state for state, text in texts.items() if not str(text).strip()] == []
