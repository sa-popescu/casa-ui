"""Taking one automation out of a YAML file as text (automation_yaml_text.py).

Only the item's own lines go; comments, blank lines and the other items stay
as written. A list left empty becomes [] so its key keeps a list, and what the
module cannot cut with certainty it refuses.
"""

from __future__ import annotations

import pytest

from casaui_plain.automation_yaml_text import CutRefused, cut_list_item, has_resolved_tags

PACKAGE = """\
# The TV
automation:
  - id: tv_on
    alias: TV on
    triggers:
      - trigger: state
        entity_id: media_player.tv
  # Turns the TV off at bedtime
  - alias: TV off
    triggers:
      - trigger: time
        at: "23:00"
    actions:
      - action: media_player.turn_off

script:
  tv_reset:
    sequence: []
"""


def test_takes_out_only_the_item_and_keeps_the_comments() -> None:
    cut = cut_list_item(PACKAGE, 9)
    assert cut.block.startswith("  - alias: TV off\n")
    assert cut.block.endswith("      - action: media_player.turn_off\n")
    assert "# Turns the TV off at bedtime" in cut.text
    assert "alias: TV off" not in cut.text
    assert "tv_on" in cut.text and "tv_reset" in cut.text
    assert cut.text.endswith("\nscript:\n  tv_reset:\n    sequence: []\n")


def test_the_first_item_leaves_the_second() -> None:
    cut = cut_list_item(PACKAGE, 3)
    assert "tv_on" not in cut.text
    assert "  - alias: TV off\n" in cut.text
    assert "automation:\n  # Turns" in cut.text


def test_the_last_item_of_a_list_leaves_an_empty_list() -> None:
    text = "automation:  # mine\n- alias: Only\n  actions: []\nlight: []\n"
    cut = cut_list_item(text, 2)
    assert cut.text == "automation: []  # mine\nlight: []\n"


def test_a_dash_alone_above_the_first_key() -> None:
    text = "automation:\n  -\n    alias: A\n  - alias: B\n"
    assert cut_list_item(text, 3).text == "automation:\n  - alias: B\n"


def test_a_file_that_was_only_this_list() -> None:
    text = "# from automations/\n- alias: A\n  actions: []\n"
    assert cut_list_item(text, 2).text == "# from automations/\n[]\n"


def test_keeps_windows_line_endings() -> None:
    text = "automation:\r\n  - alias: A\r\n  - alias: B\r\n"
    assert cut_list_item(text, 2).text == "automation:\r\n  - alias: B\r\n"


@pytest.mark.parametrize(
    ("text", "line"),
    [
        ("automation: [{alias: A}]\n", 1),  # a flow list
        ("automation:\n  alias: A\n", 2),  # a mapping, not a list item
        ("automation:\n  - alias: A\n", 9),  # past the end
        ("automation:\n\t- alias: A\n", 2),  # tabs
    ],
)
def test_refuses_what_it_cannot_cut_with_certainty(text: str, line: int) -> None:
    with pytest.raises(CutRefused) as refused:
        cut_list_item(text, line)
    assert refused.value.reason == "layout"


@pytest.mark.parametrize(
    ("block", "tagged"),
    [
        ("- alias: A\n  data:\n    token: !secret tv_token\n", True),
        ("- alias: A\n  actions: !include tv_actions.yaml\n", True),
        ("- alias: A\n  data:\n    key: !env_var KEY\n", True),
        ("- alias: Wow!\n  # !secret in a comment\n", False),
        ("- alias: A\n  data:\n    message: 'Hello !world'\n", False),
    ],
)
def test_finds_the_tags_loading_replaces(block: str, tagged: bool) -> None:
    assert has_resolved_tags(block) is tagged
