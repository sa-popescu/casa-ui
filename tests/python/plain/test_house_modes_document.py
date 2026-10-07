"""The house modes document: what is accepted, the first document, its storage.

house_modes.py is the contract the administrators' editor writes to. Every
mode, action and trigger is checked field by field, and a refusal says where
the problem is. The module also names the four modes a house starts with, and
keeps the document in one file where a write is applied only if it was based
on what is stored.

Running a mode is in test_house_modes_activation.py.
"""

from __future__ import annotations

import asyncio
import copy
from datetime import datetime, timedelta
import hashlib
import json
import logging
from typing import Any

import pytest

from casaui_plain import house_modes
from casaui_plain.house_modes import (
    HouseModesStore,
    InvalidModesError,
    ModesPermissionError,
    ModesRecord,
    default_modes_document,
    find_mode,
    find_mode_by_name,
    is_unlock_action,
    legacy_unlock_count,
    validate_modes,
    validate_modes_document,
)
from plain_fakes import ADMIN, MEMBER, FakeBackend, FakeClock

VALID = "valid"
# Where a problem is, for a document whose first mode has one action.
ACTION = "modes[0].actions[0]"
TRIGGERS = "modes[0].triggers"
LOGGER = house_modes.__name__
# When the file of an earlier start was last saved.
SAVED_BEFORE = "2026-02-27T18:30:00+00:00"
A_FINGERPRINT = "a" * 64


# ── Sample modes ─────────────────────────────────────────────────────────────


def targeted(*targets: str) -> dict[str, Any]:
    """An action's scope and targets.

    No target is the whole house, ids with a dot are entities, the rest are rooms.
    """
    if not targets:
        return {"scope": "all", "targets": []}
    return {"scope": "entities" if "." in targets[0] else "areas", "targets": list(targets)}


def lights(power: str, *targets: str, brightness: int | None = None) -> dict[str, Any]:
    return {"kind": "lights", "power": power, **targeted(*targets), "brightness": brightness}


def climate(*targets: str, hvac_mode: Any = None, temperature: Any = None) -> dict[str, Any]:
    return {"kind": "climate", **targeted(*targets), "hvac_mode": hvac_mode, "temperature": temperature}


def covers(position: str, *targets: str) -> dict[str, Any]:
    return {"kind": "covers", "position": position, **targeted(*targets)}


def media(command: str, *targets: str) -> dict[str, Any]:
    return {"kind": "media", "command": command, **targeted(*targets)}


def locks(*targets: str, command: str = "lock") -> dict[str, Any]:
    return {"kind": "locks", "command": command, **targeted(*targets)}


def run(entity: str) -> dict[str, Any]:
    return {"kind": "run", "entity": entity}


def triggers(**changes: Any) -> dict[str, Any]:
    """A mode's triggers with nothing automatic, except what `changes` says."""
    return {"away": None, "arrive": False, "time": None, "sun": None, "from_modes": [], **changes}


def mode(mode_id: str = "home", *actions: Any, **changes: Any) -> dict[str, Any]:
    """A valid mode named after its id ("away" is "Away"), with these actions."""
    return {
        "id": mode_id,
        "name": mode_id.capitalize(),
        "icon": "home",
        "actions": list(actions),
        "triggers": triggers(),
        **changes,
    }


# One valid action of every kind.
SAMPLE_ACTIONS: dict[str, dict[str, Any]] = {
    "lights": lights("on", "living_room", brightness=60),
    "climate": climate("climate.living_room", hvac_mode="heat", temperature=21.5),
    "covers": covers("close"),
    "media": media("pause"),
    "locks": locks("lock.front_door"),
    "run": run("script.leaving"),
}
# The Home Assistant domain each kind of device action switches.
DOMAINS = {"lights": "light", "climate": "climate", "covers": "cover", "media": "media_player", "locks": "lock"}


def verdict_on(document: Any, *, allow_unlock: bool = False) -> str:
    """What validate_modes_document says of a document: VALID, or the problem it names."""
    try:
        validate_modes_document(document, allow_unlock=allow_unlock)
    except InvalidModesError as problem:
        return str(problem)
    return VALID


def verdict(*modes: Any, allow_unlock: bool = False) -> str:
    """The same for a document holding these modes."""
    return verdict_on({"modes": list(modes)}, allow_unlock=allow_unlock)


def action_verdict(action: Any, *, allow_unlock: bool = False) -> str:
    """The same for a document whose only mode has this one action."""
    return verdict(mode("home", action), allow_unlock=allow_unlock)


def triggers_verdict(**changes: Any) -> str:
    """The same for a mode with these triggers, in a document that also has a mode "away"."""
    return verdict(mode("home", triggers=triggers(**changes)), mode("away"))


def canonical(value: Any) -> str:
    """The JSON a fingerprint and the size limit are computed from, written here a second time."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def stored_bytes(document: dict[str, Any]) -> int:
    return len(canonical(document).encode("utf-8"))


def fingerprint_of_modes(modes: list[dict[str, Any]]) -> str:
    return hashlib.sha256(canonical({"modes": modes}).encode("utf-8")).hexdigest()


def document_of(size: int) -> dict[str, Any]:
    """A valid document that takes exactly `size` bytes when stored.

    One mode with eight actions of fifty lights each; the ids are padded
    evenly until the document has that size.
    """
    names = [f"light.filler_{number:03}" for number in range(8 * 50)]

    def padded(padding: int) -> dict[str, Any]:
        share, rest = divmod(padding, len(names))
        ids = [name + "a" * (share + (1 if position < rest else 0)) for position, name in enumerate(names)]
        return {"modes": [mode("home", *(lights("off", *ids[start : start + 50]) for start in range(0, len(ids), 50)))]}

    return padded(size - stored_bytes(padded(0)))


# ── The first document ───────────────────────────────────────────────────────

# What home, away, night and vacation are called in the four languages Casa UI
# speaks. Written out here, so a change of the integration's own table shows.
FIRST_NAMES = {
    "ro": ["Acasă", "Plecat", "Noapte", "Vacanță"],
    "en": ["Home", "Away", "Night", "Vacation"],
    "it": ["Casa", "Fuori casa", "Notte", "Vacanza"],
    "fr": ["Maison", "Absent", "Nuit", "Vacances"],
}


@pytest.mark.parametrize(
    ("language", "spoken"),
    [
        ("ro", "ro"),
        ("en", "en"),
        ("it", "it"),
        ("fr", "fr"),
        # With a region, or in capitals, as Home Assistant may give it.
        ("fr-CA", "fr"),
        ("RO", "ro"),
        # A language Casa UI does not speak, or none at all: English.
        ("de", "en"),
        ("", "en"),
        (None, "en"),
    ],
)
def test_the_first_document_is_valid_and_named_in_the_house_s_language(language: str | None, spoken: str) -> None:
    document = default_modes_document(language)

    assert verdict_on(document) == VALID
    assert [mode["name"] for mode in document["modes"]] == FIRST_NAMES[spoken]


def test_a_house_starts_with_four_modes_each_under_its_own_icon() -> None:
    modes = default_modes_document("en")["modes"]

    assert [(mode["id"], mode["name"], mode["icon"]) for mode in modes] == [
        ("home", "Home", "home"),
        ("away", "Away", "away"),
        ("night", "Night", "night"),
        ("vacation", "Vacation", "vacation"),
    ]


def test_the_first_modes_only_turn_the_lights_off_and_pause_what_is_playing() -> None:
    actions = {mode["id"]: mode["actions"] for mode in default_modes_document("en")["modes"]}

    assert actions == {
        "home": [],
        "away": [lights("off"), media("pause")],
        "night": [lights("off")],
        "vacation": [lights("off"), media("pause")],
    }


def test_nothing_in_the_first_document_switches_by_itself() -> None:
    for first_mode in default_modes_document("en")["modes"]:
        assert first_mode["triggers"] == triggers()


def test_the_first_document_is_new_each_time_and_its_modes_share_nothing() -> None:
    document = default_modes_document("en")
    document["modes"][1]["actions"][0]["power"] = "on"
    document["modes"][1]["triggers"]["arrive"] = True

    # Away and vacation start with the same two actions, and all four with the
    # same triggers, each with its own copy: the other three are as they were.
    untouched = default_modes_document("en")["modes"]
    assert [document["modes"][position] for position in (0, 2, 3)] == [untouched[position] for position in (0, 2, 3)]
    assert untouched[1] == mode("away", lights("off"), media("pause"), icon="away")


# ── The document ─────────────────────────────────────────────────────────────


@pytest.mark.parametrize("value", [None, [], "modes", 5])
def test_a_document_that_is_not_an_object_is_refused(value: Any) -> None:
    assert verdict_on(value) == "the document must be an object"


def test_a_document_must_hold_the_modes_and_nothing_else() -> None:
    assert verdict_on({}) == "the document has the wrong fields (missing modes)"
    assert verdict_on({"modes": [mode()], "fingerprint": A_FINGERPRINT}) == (
        "the document has the wrong fields (unexpected fingerprint)"
    )
    assert verdict_on({"mode": [mode()]}) == "the document has the wrong fields (missing modes; unexpected mode)"


def test_a_document_of_64_kib_is_accepted_and_one_byte_more_is_not() -> None:
    at_the_limit = document_of(64 * 1024)

    assert stored_bytes(at_the_limit) == 65536
    assert verdict_on(at_the_limit) == VALID
    assert verdict_on(document_of(64 * 1024 + 1)) == "the document is 65537 bytes, above the 65536 byte limit"


def test_the_size_of_a_document_is_counted_in_bytes_not_in_characters() -> None:
    document = document_of(64 * 1024)

    # As many characters as before; "ă" takes two bytes where "e" took one.
    document["modes"][0]["name"] = "Homă"

    assert verdict_on(document) == "the document is 65537 bytes, above the 65536 byte limit"


def test_a_name_that_cannot_be_written_as_utf_8_is_refused() -> None:
    # Half of a surrogate pair: a text Python holds but no file can.
    assert verdict(mode(name="Night \ud83c")).startswith("the document cannot be stored as JSON: ")


def test_the_list_of_modes_can_be_checked_without_its_document() -> None:
    validate_modes([mode()])

    with pytest.raises(InvalidModesError, match="modes must be a list of 1 to 12 modes"):
        validate_modes({"modes": [mode()]})


# ── The modes ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("modes", [None, {}, "home", 4])
def test_modes_that_are_not_a_list_are_refused(modes: Any) -> None:
    assert verdict_on({"modes": modes}) == "modes must be a list of 1 to 12 modes"


def test_one_to_twelve_modes_are_accepted_and_none_or_thirteen_are_not() -> None:
    modes = [mode(f"mode_{number}") for number in range(13)]

    assert verdict(*modes[:1]) == VALID
    assert verdict(*modes[:12]) == VALID
    assert verdict() == "modes must be a list of 1 to 12 modes"
    assert verdict(*modes) == "modes must be a list of 1 to 12 modes"


@pytest.mark.parametrize("value", [None, "home", ["home"], 5])
def test_a_mode_that_is_not_an_object_is_refused(value: Any) -> None:
    assert verdict(value) == "modes[0] must be an object"


@pytest.mark.parametrize("field", ["id", "name", "icon", "actions", "triggers"])
def test_a_mode_missing_a_field_is_refused(field: str) -> None:
    incomplete = mode()
    del incomplete[field]

    assert verdict(incomplete) == f"modes[0] has the wrong fields (missing {field})"


def test_a_mode_with_a_field_of_its_own_is_refused() -> None:
    renamed = {"key": "home", "label": "Home", "glyph": "home", "steps": [], "triggers": triggers()}

    assert verdict(mode(color="#336699")) == "modes[0] has the wrong fields (unexpected color)"
    # Each list in alphabetical order, whatever order the fields came in.
    assert verdict(renamed) == (
        "modes[0] has the wrong fields (missing actions, icon, id, name; unexpected glyph, key, label, steps)"
    )


@pytest.mark.parametrize("mode_id", ["a", "0", "night_2", "a" * 32])
def test_an_id_of_lowercase_letters_digits_and_underscores_is_accepted(mode_id: str) -> None:
    assert verdict(mode(name="Night", id=mode_id)) == VALID


@pytest.mark.parametrize(
    "mode_id", ["", "a" * 33, "Night", "night-2", "night 2", "night.2", "nopți", "night\n", None, 7, ["night"]]
)
def test_any_other_id_is_refused(mode_id: Any) -> None:
    assert verdict(mode(name="Night", id=mode_id)) == "modes[0].id must be 1 to 32 of a-z, 0-9 and _"


def test_two_modes_with_the_same_id_are_refused() -> None:
    assert verdict(mode("night"), mode("night", name="Late")) == "modes[1].id repeats another mode's id"


@pytest.mark.parametrize("name", ["N", "Movie night", "Acasă", "Guests & family", "a" * 40])
def test_a_name_of_one_to_forty_characters_is_accepted(name: str) -> None:
    assert verdict(mode(name=name)) == VALID


@pytest.mark.parametrize(
    "name",
    [
        "",
        " ",
        " Night",
        "Night ",
        "Night\n",
        "a" * 41,
        "Movie\tnight",
        # The first and the last of the control characters, and the one after the letters.
        "Movie\x00night",
        "Movie\x1fnight",
        "Movie\x7fnight",
        None,
        5,
        ["Night"],
    ],
)
def test_a_name_that_is_empty_too_long_or_has_edge_spaces_or_control_characters_is_refused(name: Any) -> None:
    assert verdict(mode(name=name)) == "modes[0].name must be 1 to 40 characters without edge spaces"


@pytest.mark.parametrize(
    ("first", "second"),
    [("Night", "Night"), ("Night", "NIGHT"), ("Acasă", "ACASĂ"), ("Straße", "STRASSE")],
)
def test_two_modes_with_the_same_name_ignoring_case_are_refused(first: str, second: str) -> None:
    assert verdict(mode("one", name=first), mode("two", name=second)) == "modes[1].name repeats another mode's name"


def test_two_names_that_differ_by_an_accent_are_two_names() -> None:
    assert verdict(mode("one", name="Acasa"), mode("two", name="Acasă")) == VALID


@pytest.mark.parametrize(
    "icon", ["home", "away", "night", "vacation", "morning", "evening", "movie", "guests", "work", "eco"]
)
def test_each_of_the_ten_icons_is_accepted(icon: str) -> None:
    assert verdict(mode(icon=icon)) == VALID


@pytest.mark.parametrize("icon", ["sofa", "Home", "mdi:home", "", None, 3, ["home"]])
def test_an_icon_that_is_not_one_of_the_ten_is_refused(icon: Any) -> None:
    assert verdict(mode(icon=icon)) == (
        "modes[0].icon must be one of home, away, night, vacation, morning, evening, movie, guests, work, eco"
    )


@pytest.mark.parametrize("actions", [None, {}, "lights"])
def test_actions_that_are_not_a_list_are_refused(actions: Any) -> None:
    assert verdict(mode(actions=actions)) == "modes[0].actions must be a list of at most 30 actions"


def test_thirty_actions_are_accepted_and_thirty_one_are_not() -> None:
    actions = [run(f"scene.scene_{number}") for number in range(31)]

    assert verdict(mode("home", *actions[:30])) == VALID
    assert verdict(mode("home", *actions)) == "modes[0].actions must be a list of at most 30 actions"


def test_a_problem_names_the_mode_and_the_action_by_their_position() -> None:
    second = mode("away", lights("off"), covers("stop"))

    assert verdict(mode("home"), second) == "modes[1].actions[1].position must be open or close"
    assert verdict(mode("home"), mode("away", triggers=triggers(arrive=1))) == (
        "modes[1].triggers.arrive must be true or false"
    )


# ── An action: its kind and its fields ───────────────────────────────────────


def test_one_action_of_every_kind_makes_a_valid_mode() -> None:
    assert verdict(mode("home", *SAMPLE_ACTIONS.values())) == VALID


@pytest.mark.parametrize(
    "action", [None, "lights", ["lights"], {}, {"kind": "fans"}, {"kind": "Lights"}, {"kind": None}, {"kind": 1}]
)
def test_an_action_of_an_unknown_kind_is_refused(action: Any) -> None:
    assert action_verdict(action) == f"{ACTION}.kind must be one of lights, climate, covers, media, locks, run"


@pytest.mark.xfail(
    strict=True,
    raises=TypeError,
    reason=(
        "known defect, house_modes.py:198: the kind is looked up in a dict before it is known to be text, "
        "so a list or an object as kind raises TypeError where InvalidModesError is expected"
    ),
)
@pytest.mark.parametrize("kind", [["lights"], {"lights": True}])
def test_an_action_whose_kind_is_a_list_or_an_object_is_refused(kind: Any) -> None:
    assert action_verdict({"kind": kind}) == f"{ACTION}.kind must be one of lights, climate, covers, media, locks, run"


@pytest.mark.parametrize(
    ("kind", "field"),
    [(kind, field) for kind, action in SAMPLE_ACTIONS.items() for field in action if field != "kind"],
)
def test_an_action_missing_a_field_of_its_kind_is_refused(kind: str, field: str) -> None:
    incomplete = copy.deepcopy(SAMPLE_ACTIONS[kind])
    del incomplete[field]

    assert action_verdict(incomplete) == f"{ACTION} has the wrong fields (missing {field})"


@pytest.mark.parametrize("kind", SAMPLE_ACTIONS)
def test_an_action_with_a_field_its_kind_does_not_have_is_refused(kind: str) -> None:
    assert action_verdict({**SAMPLE_ACTIONS[kind], "delay": 5}) == f"{ACTION} has the wrong fields (unexpected delay)"


def test_a_scene_or_a_script_takes_no_targets() -> None:
    assert action_verdict({**run("scene.movie_night"), **targeted()}) == (
        f"{ACTION} has the wrong fields (unexpected scope, targets)"
    )


# ── Lights ───────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("power", ["toggle", "ON", "", None, True, 1])
def test_lights_are_turned_on_or_off_and_nothing_else(power: Any) -> None:
    assert action_verdict(lights(power)) == f"{ACTION}.power must be on or off"


@pytest.mark.parametrize("brightness", [None, 1, 60, 100])
def test_lights_are_turned_on_at_a_whole_percentage_or_as_they_were(brightness: int | None) -> None:
    assert action_verdict(lights("on", brightness=brightness)) == VALID


@pytest.mark.parametrize("brightness", [0, 101, -5, 60.0, 59.5, "60", True])
def test_a_brightness_outside_1_to_100_or_not_whole_is_refused(brightness: Any) -> None:
    assert action_verdict(lights("on", brightness=brightness)) == (
        f"{ACTION}.brightness must be a whole percentage from 1 to 100"
    )


def test_turning_lights_off_takes_no_brightness() -> None:
    assert action_verdict(lights("off")) == VALID
    assert action_verdict(lights("off", brightness=60)) == (
        f"{ACTION}.brightness must be null when turning lights off"
    )


# ── Climate ──────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("hvac_mode", ["off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"])
def test_climate_takes_each_of_the_seven_modes(hvac_mode: str) -> None:
    assert action_verdict(climate(hvac_mode=hvac_mode)) == VALID


@pytest.mark.parametrize("hvac_mode", ["eco", "Heat", "", 1, True, ["heat"]])
def test_any_other_climate_mode_is_refused(hvac_mode: Any) -> None:
    assert action_verdict(climate(hvac_mode=hvac_mode, temperature=21)) == (
        f"{ACTION}.hvac_mode must be one of off, heat, cool, heat_cool, auto, dry, fan_only"
    )


@pytest.mark.parametrize("temperature", [4, 4.0, 21, 21.5, 99.9, 100])
def test_a_temperature_from_4_to_100_is_accepted_with_or_without_a_mode(temperature: float) -> None:
    assert action_verdict(climate(temperature=temperature)) == VALID
    assert action_verdict(climate(hvac_mode="heat", temperature=temperature)) == VALID


@pytest.mark.parametrize("temperature", [3.9, 100.1, 0, -5, "21", True, float("nan"), float("inf")])
def test_a_temperature_outside_4_to_100_or_not_a_number_is_refused(temperature: Any) -> None:
    assert action_verdict(climate(hvac_mode="heat", temperature=temperature)) == (
        f"{ACTION}.temperature must be a number from 4 to 100"
    )


@pytest.mark.parametrize("temperature", [21.55, 21.25, 4.05, 99.99])
def test_a_temperature_takes_at_most_one_decimal(temperature: float) -> None:
    assert action_verdict(climate(temperature=temperature)) == f"{ACTION}.temperature takes at most one decimal"


@pytest.mark.xfail(
    strict=True,
    raises=OverflowError,
    reason=(
        "known defect, house_modes.py:152: math.isfinite() is asked about a whole number before its range is "
        "checked, so one too large for a float raises OverflowError where InvalidModesError is expected. Not "
        "reachable through Home Assistant, whose JSON parser refuses such a number before the modes see it"
    ),
)
def test_a_temperature_too_large_for_a_float_is_refused() -> None:
    assert action_verdict(climate(hvac_mode="heat", temperature=10**400)) == (
        f"{ACTION}.temperature must be a number from 4 to 100"
    )


def test_every_tenth_of_a_degree_from_4_to_100_is_accepted() -> None:
    # 961 values; a tenth such as 21.1 is not exact in binary, and must pass all the same.
    refused = [tenths / 10 for tenths in range(40, 1001) if action_verdict(climate(temperature=tenths / 10)) != VALID]

    assert refused == []


def test_a_temperature_within_a_millionth_of_a_tenth_counts_as_that_tenth() -> None:
    # The room a rounding error gets, and no more: a thousandth off is refused.
    assert action_verdict(climate(temperature=21.1 + 1e-9)) == VALID
    assert action_verdict(climate(temperature=21.101)) == f"{ACTION}.temperature takes at most one decimal"


def test_turning_climate_off_takes_no_temperature() -> None:
    assert action_verdict(climate(hvac_mode="off", temperature=21)) == (
        f"{ACTION}.temperature must be null when turning climate off"
    )


def test_a_climate_action_that_sets_nothing_is_refused() -> None:
    assert action_verdict(climate()) == f"{ACTION} must set a mode, a temperature or both"


# ── Covers, media, locks, scenes and scripts ─────────────────────────────────


@pytest.mark.parametrize("position", ["open", "close"])
def test_covers_are_opened_or_closed(position: str) -> None:
    assert action_verdict(covers(position)) == VALID


@pytest.mark.parametrize("position", ["stop", "closed", "50", "", None, True])
def test_any_other_cover_position_is_refused(position: Any) -> None:
    assert action_verdict(covers(position)) == f"{ACTION}.position must be open or close"


@pytest.mark.parametrize("command", ["pause", "turn_off"])
def test_media_is_paused_or_turned_off(command: str) -> None:
    assert action_verdict(media(command)) == VALID


@pytest.mark.parametrize("command", ["play", "turn_on", "stop", "", None])
def test_any_other_media_command_is_refused(command: Any) -> None:
    assert action_verdict(media(command)) == f"{ACTION}.command must be pause or turn_off"


def test_a_mode_locks_and_never_unlocks() -> None:
    assert action_verdict(locks()) == VALID
    assert action_verdict(locks(command="unlock")) == f"{ACTION}.command must be lock: house modes never unlock"


def test_an_unlock_is_only_let_through_when_reading_an_older_document() -> None:
    assert action_verdict(locks(command="unlock"), allow_unlock=True) == VALID
    assert action_verdict(locks("lock.front_door", command="unlock"), allow_unlock=True) == VALID


@pytest.mark.parametrize("command", ["open", "toggle", "", None])
@pytest.mark.parametrize("allow_unlock", [False, True])
def test_any_other_lock_command_is_refused_older_document_or_not(command: Any, allow_unlock: bool) -> None:
    assert action_verdict(locks(command=command), allow_unlock=allow_unlock) == (
        f"{ACTION}.command must be lock: house modes never unlock"
    )


@pytest.mark.parametrize("entity", ["scene.movie_night", "script.leaving", "script.a"])
def test_a_scene_or_a_script_can_be_run(entity: str) -> None:
    assert action_verdict(run(entity)) == VALID


@pytest.mark.parametrize(
    "entity",
    [
        "light.hall",
        "automation.morning",
        "scene",
        "scene.",
        "Scene.Movie_Night",
        "scene.movie night",
        "scene.movie_night\n",
        "",
        None,
        5,
        ["scene.movie_night"],
    ],
)
def test_anything_else_cannot_be_run(entity: Any) -> None:
    assert action_verdict(run(entity)) == f"{ACTION}.entity must be a scene or a script"


# ── Where an action reaches: the house, rooms or named devices ───────────────


@pytest.mark.parametrize("scope", ["house", "ALL", "area", "", None, ["all"]])
def test_an_unknown_scope_is_refused(scope: Any) -> None:
    assert action_verdict({**lights("off"), "scope": scope}) == f"{ACTION}.scope must be one of all, areas, entities"


@pytest.mark.parametrize("targets", [None, "hall", {"hall": True}, [5], ["hall", None]])
def test_targets_that_are_not_a_list_of_ids_are_refused(targets: Any) -> None:
    assert action_verdict({**lights("off"), "scope": "areas", "targets": targets}) == (
        f"{ACTION}.targets must be a list of ids"
    )


def test_an_action_that_names_an_id_twice_is_refused() -> None:
    assert action_verdict(lights("off", "hall", "bedroom", "hall")) == f"{ACTION}.targets repeats an id"


def test_an_action_for_the_whole_house_names_nothing() -> None:
    assert action_verdict({**lights("off"), "targets": ["hall"]}) == f"{ACTION}.targets must be empty for scope all"


@pytest.mark.parametrize(("scope", "prefix"), [("areas", "room_"), ("entities", "light.lamp_")])
def test_an_action_for_rooms_or_devices_names_one_to_fifty_of_them(scope: str, prefix: str) -> None:
    ids = [f"{prefix}{number}" for number in range(51)]

    def naming(targets: list[str]) -> str:
        return action_verdict({**lights("off"), "scope": scope, "targets": targets})

    assert naming(ids[:1]) == VALID
    assert naming(ids[:50]) == VALID
    assert naming([]) == f"{ACTION}.targets must name 1 to 50 ids"
    assert naming(ids) == f"{ACTION}.targets must name 1 to 50 ids"


@pytest.mark.parametrize("area", ["hall", "0", "Living-Room_2", "a" * 64])
def test_an_area_id_of_letters_digits_dashes_and_underscores_is_accepted(area: str) -> None:
    assert action_verdict({**lights("off"), "scope": "areas", "targets": [area]}) == VALID


@pytest.mark.parametrize("area", ["", "a" * 65, "living room", "living.room", "bucătărie", "hall\n"])
def test_any_other_area_id_is_refused(area: str) -> None:
    assert action_verdict({**lights("off"), "scope": "areas", "targets": [area]}) == (
        f"{ACTION}.targets holds an invalid area id"
    )


@pytest.mark.parametrize(("kind", "domain"), list(DOMAINS.items()))
def test_an_action_on_named_devices_takes_entities_of_its_own_domain_only(kind: str, domain: str) -> None:
    def named(*entities: str) -> dict[str, Any]:
        return {**SAMPLE_ACTIONS[kind], "scope": "entities", "targets": list(entities)}

    assert action_verdict(named(f"{domain}.bedroom")) == VALID
    # A light among the cover targets, and so on for every pair of domains.
    for other in [*DOMAINS.values(), "switch", "scene"]:
        if other != domain:
            assert action_verdict(named(f"{domain}.bedroom", f"{other}.bedroom")) == (
                f"{ACTION}.targets must be {domain} entities"
            )


@pytest.mark.parametrize(
    "entity",
    [
        "light",
        "light.",
        ".hall",
        "Light.Hall",
        "light.hall lamp",
        "light.hall.lamp",
        "light.hall\n",
        "light." + "a" * 191,
    ],
)
def test_a_target_that_is_not_an_entity_id_is_refused(entity: str) -> None:
    assert action_verdict({**lights("off"), "scope": "entities", "targets": [entity]}) == (
        f"{ACTION}.targets must be light entities"
    )


def test_an_entity_id_as_long_as_home_assistant_allows_is_accepted() -> None:
    assert action_verdict(lights("off", "light." + "a" * 190)) == VALID


# ── Triggers ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("value", [None, [], "away", True])
def test_triggers_that_are_not_an_object_are_refused(value: Any) -> None:
    assert verdict(mode(triggers=value)) == f"{TRIGGERS} must be an object"


@pytest.mark.parametrize("field", ["away", "arrive", "time", "sun", "from_modes"])
def test_triggers_missing_a_field_are_refused(field: str) -> None:
    incomplete = triggers()
    del incomplete[field]

    assert verdict(mode(triggers=incomplete)) == f"{TRIGGERS} has the wrong fields (missing {field})"


def test_triggers_with_a_field_of_their_own_are_refused() -> None:
    assert triggers_verdict(zone="work") == f"{TRIGGERS} has the wrong fields (unexpected zone)"


@pytest.mark.parametrize("minutes", [0, 1, 10, 720])
def test_a_mode_may_start_once_everyone_has_been_away_for_up_to_twelve_hours(minutes: int) -> None:
    assert triggers_verdict(away={"minutes": minutes}) == VALID


@pytest.mark.parametrize("minutes", [-1, 721, 10.0, "10", None, True])
def test_away_minutes_outside_0_to_720_or_not_whole_are_refused(minutes: Any) -> None:
    assert triggers_verdict(away={"minutes": minutes}) == f"{TRIGGERS}.away.minutes must be 0 to 720"


@pytest.mark.parametrize("away", [10, "10", True, False, [10]])
def test_an_away_trigger_that_is_not_an_object_is_refused(away: Any) -> None:
    assert triggers_verdict(away=away) == f"{TRIGGERS}.away must be an object"


def test_an_away_trigger_holds_its_minutes_and_nothing_else() -> None:
    assert triggers_verdict(away={}) == f"{TRIGGERS}.away has the wrong fields (missing minutes)"
    assert triggers_verdict(away={"minutes": 10, "hours": 1}) == (
        f"{TRIGGERS}.away has the wrong fields (unexpected hours)"
    )


def test_a_mode_may_start_when_the_first_person_comes_home() -> None:
    assert triggers_verdict(arrive=True) == VALID
    assert triggers_verdict(arrive=False) == VALID


@pytest.mark.parametrize("arrive", [1, 0, "true", None])
def test_an_arrive_trigger_that_is_not_true_or_false_is_refused(arrive: Any) -> None:
    assert triggers_verdict(arrive=arrive) == f"{TRIGGERS}.arrive must be true or false"


@pytest.mark.parametrize("moment", ["00:00", "07:05", "19:30", "23:59"])
def test_a_mode_may_start_at_a_time_of_day(moment: str) -> None:
    assert triggers_verdict(time=moment) == VALID


@pytest.mark.parametrize(
    "moment", ["24:00", "23:60", "7:05", "07:5", "07:05:00", "0705", "07.05", "", "07:05\n", 705, True, ["07:05"]]
)
def test_a_time_that_is_not_hh_mm_is_refused(moment: Any) -> None:
    assert triggers_verdict(time=moment) == f"{TRIGGERS}.time must be HH:MM"


@pytest.mark.parametrize("event", ["sunset", "sunrise"])
@pytest.mark.parametrize("offset", [-180, 0, 180])
def test_a_mode_may_start_up_to_three_hours_around_sunset_or_sunrise(event: str, offset: int) -> None:
    assert triggers_verdict(sun={"event": event, "offset": offset}) == VALID


@pytest.mark.parametrize("event", ["noon", "Sunset", "", None])
def test_any_other_sun_event_is_refused(event: Any) -> None:
    assert triggers_verdict(sun={"event": event, "offset": 0}) == f"{TRIGGERS}.sun.event must be sunset or sunrise"


@pytest.mark.parametrize("offset", [-181, 181, 30.0, "30", None, True])
def test_a_sun_offset_outside_three_hours_or_not_whole_is_refused(offset: Any) -> None:
    assert triggers_verdict(sun={"event": "sunset", "offset": offset}) == (
        f"{TRIGGERS}.sun.offset must be -180 to 180 minutes"
    )


@pytest.mark.parametrize("sun", ["sunset", 30, True, ["sunset", 30]])
def test_a_sun_trigger_that_is_not_an_object_is_refused(sun: Any) -> None:
    assert triggers_verdict(sun=sun) == f"{TRIGGERS}.sun must be an object"


def test_a_sun_trigger_holds_its_event_and_offset_and_nothing_else() -> None:
    assert triggers_verdict(sun={"event": "sunset"}) == f"{TRIGGERS}.sun has the wrong fields (missing offset)"
    assert triggers_verdict(sun={"event": "sunset", "offset": 0, "zone": "home"}) == (
        f"{TRIGGERS}.sun has the wrong fields (unexpected zone)"
    )


def test_a_mode_may_start_by_itself_only_from_other_modes_of_the_document() -> None:
    # Night comes later in the list than the mode that names it.
    limited = mode("home", triggers=triggers(arrive=True, from_modes=["night", "away"]))

    assert verdict(limited, mode("away"), mode("night")) == VALID


@pytest.mark.parametrize(
    "from_modes",
    [
        pytest.param(["home"], id="itself"),
        pytest.param(["vacation"], id="a mode the document does not have"),
        pytest.param(["Away"], id="a name where an id belongs"),
        pytest.param(["away", 5], id="a number"),
        pytest.param([None], id="nothing"),
    ],
)
def test_from_modes_naming_itself_or_no_mode_of_the_document_is_refused(from_modes: list[Any]) -> None:
    assert triggers_verdict(from_modes=from_modes) == f"{TRIGGERS}.from_modes must name other modes of this document"


def test_from_modes_naming_a_mode_twice_is_refused() -> None:
    assert triggers_verdict(from_modes=["away", "away"]) == f"{TRIGGERS}.from_modes repeats a mode"


@pytest.mark.parametrize(
    "from_modes",
    [None, "away", {"away": True}, pytest.param([f"mode_{number}" for number in range(13)], id="thirteen ids")],
)
def test_from_modes_that_is_not_a_list_of_at_most_twelve_is_refused(from_modes: Any) -> None:
    assert triggers_verdict(from_modes=from_modes) == f"{TRIGGERS}.from_modes must be a list of mode ids"


@pytest.mark.xfail(
    strict=True,
    raises=TypeError,
    reason=(
        "known defect, house_modes.py:275: from_modes is put in a set before its entries are known to be text, "
        "so a list or an object among them raises TypeError where InvalidModesError is expected"
    ),
)
@pytest.mark.parametrize("entry", [["away"], {"id": "away"}])
def test_from_modes_holding_a_list_or_an_object_is_refused(entry: Any) -> None:
    assert triggers_verdict(from_modes=[entry]) == f"{TRIGGERS}.from_modes must name other modes of this document"


# ── Looking into a document ──────────────────────────────────────────────────


def test_an_unlock_action_is_told_from_every_other() -> None:
    assert is_unlock_action(locks(command="unlock")) is True
    assert is_unlock_action(locks()) is False
    assert is_unlock_action({**media("pause"), "command": "unlock"}) is False


def test_the_unlock_actions_of_an_older_document_are_counted() -> None:
    older = {
        "modes": [
            mode("home", locks(command="unlock"), lights("on")),
            mode("away", locks(), locks("lock.front_door", command="unlock")),
        ]
    }

    assert legacy_unlock_count(older) == 2
    assert legacy_unlock_count(default_modes_document("en")) == 0


def test_a_mode_is_found_by_its_id() -> None:
    document = default_modes_document("ro")

    assert find_mode(document, "night") == document["modes"][2]
    assert find_mode(document, "Night") is None
    assert find_mode(document, "Noapte") is None


def test_a_mode_is_found_by_its_name_ignoring_case_and_edge_spaces() -> None:
    document = default_modes_document("ro")

    assert find_mode_by_name(document, "  VACANȚĂ ") == document["modes"][3]
    # Neither its id nor the start of its name.
    assert find_mode_by_name(document, "vacation") is None
    assert find_mode_by_name(document, "Vacan") is None
    # Case is ignored the way two names are told apart when saved: "ß" is "ss".
    street = {"modes": [mode("street", name="Straße")]}
    assert find_mode_by_name(street, "STRASSE") == street["modes"][0]


# ── Storage ──────────────────────────────────────────────────────────────────


def new_store(stored: Any = None, *, language: str | None = "en") -> tuple[HouseModesStore, FakeBackend, FakeClock]:
    """A store over a file holding `stored` (None: no file yet), with its file and its clock."""
    backend = FakeBackend(stored)
    clock = FakeClock()
    return HouseModesStore(backend, language=lambda: language, clock=clock.iso), backend, clock


def saved_file(*modes: dict[str, Any], **fields: Any) -> dict[str, Any]:
    """The file as an earlier start left it: revision 7, the house in no mode."""
    return {
        "value": {"modes": list(modes)},
        "revision": 7,
        "updated_at": SAVED_BEFORE,
        "updated_by": ADMIN.id,
        "active": {"mode_id": None, "last_activation": None},
        **fields,
    }


class SlowBackend(FakeBackend):
    """A file whose reads and saves let other tasks run meanwhile, as a real one does."""

    async def async_load(self) -> Any:
        await asyncio.sleep(0)
        return await super().async_load()

    async def async_save(self, data: dict[str, Any]) -> None:
        await asyncio.sleep(0)
        await super().async_save(data)


async def test_the_first_read_creates_the_first_modes_at_revision_1(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO, logger=LOGGER)
    store, backend, _clock = new_store(language="ro")
    first = default_modes_document("ro")

    record = await store.async_read()

    assert record == ModesRecord(
        value=first,
        revision=1,
        updated_at="2026-03-02T09:00:00+00:00",
        updated_by=None,
        fingerprint=fingerprint_of_modes(first["modes"]),
        active_mode=None,
        last_activation=None,
    )
    assert backend.saves == [
        {
            "value": first,
            "revision": 1,
            "updated_at": "2026-03-02T09:00:00+00:00",
            "updated_by": None,
            "active": {"mode_id": None, "last_activation": None},
        }
    ]
    assert [entry.getMessage() for entry in caplog.records if entry.name == LOGGER] == [
        "Created the default Casa UI house modes"
    ]


async def test_a_store_told_nothing_of_the_language_starts_in_english() -> None:
    backend = FakeBackend()

    record = await HouseModesStore(backend).async_read()

    assert [mode["name"] for mode in record.value["modes"]] == ["Home", "Away", "Night", "Vacation"]
    # The real clock: when it was created, as a time in UTC. Which time is not looked at.
    assert record.updated_at is not None
    assert datetime.fromisoformat(record.updated_at).utcoffset() == timedelta(0)


async def test_the_file_is_read_once_and_the_record_kept() -> None:
    store, backend, _clock = new_store()
    assert store.cached is None

    first = await store.async_read()
    second = await store.async_read()

    assert second is first
    assert store.cached is first
    assert (backend.loads, len(backend.saves)) == (1, 1)


async def test_a_saved_file_is_read_as_it_was_saved_and_not_written_again() -> None:
    activation = {"mode_id": "night", "status": "ok"}
    modes = [mode("home"), mode("night", lights("off"))]
    store, backend, _clock = new_store(
        saved_file(*modes, active={"mode_id": "night", "last_activation": activation})
    )

    record = await store.async_read()

    assert record == ModesRecord(
        value={"modes": modes},
        revision=7,
        updated_at=SAVED_BEFORE,
        updated_by=ADMIN.id,
        fingerprint=fingerprint_of_modes(modes),
        active_mode="night",
        last_activation=activation,
    )
    assert backend.saves == []


async def test_a_file_holding_only_the_modes_is_read_at_revision_0() -> None:
    store, _backend, _clock = new_store({"value": {"modes": [mode("home")]}})

    record = await store.async_read()

    assert (record.revision, record.updated_at, record.updated_by) == (0, None, None)
    assert (record.active_mode, record.last_activation) == (None, None)


@pytest.mark.parametrize(
    ("change", "field"),
    [
        pytest.param({"revision": None}, "revision", id="no revision"),
        pytest.param({"revision": -1}, "revision", id="a revision below zero"),
        pytest.param({"revision": "7"}, "revision", id="a revision as text"),
        pytest.param({"revision": 7.0}, "revision", id="a revision with a decimal"),
        pytest.param({"revision": True}, "revision", id="a revision of true"),
        pytest.param({"updated_at": 1772442000}, "updated_at", id="a time as a number"),
        pytest.param({"updated_by": ["user-alex"]}, "updated_by", id="a list of users"),
        pytest.param({"active": "night"}, "active_mode", id="the active mode as text"),
        pytest.param({"active": {"mode_id": "movie"}}, "active_mode", id="an active mode the document lacks"),
        pytest.param({"active": {"mode_id": 5}}, "active_mode", id="an active mode as a number"),
        pytest.param(
            {"active": {"mode_id": "night", "last_activation": "ok"}}, "last_activation", id="a result as text"
        ),
    ],
)
async def test_a_field_of_the_file_that_makes_no_sense_is_read_as_empty(change: dict[str, Any], field: str) -> None:
    modes = [mode("home"), mode("night")]
    store, _backend, _clock = new_store(saved_file(*modes, **change))

    record = await store.async_read()

    assert getattr(record, field) == (0 if field == "revision" else None)
    assert record.value == {"modes": modes}


@pytest.mark.parametrize(
    ("file", "problem"),
    [
        pytest.param("modes", "the stored house modes file is damaged", id="text"),
        pytest.param([], "the stored house modes file is damaged", id="a list"),
        pytest.param({}, "the stored house modes are damaged: the document must be an object", id="no value"),
        pytest.param(
            {"value": {"modes": []}},
            "the stored house modes are damaged: modes must be a list of 1 to 12 modes",
            id="no modes",
        ),
        pytest.param(
            saved_file(mode("home"), mode("home", name="Other")),
            "the stored house modes are damaged: modes[1].id repeats another mode's id",
            id="two modes with one id",
        ),
    ],
)
async def test_a_damaged_file_is_refused_and_left_as_it_is(file: Any, problem: str) -> None:
    store, backend, _clock = new_store(file)

    with pytest.raises(InvalidModesError) as refusal:
        await store.async_read()

    assert str(refusal.value) == problem
    # Never replaced by the first modes: an administrator has to look at it.
    assert backend.saves == []
    assert backend.stored == file
    assert store.cached is None


@pytest.mark.xfail(
    strict=True,
    raises=TypeError,
    reason=(
        "known defect, house_modes.py:198: a stored action whose kind is a list raises TypeError, which "
        "neither the store nor modes.py's async_start catches, so the entry's setup would fail on it"
    ),
)
async def test_a_file_whose_action_kind_is_a_list_is_refused_as_damaged() -> None:
    store, _backend, _clock = new_store(saved_file(mode("home", {"kind": ["lights"]})))

    with pytest.raises(InvalidModesError, match="the stored house modes are damaged"):
        await store.async_read()


async def test_a_repaired_file_is_read_without_a_restart() -> None:
    store, backend, _clock = new_store({"value": None})
    with pytest.raises(InvalidModesError):
        await store.async_read()

    backend.stored = saved_file(mode("home"))
    record = await store.async_read()

    assert (record.revision, backend.loads) == (7, 2)


async def test_a_write_over_a_damaged_file_is_refused_too() -> None:
    store, backend, _clock = new_store({"value": None})

    with pytest.raises(InvalidModesError, match="the stored house modes are damaged"):
        await store.async_write([mode("home")], A_FINGERPRINT, ADMIN)

    assert backend.saves == []


async def test_only_an_administrator_changes_the_modes_and_nothing_is_read_for_anyone_else() -> None:
    store, backend, _clock = new_store()

    with pytest.raises(ModesPermissionError) as refusal:
        await store.async_write([mode("home")], A_FINGERPRINT, MEMBER)

    assert str(refusal.value) == "Unauthorized: only a Home Assistant administrator can change the house modes."
    assert (backend.loads, backend.saves) == (0, [])


async def test_a_user_who_does_not_say_whether_they_are_an_administrator_is_not_one() -> None:
    store, backend, _clock = new_store()

    with pytest.raises(ModesPermissionError):
        await store.async_write([mode("home")], A_FINGERPRINT, object())  # type: ignore[arg-type]

    assert backend.loads == 0


async def test_who_asks_is_checked_before_what_they_ask() -> None:
    store, _backend, _clock = new_store()

    with pytest.raises(ModesPermissionError):
        await store.async_write("not modes at all", None, MEMBER)


async def test_modes_that_are_not_valid_are_refused_before_anything_is_read() -> None:
    store, backend, _clock = new_store()

    with pytest.raises(InvalidModesError, match="modes must be a list of 1 to 12 modes"):
        await store.async_write([], A_FINGERPRINT, ADMIN)

    assert (backend.loads, backend.saves) == (0, [])


async def test_modes_above_64_kib_are_refused_before_anything_is_read() -> None:
    # The size belongs to the document, not to the list of modes: a write is held to it too.
    store, backend, _clock = new_store()
    too_large = document_of(64 * 1024 + 1)["modes"]

    with pytest.raises(InvalidModesError, match="the document is 65537 bytes, above the 65536 byte limit"):
        await store.async_write(too_large, A_FINGERPRINT, ADMIN)

    assert (backend.loads, backend.saves) == (0, [])


async def test_a_write_based_on_what_is_stored_is_saved_as_the_next_revision() -> None:
    store, backend, clock = new_store()
    seeded = await store.async_read()
    modes = [mode("home"), mode("movie", lights("off", "living_room"), icon="movie")]
    clock.advance(60)

    outcome = await store.async_write(modes, seeded.fingerprint, ADMIN)

    assert outcome.status == "saved"
    assert outcome.record == ModesRecord(
        value={"modes": modes},
        revision=2,
        updated_at="2026-03-02T09:01:00+00:00",
        updated_by=ADMIN.id,
        fingerprint=fingerprint_of_modes(modes),
        active_mode=None,
        last_activation=None,
    )
    assert backend.saves[-1] == {
        "value": {"modes": modes},
        "revision": 2,
        "updated_at": "2026-03-02T09:01:00+00:00",
        "updated_by": ADMIN.id,
        "active": {"mode_id": None, "last_activation": None},
    }
    assert store.cached is outcome.record


async def test_a_write_based_on_an_older_document_is_a_conflict_and_saves_nothing() -> None:
    store, backend, _clock = new_store()
    seeded = await store.async_read()
    current = (await store.async_write([mode("home")], seeded.fingerprint, ADMIN)).record

    # Someone else's editor still holds the first modes.
    outcome = await store.async_write([mode("night")], seeded.fingerprint, ADMIN)

    assert outcome.status == "conflict"
    # The answer carries what is stored, so the editor can show it.
    assert outcome.record is current
    assert [save["revision"] for save in backend.saves] == [1, 2]
    assert store.cached is current


@pytest.mark.parametrize("fingerprint", [None, "", A_FINGERPRINT])
async def test_a_write_that_names_no_fingerprint_or_an_unknown_one_is_a_conflict_too(fingerprint: str | None) -> None:
    store, backend, _clock = new_store()
    seeded = await store.async_read()

    outcome = await store.async_write([mode("night")], fingerprint, ADMIN)

    assert (outcome.status, outcome.record) == ("conflict", seeded)
    assert len(backend.saves) == 1


async def test_the_fingerprint_does_not_depend_on_the_order_of_the_keys() -> None:
    store, _backend, _clock = new_store()
    seeded = await store.async_read()
    night = mode("night", lights("off"))
    backwards = dict(reversed(night.items()))

    outcome = await store.async_write([backwards], seeded.fingerprint, ADMIN)

    assert list(backwards) != list(night)
    assert outcome.record.fingerprint == fingerprint_of_modes([night])


async def test_the_store_keeps_its_own_copy_of_what_was_written() -> None:
    store, _backend, _clock = new_store()
    seeded = await store.async_read()
    modes = [mode("night", lights("off"))]
    outcome = await store.async_write(modes, seeded.fingerprint, ADMIN)

    modes[0]["actions"][0]["power"] = "on"
    modes.append(mode("movie"))

    # The record, not the file: the fake file copies what it is given, so it could not show this.
    assert outcome.record.value == {"modes": [mode("night", lights("off"))]}


async def test_a_snapshot_is_what_the_commands_answer_with_and_is_a_copy() -> None:
    store, _backend, _clock = new_store(
        saved_file(mode("home"), active={"mode_id": "home", "last_activation": {"status": "ok", "failures": []}})
    )
    record = await store.async_read()

    snapshot = record.snapshot("select.house_mode")
    snapshot["modes"][0]["name"] = "Changed"
    snapshot["last_activation"]["failures"].append("changed")

    # Everyone signed in reads it, so it does not say who saved the modes.
    assert record.snapshot("select.house_mode") == {
        "modes": [mode("home")],
        "fingerprint": fingerprint_of_modes([mode("home")]),
        "revision": 7,
        "updated_at": SAVED_BEFORE,
        "active_mode": "home",
        "last_activation": {"status": "ok", "failures": []},
        "entity_id": "select.house_mode",
    }
    assert record.snapshot(None)["entity_id"] is None


async def test_a_save_keeps_the_active_mode_while_that_mode_still_exists() -> None:
    store, backend, _clock = new_store(
        saved_file(mode("home"), mode("night"), active={"mode_id": "night", "last_activation": None})
    )
    stored = await store.async_read()

    outcome = await store.async_write([mode("night", lights("off")), mode("away")], stored.fingerprint, ADMIN)

    assert outcome.record.active_mode == "night"
    assert backend.saves[-1]["active"]["mode_id"] == "night"


async def test_a_save_drops_an_active_mode_that_no_longer_exists() -> None:
    activation = {"mode_id": "night", "status": "ok"}
    store, backend, _clock = new_store(
        saved_file(mode("home"), mode("night"), active={"mode_id": "night", "last_activation": activation})
    )
    stored = await store.async_read()

    outcome = await store.async_write([mode("home")], stored.fingerprint, ADMIN)

    assert outcome.record.active_mode is None
    # What ran last is kept as it was, though it names a mode that is gone.
    assert backend.saves[-1]["active"] == {"mode_id": None, "last_activation": activation}


async def test_an_older_file_that_unlocks_is_read_with_a_warning(caplog: pytest.LogCaptureFixture) -> None:
    older = [mode("home", locks(command="unlock")), mode("away", locks())]
    store, backend, _clock = new_store(saved_file(*older))

    record = await store.async_read()

    assert record.value == {"modes": older}
    assert backend.saves == []
    assert [entry.getMessage() for entry in caplog.records if entry.name == LOGGER] == [
        "The stored house modes hold 1 unlock action(s); house modes no longer unlock, so they are "
        "skipped until an administrator removes them in Casa UI"
    ]


async def test_an_older_file_that_unlocks_is_refused_when_saved_again_until_the_unlock_is_gone() -> None:
    older = [mode("home", locks(command="unlock")), mode("away", locks())]
    store, backend, _clock = new_store(saved_file(*older))
    stored = await store.async_read()

    with pytest.raises(InvalidModesError, match="house modes never unlock"):
        await store.async_write(older, stored.fingerprint, ADMIN)
    assert backend.saves == []

    outcome = await store.async_write([mode("home"), mode("away", locks())], stored.fingerprint, ADMIN)
    assert (outcome.status, outcome.record.revision) == ("saved", 8)


async def test_the_mode_the_house_is_in_is_saved_without_a_new_revision() -> None:
    store, backend, _clock = new_store(saved_file(mode("home"), mode("away")))
    stored = await store.async_read()
    activation = {"mode_id": "away", "status": "ok", "failures": []}

    record = await store.async_set_active("away", activation)
    activation["failures"].append("changed afterwards")

    assert (record.active_mode, record.last_activation) == ("away", {"mode_id": "away", "status": "ok", "failures": []})
    # The modes did not change, so an editor that read them before can still save.
    assert (record.revision, record.fingerprint, record.updated_at) == (7, stored.fingerprint, SAVED_BEFORE)
    assert backend.saves == [
        saved_file(
            mode("home"),
            mode("away"),
            active={"mode_id": "away", "last_activation": {"mode_id": "away", "status": "ok", "failures": []}},
        )
    ]
    assert store.cached is record


async def test_a_save_that_fails_leaves_the_modes_as_they_were() -> None:
    store, backend, _clock = new_store()
    seeded = await store.async_read()
    backend.save_error = OSError("the disk is full")

    with pytest.raises(OSError, match="the disk is full"):
        await store.async_write([mode("night")], seeded.fingerprint, ADMIN)
    assert store.cached is seeded

    # The same write goes through once the disk has room: nothing moved meanwhile.
    backend.save_error = None
    outcome = await store.async_write([mode("night")], seeded.fingerprint, ADMIN)
    assert (outcome.status, outcome.record.revision) == ("saved", 2)


async def test_the_first_modes_are_created_at_the_next_read_if_their_save_failed() -> None:
    store, backend, _clock = new_store()
    backend.save_error = OSError("the disk is full")

    with pytest.raises(OSError, match="the disk is full"):
        await store.async_read()
    assert store.cached is None

    backend.save_error = None
    record = await store.async_read()
    assert (record.revision, backend.loads, len(backend.saves)) == (1, 2, 1)


async def test_two_first_reads_at_once_create_the_first_modes_once() -> None:
    backend = SlowBackend()
    store = HouseModesStore(backend, language=lambda: "en", clock=FakeClock().iso)

    first, second = await asyncio.gather(store.async_read(), store.async_read())

    assert second is first
    assert (backend.loads, len(backend.saves)) == (1, 1)


async def test_of_two_writes_based_on_the_same_modes_the_first_is_saved_and_the_second_conflicts() -> None:
    backend = SlowBackend()
    store = HouseModesStore(backend, language=lambda: "en", clock=FakeClock().iso)
    seeded = await store.async_read()

    first, second = await asyncio.gather(
        store.async_write([mode("night")], seeded.fingerprint, ADMIN),
        store.async_write([mode("movie")], seeded.fingerprint, ADMIN),
    )

    assert (first.status, second.status) == ("saved", "conflict")
    assert second.record is first.record
    assert [save["value"]["modes"][0]["id"] for save in backend.saves[1:]] == ["night"]


@pytest.mark.parametrize("the_write_goes_first", [True, False])
async def test_new_modes_and_a_change_of_mode_at_once_do_not_undo_each_other(the_write_goes_first: bool) -> None:
    # An administrator saves the modes while a mode is being activated.
    backend = SlowBackend(saved_file(mode("home"), mode("away")))
    store = HouseModesStore(backend, language=lambda: "en", clock=FakeClock().iso)
    stored = await store.async_read()
    modes = [mode("home"), mode("away", lights("off"))]
    write = store.async_write(modes, stored.fingerprint, ADMIN)
    change_of_mode = store.async_set_active("away", {"mode_id": "away", "status": "ok"})

    await asyncio.gather(*((write, change_of_mode) if the_write_goes_first else (change_of_mode, write)))

    record = store.cached
    assert record is not None
    assert (record.value, record.active_mode, record.revision) == ({"modes": modes}, "away", 8)
    assert (backend.stored["value"], backend.stored["active"]["mode_id"]) == ({"modes": modes}, "away")
