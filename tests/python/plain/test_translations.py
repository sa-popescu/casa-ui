"""The integration's side of the four-language rule: every language has every key.

Home Assistant reads what the integration shows in Settings (the setup and
options forms, the entity and action names) from translations/<language>.json,
and strings.json is the list those files are written from. The notification
texts and the names of the first house modes are in Python, in the same four
languages. A key missing in one language shows up as English or as a bare key
on somebody's screen, so the key trees are compared here. Wording is not.
"""

from __future__ import annotations

from collections.abc import Mapping
import json
from pathlib import Path
from typing import Any

import pytest

import casaui_plain
from casaui_plain.house_modes import DEFAULT_MODE_NAMES
from casaui_plain.notification_texts import LANGUAGES, TEXTS

INTEGRATION_DIRECTORY = Path(casaui_plain.__path__[0])
TRANSLATIONS_DIRECTORY = INTEGRATION_DIRECTORY / "translations"
FOUR_LANGUAGES = ("en", "fr", "it", "ro")


def read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def repeated_keys(path: Path) -> list[str]:
    """The keys a file writes twice inside one object; json keeps only the last of them."""
    repeated: list[str] = []

    def note_repeats(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        keys = [key for key, _ in pairs]
        repeated.extend(sorted({key for key in keys if keys.count(key) > 1}))
        return dict(pairs)

    json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=note_repeats)
    return repeated


def leaves(node: Mapping[str, Any], prefix: str = "") -> dict[str, Any]:
    """Every value of a translation file under its dotted path, such as "config.step.user.title"."""
    found: dict[str, Any] = {}
    for key, value in node.items():
        path = f"{prefix}.{key}" if prefix else key
        if isinstance(value, Mapping):
            found.update(leaves(value, path))
        else:
            found[path] = value
    return found


def strings() -> dict[str, Any]:
    return leaves(read_json(INTEGRATION_DIRECTORY / "strings.json"))


def translation(language: str) -> dict[str, Any]:
    return leaves(read_json(TRANSLATIONS_DIRECTORY / f"{language}.json"))


# ── The files Home Assistant reads ───────────────────────────────────────────


def test_a_translation_file_is_read_down_to_its_single_texts() -> None:
    # The comparisons below are about single texts under their full paths, not
    # about the top-level sections. An invented file shows the reading itself,
    # so this does not break when a key of the real files is renamed.
    file = {"title": "Sample", "entity": {"sensor": {"screen": {"name": "Screen", "state": {"on": "On"}}}}}

    assert leaves(file) == {
        "title": "Sample",
        "entity.sensor.screen.name": "Screen",
        "entity.sensor.screen.state.on": "On",
    }
    # And they are not comparisons of nothing with nothing.
    assert strings(), "strings.json holds no text at all"


def test_the_integration_is_translated_into_exactly_the_four_languages() -> None:
    files = sorted(path.name for path in TRANSLATIONS_DIRECTORY.glob("*.json"))

    assert files == ["en.json", "fr.json", "it.json", "ro.json"]


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_a_translation_has_exactly_the_keys_of_strings_json(language: str) -> None:
    expected = set(strings())
    translated = set(translation(language))

    assert sorted(expected - translated) == [], f"{language}.json lacks keys strings.json has"
    assert sorted(translated - expected) == [], f"{language}.json has keys strings.json lacks"


@pytest.mark.parametrize("name", ["strings", *FOUR_LANGUAGES])
def test_every_key_has_a_text_that_says_something(name: str) -> None:
    found = strings() if name == "strings" else translation(name)

    assert [path for path, value in found.items() if not isinstance(value, str) or not value.strip()] == []


@pytest.mark.parametrize("name", ["strings", *FOUR_LANGUAGES])
def test_no_file_writes_a_key_twice(name: str) -> None:
    # The second text would silently replace the first, and the key trees would still agree.
    path = INTEGRATION_DIRECTORY / "strings.json" if name == "strings" else TRANSLATIONS_DIRECTORY / f"{name}.json"

    assert repeated_keys(path) == []


# ── The texts kept in Python ─────────────────────────────────────────────────


def test_python_keeps_its_texts_in_the_same_four_languages() -> None:
    assert sorted(TEXTS) == list(FOUR_LANGUAGES)
    assert sorted(LANGUAGES) == list(FOUR_LANGUAGES)
    assert sorted(DEFAULT_MODE_NAMES) == list(FOUR_LANGUAGES)


@pytest.mark.parametrize("language", ["fr", "it", "ro"])
def test_the_notification_texts_have_the_same_keys_in_every_language(language: str) -> None:
    english = set(TEXTS["en"])
    translated = set(TEXTS[language])

    assert sorted(english - translated) == [], f"the {language} notification texts lack keys the English ones have"
    assert sorted(translated - english) == [], f"the {language} notification texts have keys the English ones lack"


@pytest.mark.parametrize("language", FOUR_LANGUAGES)
def test_the_first_house_modes_have_a_name_in_every_language(language: str) -> None:
    names = DEFAULT_MODE_NAMES[language]

    assert sorted(names) == ["away", "home", "night", "vacation"]
    assert [mode for mode, name in names.items() if not name.strip()] == []
