"""The AI fixer's rules: which problem it asks about, what the AI may do, and
how a fix is judged a quarter of an hour later."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from casaui_plain.supervisor_fixer import (
    BLIP_LOOKS,
    MAX_ATTEMPTS,
    VERIFY_AFTER,
    Allowed,
    Observation,
    apply_edit,
    changes_today,
    instructions,
    observe,
    parse,
    pick,
    reload_for,
    snippets,
    tokens_of,
    verify,
)

NOW = datetime(2026, 12, 5, 15, 0, tzinfo=UTC)

AUTOMATIONS = """- id: '1700000000001'
  alias: Dormitor - Telecomandă ventilator
  triggers:
  - device_id: 791ec5a968d3534407ab3ef97f17bfdb
    domain: zha
    type: remote_button_short_press
  actions:
  - action: fan.toggle
    target:
      entity_id: fan.dormitor
- id: '1700000000002'
  alias: Altceva
  actions:
  - action: light.turn_on
"""


def log(key: str = "log:a", count: int = 1, message: str = "Invalid config for template") -> Observation:
    return Observation(key=key, kind="log", subject="homeassistant.helpers.template", message=message, count=count)


def allowed(**kwargs) -> Allowed:
    values = {
        "entries": frozenset({"e1"}),
        "addons": frozenset({"core_mosquitto"}),
        "entities": frozenset({"sensor.broken_feed", "camera.cam_direct"}),
        "files": {"automations.yaml": AUTOMATIONS},
        "can_change": True,
    }
    values.update(kwargs)
    return Allowed(**values)


def test_a_log_error_is_active_only_while_its_count_grows() -> None:
    issues: dict = {}
    observe(issues, [log(count=5)], NOW)
    assert issues["log:a"]["looks"] == 1 and issues["log:a"]["count"] == 5

    observe(issues, [log(count=5)], NOW + timedelta(minutes=5))
    assert issues["log:a"]["looks"] == 1 and issues["log:a"]["last_active"] == NOW.isoformat()

    observe(issues, [log(count=9)], NOW + timedelta(minutes=10))
    assert issues["log:a"]["looks"] == 2


def test_the_fixer_picks_a_real_error_at_once_but_a_network_blip_only_once_it_persists() -> None:
    issues: dict = {}
    blip = log("log:b", 50, "Error from stream worker: Error opening stream (Operation timed out, rtsp://x)")
    observe(issues, [log(count=2), blip], NOW)
    assert pick(issues, NOW) == "log:a"

    issues["log:a"]["status"] = "advised"
    assert pick(issues, NOW) is None
    for look in range(1, BLIP_LOOKS):
        observe(issues, [Observation(**{**blip.__dict__, "count": 50 + look})], NOW + timedelta(minutes=5 * look))
    assert pick(issues, NOW + timedelta(minutes=5 * (BLIP_LOOKS - 1))) == "log:b"
    # Quiet for longer than a quarter of an hour: not worth asking any more.
    assert pick(issues, NOW + timedelta(hours=2)) is None


def test_entries_come_before_log_errors() -> None:
    issues: dict = {}
    observe(issues, [log(count=500), Observation(key="entry:e1", kind="entry", subject="Tapo", message="setup_error", entry_id="e1")], NOW)

    assert pick(issues, NOW) == "entry:e1"
    assert pick(issues, NOW, ignored_entries=["e1"]) == "log:a"


def test_a_fix_is_judged_after_a_quarter_of_an_hour() -> None:
    issues: dict = {}
    observe(issues, [log(count=5)], NOW)
    issue = issues["log:a"]
    issue.update(
        status="fixing", settle=True, acted_at=NOW.isoformat(),
        attempts=[{"at": NOW.isoformat(), "action": "reload_yaml", "result": "pending"}],
    )

    assert verify(issues, NOW + VERIFY_AFTER - timedelta(minutes=1)) == []
    # The look right after still counts errors logged during the fix: that does not count.
    observe(issues, [log(count=6)], NOW + timedelta(minutes=5))
    observe(issues, [log(count=6)], NOW + timedelta(minutes=10))
    verdicts = verify(issues, NOW + VERIFY_AFTER)
    assert [verdict.outcome for verdict in verdicts] == ["fixed"]
    assert issue["status"] == "fixed" and issue["attempts"][-1]["result"] == "fixed"

    # It came back: watched again.
    observe(issues, [log(count=7)], NOW + timedelta(hours=1))
    verify(issues, NOW + timedelta(hours=1))
    assert issue["status"] == "watching"


def test_a_fix_that_did_not_help_is_retried_then_left_to_a_person() -> None:
    issues: dict = {}
    observe(issues, [log(count=5)], NOW)
    issue = issues["log:a"]
    for attempt in range(MAX_ATTEMPTS):
        acted = NOW + timedelta(hours=attempt)
        issue["attempts"].append({"at": acted.isoformat(), "action": "reload_yaml", "result": "pending"})
        issue.update(status="fixing", acted_at=acted.isoformat())
        observe(issues, [log(count=10 + attempt * 10)], acted + timedelta(minutes=10))
        verdicts = verify(issues, acted + VERIFY_AFTER)
        expected = "gave_up" if attempt == MAX_ATTEMPTS - 1 else "retry"
        assert [verdict.outcome for verdict in verdicts] == [expected]
    assert issue["status"] == "gave_up"
    assert pick(issues, NOW + timedelta(hours=MAX_ATTEMPTS)) is None


def test_the_ai_may_only_pick_an_allowed_action_on_a_known_target() -> None:
    assert parse({"summary": "Tapo", "action": "reload_entry", "target": "e1"}, allowed()).action == "reload_entry"
    assert parse({"summary": "x", "action": "reload_yaml", "target": "automation"}, allowed()).action == "reload_yaml"
    assert parse({"summary": "x", "action": "disable_entity", "target": "sensor.broken_feed"}, allowed()).action == "disable_entity"
    # A camera may be cast to the TV: never disabled, even when offered.
    assert parse({"summary": "x", "action": "disable_entity", "target": "camera.cam_direct"}, allowed()).action == "none"
    for data in (
        {"summary": "x", "action": "reload_entry", "target": "nope"},
        {"summary": "x", "action": "reload_yaml", "target": "zha"},
        {"summary": "x", "action": "restart_addon", "target": "evil"},
        {"summary": "x", "action": "disable_entity", "target": "light.used"},
        {"summary": "x", "action": "delete_everything"},
    ):
        choice = parse(data, allowed())
        assert choice.action == "none" and choice.refused
    assert parse({"summary": "x", "action": "disable_entity", "target": "sensor.broken_feed"}, allowed(can_change=False)).action == "none"
    assert parse({"action": "none"}, allowed()) is None
    assert parse("text", allowed()) is None


def test_an_edit_must_name_one_exact_excerpt_of_a_file_it_was_shown() -> None:
    good = {
        "summary": "Telecomanda folosea ZHA",
        "action": "edit_config",
        "path": "automations.yaml",
        "find": "  - device_id: 791ec5a968d3534407ab3ef97f17bfdb\n    domain: zha",
        "replace": "  - device_id: 0123456789abcdef0123456789abcdef\n    domain: mqtt",
    }
    choice = parse(good, allowed())
    assert choice.action == "edit_config"
    assert "domain: mqtt" in apply_edit(AUTOMATIONS, choice.find, choice.replace)

    fenced = {**good, "find": "```yaml\n" + good["find"] + "\n```"}
    assert parse(fenced, allowed()).action == "edit_config"
    for change in (
        {"path": "configuration.yaml"},
        {"find": "  - action: light.turn_on\n  - nope"},
        {"find": "  actions:"},
        {"replace": good["find"]},
        {"replace": "password: !secret other"},
    ):
        assert parse({**good, **change}, allowed()).action == "none", change


def test_tokens_snippets_and_the_prompt() -> None:
    text = "homeassistant.components.stream.stream.camera.tapo_direct Unable to get zha device 791ec5a968d3534407ab3ef97f17bfdb"
    assert tokens_of(text) == ["camera.tapo_direct", "791ec5a968d3534407ab3ef97f17bfdb"]

    found = snippets({"automations.yaml": AUTOMATIONS, "scripts.yaml": "x: 1\n"}, ["791ec5a968d3534407ab3ef97f17bfdb"])
    assert len(found) == 1 and found[0][0] == "automations.yaml"
    assert found[0][1].startswith("- id: '1700000000001'") and "Altceva" not in found[0][1]

    issue = {"kind": "log", "subject": "automation", "message": text, "count": 4, "attempts": [{"action": "reload_yaml", "target": "automation", "result": "failed"}]}
    prompt = instructions("ro", issue, found, ['e1 tapo "Tapo" loaded'], ["core_mosquitto (started)"], True)
    assert "Romanian" in prompt and "edit_config" in prompt and "reload_yaml automation: failed" in prompt
    assert "edit_config" not in instructions("ro", issue, [], [], [], True)
    assert "disable_entity" not in instructions("ro", issue, found, [], [], False)


def test_changes_are_counted_per_day_and_edits_reload_their_domain() -> None:
    issues = {
        "a": {"attempts": [{"at": NOW.isoformat(), "action": "edit_config"}, {"at": NOW.isoformat(), "action": "reload_yaml"}]},
        "b": {"attempts": [{"at": (NOW - timedelta(days=2)).isoformat(), "action": "disable_entity"}]},
    }
    assert changes_today(issues, NOW) == 1
    assert (reload_for("automations.yaml"), reload_for("packages/x.yaml"), reload_for("scripts.yaml")) == ("automation", "all", "script")
