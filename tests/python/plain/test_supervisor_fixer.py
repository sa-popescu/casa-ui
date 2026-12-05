"""The AI fixer's rules: which problem it asks about, what the AI may do, and
how a fix is judged a quarter of an hour later."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from casaui_plain.supervisor_fixer import (
    ASK_ISSUES,
    ASK_LIST,
    BLIP_LOOKS,
    MAX_ATTEMPTS,
    VERIFY_AFTER,
    Allowed,
    Observation,
    apply_edit,
    ask_instructions,
    ask_plan,
    ask_structure,
    changes_today,
    instructions,
    issue_line,
    observe,
    parse,
    parse_ask,
    pick,
    reload_for,
    snippets,
    split_selected,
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


# ------------------------------------------------------ the owner's question


def test_a_warning_is_looked_at_only_when_the_owner_asks() -> None:
    issues: dict = {}
    warning = Observation(key="log:w", kind="log", subject="template", message="deprecated", count=1, level="WARNING")
    observe(issues, [warning], NOW)
    assert issues["log:w"]["level"] == "WARNING"
    assert pick(issues, NOW) is None
    assert ask_plan(issues, ["log:w"]).order == ["log:w"]


def test_a_question_is_about_what_is_in_the_log_now_most_important_first() -> None:
    issues: dict = {}
    observe(
        issues,
        [
            Observation(key="log:w", kind="log", subject="template", message="deprecated", count=40, level="WARNING"),
            Observation(key="log:few", kind="log", subject="gree", message="Error setting up", count=2, level="ERROR"),
            Observation(key="log:many", kind="log", subject="androidtv", message="ADB timed out", count=9, level="ERROR"),
            Observation(key="entry:e1", kind="entry", subject="Tapo", message="setup_error", entry_id="e1"),
            Observation(key="entry:e2", kind="entry", subject="Ignorat", message="setup_error", entry_id="e2"),
            log("log:muted"),
        ],
        NOW,
    )
    issues["log:muted"]["status"] = "muted"

    plan = ask_plan(issues, ["log:w", "log:few", "log:many", "entry:e1", "entry:e2", "log:muted", "log:gone"], ["e2"])
    assert plan.order == ["entry:e1", "log:many", "log:few", "log:w"]
    assert plan.muted == 1


def test_a_fix_being_checked_or_done_is_only_said_and_the_rest_waits() -> None:
    issues = {f"k{index}": {"key": f"k{index}", "status": "watching"} for index in range(ASK_ISSUES + 2)}
    issues["k0"]["status"] = "fixing"
    issues["k1"]["status"] = "fixed"
    issues["k2"]["status"] = "gave_up"

    split = split_selected(issues, list(issues))
    assert split.fixing == ["k0"] and split.fixed == ["k1"]
    assert split.ask[0] == "k2" and len(split.ask) == ASK_ISSUES
    assert split.more == len(issues) - 2 - ASK_ISSUES


def test_the_ai_reads_the_question_with_the_problems_and_says_what_to_work_on() -> None:
    issue = {
        "kind": "log", "level": "ERROR", "subject": "custom_components.gree_custom", "count": 4, "status": "gave_up",
        "message": "Error setting up device f4911e3f3505",
        "attempts": [{"action": "reload_entry", "target": "e1", "result": "failed"}],
    }
    line = issue_line(issue)
    assert line.startswith("[error] custom_components.gree_custom: Error setting up device")
    assert "4 times" in line and "earlier fixes did not help" in line and "reload_entry e1 (failed)" in line

    prompt = ask_instructions("ro", "Uită-te acum și rezolvă erorile", [line], ['e1 gree_custom "Gree" setup_retry'], ["a0d7b954_cloudflared (started)"], ["2026-12-05T18:00 ai_fix: x (reported)"])
    assert "Romanian" in prompt and "Uită-te acum" in prompt and "1. [error]" in prompt
    assert "setup_retry" in prompt and "cloudflared" in prompt and "ai_fix" in prompt
    assert set(ask_structure()) == {"reply", "fix"}

    assert parse_ask({"reply": "Aerul nu răspunde.", "fix": "2, 1, 9, 2"}, 3) == ("Aerul nu răspunde.", [1, 0])
    assert parse_ask({"reply": "Le iau pe toate.", "fix": "toate"}, 3) == ("Le iau pe toate.", [0, 1, 2])
    assert parse_ask({"reply": "x", "fix": "all"}, ASK_LIST + 5)[1] == list(range(ASK_LIST))
    assert parse_ask({"reply": "Nu e nimic de făcut.", "fix": ""}, 3) == ("Nu e nimic de făcut.", [])
    assert parse_ask({"reply": "", "fix": ""}, 3) is None
    assert parse_ask("text", 3) is None


def test_the_owner_s_words_reach_the_ai_working_on_one_problem() -> None:
    issue = {"kind": "log", "subject": "automation", "message": "Device is off", "count": 1}
    prompt = instructions("ro", issue, [], [], [], True, request="Nu mai opri camera de la TV")
    assert "The owner asked you just now" in prompt and "Nu mai opri camera de la TV" in prompt
    assert "The owner asked" not in instructions("ro", issue, [], [], [], True)


def test_a_device_out_of_reach_is_not_offered_a_reload() -> None:
    issues: dict = {}
    observe(issues, [log("log:g", 4, "Error setting up device f4911e3f3505: Failed to communicate with device '192.168.0.56:7000'")], NOW)
    issue = issues["log:g"]
    assert issue["blip"] is True

    prompt = instructions("ro", issue, [], ['e1 tapo "Tapo" loaded'], [], True)
    assert "reload_entry" not in prompt and "does not answer on the network" in prompt
    assert "reload_entry" in instructions("ro", {**issue, "blip": False}, [], [], [], True)
    # And refused if it is chosen anyway (supervisor.py offers no entries then).
    refused = parse({"summary": "x", "action": "reload_entry", "target": "e1"}, allowed(entries=frozenset()))
    assert refused is not None and refused.action == "none" and refused.refused
