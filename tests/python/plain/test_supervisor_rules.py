"""The supervisor's rules: what it reloads, what it reports, what it pushes."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from casaui_plain.supervisor_rules import (
    DARK_GRACE,
    FAILED_GRACE,
    MAX_JOURNAL,
    RELOAD_LIMIT,
    EntryView,
    Memory,
    add_rows,
    forget_old,
    journal_row,
    log_key,
    new_log_errors,
    new_repairs,
    plan_entries,
    push_for,
)

NOW = datetime(2026, 12, 4, 20, 0, tzinfo=UTC)
LONG_AGO = NOW - timedelta(hours=2)


def entry(entry_id: str = "e1", domain: str = "tapo", state: str = "loaded", **kwargs) -> EntryView:
    return EntryView(entry_id=entry_id, domain=domain, title=f"{domain} {entry_id}", state=state, disabled=False, **kwargs)


def test_a_failed_entry_waits_for_home_assistant_first() -> None:
    failed = entry(state="setup_retry")

    assert plan_entries([failed], Memory(), NOW, {"e1": NOW - FAILED_GRACE + timedelta(seconds=1)}) == []
    assert plan_entries([failed], Memory(), NOW, {}) == []
    plans = plan_entries([failed], Memory(), NOW, {"e1": NOW - FAILED_GRACE})
    assert [(plan.action, plan.reason) for plan in plans] == [("reload", "failed")]


def test_a_loaded_entry_with_every_entity_unavailable_long_enough_is_dark() -> None:
    dark = entry(entities=(("unavailable", LONG_AGO), ("unavailable", NOW - DARK_GRACE)))
    lit = entry(entities=(("unavailable", LONG_AGO), ("on", LONG_AGO)))
    fresh = entry(entities=(("unavailable", NOW - timedelta(minutes=1)),))
    empty = entry()

    assert [plan.reason for plan in plan_entries([dark], Memory(), NOW, {})] == ["dark"]
    assert plan_entries([lit, fresh, empty], Memory(), NOW, {}) == []


def test_televisions_casa_ui_disabled_and_ignored_entries_are_left_alone() -> None:
    unavailable = (("unavailable", LONG_AGO),)
    entries = [
        entry("tv", "webostv", entities=unavailable),
        entry("me", "casaui", state="setup_error"),
        EntryView("off", "tapo", "Off", "setup_error", disabled=True),
        entry("ign", "gree", state="setup_error"),
    ]
    memory = Memory(ignored=["ign"])
    failed_since = {item.entry_id: LONG_AGO for item in entries}

    assert plan_entries(entries, memory, NOW, failed_since) == []


def test_after_the_limit_it_gives_up_once_for_the_day() -> None:
    memory = Memory(reloads={"e1": [(NOW - timedelta(hours=hours)).isoformat() for hours in range(RELOAD_LIMIT)]})
    failed = entry(state="setup_error")

    assert [plan.action for plan in plan_entries([failed], memory, NOW, {"e1": LONG_AGO})] == ["give_up"]
    memory.given_up["e1"] = NOW.isoformat()
    assert plan_entries([failed], memory, NOW, {"e1": LONG_AGO}) == []

    later = NOW + timedelta(hours=25)
    forget_old(memory, later)
    assert memory.reloads == {} and memory.given_up == {}
    assert [plan.action for plan in plan_entries([failed], memory, later, {"e1": LONG_AGO})] == ["reload"]


def test_log_errors_are_reported_once_and_warnings_never() -> None:
    rows = [
        {"name": "zha", "level": "ERROR", "source": "a.py:1", "message": "boom\nmore"},
        {"name": "zha", "level": "WARNING", "source": "a.py:2", "message": "meh"},
        {"name": "custom_components.casaui.supervisor", "level": "ERROR", "message": "self"},
    ]
    memory = Memory()

    assert [row["message"] for row in new_log_errors(rows, memory)] == ["boom\nmore"]
    assert new_log_errors(rows, memory) == []
    # The same first line counts as the same error.
    assert log_key(rows[0]) == log_key({**rows[0], "message": "boom\nother"})


def test_repairs_are_reported_once_unless_ignored() -> None:
    rows = [{"domain": "hassio", "issue_id": "x", "title": "T"}, {"domain": "a", "issue_id": "y", "ignored": True}]
    memory = Memory()

    assert len(new_repairs(rows, memory)) == 1
    assert new_repairs(rows, memory) == []


def test_memory_survives_a_round_trip_and_bad_data() -> None:
    memory = Memory(reloads={"a": ["x"]}, given_up={"b": "y"}, seen_log=["k"], seen_repairs=["r"], ignored=["i"])

    assert Memory.from_dict(memory.to_dict()) == memory
    assert Memory.from_dict({"reloads": "nope", "ignored": 3}) == Memory()


def test_the_journal_keeps_the_newest_first_and_a_limit() -> None:
    rows = [journal_row(row_id=str(index), at=NOW, kind="log_error", outcome="reported", subject="x") for index in range(3)]

    journal = add_rows([{"id": "old"}], rows)

    assert [row["id"] for row in journal] == ["2", "1", "0", "old"]
    assert len(add_rows([{"id": str(i)} for i in range(MAX_JOURNAL)], rows)) == MAX_JOURNAL


def test_the_push_says_what_was_fixed_first_in_romanian() -> None:
    rows = [
        journal_row(row_id="1", at=NOW, kind="log_error", outcome="reported", subject="zha", message="Timeout"),
        journal_row(row_id="2", at=NOW, kind="reloaded", outcome="fixed", subject="Tapo", detail="dark"),
    ]

    title, message = push_for("ro", rows)

    assert title == "Casa UI a găsit probleme"
    assert message.splitlines() == [
        "Tapo nu mai răspundea; l-am reîncărcat și merge.",
        "Eroare nouă în jurnal (zha): Timeout",
    ]
    assert push_for("ro", rows[1:])[0] == "Casa UI a reparat ceva"


def test_the_push_lists_three_and_counts_the_rest() -> None:
    rows = [journal_row(row_id=str(i), at=NOW, kind="repair", outcome="reported", subject=f"R{i}") for i in range(5)]

    _, message = push_for("en", rows)

    assert message.splitlines()[-1] == "And 2 more."
    assert push_for("en", [journal_row(row_id="a", at=NOW, kind="ai", outcome="fixed", subject="x")]) is None


def test_the_ai_may_only_pick_an_allowed_action_on_a_known_target() -> None:
    from casaui_plain.supervisor_rules import parse_ai_answer

    entries = [entry("e1", "tapo"), entry("me", "casaui")]
    addons = ["core_mosquitto"]

    ok = parse_ai_answer({"summary": "Tapo picat", "action": "reload_entry", "target": "e1"}, entries, addons)
    assert (ok.action, ok.target) == ("reload_entry", "e1")
    for data in (
        {"summary": "x", "action": "reload_entry", "target": "me"},
        {"summary": "x", "action": "reload_entry", "target": "nope"},
        {"summary": "x", "action": "restart_addon", "target": "evil"},
        {"summary": "x", "action": "delete_everything", "target": "e1"},
    ):
        assert parse_ai_answer(data, entries, addons).action == "none"
    assert parse_ai_answer({"summary": "x", "action": "restart_addon", "target": "core_mosquitto"}, entries, addons).action == "restart_addon"
    assert parse_ai_answer({"action": "none"}, entries, addons) is None
    assert parse_ai_answer("text", entries, addons) is None


def test_the_ai_is_asked_only_about_what_was_not_fixed_and_within_its_daily_limit() -> None:
    from casaui_plain.supervisor_rules import AI_DAILY_LIMIT, ai_allowed, ai_instructions, ai_worth_asking

    rows = [
        journal_row(row_id="1", at=NOW, kind="reloaded", outcome="fixed", subject="Tapo"),
        journal_row(row_id="2", at=NOW, kind="log_error", outcome="reported", subject="zha", message="Invalid config"),
    ]
    assert [row["id"] for row in ai_worth_asking(rows)] == ["2"]
    assert ai_allowed(Memory(), NOW)
    assert not ai_allowed(Memory(ai_calls=[NOW.isoformat()] * AI_DAILY_LIMIT), NOW)
    text = ai_instructions("ro", ai_worth_asking(rows), [entry("e1", "tapo"), entry("me", "casaui")], [])
    assert "Romanian" in text and "e1 tapo" in text and "me casaui" not in text


def test_the_ai_is_not_asked_twice_within_half_an_hour() -> None:
    from casaui_plain.supervisor_rules import AI_MIN_GAP, ai_allowed

    assert not ai_allowed(Memory(ai_calls=[(NOW - AI_MIN_GAP + timedelta(minutes=1)).isoformat()]), NOW)
    assert ai_allowed(Memory(ai_calls=[(NOW - AI_MIN_GAP).isoformat()]), NOW)


def test_network_blips_in_the_log_are_not_worth_asking_the_ai() -> None:
    from casaui_plain.supervisor_rules import ai_worth_asking

    rows = [
        journal_row(row_id="1", at=NOW, kind="log_error", outcome="reported", subject="homeassistant.components.spotify.coordinator",
                    message="Error requesting spotify data: Cannot connect to host api.spotify.com:443 ssl:default [Network unreachable]"),
        journal_row(row_id="2", at=NOW, kind="log_error", outcome="reported", subject="custom_components.tapo_control",
                    message="HTTPSConnectionPool(host='192.168.0.230', port=443): Max retries exceeded with url: /"),
        journal_row(row_id="3", at=NOW, kind="gave_up", outcome="failed", subject="Lights", detail="dark", entry_id="e1"),
        journal_row(row_id="4", at=NOW, kind="log_error", outcome="reported", subject="homeassistant.helpers.template",
                    message="Error parsing value: 'value_json' is undefined"),
    ]
    assert [row["id"] for row in ai_worth_asking(rows)] == ["3", "4"]


def test_the_ai_sees_only_the_entries_the_problems_are_about() -> None:
    from casaui_plain.supervisor_rules import ai_instructions

    rows = [
        journal_row(row_id="1", at=NOW, kind="log_error", outcome="reported",
                    subject="homeassistant.components.tplink.coordinator", message="get_device_info not found"),
    ]
    entries = [entry("p1", "tplink"), entry("g1", "gree_custom"), entry("t1", "tuya_local", state="setup_retry")]
    text = ai_instructions("ro", rows, entries, [])
    assert "p1 tplink" in text and "t1 tuya_local" in text and "g1 gree_custom" not in text


def test_the_ai_summary_leads_the_push_with_its_own_title() -> None:
    rows = [
        journal_row(row_id="1", at=NOW, kind="log_error", outcome="reported", subject="zha", message="Timeout"),
        journal_row(row_id="2", at=NOW, kind="ai_fix", source="ai", outcome="fixed", subject="ZHA",
                    title="Asistentul AI a intervenit", message="Am reîncărcat ZHA."),
    ]

    title, message = push_for("ro", rows)

    assert title == "Asistentul AI a intervenit"
    assert message.splitlines()[0] == "Am reîncărcat ZHA."
