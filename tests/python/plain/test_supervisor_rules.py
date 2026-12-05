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


def test_the_ai_is_asked_within_its_daily_limit_and_not_twice_within_its_gap() -> None:
    from casaui_plain.supervisor_rules import AI_DAILY_LIMIT, AI_MIN_GAP, ai_allowed

    assert ai_allowed(Memory(), NOW)
    assert not ai_allowed(Memory(ai_calls=[(NOW - timedelta(hours=1)).isoformat()] * AI_DAILY_LIMIT), NOW)
    assert not ai_allowed(Memory(ai_calls=[(NOW - AI_MIN_GAP + timedelta(minutes=1)).isoformat()]), NOW)
    assert ai_allowed(Memory(ai_calls=[(NOW - AI_MIN_GAP).isoformat()]), NOW)


def test_a_light_group_whose_lights_are_gone_is_not_reloaded() -> None:
    dark_group = entry("g", "group", entities=(("unavailable", LONG_AGO),))

    assert plan_entries([dark_group], Memory(), NOW, {}) == []


def test_issues_survive_a_round_trip_and_quiet_rows_are_not_pushed() -> None:
    memory = Memory(issues={"log:a": {"key": "log:a", "status": "watching"}, "bad": {"key": "other"}})

    assert Memory.from_dict(memory.to_dict()).issues == {"log:a": {"key": "log:a", "status": "watching"}}
    quiet = journal_row(row_id="q", at=NOW, kind="ai_fix", source="ai", outcome="reported", subject="x", message="Ignor.")
    quiet["quiet"] = True
    assert push_for("ro", [quiet]) is None


def test_the_ai_summary_leads_the_push_with_its_own_title() -> None:
    rows = [
        journal_row(row_id="1", at=NOW, kind="log_error", outcome="reported", subject="zha", message="Timeout"),
        journal_row(row_id="2", at=NOW, kind="ai_fix", source="ai", outcome="fixed", subject="ZHA",
                    title="Asistentul AI a intervenit", message="Am reîncărcat ZHA."),
    ]

    title, message = push_for("ro", rows)

    assert title == "Asistentul AI a intervenit"
    assert message.splitlines()[0] == "Am reîncărcat ZHA."


def test_the_owner_s_questions_have_their_own_allowance_and_a_short_conversation() -> None:
    from casaui_plain.supervisor_rules import (
        AI_CALLS_KEPT,
        AI_DAILY_LIMIT,
        MAX_CHAT,
        add_chat,
        ai_allowed,
        ask_allowed,
        chat_message,
        say,
    )

    looks_used = Memory(ai_calls=[(NOW - timedelta(hours=1)).isoformat()] * AI_DAILY_LIMIT)
    assert not ai_allowed(looks_used, NOW) and ask_allowed(looks_used, NOW)
    # No gap for a question.
    assert ask_allowed(Memory(ai_calls=[NOW.isoformat()]), NOW)
    assert not ask_allowed(Memory(ai_calls=[NOW.isoformat()] * AI_CALLS_KEPT), NOW)
    # Every call of the day is kept, so the larger limit holds after a restart.
    kept = Memory.from_dict(Memory(ai_calls=[NOW.isoformat()] * (AI_CALLS_KEPT + 5)).to_dict())
    assert len(kept.ai_calls) == AI_CALLS_KEPT

    person = chat_message(message_id="a" * 16, at=NOW, role="someone", text="  Rezolvă erorile  ")
    assert person == {"id": "a" * 16, "at": NOW.isoformat(), "role": "person", "text": "Rezolvă erorile"}
    answer = chat_message(message_id="b" * 16, at=NOW, role="ai", text="Gata.", rows=["r1", 5, "r2"])
    assert answer["role"] == "ai" and answer["rows"] == ["r1", "r2"]

    chat: list = []
    for index in range(MAX_CHAT + 3):
        chat = add_chat(chat, [chat_message(message_id=str(index), at=NOW, role="person", text=str(index))])
    assert len(chat) == MAX_CHAT and chat[-1]["text"] == str(MAX_CHAT + 2)

    assert say("ro", "ask.fixing", name="Gree").startswith("Gree: am intervenit deja")
    for language in ("ro", "en", "it", "fr"):
        assert say(language, "ask.more", count=2) and say(language, "ask.no_answer", name="x")


def test_gree_is_never_reloaded_a_reload_empties_it_while_the_ac_is_out_of_reach() -> None:
    gone = (("unavailable", LONG_AGO),)
    entries = [entry("ac", "gree_custom", entities=gone), entry("ac2", "gree_custom", state="setup_retry")]
    assert plan_entries(entries, Memory(), NOW, {"ac2": LONG_AGO}) == []
