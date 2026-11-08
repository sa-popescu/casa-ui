"""devices.py: what may be sent about a device, and what a device may say about itself.

The validators behind the websocket commands (a device id, one line of text, a
Casa UI route, a whole number, a camera stream, a WebRTC offer) and
clean_state, which keeps the seventeen things a device reports and drops the
rest. Home Assistant is needed for the import only, so no test here takes
`hass`.

The panel bridge (docs/home-assistant-panel-bridge.md) and the app
(src/services/deviceProtocol.ts) check the same shapes before the integration
does. The last section holds the integration to the numbers and the names
those two carry.
"""

from __future__ import annotations

from collections.abc import Callable
import string

import pytest
import voluptuous as vol

# Not as `devices`: that is the name of the controller's fixture in this folder.
from custom_components.casaui import devices as devices_module
from custom_components.casaui.devices import (
    ADMIN_COMMANDS,
    COMMAND_FIELDS,
    REMOTE_COMMANDS,
    _camera_stream,
    _device_id,
    _line,
    _route,
    _sdp,
    _whole,
    clean_state,
)

DEVICE = "0123456789abcdef0123456789abcdef"

# What clean_state answers for a device that said nothing it knows. The keys
# are the seventeen the bridge lets through in a state (its DEVICE_STATE_KEYS).
DEFAULTS: dict[str, object] = {
    "playback": "idle",
    "volume": None,
    "muted": False,
    "position": None,
    "duration": None,
    "audio": False,
    "visible": True,
    "page": None,
    "battery": None,
    "charging": None,
    "screen": "on",
    "app": "browser",
    "camera": "off",
    "dim": 0,
    "locked": False,
    "recovery": None,
    "version": None,
}
# A device with everything to say, each part already as clean_state keeps it.
REPORT: dict[str, object] = {
    "playback": "playing",
    "volume": 0.6,
    "muted": True,
    "position": 12.5,
    "duration": 180.0,
    "audio": True,
    "visible": False,
    "page": "/media?tab=library",
    "battery": 81.0,
    "charging": True,
    "screen": "black",
    "app": "installed",
    "camera": "live",
    "dim": 40.0,
    "locked": True,
    "recovery": True,
    "version": "1.8.0",
}
# The keys an older parent page does not let through (dim and locked came
# after 1.7.1, recovery with 1.8.0): a device under a Home Assistant page that
# was not reloaded since says only the other fourteen.
NEWER_STATE_KEYS = ("dim", "locked", "recovery")


def kept_for(key: str, said: object) -> object:
    """What clean_state keeps under `key` for a device that says `said` there."""
    return clean_state({key: said})[key]


def assert_same(kept: object, expected: object) -> None:
    """Equal, and a boolean only where one is expected.

    In Python True == 1 and False == 0. In the JSON the app reads they differ.
    """
    assert kept == expected
    assert isinstance(kept, bool) == isinstance(expected, bool)


def passes(validate: Callable[[object], object], value: object) -> bool:
    """Whether a validator lets `value` through. Any error but a refusal is raised on."""
    try:
        validate(value)
    except vol.Invalid:
        return False
    return True


# ── A device id ──────────────────────────────────────────────────────────────


def test_a_device_id_is_32_lower_case_hexadecimal_characters() -> None:
    assert _device_id(DEVICE) == DEVICE


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(DEVICE[:31], id="31 characters"),
        pytest.param(f"{DEVICE}0", id="33 characters"),
        pytest.param(DEVICE.upper(), id="capitals"),
        pytest.param(f"g{DEVICE[1:]}", id="a letter after f"),
        pytest.param(f" {DEVICE}", id="a space before it"),
        pytest.param(f"{DEVICE}\n", id="a line end after it"),
        pytest.param("", id="empty"),
        pytest.param(None, id="None"),
        # Written out it would pass, but a device id is text.
        pytest.param(int("1" * 32), id="a number of 32 digits"),
        # Digits to Python's \d and not to JavaScript's: the pattern names 0 to
        # 9, so the three sides agree.
        pytest.param("\N{FULLWIDTH DIGIT TWO}" * 32, id="digits outside ASCII"),
    ],
)
def test_anything_else_is_refused_as_a_device_id(value: object) -> None:
    with pytest.raises(vol.Invalid, match="a device id of 32 hexadecimal characters"):
        _device_id(value)


# ── One line of text: a device's name, a message ─────────────────────────────


@pytest.mark.parametrize(
    ("value", "kept"),
    [
        pytest.param("Kitchen tablet", "Kitchen tablet", id="a name"),
        pytest.param("  Kitchen tablet ", "Kitchen tablet", id="spaces around it"),
        # Trimmed before it is checked, so a line end after the text is not a second line.
        pytest.param("Tablet\n", "Tablet", id="a line end after it"),
        pytest.param("x", "x", id="one character"),
        pytest.param("x" * 60, "x" * 60, id="60 characters"),
        pytest.param(f" {'x' * 60} ", "x" * 60, id="60 characters with spaces around"),
        # The limit counts characters, not bytes.
        pytest.param("ă" * 60, "ă" * 60, id="60 letters outside ASCII"),
    ],
)
def test_a_line_of_1_to_60_characters_is_kept_trimmed(value: str, kept: str) -> None:
    assert _line(60)(value) == kept


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("", id="empty"),
        pytest.param("   ", id="only spaces"),
        pytest.param("x" * 61, id="61 characters"),
        pytest.param("Kitchen\ntablet", id="two lines"),
        pytest.param("Kitchen\ttablet", id="a tab inside"),
        # The first and the last of the control characters below a space.
        pytest.param("Kitchen\x00tablet", id="a null character inside"),
        pytest.param("Kitchen\x1ftablet", id="a unit separator inside"),
        pytest.param("Kitchen\x7ftablet", id="a delete character inside"),
        pytest.param(60, id="a number"),
        pytest.param(None, id="None"),
        pytest.param(["Kitchen tablet"], id="a list"),
    ],
)
def test_a_text_that_is_empty_too_long_or_not_one_line_is_refused(value: object) -> None:
    with pytest.raises(vol.Invalid, match="1 to 60 characters on one line"):
        _line(60)(value)


def test_a_line_is_as_long_as_the_limit_it_was_made_with() -> None:
    message_line = _line(300)

    assert message_line("x" * 300) == "x" * 300
    with pytest.raises(vol.Invalid, match="1 to 300 characters on one line"):
        message_line("x" * 301)


def test_a_separator_character_at_the_end_is_trimmed_though_the_bridge_refuses_it() -> None:
    # Python's strip() takes the four separators \x1c to \x1f for white space.
    # JavaScript's trim() does not, so the bridge and the app find a control
    # character left in this text and refuse it; only a client that talks to
    # Home Assistant directly can send it. What is kept has none either way.
    assert _line(60)("Tablet\x1f") == "Tablet"


@pytest.mark.parametrize(
    "line_end",
    [
        pytest.param("\x85", id="next line"),
        pytest.param("\N{LINE SEPARATOR}", id="line separator"),
        pytest.param("\N{PARAGRAPH SEPARATOR}", id="paragraph separator"),
    ],
)
def test_today_a_line_end_outside_ascii_passes_inside_a_line(line_end: str) -> None:
    # Known gap: each of these ends a line as \n does (str.splitlines() splits
    # there), but only \x00 to \x1f and \x7f are looked for. The bridge and the
    # app look for the same characters, so the three agree and nothing is out
    # of step; a name or a message can still be two lines to whatever shows it.
    text = f"Kitchen{line_end}tablet"

    assert _line(60)(text) == text


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("\N{ZERO WIDTH SPACE}", id="only a zero width space"),
        pytest.param("\N{ZERO WIDTH NO-BREAK SPACE}Tablet", id="a byte order mark before a name"),
    ],
)
def test_today_a_character_nobody_sees_passes_and_stays(text: str) -> None:
    # Known gap: only white space is trimmed away and only \x00 to \x1f and
    # \x7f are refused, so a name can be a zero width space and nothing else.
    # The bridge and the app pass that one too, and the list of devices then
    # shows a device without a name. The byte order mark is white space to
    # JavaScript's trim() and not to Python's strip(): the app trims a name
    # before it sends it, so only another client can leave one in.
    assert _line(60)(text) == text


def test_today_a_character_outside_the_basic_plane_counts_as_one() -> None:
    # Known difference: Python counts such a character once and JavaScript's
    # length counts it twice. The bridge and the app refuse this name as 120
    # long, and a device drops a rename that brings it, though the one who
    # sent it was answered that it went. The app cannot send it, so only a
    # client that talks to Home Assistant directly can.
    name = "\N{GRINNING FACE}" * 60

    assert _line(60)(name) == name


# ── A Casa UI route ──────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "route",
    [
        pytest.param("/", id="the first page"),
        pytest.param("/settings/health", id="a page inside a page"),
        pytest.param("/media?tab=library", id="a page with a query"),
        # Only the first two characters decide whether it leaves the site.
        pytest.param("/rooms//kitchen", id="two slashes further in"),
        pytest.param("/" + "a" * 200, id="201 characters"),
    ],
)
def test_a_casa_ui_route_passes_unchanged(route: str) -> None:
    assert _route(route) == route


@pytest.mark.parametrize(
    "value",
    [
        # Two slashes would open another site.
        pytest.param("//x", id="two slashes first"),
        # A browser reads a backslash as a slash, and drops a tab before it
        # reads the address at all: both would be two slashes to it.
        pytest.param("/\\example.test", id="a backslash"),
        pytest.param("/\t/example.test", id="a tab between two slashes"),
        pytest.param("https://example.test/media", id="an address"),
        pytest.param("/../x", id="a step up"),
        pytest.param("/media?next=a..b", id="two dots anywhere"),
        # No percent sign, so nothing refused here can be written another way.
        pytest.param("/%2e%2e/x", id="a step up written with percent signs"),
        pytest.param("media", id="no slash first"),
        pytest.param("/a b", id="a space"),
        pytest.param("/café", id="a letter outside ASCII"),
        pytest.param("/rooms/\N{FULLWIDTH DIGIT TWO}", id="a digit outside ASCII"),
        pytest.param("/media\n", id="a line end after it"),
        pytest.param("/" + "a" * 201, id="202 characters"),
        pytest.param("", id="empty"),
        pytest.param(None, id="None"),
        pytest.param(5, id="a number"),
    ],
)
def test_anything_else_is_refused_as_a_route(value: object) -> None:
    with pytest.raises(vol.Invalid, match="a Casa UI route"):
        _route(value)


# What a route may hold after its first slash. ROUTE in devices.py and
# DEVICE_ROUTE in the bridge and the app spell out the same 69 characters.
ROUTE_CHARACTERS = string.ascii_letters + string.digits + "/_?=&.-"


def test_of_the_ascii_characters_a_route_takes_its_69_and_no_other() -> None:
    # The cases above name the ones that would do harm (a backslash, a tab, a
    # percent sign). This holds the rest out too: a fragment, a colon, a tilde.
    taken = {chr(code) for code in range(128) if passes(_route, f"/a{chr(code)}b")}

    assert taken == set(ROUTE_CHARACTERS)


# ── A whole number: the dim level, the seconds of a lock ─────────────────────


@pytest.mark.parametrize(
    ("minimum", "maximum", "value"),
    [
        pytest.param(0, 90, 0, id="0 of 0 to 90"),
        pytest.param(0, 90, 40, id="40 of 0 to 90"),
        pytest.param(0, 90, 90, id="90 of 0 to 90"),
        pytest.param(5, 600, 5, id="5 of 5 to 600"),
        pytest.param(5, 600, 600, id="600 of 5 to 600"),
    ],
)
def test_a_whole_number_passes_from_the_minimum_to_the_maximum_both_included(
    minimum: int, maximum: int, value: int
) -> None:
    assert _whole(minimum, maximum)(value) == value


@pytest.mark.parametrize(
    ("minimum", "maximum", "value"),
    [
        pytest.param(0, 90, -1, id="-1 of 0 to 90"),
        pytest.param(0, 90, 91, id="91 of 0 to 90"),
        pytest.param(5, 600, 4, id="4 of 5 to 600"),
        pytest.param(5, 600, 601, id="601 of 5 to 600"),
    ],
)
def test_a_whole_number_outside_the_range_is_refused(minimum: int, maximum: int, value: int) -> None:
    with pytest.raises(vol.Invalid, match=f"a whole number from {minimum} to {maximum}"):
        _whole(minimum, maximum)(value)


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(12.5, id="a fraction"),
        # A whole number to the bridge and the app. JavaScript writes it as 40,
        # so it reaches Home Assistant as one; only another client can send 40.0.
        pytest.param(40.0, id="a float without a fraction"),
        # True is 1 and False is 0 to Python; neither is a level.
        pytest.param(True, id="True"),
        pytest.param(False, id="False"),
        pytest.param("5", id="a number as text"),
        pytest.param(None, id="None"),
    ],
)
def test_what_is_not_a_whole_number_is_refused_inside_the_range_too(value: object) -> None:
    with pytest.raises(vol.Invalid, match="a whole number from 0 to 90"):
        _whole(0, 90)(value)


# ── A device's camera: the stream it publishes into and its WebRTC offer ─────


@pytest.mark.parametrize(
    "stream",
    [
        pytest.param("tablet_camera", id="a name"),
        pytest.param("cam2", id="a name with a digit"),
        pytest.param("c", id="one character"),
        pytest.param("a" * 40, id="40 characters"),
    ],
)
def test_a_camera_stream_is_a_lower_case_name_of_at_most_40_characters(stream: str) -> None:
    assert _camera_stream(stream) == stream


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("", id="empty"),
        pytest.param("a" * 41, id="41 characters"),
        pytest.param("Tablet", id="a capital"),
        pytest.param("tablet camera", id="a space"),
        pytest.param("tablet-camera", id="a hyphen"),
        pytest.param("rtsp://192.0.2.20/1", id="an address"),
        pytest.param("cam\N{FULLWIDTH DIGIT TWO}", id="a digit outside ASCII"),
        pytest.param("tablet_camera\n", id="a line end after it"),
        # Written out it would pass, but a stream's name is text.
        pytest.param(2, id="a number"),
        pytest.param(None, id="None"),
    ],
)
def test_anything_else_is_refused_as_a_camera_stream(value: object) -> None:
    with pytest.raises(vol.Invalid, match="A stream is a short lower-case name"):
        _camera_stream(value)


@pytest.mark.parametrize(
    "offer",
    [
        pytest.param("v=0\r\no=- 1 2 IN IP4 192.0.2.10\r\n", id="a session description"),
        pytest.param("v=0" + "x" * 29_997, id="30,000 characters"),
    ],
)
def test_a_camera_offer_is_a_session_description_of_at_most_30_000_characters(offer: str) -> None:
    assert _sdp(offer) == offer


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("hello", id="not a session description"),
        pytest.param("v=1\r\n", id="another version"),
        pytest.param(" v=0\r\n", id="a space before it"),
        pytest.param("v=0" + "x" * 29_998, id="30,001 characters"),
        pytest.param("", id="empty"),
        pytest.param(None, id="None"),
        pytest.param({"type": "offer", "sdp": "v=0\r\n"}, id="the browser's own record"),
    ],
)
def test_anything_else_is_refused_as_a_camera_offer(value: object) -> None:
    with pytest.raises(vol.Invalid, match="An offer is a session description"):
        _sdp(value)


# ── What a device says about itself ──────────────────────────────────────────


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(None, id="None"),
        pytest.param([], id="a list"),
        pytest.param({}, id="an empty record"),
        pytest.param("playing", id="a text"),
        pytest.param(40, id="a number"),
    ],
)
def test_a_state_that_says_nothing_gives_the_sixteen_defaults(value: object) -> None:
    assert clean_state(value) == DEFAULTS


def test_a_full_report_is_kept_part_by_part() -> None:
    assert clean_state(dict(REPORT)) == REPORT


def test_keys_a_state_does_not_have_are_dropped() -> None:
    said = {**REPORT, "name": "Kitchen tablet", "location": "192.0.2.10", "url": "/media"}

    assert clean_state(said) == REPORT


def test_a_device_under_an_older_parent_page_is_not_dimmed_and_not_locked() -> None:
    base_state = {key: value for key, value in REPORT.items() if key not in NEWER_STATE_KEYS}

    assert clean_state(base_state) == {**REPORT, "dim": 0, "locked": False, "recovery": None}


@pytest.mark.parametrize(
    ("key", "words"),
    [
        ("playback", ("idle", "playing", "paused")),
        ("screen", ("on", "screensaver", "black", "hidden")),
        ("app", ("browser", "installed")),
        ("camera", ("off", "live", "blocked")),
    ],
    ids=["playback", "screen", "app", "camera"],
)
def test_a_word_the_state_knows_is_kept(key: str, words: tuple[str, ...]) -> None:
    assert [kept_for(key, word) for word in words] == list(words)


@pytest.mark.parametrize(
    ("key", "said", "kept"),
    [
        ("playback", "stopped", "idle"),
        ("playback", "PLAYING", "idle"),
        ("playback", ["playing"], "idle"),
        # A screen is never "off" to Casa UI: black, or the screensaver.
        ("screen", "off", "on"),
        ("screen", "Black", "on"),
        ("screen", None, "on"),
        ("screen", 1, "on"),
        ("app", "tab", "browser"),
        ("app", True, "browser"),
        ("camera", "on", "off"),
        ("camera", True, "off"),
    ],
    ids=repr,
)
def test_any_other_word_falls_back_to_the_default(key: str, said: object, kept: str) -> None:
    assert kept_for(key, said) == kept


@pytest.mark.parametrize(
    ("key", "said", "kept"),
    [
        ("volume", 0, 0),
        ("volume", 0.35, 0.35),
        ("volume", 1, 1),
        ("volume", 1.5, None),
        ("volume", -0.1, None),
        ("volume", "0.5", None),
        ("volume", True, None),
        ("position", 0, 0),
        ("position", 12.5, 12.5),
        ("position", 1_000_000, 1_000_000),
        ("position", 1_000_001, None),
        ("position", -1, None),
        ("duration", 0, 0),
        ("duration", 180, 180),
        ("duration", 1_000_000, 1_000_000),
        ("duration", 1_000_001, None),
        ("duration", "180", None),
        ("battery", 0, 0),
        ("battery", 87.5, 87.5),
        ("battery", 100, 100),
        ("battery", 101, None),
        ("battery", -1, None),
        ("battery", "87", None),
        ("battery", True, None),
        # The dim level has no "unknown": anything that is not a level is no dark layer.
        ("dim", 40, 40),
        # A fraction is a level, below one percent too.
        ("dim", 0.5, 0.5),
        ("dim", 90, 90),
        ("dim", 0, 0),
        ("dim", 91, 0),
        ("dim", -1, 0),
        ("dim", "40", 0),
        ("dim", True, 0),
        ("dim", None, 0),
        # JSON has neither, so no message brings them; they are dropped all the same.
        ("volume", float("nan"), None),
        ("position", float("inf"), None),
        ("dim", float("nan"), 0),
    ],
    # The ids tell the text "40" from the number 40.
    ids=repr,
)
def test_a_number_is_kept_only_inside_its_range(key: str, said: object, kept: float | None) -> None:
    assert_same(kept_for(key, said), kept)


@pytest.mark.parametrize("key", ["volume", "position", "duration", "battery", "dim"])
def test_a_whole_number_a_device_says_is_answered_as_a_float(key: str) -> None:
    # 1 is inside every range.
    kept = kept_for(key, 1)

    assert type(kept) is float
    assert kept == 1.0


@pytest.mark.parametrize("key", ["muted", "audio", "locked"])
@pytest.mark.parametrize(
    ("said", "kept"),
    [(True, True), (False, False), (1, False), ("true", False), (None, False)],
    ids=repr,
)
def test_muted_audio_and_locked_are_true_only_for_true(key: str, said: object, kept: bool) -> None:
    assert_same(kept_for(key, said), kept)


@pytest.mark.parametrize(
    ("said", "kept"),
    [(False, False), (True, True), (None, True), (0, True), ("no", True)],
    ids=repr,
)
def test_a_device_is_visible_unless_it_says_false(said: object, kept: bool) -> None:
    assert_same(kept_for("visible", said), kept)


@pytest.mark.parametrize(
    ("said", "kept"),
    [(True, True), (False, False), ("yes", None), (1, None), (0, None), (None, None)],
    ids=repr,
)
def test_charging_is_unknown_unless_it_is_true_or_false(said: object, kept: bool | None) -> None:
    assert_same(kept_for("charging", said), kept)


@pytest.mark.parametrize(
    ("key", "said", "kept"),
    [
        pytest.param("page", "/rooms", "/rooms", id="a page"),
        pytest.param("page", "  /rooms ", "/rooms", id="a page with spaces around"),
        # A control character becomes a space; it is not taken out.
        pytest.param("page", "/rooms\n/media\x7f?tab=radio", "/rooms /media ?tab=radio", id="control characters"),
        pytest.param("page", "\x00\n\x7f", None, id="only control characters"),
        pytest.param("page", "", None, id="an empty page"),
        pytest.param("page", 404, None, id="a number as page"),
        pytest.param("page", "p" * 201, "p" * 200, id="a page of 201 characters"),
        # Trimmed before it is cut, so the spaces take no room.
        pytest.param("page", f" {'p' * 200} ", "p" * 200, id="a page of 200 characters with spaces around"),
        pytest.param("version", "1.8.0", "1.8.0", id="a version"),
        pytest.param("version", "v" * 41, "v" * 40, id="a version of 41 characters"),
        pytest.param("version", 1.8, None, id="a number as version"),
    ],
)
def test_the_page_and_the_version_are_short_texts_on_one_line(key: str, said: object, kept: str | None) -> None:
    assert kept_for(key, said) == kept


# What a message can hold under one key: nothing, yes and no, numbers at and
# past the edges, texts, and the lists and records a state has no place for.
ANYTHING: tuple[object, ...] = (
    None,
    True,
    False,
    0,
    1,
    -1,
    0.5,
    90,
    1e300,
    10**30,
    "",
    "on",
    "playing",
    "\n",
    "x" * 500,
    [],
    ["playing"],
    {},
    {"screen": "black"},
)


@pytest.mark.parametrize("key", DEFAULTS)
def test_whatever_is_said_under_one_key_the_answer_is_a_whole_state_of_plain_values(key: str) -> None:
    # The bridge lets only plain values through. A client that talks to Home
    # Assistant directly can say anything, and its poll must still be answered.
    for said in ANYTHING:
        kept = clean_state({key: said})

        assert kept[key] is None or isinstance(kept[key], (bool, int, float, str)), f"{key}: {said!r}"
        # The seventeen keys, and nothing said under one of them reaches another.
        assert {**kept, key: DEFAULTS[key]} == DEFAULTS, f"{key}: {said!r}"


# ── The numbers and the names the bridge and the app carry too ───────────────

# DEVICE_MAX_NAME_LENGTH and the rest in src/services/deviceProtocol.ts; the
# bridge has the same numbers written out in its checks.
LIMITS = {
    "MAX_NAME_LENGTH": 60,
    "MAX_TEXT_LENGTH": 300,
    "MAX_DIM": 90,
    "MIN_LOCK_SECONDS": 5,
    "MAX_LOCK_SECONDS": 600,
    "MAX_SDP_LENGTH": 30_000,
}
# DEVICE_REMOTE_COMMANDS and the rest in src/services/deviceProtocol.ts, each in its order.
WORD_LISTS = {
    "REMOTE_COMMANDS": (
        "reload",
        "navigate",
        "message",
        "sleep",
        "wake",
        "black",
        "dim",
        "lock",
        "unlock",
        "rename",
        "camera_on",
        "camera_off",
        "recovery",
    ),
    "PLAYBACK_STATES": ("idle", "playing", "paused"),
    "SCREEN_STATES": ("on", "screensaver", "black", "hidden"),
    "APP_KINDS": ("browser", "installed"),
    "CAMERA_STATES": ("off", "live", "blocked"),
}


@pytest.mark.parametrize("name", LIMITS)
def test_a_limit_is_the_number_the_bridge_and_the_app_carry(name: str) -> None:
    assert getattr(devices_module, name) == LIMITS[name]


@pytest.mark.parametrize("name", WORD_LISTS)
def test_a_list_of_words_is_the_one_the_app_carries_in_its_order(name: str) -> None:
    assert tuple(getattr(devices_module, name)) == WORD_LISTS[name]


def test_asking_for_a_camera_is_the_one_command_for_administrators() -> None:
    assert tuple(ADMIN_COMMANDS) == ("camera_on",)


def test_dim_lock_rename_and_recovery_each_carry_one_field() -> None:
    assert COMMAND_FIELDS == {"dim": "level", "lock": "seconds", "rename": "name", "recovery": "enabled"}


def test_a_command_with_a_rule_of_its_own_is_one_that_can_be_sent() -> None:
    # A command missing from REMOTE_COMMANDS is refused before its own rule is read.
    assert set(ADMIN_COMMANDS) <= set(REMOTE_COMMANDS)
    assert set(COMMAND_FIELDS) <= set(REMOTE_COMMANDS)
