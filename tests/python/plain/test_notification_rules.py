"""The notification rules: which documents are accepted and what a rule means.

notification_rules.py is the contract the administrators' editor writes to
(the app checks the same things in src/services/notificationRulesProtocol.ts)
and the vocabulary the engine runs on: quiet hours, whether a rule's condition
holds for one entity, which entities a rule picks by itself and the button a
notification offers. The sample rules are the ones the app's own tests use.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime, time, timedelta
from enum import IntFlag
from typing import Any

import pytest

from casaui_plain.notification_rules import (
    KINDS,
    VERB_SERVICES,
    ActionPlan,
    CustomAction,
    InvalidRulesError,
    Presence,
    QuietHours,
    Rule,
    Snapshot,
    action_plan,
    battery_level,
    condition,
    condition_since,
    empty_document,
    is_auto_candidate,
    is_notifications_document,
    member_view,
    parse_rules,
    presence_from_people,
    validate_document,
)
from plain_fakes import LOCAL_ZONE, START, sample_document, sample_rule

VALID = "valid"

# The fields each template has besides the ones every rule has.
OWN_FIELDS: dict[str, tuple[str, ...]] = {
    "left_open": (),
    "left_on": ("mode",),
    "unavailable": (),
    "low_battery": ("threshold",),
    "safety": (),
    "custom": ("state", "action", "message"),
}
# A value each of those fields accepts, for putting one where it does not belong.
OWN_FIELD_VALUES: dict[str, Any] = {"mode": "away", "threshold": 20, "state": "idle", "action": None, "message": ""}

NOBODY_KNOWN = Presence(None, None)
SOMEONE_HOME = Presence(False, None)
EVERYONE_AWAY = Presence(True, START)

NIGHT = QuietHours(time(22, 0), time(7, 0))
AFTERNOON = QuietHours(time(13, 0), time(15, 0))

# cover and valve features as Home Assistant numbers them: open 1, close 2.
OPEN_ONLY = 1
OPEN_AND_CLOSE = 3

# Every button a custom rule may offer: its verb, the kind of entity it acts on
# and the service it runs there. Written out, not read from the module, so that
# a button added later or a verb that starts running another service fails here.
BUTTONS: list[tuple[str, str, str]] = [
    ("off", "light", "turn_off"),
    ("off", "switch", "turn_off"),
    ("off", "fan", "turn_off"),
    ("off", "media_player", "turn_off"),
    ("off", "climate", "turn_off"),
    ("off", "input_boolean", "turn_off"),
    ("off", "humidifier", "turn_off"),
    ("off", "siren", "turn_off"),
    ("on", "light", "turn_on"),
    ("on", "switch", "turn_on"),
    ("on", "fan", "turn_on"),
    ("on", "input_boolean", "turn_on"),
    ("on", "humidifier", "turn_on"),
    ("close", "cover", "close_cover"),
    ("close", "valve", "close_valve"),
    ("lock", "lock", "lock"),
]


def verdict_on(document: Any) -> str:
    """What validate_document says of a document: VALID, or the problem it names."""
    try:
        validate_document(document)
    except InvalidRulesError as problem:
        return str(problem)
    return VALID


def verdict(*rules: Any) -> str:
    """The same for a document holding these rules."""
    return verdict_on(sample_document(*rules))


def parsed(kind: str, **overrides: Any) -> Rule:
    """The sample rule of one template as the engine reads it.

    The engine only gets rules the validator accepted, so this one is checked too.
    """
    document = sample_document(sample_rule(kind, **overrides))
    validate_document(document)
    return parse_rules(document)[0]


def snapshot(
    entity_id: str, state: str, attributes: dict[str, Any] | None = None, *, changed: datetime = START
) -> Snapshot:
    return Snapshot(entity_id, state, changed, attributes or {})


def at(clock: str, *, day: int = 2) -> datetime:
    """A moment of March 2026 on the fake house's own clock, from "HH:MM", "HH:MM:SS" or "HH:MM:SS.fff"."""
    return datetime.combine(date(2026, 3, day), time.fromisoformat(clock), tzinfo=LOCAL_ZONE)


# ── The document ─────────────────────────────────────────────────────────────


def test_an_empty_document_is_valid_and_new_each_time() -> None:
    empty_document()["rules"].append(sample_rule("left_open"))

    assert empty_document() == {"schema": "casaui-notifications", "version": 1, "rules": []}
    assert verdict_on(empty_document()) == VALID


def test_one_rule_of_each_template_makes_a_valid_document() -> None:
    rules = [sample_rule(kind, id=f"r{position}") for position, kind in enumerate(KINDS)]

    assert verdict(*rules) == VALID


@pytest.mark.parametrize("value", [None, [], "casaui-notifications", 1])
def test_a_document_that_is_not_an_object_is_refused(value: Any) -> None:
    assert verdict_on(value) == "the document must be an object"


@pytest.mark.parametrize(
    "change",
    [
        pytest.param({"schema": "casaui-modes"}, id="another schema"),
        pytest.param({"schema": None}, id="no schema"),
        pytest.param({"version": 2}, id="a newer version"),
        pytest.param({"version": 0}, id="version 0"),
        # True and 1.0 are equal to 1 in Python; neither is the version.
        pytest.param({"version": True}, id="version true"),
        pytest.param({"version": 1.0}, id="version 1.0"),
        pytest.param({"version": "1"}, id="version as text"),
    ],
)
def test_a_document_of_another_schema_or_version_is_refused(change: dict[str, Any]) -> None:
    assert verdict_on({**empty_document(), **change}) == "the document must be casaui-notifications version 1"


def test_a_document_with_an_extra_key_is_refused() -> None:
    document = {**empty_document(), "fingerprint": "a" * 64}

    assert verdict_on(document) == "the document must have exactly schema, version and rules"


@pytest.mark.parametrize("missing", ["schema", "version", "rules"])
def test_a_document_missing_a_key_is_refused(missing: str) -> None:
    document = empty_document()
    del document[missing]

    assert verdict_on(document) == "the document must have exactly schema, version and rules"


@pytest.mark.parametrize("rules", [None, {}, "r1"])
def test_rules_that_are_not_a_list_are_refused(rules: Any) -> None:
    assert verdict_on({**empty_document(), "rules": rules}) == "rules must be a list"


def test_fifty_rules_are_accepted_and_fifty_one_are_not() -> None:
    rules = [sample_rule("left_open", id=f"r{number}") for number in range(51)]

    assert verdict(*rules[:50]) == VALID
    assert verdict(*rules) == "there may be at most 50 rules"


def test_two_rules_with_the_same_id_are_refused() -> None:
    assert verdict(sample_rule("left_open"), sample_rule("safety")) == "two rules have the same id"


def test_a_problem_names_the_rule_by_its_position() -> None:
    second = sample_rule("safety", id="r2", minutes=5)

    assert verdict(sample_rule("left_open"), second) == "rules[1].minutes must be a whole number from 0 to 0"


def test_asking_whether_a_value_is_a_document_answers_instead_of_raising() -> None:
    assert is_notifications_document(sample_document(sample_rule("custom"))) is True
    assert is_notifications_document(sample_document(sample_rule("custom", state=""))) is False
    assert is_notifications_document({"schema": "casaui-notifications"}) is False


# ── A rule: its template and its fields ──────────────────────────────────────


@pytest.mark.parametrize("rule", [None, "left_open", ["left_open"], 5])
def test_a_rule_that_is_not_an_object_is_refused(rule: Any) -> None:
    assert verdict(rule) == "rules[0] must be an object"


@pytest.mark.parametrize("kind", ["motion", "LEFT_OPEN", "", None, 3, ["left_open"]])
def test_a_rule_of_an_unknown_kind_is_refused(kind: Any) -> None:
    rule = {**sample_rule("left_open"), "kind": kind}

    assert verdict(rule) == "rules[0].kind must be one of left_open, left_on, unavailable, low_battery, safety, custom"


def test_a_rule_without_a_kind_is_refused() -> None:
    rule = sample_rule("left_open")
    del rule["kind"]

    assert verdict(rule).startswith("rules[0].kind must be one of")


@pytest.mark.parametrize(
    "field", ["id", "name", "enabled", "entities", "minutes", "recipients", "quiet_hours", "repeat_minutes"]
)
def test_a_rule_missing_a_field_every_rule_has_is_refused(field: str) -> None:
    rule = sample_rule("left_open")
    del rule[field]

    assert verdict(rule) == f"rules[0] must have exactly its template's fields (missing ['{field}'], extra [])"


@pytest.mark.parametrize(
    ("kind", "field"), [(kind, field) for kind, fields in OWN_FIELDS.items() for field in fields]
)
def test_a_rule_missing_a_field_of_its_own_template_is_refused(kind: str, field: str) -> None:
    rule = sample_rule(kind)
    del rule[field]

    assert verdict(rule) == f"rules[0] must have exactly its template's fields (missing ['{field}'], extra [])"


@pytest.mark.parametrize("kind", KINDS)
def test_a_rule_with_a_field_of_another_template_is_refused(kind: str) -> None:
    foreign = [field for field in OWN_FIELD_VALUES if field not in OWN_FIELDS[kind]]
    assert foreign, "every template lacks at least one field of the others"

    for field in foreign:
        rule = {**sample_rule(kind), field: OWN_FIELD_VALUES[field]}

        assert verdict(rule) == f"rules[0] must have exactly its template's fields (missing [], extra ['{field}'])"


def test_a_rule_with_a_field_no_template_has_is_refused() -> None:
    rule = {**sample_rule("left_open"), "note": "for the weekend"}

    assert verdict(rule) == "rules[0] must have exactly its template's fields (missing [], extra ['note'])"


# ── A rule: id, name, enabled ────────────────────────────────────────────────


@pytest.mark.parametrize("rule_id", ["a", "0", "k3f9a2", "a" * 24])
def test_an_id_of_lower_case_letters_and_digits_is_accepted(rule_id: str) -> None:
    assert verdict(sample_rule("left_open", id=rule_id)) == VALID


@pytest.mark.parametrize(
    "rule_id",
    [
        pytest.param("K3F9A2", id="capitals"),
        pytest.param("Fridge", id="one capital"),
        pytest.param("", id="empty"),
        pytest.param("a" * 25, id="25 characters"),
        pytest.param("front-door", id="a hyphen"),
        pytest.param("front door", id="a space"),
        pytest.param("front_door", id="an underscore"),
        pytest.param("ușă", id="letters outside a-z"),
        pytest.param("r1\n", id="a trailing line break"),
        pytest.param(7, id="a number"),
        pytest.param(None, id="nothing"),
    ],
)
def test_an_id_that_is_not_plain_is_refused(rule_id: Any) -> None:
    assert verdict(sample_rule("left_open", id=rule_id)) == "rules[0].id must be 1-24 lower-case letters or digits"


def test_the_id_of_the_engine_s_own_test_notification_is_refused() -> None:
    # "test" is the id the engine gives the test notification and its presses.
    assert verdict(sample_rule("left_open", id="test")) == "rules[0].id must be 1-24 lower-case letters or digits"


def test_a_name_may_be_empty_or_up_to_sixty_characters() -> None:
    assert verdict(sample_rule("left_open", name="")) == VALID
    assert verdict(sample_rule("left_open", name="F" * 60)) == VALID
    assert verdict(sample_rule("left_open", name="F" * 61)) == "rules[0].name must be at most 60 characters"


@pytest.mark.parametrize(
    "name",
    [
        pytest.param("Fridge\ndoor", id="a line break"),
        pytest.param("Fridge\tdoor", id="a tab"),
        # Both ends of the range the module refuses (0 to 31), and delete, which it names apart.
        pytest.param("Fridge\x00", id="the first control character"),
        pytest.param("Fridge\x1f", id="the last control character"),
        pytest.param("Fridge\x7f", id="delete"),
    ],
)
def test_a_name_with_a_control_character_is_refused(name: str) -> None:
    assert verdict(sample_rule("left_open", name=name)) == "rules[0].name must be one line of plain text"


@pytest.mark.parametrize("name", [None, 5, ["Fridge"]])
def test_a_name_that_is_not_text_is_refused(name: Any) -> None:
    assert verdict(sample_rule("left_open", name=name)) == "rules[0].name must be text"


def test_a_name_of_spaces_only_is_accepted_and_read_as_no_name() -> None:
    assert verdict(sample_rule("left_open", name="   ")) == VALID
    # The engine then says the template's own title, as for an empty name.
    assert parsed("left_open", name="   ").name == ""


@pytest.mark.parametrize("enabled", [1, 0, "true", None])
def test_enabled_must_be_true_or_false(enabled: Any) -> None:
    assert verdict(sample_rule("left_open", enabled=enabled)) == "rules[0].enabled must be true or false"


def test_a_rule_that_is_switched_off_is_still_a_valid_rule() -> None:
    assert verdict(sample_rule("left_open", enabled=False)) == VALID


# ── A rule: what it watches ──────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("kind", "entity_id"),
    [
        ("left_open", "binary_sensor.refrigerator_door"),
        ("left_open", "cover.garage_door"),
        ("left_on", "light.living"),
        ("left_on", "switch.coffee_maker"),
        ("left_on", "fan.bedroom"),
        ("left_on", "media_player.tv"),
        ("left_on", "climate.living"),
        ("left_on", "input_boolean.guest_mode"),
        ("left_on", "humidifier.bedroom"),
        ("unavailable", "vacuum.robot"),
        ("low_battery", "sensor.motion_battery"),
        ("low_battery", "binary_sensor.motion_battery_low"),
        ("safety", "binary_sensor.kitchen_smoke"),
        ("custom", "vacuum.robot"),
    ],
)
def test_a_template_accepts_the_entities_it_can_watch(kind: str, entity_id: str) -> None:
    assert verdict(sample_rule(kind, entities=[entity_id])) == VALID


@pytest.mark.parametrize(
    ("kind", "entity_id"),
    [
        ("left_open", "light.living"),
        ("left_open", "lock.front_door"),
        ("left_on", "binary_sensor.refrigerator_door"),
        ("left_on", "cover.garage_door"),
        ("low_battery", "light.living"),
        ("safety", "sensor.kitchen_smoke"),
    ],
)
def test_a_template_refuses_an_entity_it_cannot_watch(kind: str, entity_id: str) -> None:
    rule = sample_rule(kind, entities=[entity_id])

    assert verdict(rule) == f"rules[0].entities: a {kind} rule cannot watch {entity_id}"


def test_one_entity_the_template_cannot_watch_spoils_the_whole_list() -> None:
    mixed = sample_rule("left_open", entities=["binary_sensor.refrigerator_door", "cover.garage_door", "light.living"])
    misspelt = sample_rule("left_open", entities=["binary_sensor.refrigerator_door", "Cover.Garage"])

    assert verdict(mixed) == "rules[0].entities: a left_open rule cannot watch light.living"
    assert verdict(misspelt) == "rules[0].entities has an item that is not valid: 'Cover.Garage'"


@pytest.mark.parametrize("kind", ["low_battery", "safety"])
def test_a_low_battery_or_safety_rule_may_name_no_entity(kind: str) -> None:
    assert verdict(sample_rule(kind, entities=[])) == VALID


@pytest.mark.parametrize("kind", ["left_open", "left_on", "unavailable", "custom"])
def test_the_other_templates_must_name_an_entity(kind: str) -> None:
    assert verdict(sample_rule(kind, entities=[])) == "rules[0].entities must name at least one entity"


def test_fifty_entities_are_accepted_and_fifty_one_are_not() -> None:
    doors = [f"binary_sensor.door_{number}" for number in range(51)]

    assert verdict(sample_rule("left_open", entities=doors[:50])) == VALID
    assert verdict(sample_rule("left_open", entities=doors)) == "rules[0].entities may have at most 50 items"


def test_an_entity_named_twice_is_refused() -> None:
    twice = ["binary_sensor.refrigerator_door", "binary_sensor.refrigerator_door"]

    assert verdict(sample_rule("left_open", entities=twice)) == "rules[0].entities lists an item twice"


@pytest.mark.parametrize(
    "entity_id",
    [
        "Binary_Sensor.Door",
        "binary_sensor",
        "binary_sensor.",
        ".door",
        "binary_sensor.front door",
        "cover.garage.door",
        7,
        None,
    ],
)
def test_an_entity_that_is_not_an_entity_id_is_refused(entity_id: Any) -> None:
    assert verdict(sample_rule("left_open", entities=[entity_id])).startswith(
        "rules[0].entities has an item that is not valid"
    )


@pytest.mark.parametrize(
    "entities", ["binary_sensor.refrigerator_door", None, {"binary_sensor.refrigerator_door": True}]
)
def test_entities_that_are_not_a_list_are_refused(entities: Any) -> None:
    assert verdict(sample_rule("left_open", entities=entities)) == "rules[0].entities must be a list"


def test_an_entity_id_may_have_64_characters_before_the_dot_and_190_after_it() -> None:
    def watching(entity_id: str) -> str:
        return verdict(sample_rule("unavailable", entities=[entity_id]))

    assert watching("d" * 64 + "." + "n" * 190) == VALID
    assert watching("d" * 65 + ".door").startswith("rules[0].entities has an item that is not valid")
    assert watching("sensor." + "n" * 191).startswith("rules[0].entities has an item that is not valid")


def test_a_problem_quotes_an_item_by_its_first_80_characters() -> None:
    rule = sample_rule("left_open", entities=["X" * 300])

    assert verdict(rule) == f"rules[0].entities has an item that is not valid: '{'X' * 80}'"


# ── A rule: how long, and how often again ────────────────────────────────────


@pytest.mark.parametrize(
    ("kind", "overrides", "lowest", "highest"),
    [
        pytest.param("left_open", {}, 1, 1440, id="left_open"),
        pytest.param("unavailable", {}, 1, 1440, id="unavailable"),
        pytest.param("custom", {}, 0, 1440, id="custom"),
        pytest.param("left_on", {"mode": "away"}, 0, 240, id="left_on while away"),
        pytest.param("left_on", {"mode": "duration"}, 30, 2880, id="left_on for a duration"),
        # A low battery and a safety alarm notify at once.
        pytest.param("low_battery", {}, 0, 0, id="low_battery"),
        pytest.param("safety", {}, 0, 0, id="safety"),
    ],
)
def test_minutes_are_accepted_only_inside_the_template_s_range(
    kind: str, overrides: dict[str, Any], lowest: int, highest: int
) -> None:
    def with_minutes(minutes: int) -> str:
        return verdict(sample_rule(kind, **{**overrides, "minutes": minutes}))

    outside = f"rules[0].minutes must be a whole number from {lowest} to {highest}"

    assert with_minutes(lowest) == VALID
    assert with_minutes(highest) == VALID
    assert with_minutes(lowest - 1) == outside
    assert with_minutes(highest + 1) == outside


@pytest.mark.parametrize("minutes", [True, 5.0, "5", None])
def test_minutes_that_are_not_a_whole_number_are_refused(minutes: Any) -> None:
    # True would otherwise pass for 1, and 5.0 for 5.
    rule = sample_rule("left_open", minutes=minutes)

    assert verdict(rule) == "rules[0].minutes must be a whole number from 1 to 1440"


@pytest.mark.parametrize("mode", ["always", "Away", "", None, True])
def test_a_left_on_rule_of_an_unknown_mode_is_refused(mode: Any) -> None:
    assert verdict(sample_rule("left_on", mode=mode)) == "rules[0].mode must be one of away, duration"


@pytest.mark.parametrize(
    ("kind", "lowest", "highest"),
    [
        ("left_open", 15, 1440),
        ("left_on", 15, 1440),
        ("unavailable", 15, 1440),
        ("custom", 15, 1440),
        # An alarm may be repeated more often than anything else.
        ("safety", 5, 1440),
    ],
)
def test_a_reminder_is_accepted_only_inside_the_template_s_range(kind: str, lowest: int, highest: int) -> None:
    def repeating_every(minutes: int) -> str:
        return verdict(sample_rule(kind, repeat_minutes=minutes))

    outside = f"rules[0].repeat_minutes must be a whole number from {lowest} to {highest}"

    assert repeating_every(lowest) == VALID
    assert repeating_every(highest) == VALID
    assert repeating_every(lowest - 1) == outside
    assert repeating_every(highest + 1) == outside


@pytest.mark.parametrize("kind", KINDS)
def test_a_rule_of_any_template_may_go_without_reminders(kind: str) -> None:
    assert verdict(sample_rule(kind, repeat_minutes=None)) == VALID


@pytest.mark.parametrize("repeat", [0, 15, 60, 1440])
def test_a_low_battery_rule_cannot_repeat(repeat: int) -> None:
    rule = sample_rule("low_battery", repeat_minutes=repeat)

    assert verdict(rule) == "rules[0].repeat_minutes must be null for a low battery rule"


@pytest.mark.parametrize("repeat", [True, 30.0, "30", 0, False])
def test_a_reminder_that_is_neither_none_nor_a_whole_number_in_range_is_refused(repeat: Any) -> None:
    # Only None means "no reminders": 0 and False do not pass for it.
    rule = sample_rule("left_open", repeat_minutes=repeat)

    assert verdict(rule) == "rules[0].repeat_minutes must be a whole number from 15 to 1440"


def test_a_low_battery_threshold_is_accepted_from_5_to_50_percent() -> None:
    def below(threshold: int) -> str:
        return verdict(sample_rule("low_battery", threshold=threshold))

    outside = "rules[0].threshold must be a whole number from 5 to 50"

    assert below(5) == VALID
    assert below(50) == VALID
    assert below(4) == outside
    assert below(51) == outside


@pytest.mark.parametrize("threshold", [True, 20.0, "20", None])
def test_a_threshold_that_is_not_a_whole_number_is_refused(threshold: Any) -> None:
    rule = sample_rule("low_battery", threshold=threshold)

    assert verdict(rule) == "rules[0].threshold must be a whole number from 5 to 50"


# ── A rule: who hears of it, and when not ────────────────────────────────────


def test_a_person_and_a_companion_app_device_can_be_recipients() -> None:
    assert verdict(sample_rule("left_open", recipients=["person.sam", "mobile_app_kitchen_tablet"])) == VALID


def test_a_rule_with_no_recipient_is_refused() -> None:
    rule = sample_rule("left_open", recipients=[])

    assert verdict(rule) == "rules[0].recipients must name at least one person or device"


def test_a_recipient_named_twice_is_refused() -> None:
    rule = sample_rule("left_open", recipients=["person.sam", "person.sam"])

    assert verdict(rule) == "rules[0].recipients lists an item twice"


@pytest.mark.parametrize(
    "recipient",
    [
        "notify.x",
        "notify.mobile_app_sam_phone",
        "device_tracker.sam_phone",
        "person.Sam",
        "person.",
        "mobile_app_",
        "sam",
        "",
    ],
)
def test_a_recipient_that_is_neither_a_person_nor_a_companion_app_device_is_refused(recipient: str) -> None:
    rule = sample_rule("left_open", recipients=[recipient])

    assert verdict(rule) == "rules[0].recipients may only name person.* entities and mobile_app_* services"


def test_one_recipient_of_another_kind_spoils_the_whole_list() -> None:
    rule = sample_rule("left_open", recipients=["person.sam", "notify.x", "mobile_app_kitchen_tablet"])

    assert verdict(rule) == "rules[0].recipients may only name person.* entities and mobile_app_* services"


def test_ten_recipients_are_accepted_and_eleven_are_not() -> None:
    guests = [f"person.guest_{number}" for number in range(11)]

    assert verdict(sample_rule("left_open", recipients=guests[:10])) == VALID
    assert verdict(sample_rule("left_open", recipients=guests)) == "rules[0].recipients may have at most 10 items"


def test_a_recipient_s_own_part_of_the_id_may_have_up_to_64_characters() -> None:
    def sent_to(*recipients: str) -> str:
        return verdict(sample_rule("left_open", recipients=list(recipients)))

    refused = "rules[0].recipients may only name person.* entities and mobile_app_* services"

    assert sent_to("person." + "s" * 64, "mobile_app_" + "s" * 64) == VALID
    assert sent_to("person." + "s" * 65) == refused
    assert sent_to("mobile_app_" + "s" * 65) == refused


@pytest.mark.parametrize("recipients", ["person.sam", None, {"person.sam": True}])
def test_recipients_that_are_not_a_list_are_refused(recipients: Any) -> None:
    assert verdict(sample_rule("left_open", recipients=recipients)) == "rules[0].recipients must be a list"


@pytest.mark.parametrize("recipient", [7, None, ["person.sam"]])
def test_a_recipient_that_is_not_text_is_refused(recipient: Any) -> None:
    assert verdict(sample_rule("left_open", recipients=[recipient])).startswith(
        "rules[0].recipients has an item that is not valid"
    )


@pytest.mark.parametrize(
    "quiet_hours",
    [
        pytest.param(None, id="none"),
        pytest.param({"start": "22:00", "end": "07:00"}, id="across midnight"),
        pytest.param({"start": "13:00", "end": "15:30"}, id="within one day"),
        pytest.param({"start": "00:00", "end": "23:59"}, id="nearly the whole day"),
    ],
)
def test_quiet_hours_are_none_or_two_different_times_of_day(quiet_hours: dict[str, str] | None) -> None:
    assert verdict(sample_rule("left_open", quiet_hours=quiet_hours)) == VALID


@pytest.mark.parametrize("clock", ["24:00", "7:00", "07:60", "0700", "07:00:00", " 07:00", "07:00\n", "", 700, None])
def test_quiet_hours_with_a_time_that_is_not_hh_mm_are_refused(clock: Any) -> None:
    starting = sample_rule("left_open", quiet_hours={"start": clock, "end": "07:30"})
    ending = sample_rule("left_open", quiet_hours={"start": "22:00", "end": clock})

    assert verdict(starting) == "rules[0].quiet_hours.start must be a time as HH:MM"
    assert verdict(ending) == "rules[0].quiet_hours.end must be a time as HH:MM"


def test_quiet_hours_that_start_and_end_at_the_same_time_are_refused() -> None:
    rule = sample_rule("left_open", quiet_hours={"start": "22:00", "end": "22:00"})

    assert verdict(rule) == "rules[0].quiet_hours must start and end at different times"


@pytest.mark.parametrize(
    "quiet_hours",
    [
        pytest.param({"start": "22:00", "end": "07:00", "days": ["sat", "sun"]}, id="an extra key"),
        pytest.param({"start": "22:00"}, id="no end"),
        pytest.param({}, id="empty"),
        pytest.param("22:00-07:00", id="text"),
        pytest.param(["22:00", "07:00"], id="a list"),
        pytest.param(False, id="false"),
    ],
)
def test_quiet_hours_of_another_shape_are_refused(quiet_hours: Any) -> None:
    rule = sample_rule("left_open", quiet_hours=quiet_hours)

    assert verdict(rule) == "rules[0].quiet_hours must be null or exactly {start, end}"


@pytest.mark.xfail(
    strict=True,
    reason=(
        "known defect (low): CLOCK_TIME (notification_rules.py:148) is written with \\d, which in Python also "
        "matches the digits of other scripts. A time with an Arabic-Indic three is accepted and read as 03, and it "
        "counts as different from the same time in plain digits, so quiet hours from one to the other pass and "
        "then last around the clock. The app's pattern refuses it; only a hand-written command can send one"
    ),
)
def test_quiet_hours_written_with_the_digits_of_another_script_are_refused() -> None:
    # "٣" is the Arabic-Indic digit three.
    rule = sample_rule("left_open", quiet_hours={"start": "0٣:00", "end": "07:00"})

    assert verdict(rule) == "rules[0].quiet_hours.start must be a time as HH:MM"


# ── A custom rule: its state, its message and its button ─────────────────────


@pytest.mark.parametrize("state", ["", "   "])
def test_a_custom_rule_must_say_which_state_it_waits_for(state: str) -> None:
    assert verdict(sample_rule("custom", state=state)) == "rules[0].state must not be empty"


def test_a_custom_state_may_be_up_to_64_characters_on_one_line() -> None:
    assert verdict(sample_rule("custom", state="s" * 64)) == VALID
    assert verdict(sample_rule("custom", state="s" * 65)) == "rules[0].state must be at most 64 characters"
    assert verdict(sample_rule("custom", state="idle\n")) == "rules[0].state must be one line of plain text"
    assert verdict(sample_rule("custom", state=None)) == "rules[0].state must be text"


def test_a_custom_message_may_be_empty_or_up_to_160_characters_on_one_line() -> None:
    assert verdict(sample_rule("custom", message="")) == VALID
    assert verdict(sample_rule("custom", message="m" * 160)) == VALID
    assert verdict(sample_rule("custom", message="m" * 161)) == "rules[0].message must be at most 160 characters"
    assert verdict(sample_rule("custom", message="Off.\nNow.")) == "rules[0].message must be one line of plain text"
    assert verdict(sample_rule("custom", message=None)) == "rules[0].message must be text"


def test_the_buttons_a_rule_may_offer_are_exactly_these() -> None:
    # The module keeps to buttons that make a house safer or quieter. The whole
    # table is held here, so one more button (one that opens or unlocks, say)
    # or another service behind a verb is a change somebody has to make twice.
    offered = [
        (verb, domain, service) for verb, services in VERB_SERVICES.items() for domain, service in services.items()
    ]

    assert sorted(offered) == sorted(BUTTONS)


@pytest.mark.parametrize(("verb", "domain"), [(verb, domain) for verb, domain, _service in BUTTONS])
def test_a_button_is_accepted_on_an_entity_it_can_act_on(verb: str, domain: str) -> None:
    action = {"verb": verb, "entity_id": f"{domain}.spare_room"}

    assert verdict(sample_rule("custom", action=action)) == VALID


@pytest.mark.parametrize(
    ("verb", "domain"),
    [
        ("lock", "light"),
        ("lock", "cover"),
        ("close", "lock"),
        ("close", "light"),
        ("on", "media_player"),
        ("on", "climate"),
        ("on", "siren"),
        ("on", "lock"),
        ("off", "cover"),
        ("off", "lock"),
        ("off", "alarm_control_panel"),
    ],
)
def test_a_button_is_refused_on_an_entity_it_cannot_act_on(verb: str, domain: str) -> None:
    action = {"verb": verb, "entity_id": f"{domain}.spare_room"}

    assert verdict(sample_rule("custom", action=action)) == f"rules[0].action cannot {verb} a {domain} entity"


@pytest.mark.parametrize("verb", ["open", "unlock", "disarm", "toggle", "Lock", "", None])
def test_no_button_opens_unlocks_or_disarms(verb: Any) -> None:
    action = {"verb": verb, "entity_id": "lock.front_door"}

    assert verdict(sample_rule("custom", action=action)) == "rules[0].action.verb must be one of off, on, close, lock"


def test_a_button_without_an_entity_of_its_own_acts_on_the_one_that_triggered() -> None:
    # media_player.tv is what the sample watches, and a media player can be turned off.
    assert verdict(sample_rule("custom", action={"verb": "off", "entity_id": None})) == VALID


def test_a_button_without_an_entity_of_its_own_must_fit_every_watched_entity() -> None:
    watched = ["lock.front_door", "media_player.tv"]
    rule = sample_rule("custom", entities=watched, action={"verb": "lock", "entity_id": None})

    assert verdict(rule) == "rules[0].action cannot lock media_player.tv; name the entity to act on"


def test_a_button_with_an_entity_of_its_own_need_not_fit_the_watched_ones() -> None:
    rule = sample_rule("custom", action={"verb": "lock", "entity_id": "lock.front_door"})

    assert verdict(rule) == VALID


@pytest.mark.parametrize(
    "action",
    [
        pytest.param({"verb": "off"}, id="no entity_id"),
        pytest.param({"entity_id": None}, id="no verb"),
        pytest.param({"verb": "off", "entity_id": None, "delay": 5}, id="an extra key"),
        pytest.param({}, id="empty"),
        pytest.param("off", id="text"),
        pytest.param(["off", None], id="a list"),
        pytest.param(False, id="false"),
    ],
)
def test_an_action_of_another_shape_is_refused(action: Any) -> None:
    rule = sample_rule("custom", action=action)

    assert verdict(rule) == "rules[0].action must be null or exactly {verb, entity_id}"


@pytest.mark.parametrize("target", ["Lock.Front_Door", "front_door", "lock.", 7, ["lock.front_door"]])
def test_an_action_s_entity_must_be_an_entity_id(target: Any) -> None:
    rule = sample_rule("custom", action={"verb": "lock", "entity_id": target})

    assert verdict(rule) == "rules[0].action.entity_id must be null or an entity id"


# ── What every member may read ───────────────────────────────────────────────


def test_a_member_sees_what_a_rule_does_but_not_its_message_or_its_button_s_target() -> None:
    rule = sample_rule(
        "custom",
        name="TV left idle",
        message="The TV is {state}.",
        action={"verb": "off", "entity_id": "switch.tv_socket"},
        quiet_hours={"start": "22:00", "end": "07:00"},
        repeat_minutes=60,
    )

    seen = member_view(sample_document(rule), {"person.sam": "Sam"})

    assert seen == [
        {
            "id": "r1",
            "kind": "custom",
            "name": "TV left idle",
            "enabled": True,
            "entities": ["media_player.tv"],
            "minutes": 10,
            "mode": None,
            "threshold": None,
            "state": "idle",
            "action": "off",
            "quiet_hours": {"start": "22:00", "end": "07:00"},
            "repeat_minutes": 60,
            "recipients": ["Sam"],
        }
    ]


@pytest.mark.parametrize(
    ("kind", "own"),
    [
        ("left_open", {"mode": None, "threshold": None, "state": None, "action": None}),
        ("left_on", {"mode": "away", "threshold": None, "state": None, "action": None}),
        ("unavailable", {"mode": None, "threshold": None, "state": None, "action": None}),
        ("low_battery", {"mode": None, "threshold": 20, "state": None, "action": None}),
        ("safety", {"mode": None, "threshold": None, "state": None, "action": None}),
        ("custom", {"mode": None, "threshold": None, "state": "idle", "action": None}),
    ],
)
def test_a_member_s_view_has_the_same_fields_for_every_template(kind: str, own: dict[str, Any]) -> None:
    raw = sample_rule(kind)

    [seen] = member_view(sample_document(raw), {"person.sam": "Sam"})

    as_stored = ("id", "kind", "name", "enabled", "entities", "minutes", "quiet_hours", "repeat_minutes")
    assert seen == {**{key: raw[key] for key in as_stored}, **own, "recipients": ["Sam"]}


def test_a_member_sees_recipients_by_name_where_a_name_is_known() -> None:
    rule = sample_rule("left_open", recipients=["person.sam", "mobile_app_kitchen_tablet"])
    names = {"person.sam": "Sam", "mobile_app_kitchen_tablet": "Kitchen tablet", "person.alex": "Alex"}

    [seen] = member_view(sample_document(rule), names)

    assert seen["recipients"] == ["Sam", "Kitchen tablet"]


def test_a_member_sees_a_recipient_s_id_where_no_name_is_known() -> None:
    # Known defect, pinned as today's behaviour so it stays visible:
    # member_view's own description (notification_rules.py:331-333) promises
    # "no recipient ids", but a person or a phone that Home Assistant no longer
    # names is shown by its id. Whether a member should see that is a question
    # for the permissions work.
    rule = sample_rule("left_open", recipients=["person.sam", "mobile_app_old_phone"])

    [seen] = member_view(sample_document(rule), {"person.sam": "Sam"})

    assert seen["recipients"] == ["Sam", "mobile_app_old_phone"]


def test_a_member_s_view_of_no_rules_is_empty() -> None:
    assert member_view(None, {"person.sam": "Sam"}) == []
    assert member_view(empty_document(), {"person.sam": "Sam"}) == []


def test_changing_a_member_s_view_leaves_the_document_alone() -> None:
    document = sample_document(sample_rule("left_open", quiet_hours={"start": "22:00", "end": "07:00"}))

    [seen] = member_view(document, {})
    seen["entities"].append("light.living")
    seen["recipients"].clear()
    seen["quiet_hours"]["end"] = "09:00"

    assert document == sample_document(sample_rule("left_open", quiet_hours={"start": "22:00", "end": "07:00"}))


# ── Rules as the engine reads them ───────────────────────────────────────────


def test_no_document_parses_to_no_rules() -> None:
    assert parse_rules(None) == []
    assert parse_rules({}) == []
    assert parse_rules(empty_document()) == []


def test_a_parsed_rule_carries_the_document_s_values_with_its_texts_trimmed() -> None:
    raw = sample_rule(
        "custom",
        name="  TV left idle ",
        message=" Turn it off. ",
        recipients=["person.sam", "mobile_app_kitchen_tablet"],
        action={"verb": "off", "entity_id": None},
        quiet_hours={"start": "22:00", "end": "07:30"},
        repeat_minutes=60,
    )

    assert parse_rules(sample_document(raw)) == [
        Rule(
            id="r1",
            kind="custom",
            name="TV left idle",
            enabled=True,
            entities=("media_player.tv",),
            minutes=10,
            recipients=("person.sam", "mobile_app_kitchen_tablet"),
            quiet_hours=QuietHours(time(22, 0), time(7, 30)),
            repeat_minutes=60,
            mode=None,
            threshold=None,
            state="idle",
            action=CustomAction("off", None),
            message="Turn it off.",
        )
    ]


def test_a_parsed_rule_has_its_template_s_own_values_and_none_of_the_others() -> None:
    away = parsed("left_on")
    battery = parsed("low_battery")

    assert (away.mode, away.threshold, away.state, away.action) == ("away", None, None, None)
    assert (battery.mode, battery.threshold, battery.state, battery.action) == (None, 20, None, None)


def test_rules_are_parsed_in_the_document_s_order() -> None:
    # Neither by id nor in the order the templates are listed in: as the administrator arranged them.
    written = [("m", "safety"), ("z", "left_open"), ("a", "custom"), ("k", "left_on")]
    document = sample_document(*[sample_rule(kind, id=rule_id) for rule_id, kind in written])

    assert [(rule.id, rule.kind) for rule in parse_rules(document)] == written


def test_a_rule_waits_as_long_as_its_minutes() -> None:
    assert parsed("left_open").delay == timedelta(minutes=5)
    assert parsed("safety").delay == timedelta(0)


@pytest.mark.parametrize(
    ("kind", "expected"),
    [
        ("left_open", True),
        ("left_on", True),
        ("unavailable", True),
        ("low_battery", True),
        ("custom", True),
        ("safety", False),
    ],
)
def test_only_a_safety_alarm_cannot_be_snoozed_and_ignores_quiet_hours(kind: str, expected: bool) -> None:
    rule = parsed(kind)

    assert rule.snoozable is expected
    assert rule.respects_quiet_hours is expected


@pytest.mark.parametrize(
    ("kind", "expected"),
    [
        ("left_open", True),
        ("left_on", True),
        ("unavailable", True),
        ("custom", True),
        ("low_battery", False),
        ("safety", False),
    ],
)
def test_a_notification_is_taken_back_when_its_cause_is_gone_except_for_batteries_and_alarms(
    kind: str, expected: bool
) -> None:
    assert parsed(kind).clears_when_resolved is expected


def test_a_low_battery_or_safety_rule_that_names_no_entity_watches_the_whole_house() -> None:
    assert parsed("low_battery").auto_entities is True
    assert parsed("safety").auto_entities is True
    assert parsed("low_battery", entities=["sensor.motion_battery"]).auto_entities is False
    assert parsed("safety", entities=["binary_sensor.kitchen_smoke"]).auto_entities is False
    assert parsed("left_open").auto_entities is False


def test_only_a_left_on_rule_for_an_empty_house_watches_presence() -> None:
    assert parsed("left_on", mode="away").watches_presence is True
    assert parsed("left_on", mode="duration", minutes=30).watches_presence is False
    assert parsed("left_open").watches_presence is False


# ── Quiet hours ──────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("clock", "quiet"),
    [
        ("21:59", False),
        ("21:59:59", False),
        ("22:00", True),
        ("23:30", True),
        ("00:00", True),
        ("06:59", True),
        ("06:59:59", True),
        ("07:00", False),
        ("12:00", False),
    ],
)
def test_quiet_hours_across_midnight_hold_from_their_start_until_their_end(clock: str, quiet: bool) -> None:
    assert NIGHT.contains(at(clock)) is quiet


@pytest.mark.parametrize(
    ("clock", "quiet"),
    [("12:59", False), ("13:00", True), ("14:59", True), ("15:00", False), ("23:30", False), ("00:00", False)],
)
def test_quiet_hours_within_one_day_hold_from_their_start_until_their_end(clock: str, quiet: bool) -> None:
    assert AFTERNOON.contains(at(clock)) is quiet


@pytest.mark.parametrize(
    ("clock", "day_it_ends"),
    [
        # Still the evening: they end tomorrow morning.
        ("23:30", 3),
        # Past midnight: they end this morning.
        ("00:00", 2),
        ("06:59", 2),
        # The end is a whole minute, whatever seconds and fractions the moment has.
        ("06:59:59", 2),
        ("06:59:59.500", 2),
        # At the end itself and after it, the next end is tomorrow's.
        ("07:00", 3),
        ("07:00:30", 3),
        ("12:00", 3),
    ],
)
def test_quiet_hours_end_next_at_the_first_end_after_a_moment(clock: str, day_it_ends: int) -> None:
    assert NIGHT.next_end(at(clock)) == at("07:00", day=day_it_ends)


@pytest.mark.parametrize(("clock", "day_it_ends"), [("14:00", 2), ("15:00", 3)])
def test_quiet_hours_within_one_day_end_next_the_same_way(clock: str, day_it_ends: int) -> None:
    # While they last: this afternoon. From their end on: tomorrow afternoon.
    assert AFTERNOON.next_end(at(clock)) == at("15:00", day=day_it_ends)


def test_the_end_of_quiet_hours_is_told_on_the_house_s_own_clock() -> None:
    end = NIGHT.next_end(at("23:30"))

    assert (end.hour, end.minute, end.second, end.utcoffset()) == (7, 0, 0, timedelta(hours=3))


# ── Whether a rule's condition holds ─────────────────────────────────────────


@pytest.mark.parametrize("kind", KINDS)
def test_a_condition_is_not_known_for_an_entity_that_has_no_state(kind: str) -> None:
    assert condition(parsed(kind), None, EVERYONE_AWAY) is None


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
@pytest.mark.parametrize(
    ("kind", "entity_id"),
    [
        ("left_open", "binary_sensor.refrigerator_door"),
        ("left_open", "cover.garage_door"),
        ("left_on", "light.living"),
        # Neither "off" nor one of a player's own states: still not known, not on.
        ("left_on", "climate.living"),
        ("left_on", "media_player.tv"),
        ("low_battery", "sensor.motion_battery"),
        ("low_battery", "binary_sensor.motion_battery_low"),
        ("safety", "binary_sensor.kitchen_smoke"),
    ],
)
def test_a_condition_is_not_known_while_the_entity_does_not_report(kind: str, entity_id: str, state: str) -> None:
    assert condition(parsed(kind), snapshot(entity_id, state), EVERYONE_AWAY) is None


@pytest.mark.parametrize(
    ("entity_id", "state", "holds"),
    [
        ("binary_sensor.refrigerator_door", "on", True),
        ("binary_sensor.refrigerator_door", "off", False),
        ("cover.garage_door", "open", True),
        ("cover.garage_door", "closed", False),
        # A cover on its way is not open yet, and "on" is not a cover's word.
        ("cover.garage_door", "opening", False),
        ("cover.garage_door", "closing", False),
        ("cover.garage_door", "on", False),
        ("binary_sensor.refrigerator_door", "open", False),
    ],
)
def test_left_open_holds_for_a_sensor_that_is_on_and_a_cover_that_is_open(
    entity_id: str, state: str, holds: bool
) -> None:
    assert condition(parsed("left_open"), snapshot(entity_id, state), NOBODY_KNOWN) is holds


@pytest.mark.parametrize(
    ("entity_id", "state", "holds"),
    [
        ("light.living", "on", True),
        ("light.living", "off", False),
        ("switch.coffee_maker", "on", True),
        ("fan.bedroom", "on", True),
        ("media_player.tv", "on", True),
        ("media_player.tv", "playing", True),
        ("media_player.tv", "paused", True),
        ("media_player.tv", "buffering", True),
        ("media_player.tv", "idle", False),
        ("media_player.tv", "standby", False),
        ("media_player.tv", "off", False),
        # A thermostat is on in every mode but off.
        ("climate.living", "heat", True),
        ("climate.living", "cool", True),
        ("climate.living", "off", False),
        ("light.living", "playing", False),
    ],
)
def test_left_on_for_a_duration_holds_while_the_entity_is_on_whoever_is_home(
    entity_id: str, state: str, holds: bool
) -> None:
    rule = parsed("left_on", mode="duration", minutes=30)

    for presence in (NOBODY_KNOWN, SOMEONE_HOME, EVERYONE_AWAY):
        assert condition(rule, snapshot(entity_id, state), presence) is holds


@pytest.mark.parametrize(
    ("state", "presence", "holds"),
    [
        pytest.param("on", EVERYONE_AWAY, True, id="on and everyone away"),
        pytest.param("on", SOMEONE_HOME, False, id="on and someone home"),
        # Nobody's whereabouts are known: an episode neither starts nor ends.
        pytest.param("on", NOBODY_KNOWN, None, id="on and nobody known"),
        pytest.param("off", EVERYONE_AWAY, False, id="off and everyone away"),
        pytest.param("off", NOBODY_KNOWN, False, id="off and nobody known"),
    ],
)
def test_left_on_while_away_holds_only_for_something_on_in_an_empty_house(
    state: str, presence: Presence, holds: bool | None
) -> None:
    assert condition(parsed("left_on", mode="away"), snapshot("light.living", state), presence) is holds


@pytest.mark.parametrize(
    ("state", "holds"),
    [("unavailable", True), ("unknown", None), ("on", False), ("off", False), ("21.5", False)],
)
def test_unavailable_holds_while_the_entity_is_unavailable(state: str, holds: bool | None) -> None:
    assert condition(parsed("unavailable"), snapshot("sensor.motion_battery", state), NOBODY_KNOWN) is holds


@pytest.mark.parametrize(
    ("state", "holds"),
    [("idle", True), ("playing", False), ("Idle", False), ("idle ", False), ("unavailable", None), ("unknown", None)],
)
def test_a_custom_rule_holds_while_the_entity_is_in_exactly_its_state(state: str, holds: bool | None) -> None:
    assert condition(parsed("custom", state="idle"), snapshot("media_player.tv", state), NOBODY_KNOWN) is holds


def test_a_custom_rule_may_wait_for_the_unavailable_state_itself() -> None:
    rule = parsed("custom", state="unavailable")

    assert condition(rule, snapshot("media_player.tv", "unavailable"), NOBODY_KNOWN) is True
    assert condition(rule, snapshot("media_player.tv", "unknown"), NOBODY_KNOWN) is None
    assert condition(rule, snapshot("media_player.tv", "idle"), NOBODY_KNOWN) is False


def test_a_custom_state_is_kept_and_compared_as_written_spaces_included() -> None:
    # Known defect, pinned as today's behaviour so it stays visible: a rule's
    # name and message are trimmed when it is read (notification_rules.py:451
    # and 462), its state is not (460), and the editor does not trim it either.
    # A state typed with a stray space is accepted and then never holds,
    # because no entity reports "idle " with the space.
    assert verdict(sample_rule("custom", state="idle ")) == VALID

    rule = parsed("custom", state="idle ")

    assert rule.state == "idle "
    assert condition(rule, snapshot("media_player.tv", "idle"), NOBODY_KNOWN) is False


@pytest.mark.parametrize(
    ("level", "holds"),
    [
        ("0", True),
        ("19", True),
        ("19.9", True),
        # At the threshold itself the battery is not low yet.
        ("20", False),
        ("20.0", False),
        ("21", False),
        ("100", False),
        # Not a level: nothing is known.
        ("nan", None),
        ("NaN", None),
        ("low", None),
        ("", None),
    ],
)
def test_a_battery_is_low_strictly_below_the_rule_s_threshold(level: str, holds: bool | None) -> None:
    rule = parsed("low_battery", threshold=20)

    assert condition(rule, snapshot("sensor.motion_battery", level), NOBODY_KNOWN) is holds


def test_a_battery_sensor_that_only_says_low_or_not_is_low_while_it_is_on() -> None:
    rule = parsed("low_battery", threshold=20)

    assert condition(rule, snapshot("binary_sensor.motion_battery_low", "on"), NOBODY_KNOWN) is True
    assert condition(rule, snapshot("binary_sensor.motion_battery_low", "off"), NOBODY_KNOWN) is False


@pytest.mark.parametrize(
    ("state", "level"), [("20", 20.0), ("19.5", 19.5), (" 7 ", 7.0), ("nan", None), ("unknown", None), ("full", None)]
)
def test_a_battery_level_is_the_state_as_a_number_or_nothing(state: str, level: float | None) -> None:
    assert battery_level(snapshot("sensor.motion_battery", state)) == level


@pytest.mark.xfail(
    strict=True,
    reason=(
        "known defect (low): battery_level (notification_rules.py:525) leaves out NaN but not infinity. A state "
        "of '-inf' counts as a low battery, and the engine then fails on round(level) (notification_engine.py:818, "
        "OverflowError), which also stops the rules after it from being looked at. Home Assistant's own sensors "
        "refuse a value that is not finite, so it takes a sensor it does not treat as a number (no unit, device "
        "class or state class) or a state written through the API"
    ),
)
@pytest.mark.parametrize("state", ["inf", "-inf", "Infinity"])
def test_an_infinite_reading_is_not_a_battery_level(state: str) -> None:
    assert battery_level(snapshot("sensor.motion_battery", state)) is None


def test_a_safety_rule_holds_while_the_alarm_sensor_is_on() -> None:
    assert condition(parsed("safety"), snapshot("binary_sensor.kitchen_smoke", "on"), SOMEONE_HOME) is True
    assert condition(parsed("safety"), snapshot("binary_sensor.kitchen_smoke", "off"), SOMEONE_HOME) is False


def test_a_rule_of_a_kind_this_version_does_not_know_never_has_a_known_condition() -> None:
    rule = replace(parsed("left_open"), kind="motion")

    assert condition(rule, snapshot("binary_sensor.refrigerator_door", "on"), EVERYONE_AWAY) is None


# ── Since when it holds ──────────────────────────────────────────────────────


def test_a_condition_started_when_the_entity_last_changed() -> None:
    opened = START - timedelta(minutes=12)
    door = snapshot("binary_sensor.refrigerator_door", "on", changed=opened)

    # When the last person left makes no difference to a rule that does not watch presence.
    assert condition_since(parsed("left_open"), door, Presence(True, START)) == opened
    assert condition_since(parsed("left_on", mode="duration", minutes=30), door, Presence(True, START)) == opened


def test_left_on_while_away_started_when_the_last_person_left_if_the_light_was_already_on() -> None:
    light = snapshot("light.living", "on", changed=START - timedelta(hours=2))
    left = START - timedelta(minutes=20)

    assert condition_since(parsed("left_on", mode="away"), light, Presence(True, left)) == left


def test_left_on_while_away_started_when_the_light_came_on_if_everyone_had_already_left() -> None:
    turned_on = START - timedelta(minutes=5)
    light = snapshot("light.living", "on", changed=turned_on)

    everyone_left = START - timedelta(hours=2)

    assert condition_since(parsed("left_on", mode="away"), light, Presence(True, everyone_left)) == turned_on


def test_left_on_while_away_started_when_the_light_changed_if_nobody_is_known_to_have_left() -> None:
    turned_on = START - timedelta(minutes=5)
    light = snapshot("light.living", "on", changed=turned_on)

    assert condition_since(parsed("left_on", mode="away"), light, NOBODY_KNOWN) == turned_on


# ── Who is home ──────────────────────────────────────────────────────────────


def test_nobody_s_whereabouts_are_known_without_a_person_that_reports() -> None:
    silent = [snapshot("person.sam", "unknown"), snapshot("person.alex", "unavailable")]

    assert presence_from_people([]) == Presence(None, None)
    assert presence_from_people(silent) == Presence(None, None)


def test_the_house_is_not_empty_while_one_person_is_home() -> None:
    people = [
        snapshot("person.sam", "home", changed=START - timedelta(hours=3)),
        snapshot("person.alex", "not_home", changed=START - timedelta(hours=1)),
    ]

    assert presence_from_people(people) == Presence(False, None)


def test_everyone_is_away_since_the_last_person_left() -> None:
    last_left = START - timedelta(minutes=10)
    people = [
        snapshot("person.sam", "not_home", changed=START - timedelta(hours=3)),
        # A named zone other than home is away too.
        snapshot("person.alex", "work", changed=last_left),
    ]

    assert presence_from_people(people) == Presence(True, last_left)


def test_a_person_that_does_not_report_counts_neither_as_home_nor_as_away() -> None:
    sam_left = START - timedelta(hours=3)
    people = [
        snapshot("person.sam", "not_home", changed=sam_left),
        snapshot("person.alex", "unknown", changed=START - timedelta(minutes=1)),
    ]

    assert presence_from_people(people) == Presence(True, sam_left)


# ── The entities a rule picks by itself ──────────────────────────────────────

BATTERY = {"device_class": "battery"}
BATTERY_PERCENT = {"device_class": "battery", "unit_of_measurement": "%"}
HUMIDITY_PERCENT = {"device_class": "humidity", "unit_of_measurement": "%"}


@pytest.mark.parametrize(
    ("entity_id", "attributes", "platform", "picked"),
    [
        pytest.param("sensor.motion_battery", BATTERY_PERCENT, "zha", True, id="a battery level in percent"),
        pytest.param("sensor.motion_battery", BATTERY_PERCENT, None, True, id="an entity outside the registry"),
        pytest.param("binary_sensor.motion_battery_low", BATTERY, "zha", True, id="a low battery sensor"),
        # A phone already says so itself.
        pytest.param("sensor.sam_phone_battery", BATTERY_PERCENT, "mobile_app", False, id="a phone's battery level"),
        pytest.param("binary_sensor.sam_phone_battery_low", BATTERY, "mobile_app", False, id="a phone's low battery"),
        pytest.param("sensor.motion_battery", BATTERY, "zha", False, id="a battery with no unit"),
        pytest.param("sensor.motion_battery", {**BATTERY, "unit_of_measurement": "V"}, "zha", False, id="in volts"),
        pytest.param("sensor.living_humidity", HUMIDITY_PERCENT, "zha", False, id="another percentage"),
        pytest.param("binary_sensor.refrigerator_door", {"device_class": "door"}, "zha", False, id="a door sensor"),
        pytest.param("light.living", BATTERY_PERCENT, "zha", False, id="not a sensor"),
    ],
)
def test_a_low_battery_rule_that_names_no_entity_picks_the_house_s_batteries_but_not_the_phones(
    entity_id: str, attributes: dict[str, Any], platform: str | None, picked: bool
) -> None:
    assert is_auto_candidate("low_battery", snapshot(entity_id, "50", attributes), platform) is picked


@pytest.mark.parametrize("device_class", ["moisture", "smoke", "carbon_monoxide", "gas", "safety"])
def test_a_safety_rule_that_names_no_entity_picks_every_alarm_sensor(device_class: str) -> None:
    sensor = snapshot("binary_sensor.kitchen_alarm", "off", {"device_class": device_class})

    assert is_auto_candidate("safety", sensor, "zha") is True
    assert is_auto_candidate("safety", sensor, None) is True


@pytest.mark.parametrize(
    ("entity_id", "attributes"),
    [
        ("binary_sensor.refrigerator_door", {"device_class": "door"}),
        ("binary_sensor.hall_motion", {"device_class": "motion"}),
        ("binary_sensor.motion_battery_low", BATTERY),
        ("binary_sensor.kitchen_alarm", {}),
        ("binary_sensor.kitchen_alarm", {"device_class": ["smoke"]}),
        # Only a sensor that says yes or no is an alarm.
        ("sensor.kitchen_smoke", {"device_class": "smoke"}),
    ],
)
def test_a_safety_rule_that_names_no_entity_leaves_other_sensors_alone(
    entity_id: str, attributes: dict[str, Any]
) -> None:
    assert is_auto_candidate("safety", snapshot(entity_id, "off", attributes), "zha") is False


@pytest.mark.parametrize("kind", ["left_open", "left_on", "unavailable", "custom"])
def test_the_other_templates_never_pick_entities_by_themselves(kind: str) -> None:
    battery = snapshot("sensor.motion_battery", "50", BATTERY_PERCENT)
    smoke = snapshot("binary_sensor.kitchen_smoke", "off", {"device_class": "smoke"})

    assert is_auto_candidate(kind, battery, "zha") is False
    assert is_auto_candidate(kind, smoke, "zha") is False


# ── The button a notification offers ─────────────────────────────────────────


class CoverFeature(IntFlag):
    """The first bits of Home Assistant's CoverEntityFeature, which is an IntFlag too."""

    OPEN = 1
    CLOSE = 2
    STOP = 8


def test_an_open_cover_that_can_close_gets_a_close_button() -> None:
    rule = parsed("left_open", entities=["cover.garage_door"])
    cover = snapshot("cover.garage_door", "open", {"supported_features": OPEN_AND_CLOSE})

    assert action_plan(rule, cover) == ActionPlan("close", "cover", "close_cover", "cover.garage_door")


@pytest.mark.parametrize(
    "attributes",
    [
        pytest.param({}, id="no features"),
        pytest.param({"supported_features": None}, id="features unset"),
        pytest.param({"supported_features": 0}, id="none at all"),
        pytest.param({"supported_features": OPEN_ONLY}, id="open only"),
        pytest.param({"supported_features": 12}, id="position and stop"),
        pytest.param({"supported_features": "2"}, id="text"),
        pytest.param({"supported_features": 2.0}, id="a fraction"),
        pytest.param({"supported_features": True}, id="true"),
    ],
)
def test_an_open_cover_that_cannot_close_gets_no_button(attributes: dict[str, Any]) -> None:
    rule = parsed("left_open", entities=["cover.garage_door"])

    assert action_plan(rule, snapshot("cover.garage_door", "open", attributes)) is None


@pytest.mark.xfail(
    strict=True,
    reason=(
        "known defect: close_supported (notification_rules.py:612) accepts only a value whose type is exactly "
        "int, but a live cover's state holds a CoverEntityFeature, an IntFlag, so the Close button is never offered"
    ),
)
def test_a_cover_whose_features_are_a_flag_as_home_assistant_stores_them_gets_a_close_button() -> None:
    rule = parsed("left_open", entities=["cover.garage_door"])
    features = CoverFeature.OPEN | CoverFeature.CLOSE | CoverFeature.STOP
    cover = snapshot("cover.garage_door", "open", {"supported_features": features})

    assert action_plan(rule, cover) == ActionPlan("close", "cover", "close_cover", "cover.garage_door")


def test_an_open_door_sensor_gets_no_button() -> None:
    door = snapshot("binary_sensor.refrigerator_door", "on", {"supported_features": OPEN_AND_CLOSE})

    assert action_plan(parsed("left_open"), door) is None


@pytest.mark.parametrize(
    "entity_id",
    [
        "light.living",
        "switch.coffee_maker",
        "fan.bedroom",
        "media_player.tv",
        "climate.living",
        "input_boolean.guest_mode",
        "humidifier.bedroom",
    ],
)
def test_something_left_on_gets_a_button_that_turns_it_off(entity_id: str) -> None:
    domain = entity_id.split(".")[0]

    for mode, minutes in (("away", 10), ("duration", 30)):
        rule = parsed("left_on", mode=mode, minutes=minutes, entities=[entity_id])

        assert action_plan(rule, snapshot(entity_id, "on")) == ActionPlan("off", domain, "turn_off", entity_id)


@pytest.mark.parametrize(
    ("kind", "entity_id", "state"),
    [
        ("unavailable", "sensor.motion_battery", "unavailable"),
        ("low_battery", "sensor.motion_battery", "12"),
        ("safety", "binary_sensor.kitchen_smoke", "on"),
        ("custom", "media_player.tv", "idle"),
    ],
)
def test_a_rule_with_nothing_to_switch_offers_no_service_button(kind: str, entity_id: str, state: str) -> None:
    assert action_plan(parsed(kind), snapshot(entity_id, state)) is None


def test_no_button_is_offered_for_an_entity_that_has_no_state() -> None:
    lock_it = parsed("custom", action={"verb": "lock", "entity_id": "lock.front_door"})

    assert action_plan(parsed("left_on"), None) is None
    assert action_plan(lock_it, None, snapshot("lock.front_door", "unlocked")) is None


def test_a_custom_button_acts_on_the_entity_that_triggered() -> None:
    rule = parsed("custom", action={"verb": "off", "entity_id": None})

    plan = action_plan(rule, snapshot("media_player.tv", "idle"))

    assert plan == ActionPlan("off", "media_player", "turn_off", "media_player.tv")


def test_a_custom_button_acts_on_the_entity_the_rule_names_instead() -> None:
    rule = parsed("custom", action={"verb": "lock", "entity_id": "lock.front_door"})

    # The lock's own state is not needed: locking asks for no feature.
    plan = action_plan(rule, snapshot("media_player.tv", "idle"))

    assert plan == ActionPlan("lock", "lock", "lock", "lock.front_door")


@pytest.mark.parametrize(
    ("verb", "entity_id", "service"),
    [
        ("on", "switch.coffee_maker", "turn_on"),
        ("off", "siren.hall", "turn_off"),
        ("lock", "lock.front_door", "lock"),
    ],
)
def test_a_custom_button_runs_the_service_its_verb_has_for_that_kind_of_entity(
    verb: str, entity_id: str, service: str
) -> None:
    rule = parsed("custom", action={"verb": verb, "entity_id": entity_id})

    plan = action_plan(rule, snapshot("media_player.tv", "idle"))

    assert plan == ActionPlan(verb, entity_id.split(".")[0], service, entity_id)


def test_a_custom_close_button_on_the_cover_that_triggered_needs_that_cover_to_close() -> None:
    rule = parsed("custom", entities=["cover.garage_door"], state="open", action={"verb": "close", "entity_id": None})

    can_close = snapshot("cover.garage_door", "open", {"supported_features": OPEN_AND_CLOSE})
    cannot = snapshot("cover.garage_door", "open", {"supported_features": OPEN_ONLY})

    assert action_plan(rule, can_close) == ActionPlan("close", "cover", "close_cover", "cover.garage_door")
    assert action_plan(rule, cannot) is None


def test_a_custom_close_button_on_a_named_cover_looks_at_that_cover_not_at_what_triggered() -> None:
    rule = parsed(
        "custom", entities=["binary_sensor.rain"], state="on", action={"verb": "close", "entity_id": "cover.awning"}
    )
    rain = snapshot("binary_sensor.rain", "on")
    awning_can_close = snapshot("cover.awning", "open", {"supported_features": OPEN_AND_CLOSE})
    awning_cannot = snapshot("cover.awning", "open", {"supported_features": OPEN_ONLY})

    assert action_plan(rule, rain, awning_can_close) == ActionPlan("close", "cover", "close_cover", "cover.awning")
    assert action_plan(rule, rain, awning_cannot) is None
    # The awning has no state: nothing says it can close.
    assert action_plan(rule, rain) is None
    # What the triggering entity supports does not count for the awning.
    assert action_plan(rule, snapshot("binary_sensor.rain", "on", {"supported_features": OPEN_AND_CLOSE})) is None


def test_a_custom_close_button_closes_a_valve_with_the_valve_s_own_service() -> None:
    close_the_main = {"verb": "close", "entity_id": "valve.water_main"}
    rule = parsed("custom", entities=["binary_sensor.kitchen_leak"], state="on", action=close_the_main)
    leak = snapshot("binary_sensor.kitchen_leak", "on")
    valve = snapshot("valve.water_main", "open", {"supported_features": OPEN_AND_CLOSE})

    assert action_plan(rule, leak, valve) == ActionPlan("close", "valve", "close_valve", "valve.water_main")


def test_a_custom_button_the_entity_cannot_run_is_left_out() -> None:
    # The validator refuses such a rule; the engine still does not offer the button.
    rule = replace(parsed("custom"), action=CustomAction("lock", None))

    assert action_plan(rule, snapshot("media_player.tv", "idle")) is None
