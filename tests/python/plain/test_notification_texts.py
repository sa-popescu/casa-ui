"""The words of the push notifications, in the four languages Casa UI speaks.

The integration sends notifications with the app closed, so notification_texts.py
keeps its own small catalog, picks the server's language, counts minutes and
hours the way each language does and fills a text's placeholders. The engine
builds its keys from the rules' own names (title.<kind>, button.<verb>), so the
catalog is also held against those.
"""

from __future__ import annotations

import pytest

from casaui_plain.notification_rules import CUSTOM_VERBS, KINDS, SAFETY_DEVICE_CLASSES
from casaui_plain.notification_texts import (
    PLACEHOLDER,
    TEXTS,
    format_duration,
    plural_form,
    resolve_language,
    text,
)

FOUR_LANGUAGES = ("ro", "en", "it", "fr")

# The values the engine hands over with each message (_compose in
# notification_engine.py). A message may use fewer, never others.
MESSAGE_VALUES: dict[str, set[str]] = {
    "message.left_open": {"name", "duration"},
    "message.left_on_duration": {"name", "duration"},
    "message.left_on_away": {"name", "duration"},
    "message.unavailable": {"device", "duration"},
    "message.low_battery_level": {"device", "level"},
    "message.low_battery": {"device"},
    "message.safety": {"name", "duration"},
    "message.custom_duration": {"name", "duration", "state"},
    "message.custom_now": {"name", "duration", "state"},
    # Sent as it is written, with no values.
    "message.test": set(),
}


# ── Which language ───────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("language", "spoken"),
    [
        ("ro", "ro"),
        ("en", "en"),
        ("it", "it"),
        ("fr", "fr"),
        # A regional variant speaks its language, however it is written.
        ("en-GB", "en"),
        ("fr-CA", "fr"),
        ("fr_CA", "fr"),
        ("ro_RO", "ro"),
        ("RO", "ro"),
        ("It-CH", "it"),
        # Anything else is answered in English.
        ("de", "en"),
        ("pt-BR", "en"),
        ("zh-Hans", "en"),
        ("", "en"),
        (None, "en"),
    ],
)
def test_home_assistant_s_language_becomes_one_of_the_four_or_english(language: str | None, spoken: str) -> None:
    assert resolve_language(language) == spoken


# ── Counting ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("count", "form"),
    [
        (0, "few"),
        (1, "one"),
        (2, "few"),
        (19, "few"),
        # From 20 on Romanian says "de": 20 de minute.
        (20, "other"),
        (100, "other"),
        # And again without it for 1 to 19 after each hundred: 101 minute.
        (101, "few"),
        (119, "few"),
        (120, "other"),
    ],
)
def test_romanian_counts_one_then_a_few_up_to_nineteen_then_the_rest(count: int, form: str) -> None:
    assert plural_form("ro", count) == form


@pytest.mark.parametrize(("count", "form"), [(0, "one"), (1, "one"), (2, "other"), (21, "other")])
def test_french_counts_nothing_like_one(count: int, form: str) -> None:
    assert plural_form("fr", count) == form


@pytest.mark.parametrize("language", ["en", "it"])
@pytest.mark.parametrize(("count", "form"), [(0, "other"), (1, "one"), (2, "other"), (21, "other")])
def test_english_and_italian_only_tell_one_from_the_rest(language: str, count: int, form: str) -> None:
    assert plural_form(language, count) == form


@pytest.mark.parametrize(
    ("language", "minutes", "said"),
    [
        ("ro", 0, "0 minute"),
        ("ro", 1, "1 minut"),
        ("ro", 5, "5 minute"),
        ("ro", 19, "19 minute"),
        ("ro", 20, "20 de minute"),
        ("ro", 59, "59 de minute"),
        ("ro", 60, "1 oră"),
        ("ro", 120, "2 ore"),
        ("ro", 1200, "20 de ore"),
        ("ro", 1440, "24 de ore"),
        ("ro", 61, "1 h 1 min"),
        ("ro", 90, "1 h 30 min"),
        ("en", 0, "0 minutes"),
        ("en", 1, "1 minute"),
        ("en", 30, "30 minutes"),
        ("en", 60, "1 hour"),
        ("en", 120, "2 hours"),
        ("en", 150, "2 h 30 min"),
        ("it", 1, "1 minuto"),
        ("it", 45, "45 minuti"),
        ("it", 60, "1 ora"),
        ("it", 180, "3 ore"),
        ("fr", 0, "0 minute"),
        ("fr", 1, "1 minute"),
        ("fr", 2, "2 minutes"),
        ("fr", 60, "1 heure"),
        ("fr", 120, "2 heures"),
        ("fr", 2880, "48 heures"),
    ],
)
def test_a_duration_is_said_the_way_the_language_counts(language: str, minutes: int, said: str) -> None:
    assert format_duration(language, minutes) == said


def test_a_duration_below_zero_is_said_as_zero() -> None:
    assert format_duration("en", -5) == "0 minutes"


def test_a_duration_in_a_language_casa_ui_does_not_speak_is_said_in_english() -> None:
    assert format_duration("de", 1) == "1 minute"
    assert format_duration("de", 5) == "5 minutes"


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_every_duration_a_rule_can_reach_has_its_words(language: str) -> None:
    # 2880 minutes is the longest a rule waits. A way of counting that the
    # catalog has no text for would come out as its key ("unit.minute.many"),
    # and a text asking for a value it is not given would keep its braces.
    # (A text only one language lacks is said in English instead; that is
    # caught by the key comparison in test_translations.py.)
    said = {minutes: format_duration(language, minutes) for minutes in range(2881)}

    assert [minutes for minutes, words in said.items() if "unit." in words or "{" in words] == []


# ── Reading a text ───────────────────────────────────────────────────────────


def test_a_text_is_read_from_its_language_s_catalog() -> None:
    assert text("ro", "button.snooze") == "Amână 1 h"
    assert text("en", "button.snooze") == "Snooze 1 h"
    assert text("it", "button.snooze") == "Rimanda di 1 h"
    assert text("fr", "button.snooze") == "Reporter d’1 h"


def test_a_language_without_a_catalog_reads_the_english_one() -> None:
    assert text("de", "title.low_battery") == "Low battery"


def test_a_text_one_language_lacks_is_read_from_the_english_catalog(monkeypatch: pytest.MonkeyPatch) -> None:
    # Every language has every key today (test_translations.py), so the test
    # reads a Romanian catalog without one. A copy takes its place, and the
    # module's own catalog is back untouched afterwards.
    without_lock = {key: template for key, template in TEXTS["ro"].items() if key != "button.lock"}
    monkeypatch.setitem(TEXTS, "ro", without_lock)

    assert text("ro", "button.lock") == "Lock"
    assert text("ro", "button.close") == "Închide"


def test_a_key_no_catalog_has_is_answered_as_it_is() -> None:
    assert text("ro", "title.motion") == "title.motion"


def test_values_fill_the_placeholders_of_a_text() -> None:
    values = {"name": "Refrigerator door", "duration": "5 minutes"}

    assert text("en", "message.left_open", values) == "Refrigerator door: open for 5 minutes."


def test_a_value_that_is_not_text_is_written_as_text() -> None:
    values = {"device": "Motion sensor", "level": 15}

    assert text("en", "message.low_battery_level", values) == "Motion sensor: battery at 15 %."


@pytest.mark.parametrize(
    ("values", "said"),
    [
        # A device named like a placeholder keeps its name, whichever comes first in the text.
        ({"name": "{duration}", "duration": "5 minutes"}, "{duration}: open for 5 minutes."),
        ({"name": "Refrigerator door", "duration": "{name}"}, "Refrigerator door: open for {name}."),
        ({"name": "}{ door {", "duration": "5 minutes"}, "}{ door {: open for 5 minutes."),
    ],
)
def test_a_value_holding_a_placeholder_or_braces_is_written_as_it_is(values: dict[str, str], said: str) -> None:
    assert text("en", "message.left_open", values) == said


def test_a_placeholder_with_no_value_stays_as_written() -> None:
    assert text("en", "message.left_open", {"name": "Refrigerator door"}) == "Refrigerator door: open for {duration}."


def test_a_text_asked_for_without_values_is_the_template_itself() -> None:
    assert text("en", "message.left_open") == "{name}: open for {duration}."
    assert text("en", "message.left_open", {}) == "{name}: open for {duration}."


# ── The catalog against what the engine asks for ─────────────────────────────


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_no_text_is_empty(language: str) -> None:
    # An empty text would be read from the English catalog without a word of warning.
    assert [key for key, template in TEXTS[language].items() if not template.strip()] == []


@pytest.mark.parametrize("language", ["ro", "it", "fr"])
def test_a_translated_text_has_the_placeholders_of_the_english_one(language: str) -> None:
    def placeholders(key: str, of: str) -> set[str]:
        return set(PLACEHOLDER.findall(TEXTS[of].get(key, "")))

    different = [key for key in TEXTS["en"] if placeholders(key, language) != placeholders(key, "en")]

    assert different == []


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_a_message_asks_only_for_values_the_engine_gives_it(language: str) -> None:
    # A placeholder nobody fills reaches the phone as it is written: "{device}".
    messages = {key: template for key, template in TEXTS[language].items() if key.startswith("message.")}

    assert sorted(messages) == sorted(MESSAGE_VALUES)
    assert [
        key for key, template in messages.items() if not set(PLACEHOLDER.findall(template)) <= MESSAGE_VALUES[key]
    ] == []


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_a_title_or_a_button_is_said_as_written_with_nothing_to_fill_in(language: str) -> None:
    # The engine reads these without values, so a brace in one would be shown.
    fixed = {key: template for key, template in TEXTS[language].items() if key.startswith(("title.", "button."))}

    assert [key for key, template in fixed.items() if "{" in template or "}" in template] == []


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_every_kind_of_rule_has_a_title(language: str) -> None:
    assert [kind for kind in KINDS if f"title.{kind}" not in TEXTS[language]] == []


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_every_alarm_a_safety_sensor_can_raise_has_its_own_title(language: str) -> None:
    # "safety" itself is the general alarm, which reads title.safety.
    alarms = sorted(SAFETY_DEVICE_CLASSES - {"safety"})

    assert alarms == ["carbon_monoxide", "gas", "moisture", "smoke"]
    assert [alarm for alarm in alarms if f"title.safety.{alarm}" not in TEXTS[language]] == []


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_every_button_a_notification_can_offer_has_a_label(language: str) -> None:
    buttons = [*CUSTOM_VERBS, "snooze", "ack", "test"]

    assert [button for button in buttons if f"button.{button}" not in TEXTS[language]] == []


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_the_test_notification_names_the_button_it_asks_for(language: str) -> None:
    assert text(language, "button.test") in text(language, "message.test")
