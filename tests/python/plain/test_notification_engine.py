"""The notification engine: when a rule notifies, what it sends and what its buttons do.

notification_engine.py runs the rules against a host that gives it the clock,
the states, the timers and the services. Here the host is FakeEngineHost: time
moves only when a test advances it, the engine hears of a state change only
when the test tells it, and what the engine sends waits for host.drain().

Every rule goes through validate_document first, because the engine only ever
gets rules the validator accepted. Button ids carry a random part, so they are
read from the notifications that went out.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import logging
import re
from typing import Any

import pytest

from casaui_plain.notification_engine import NotificationEngine
from casaui_plain.notification_rules import Rule, parse_rules, validate_document
from plain_fakes import START, FakeEngineHost, SentNotification, sample_document, sample_rule

# ── The sample house ─────────────────────────────────────────────────────────

DOOR = "binary_sensor.refrigerator_door"
FRONT_DOOR = "binary_sensor.front_door"
GARAGE = "cover.garage_door"
LIGHT = "light.living"
TV = "media_player.tv"
TV_SOCKET = "switch.tv_socket"
MOTION_BATTERY = "sensor.motion_battery"
MOTION_BATTERY_LOW = "binary_sensor.motion_battery_low"
HALL_MOTION = "binary_sensor.hall_motion"
DOOR_BATTERY = "sensor.front_door_battery"
SMOKE = "binary_sensor.kitchen_smoke"
LEAK = "binary_sensor.kitchen_leak"

NAMES = {
    DOOR: "Refrigerator door",
    FRONT_DOOR: "Front door",
    GARAGE: "Garage door",
    LIGHT: "Living light",
    TV: "TV",
    MOTION_BATTERY: "Motion battery",
    MOTION_BATTERY_LOW: "Motion sensor battery",
    DOOR_BATTERY: "Front door battery",
    SMOKE: "Kitchen smoke detector",
    LEAK: "Kitchen leak sensor",
}

# The device the two motion entities belong to, as the host answers it.
MOTION_DEVICE = ("device-motion", "Hall motion sensor")

BATTERY = {"device_class": "battery", "unit_of_measurement": "%"}
SMOKE_CLASS = {"device_class": "smoke"}
LEAK_CLASS = {"device_class": "moisture"}
# cover features as Home Assistant numbers them: open 1, close 2.
OPEN_ONLY = {"supported_features": 1}
OPEN_AND_CLOSE = {"supported_features": 3}

# The notify services of the companion apps, and the users signed in on them.
SAM_PHONE = "mobile_app_sam_phone"
SAM_TABLET = "mobile_app_sam_tablet"
ALEX_PHONE = "mobile_app_alex_phone"
KITCHEN_TABLET = "mobile_app_kitchen_tablet"
SAM = "user-sam"
ALEX = "user-alex"

DOOR_TAG = "casaui_r1_binary_sensor.refrigerator_door"
UNREADABLE = "The saved Casa UI notification state is not readable; starting afresh"


def house(start: datetime = START, *, language: str = "en") -> FakeEngineHost:
    """The sample house: its entities have names and Sam has one phone."""
    host = FakeEngineHost(start, language=language)
    host.entity_names.update(NAMES)
    host.add_recipient("person.sam", SAM_PHONE, label="Sam's phone", user_id=SAM)
    return host


@pytest.fixture
def host() -> FakeEngineHost:
    """The sample house on Monday at noon, its own time (START)."""
    return house()


def rules(*raw: dict[str, Any]) -> list[Rule]:
    """These rules as the engine gets them: checked first, like every stored document."""
    document = sample_document(*raw)
    validate_document(document)
    return parse_rules(document)


def run(host: FakeEngineHost, *raw: dict[str, Any], saved: Any = None) -> NotificationEngine:
    """An engine on this house running these rules, after reading what an earlier one saved."""
    engine = NotificationEngine(host)
    engine.load_runtime(saved)
    engine.apply_rules(rules(*raw))
    return engine


def stop(engine: NotificationEngine) -> Any:
    """Home Assistant stops: what the engine saves, as it comes back from the storage file."""
    engine.shutdown()
    return json.loads(json.dumps(engine.runtime_data()))


def change(
    host: FakeEngineHost,
    engine: NotificationEngine,
    entity_id: str,
    state: str,
    attributes: dict[str, Any] | None = None,
) -> None:
    """A state change as Home Assistant reports it: the new state, then the engine is told."""
    host.set_state(entity_id, state, attributes)
    engine.on_state_changed(entity_id)


def silence(host: FakeEngineHost, engine: NotificationEngine, entity_id: str, how: str | None) -> None:
    """The entity stops saying anything: unavailable, unknown, or (None) gone from Home Assistant."""
    if how is None:
        del host.states[entity_id]
    else:
        host.set_state(entity_id, how)
    engine.on_state_changed(entity_id)


SILENT = [
    pytest.param("unavailable", id="unavailable"),
    pytest.param("unknown", id="unknown"),
    pytest.param(None, id="gone"),
]


def after(**elapsed: float) -> datetime:
    """A moment that long after START."""
    return START + timedelta(**elapsed)


def messages(host: FakeEngineHost) -> list[str]:
    """The text of every notification shown on a phone, oldest first (clears left out)."""
    return [sent.payload["message"] for sent in host.notifications if not sent.is_clear]


def clears(host: FakeEngineHost) -> list[tuple[str, dict[str, Any]]]:
    """Every call that took a notification off a phone: the service and what it was sent."""
    return [(sent.service, sent.payload) for sent in host.notifications if sent.is_clear]


def clear_of(tag: str) -> dict[str, Any]:
    """What a notify service is sent to take the notification with this tag off the phone."""
    return {"message": "clear_notification", "data": {"tag": tag}}


def told(engine: NotificationEngine) -> list[tuple[str, str]]:
    """The history as (event, outcome), oldest first."""
    return [(entry["event"], entry["outcome"]) for entry in reversed(engine.history())]


def sent_times(engine: NotificationEngine) -> list[datetime]:
    """When each notification that was delivered went out, oldest first."""
    return [
        datetime.fromisoformat(entry["at"])
        for entry in reversed(engine.history())
        if entry["event"] == "notification" and entry["outcome"] == "sent"
    ]


def presses(engine: NotificationEngine) -> list[tuple[str, str]]:
    """Every button press in the history as (verb, outcome), oldest first."""
    return [(entry["verb"], entry["outcome"]) for entry in reversed(engine.history()) if entry["event"] == "action"]


def verbs(sent: SentNotification) -> list[str]:
    """What the buttons of a notification do, in order: OFF, SNOOZE, ACK and so on."""
    return [action_id.split("_")[2] for action_id in sent.action_ids]


def button_titles(sent: SentNotification) -> list[str]:
    return [action["title"] for action in sent.payload["data"].get("actions", [])]


def button(sent: SentNotification, verb: str) -> str:
    """The action id of the one button of a notification that does this."""
    matching = [action_id for action_id in sent.action_ids if f"_{verb}_" in action_id]
    assert len(matching) == 1, f"expected one {verb} button among {sent.action_ids}"
    return matching[0]


def warnings(caplog: pytest.LogCaptureFixture) -> list[str]:
    """The warnings the engine logged."""
    return [
        record.getMessage()
        for record in caplog.records
        if record.levelno == logging.WARNING and record.name.endswith("notification_engine")
    ]


def numbered(prefix: str, count: int) -> list[str]:
    """That many entity ids: prefix_1, prefix_2 and so on."""
    return [f"{prefix}_{number}" for number in range(1, count + 1)]


def saved_episode(**changes: Any) -> dict[str, Any]:
    """One episode as runtime_data() stores it: rule r1's door, open since START, not yet told."""
    return {
        "rule_id": "r1",
        "entity_id": DOOR,
        "kind": "left_open",
        "subject": DOOR,
        "since": START.isoformat(),
        "notified_at": None,
        "count": 0,
        "snoozed_until": None,
        "acknowledged": False,
        "sent_to": [],
        **changes,
    }


def saved_button(action_id: str, **changes: Any) -> dict[str, Any]:
    """One waiting button as runtime_data() stores it: Sam's snooze of rule r1's door."""
    return {
        "action_id": action_id,
        "notification": action_id.rsplit("_", 1)[-1],
        "rule_id": "r1",
        "entity_id": DOOR,
        "verb": "SNOOZE",
        "domain": None,
        "service": None,
        "target_entity": None,
        "users": [SAM],
        "expires_at": after(hours=12).isoformat(),
        **changes,
    }


def light_rule(**overrides: Any) -> dict[str, Any]:
    """The living room light left on for 30 minutes, whoever is home."""
    return sample_rule("left_on", mode="duration", minutes=30, **overrides)


async def light_left_on(host: FakeEngineHost) -> tuple[NotificationEngine, SentNotification]:
    """The living room light on for 30 minutes: the engine and the notification it sent.

    That notification has two buttons, Turn off and Snooze.
    """
    host.set_state(LIGHT, "on")
    engine = run(host, light_rule())
    host.advance(minutes=30)
    await host.drain()
    [sent] = host.notifications
    return engine, sent


def motion_sensor_stops_answering(host: FakeEngineHost) -> None:
    """Both entities of the hall motion sensor go unavailable now."""
    for entity_id in (MOTION_BATTERY, HALL_MOTION):
        host.entity_devices[entity_id] = MOTION_DEVICE
        host.set_state(entity_id, "unavailable")


# ── One door, from open to closed ────────────────────────────────────────────


async def test_a_door_left_open_is_reported_once_its_minutes_have_passed(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))

    host.advance(minutes=4, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    [sent] = host.notifications
    [snooze] = sent.action_ids
    assert sent.service == SAM_PHONE
    assert sent.payload == {
        "title": "Something was left open",
        "message": "Refrigerator door: open for 5 minutes.",
        "data": {
            "tag": "casaui_r1_binary_sensor.refrigerator_door",
            "group": "casaui",
            "url": f"/casaui/notificare-{engine.history()[0]['id']}",
            "clickAction": f"/casaui/notificare-{engine.history()[0]['id']}",
            "actions": [{"action": snooze, "title": "Snooze 1 h"}],
            "push": {"interruption-level": "time-sensitive"},
        },
    }
    assert re.fullmatch(r"CASAUI_r1_SNOOZE_[0-9a-f]{16}", snooze)


async def test_every_phone_of_the_recipients_gets_the_same_notification(host: FakeEngineHost) -> None:
    host.add_recipient("person.sam", SAM_TABLET, user_id=SAM)
    host.add_recipient("mobile_app_kitchen_tablet", KITCHEN_TABLET)
    host.set_state(DOOR, "on")
    run(host, sample_rule("left_open", recipients=["person.sam", "mobile_app_kitchen_tablet"]))

    host.advance(minutes=5)
    await host.drain()

    first, second, third = host.notifications
    assert [sent.service for sent in host.notifications] == [SAM_PHONE, SAM_TABLET, KITCHEN_TABLET]
    assert first.tag == DOOR_TAG
    assert first.payload == second.payload == third.payload
    # Equal, but each service gets a copy of its own, down to the nested parts:
    # one service changing what it was handed cannot spoil the next one's.
    assert first.payload is not second.payload
    assert first.payload["data"] is not second.payload["data"]


async def test_closing_the_door_takes_the_notification_off_every_phone(host: FakeEngineHost) -> None:
    host.add_recipient("person.sam", SAM_TABLET, user_id=SAM)
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()

    change(host, engine, DOOR, "off")
    await host.drain()

    assert clears(host) == [
        (SAM_PHONE, {"message": "clear_notification", "data": {"tag": DOOR_TAG}}),
        (SAM_TABLET, {"message": "clear_notification", "data": {"tag": DOOR_TAG}}),
    ]
    assert engine.status()["r1"]["active"] == 0


async def test_a_phone_that_cannot_be_reached_does_not_stop_the_clear_on_the_others(host: FakeEngineHost) -> None:
    host.add_recipient("person.sam", SAM_TABLET, user_id=SAM)
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    host.notify_errors[SAM_PHONE] = RuntimeError("the phone is unreachable")

    change(host, engine, DOOR, "off")
    await host.drain()

    assert [service for service, _payload in clears(host)] == [SAM_TABLET]


async def test_a_door_closed_in_time_is_never_reported(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=4)

    change(host, engine, DOOR, "off")
    host.advance(hours=1)
    await host.drain()

    assert host.notifications == []
    assert host.timer_times == []
    assert engine.history() == []


async def test_a_door_closed_without_the_engine_hearing_of_it_is_not_reported(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=4)
    # The state changes, but no state change reaches the engine.
    host.set_state(DOOR, "off")

    host.advance(hours=1)
    await host.drain()

    assert host.notifications == []
    assert engine.status()["r1"]["active"] == 0


async def test_a_door_already_open_when_the_rules_start_counts_from_when_it_opened(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on", changed=START - timedelta(minutes=3))
    run(host, sample_rule("left_open"))

    host.advance(minutes=1, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    assert messages(host) == ["Refrigerator door: open for 5 minutes."]


async def test_a_door_open_for_longer_than_the_rule_asks_is_reported_at_once(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on", changed=START - timedelta(hours=2, seconds=59))

    run(host, sample_rule("left_open"))
    await host.drain()

    # Whole minutes that have passed: the 59 seconds do not make it "2 h 1 min".
    assert messages(host) == ["Refrigerator door: open for 2 hours."]


async def test_a_door_that_opens_later_is_reported_from_its_state_change(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "off")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=10)

    change(host, engine, DOOR, "on")
    host.advance(hours=1)
    await host.drain()

    assert sent_times(engine) == [after(minutes=15)]


async def test_without_a_repeat_a_door_is_reported_once_however_long_it_stays_open(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))

    host.advance(days=7)
    await host.drain()

    assert sent_times(engine) == [after(minutes=5)]
    assert host.timer_times == []


async def test_a_rule_with_a_name_uses_it_as_the_title(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    run(host, sample_rule("left_open", name="Fridge"))

    host.advance(minutes=5)
    await host.drain()

    assert host.notifications[0].payload["title"] == "Fridge"


async def test_two_rules_watching_the_same_door_each_send_their_own_notification(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"), sample_rule("left_open", id="r2", minutes=10))

    host.advance(minutes=10)
    change(host, engine, DOOR, "off")
    await host.drain()

    second_tag = "casaui_r2_binary_sensor.refrigerator_door"
    assert [(sent.tag, sent.is_clear) for sent in host.notifications] == [
        (DOOR_TAG, False),
        (second_tag, False),
        (DOOR_TAG, True),
        (second_tag, True),
    ]


# ── States that say nothing: unavailable, unknown, gone ──────────────────────


@pytest.mark.parametrize("silent", SILENT)
async def test_a_sensor_that_drops_out_for_a_moment_neither_ends_nor_restarts_the_wait(
    host: FakeEngineHost, silent: str | None
) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=2)
    silence(host, engine, DOOR, silent)
    host.advance(minutes=1)
    # Back, and for Home Assistant the state changed just now.
    change(host, engine, DOOR, "on")

    host.advance(minutes=1, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(minutes=5)]


@pytest.mark.parametrize("silent", SILENT)
async def test_nothing_is_sent_while_the_sensor_says_nothing_and_it_goes_out_when_it_answers(
    host: FakeEngineHost, silent: str | None
) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=2)
    silence(host, engine, DOOR, silent)

    host.advance(minutes=5)
    await host.drain()
    assert host.notifications == []

    change(host, engine, DOOR, "on")
    await host.drain()
    assert messages(host) == ["Refrigerator door: open for 7 minutes."]


@pytest.mark.parametrize("silent", SILENT)
async def test_a_sensor_that_drops_out_after_the_notification_neither_clears_nor_repeats_it(
    host: FakeEngineHost, silent: str | None
) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)

    silence(host, engine, DOOR, silent)
    host.advance(minutes=10)
    change(host, engine, DOOR, "on")
    host.advance(hours=1)
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False]

    # Still the same episode: closing the door ends it.
    change(host, engine, DOOR, "off")
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False, True]


async def test_a_sensor_that_answers_again_closed_ends_the_wait(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=2)
    change(host, engine, DOOR, "unavailable")
    host.advance(minutes=1)

    change(host, engine, DOOR, "off")
    host.advance(hours=1)
    await host.drain()

    assert host.notifications == []
    assert engine.status()["r1"]["active"] == 0


# ── Quiet hours ──────────────────────────────────────────────────────────────


async def test_a_notification_due_in_quiet_hours_waits_until_they_end(host: FakeEngineHost) -> None:
    # START is 12:00 in the house, so the door comes due at 12:05.
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", quiet_hours={"start": "12:00", "end": "13:00"}))

    host.advance(minutes=5)
    assert host.timer_times == [after(hours=1)]

    host.advance(minutes=54, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(hours=1)]
    assert messages(host) == ["Refrigerator door: open for 1 hour."]


async def test_quiet_hours_across_midnight_hold_a_notification_until_the_morning() -> None:
    # 23:30 in the house, which is three hours ahead of UTC.
    host = house(datetime(2026, 3, 2, 20, 30, tzinfo=timezone.utc))
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", quiet_hours={"start": "22:00", "end": "07:00"}))

    host.advance_to(datetime(2026, 3, 3, 3, 59, 59, tzinfo=timezone.utc))
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [datetime(2026, 3, 3, 4, 0, tzinfo=timezone.utc)]
    assert messages(host) == ["Refrigerator door: open for 7 h 30 min."]


async def test_outside_its_quiet_hours_a_rule_notifies_as_usual(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", quiet_hours={"start": "22:00", "end": "07:00"}))

    host.advance(minutes=5)
    await host.drain()

    assert sent_times(engine) == [after(minutes=5)]


async def test_a_door_closed_during_quiet_hours_is_never_reported(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", quiet_hours={"start": "12:00", "end": "13:00"}))
    host.advance(minutes=30)

    change(host, engine, DOOR, "off")
    host.advance(hours=2)
    await host.drain()

    assert host.notifications == []
    assert host.timer_times == []


async def test_a_reminder_due_in_quiet_hours_waits_for_their_end_too(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    rule = sample_rule("left_open", repeat_minutes=15, quiet_hours={"start": "12:10", "end": "13:00"})
    engine = run(host, rule)

    host.advance(minutes=80)
    await host.drain()

    # 12:05 as usual, the 12:20 reminder at 13:00, and every 15 minutes from then.
    assert sent_times(engine) == [after(minutes=5), after(minutes=60), after(minutes=75)]


async def test_a_safety_alarm_ignores_quiet_hours_is_critical_and_cannot_be_snoozed(host: FakeEngineHost) -> None:
    host.set_state(LEAK, "off", LEAK_CLASS)
    engine = run(host, sample_rule("safety", entities=[LEAK], quiet_hours={"start": "00:00", "end": "23:59"}))

    change(host, engine, LEAK, "on", LEAK_CLASS)
    await host.drain()

    [sent] = host.notifications
    [seen] = sent.action_ids
    assert sent.payload == {
        "title": "Water leak",
        "message": "Kitchen leak sensor raised the alarm. Check it now.",
        "data": {
            "tag": "casaui_r1_binary_sensor.kitchen_leak",
            "group": "casaui",
            "url": f"/casaui/notificare-{engine.history()[0]['id']}",
            "clickAction": f"/casaui/notificare-{engine.history()[0]['id']}",
            "actions": [{"action": seen, "title": "Seen"}],
            "push": {
                "interruption-level": "critical",
                "sound": {"name": "default", "critical": 1, "volume": 1.0},
            },
            "ttl": 0,
            "priority": "high",
            "channel": "casaui_alarm",
            "importance": "high",
        },
    }
    assert verbs(sent) == ["ACK"]


async def test_a_safety_alarm_that_does_not_repeat_has_no_button_at_all(host: FakeEngineHost) -> None:
    host.set_state(LEAK, "on", LEAK_CLASS)

    run(host, sample_rule("safety", entities=[LEAK], repeat_minutes=None))
    await host.drain()

    [sent] = host.notifications
    assert "actions" not in sent.payload["data"]


# ── Reminders and the gap between two notifications ──────────────────────────


async def test_a_rule_with_a_repeat_reminds_at_that_interval_while_the_door_stays_open(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", repeat_minutes=15))

    host.advance(minutes=40)
    await host.drain()

    assert sent_times(engine) == [after(minutes=5), after(minutes=20), after(minutes=35)]
    assert messages(host) == [
        "Refrigerator door: open for 5 minutes.",
        "Refrigerator door: open for 20 minutes.",
        "Refrigerator door: open for 35 minutes.",
    ]
    # One tag, so each reminder replaces the notification before it on the phone.
    assert {sent.tag for sent in host.notifications} == {DOOR_TAG}


async def test_a_reminder_replaces_the_buttons_of_the_notification_before_it(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", repeat_minutes=15))
    host.advance(minutes=20)
    await host.drain()
    first, second = host.notifications

    assert await engine.async_handle_action(button(first, "SNOOZE"), SAM) == "expired"
    assert await engine.async_handle_action(button(second, "SNOOZE"), SAM) == "snoozed"


async def test_the_same_door_is_not_reported_twice_within_five_minutes(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", minutes=1))
    host.advance(minutes=2)
    change(host, engine, DOOR, "off")
    host.advance(seconds=30)
    # Open again 2 minutes 30 after START: its minute is up at 3:30.
    change(host, engine, DOOR, "on")

    host.advance(minutes=3, seconds=29)
    await host.drain()
    assert sent_times(engine) == [after(minutes=1)]

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(minutes=1), after(minutes=6)]


async def test_a_safety_alarm_may_sound_again_after_one_minute(host: FakeEngineHost) -> None:
    host.auto_entity_ids["safety"] = [SMOKE]
    host.set_state(SMOKE, "on", SMOKE_CLASS)
    engine = run(host, sample_rule("safety", repeat_minutes=None))
    host.advance(seconds=10)
    change(host, engine, SMOKE, "off", SMOKE_CLASS)
    host.advance(seconds=10)
    change(host, engine, SMOKE, "on", SMOKE_CLASS)

    host.advance(seconds=39)
    await host.drain()
    assert sent_times(engine) == [START]

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [START, after(minutes=1)]


async def test_a_safety_alarm_that_stops_stays_on_the_phone_and_is_not_repeated(host: FakeEngineHost) -> None:
    host.auto_entity_ids["safety"] = [SMOKE]
    host.set_state(SMOKE, "on", SMOKE_CLASS)
    engine = run(host, sample_rule("safety"))
    await host.drain()

    change(host, engine, SMOKE, "off", SMOKE_CLASS)
    host.advance(hours=1)
    await host.drain()

    # Someone has to look at what happened, so nothing clears it.
    assert [sent.is_clear for sent in host.notifications] == [False]


async def test_a_low_battery_is_told_at_once_and_then_once_a_day_while_it_stays_low(host: FakeEngineHost) -> None:
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)
    engine = run(host, sample_rule("low_battery"))

    host.advance(hours=23, minutes=59)
    await host.drain()
    assert sent_times(engine) == [START]

    host.advance(hours=24, minutes=1)
    await host.drain()
    assert sent_times(engine) == [START, after(days=1), after(days=2)]


async def test_a_battery_that_recovers_and_drops_again_is_not_told_twice_in_a_day(host: FakeEngineHost) -> None:
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)
    engine = run(host, sample_rule("low_battery"))
    host.advance(minutes=30)
    change(host, engine, MOTION_BATTERY, "25", BATTERY)
    host.advance(minutes=30)
    change(host, engine, MOTION_BATTERY, "15", BATTERY)

    host.advance(hours=22, minutes=59)
    await host.drain()
    assert sent_times(engine) == [START]

    host.advance(minutes=1)
    await host.drain()
    assert sent_times(engine) == [START, after(days=1)]
    # A recharged battery needs no news: nothing was taken off the phone.
    assert clears(host) == []


async def test_a_battery_level_that_keeps_falling_is_one_piece_of_news(host: FakeEngineHost) -> None:
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)
    engine = run(host, sample_rule("low_battery"))

    for level in ("14", "13", "12"):
        host.advance(hours=1)
        change(host, engine, MOTION_BATTERY, level, BATTERY)
    await host.drain()

    assert messages(host) == ["Motion battery: battery at 15 %."]


async def test_snoozing_a_low_battery_does_not_bring_it_back_after_an_hour(host: FakeEngineHost) -> None:
    # Known defect, pinned as it is today: a low battery notification offers
    # "Snooze 1 h", but an hour later the once a day rule holds it back, so it
    # comes back a day after the first one, as if nobody had pressed anything.
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)
    engine = run(host, sample_rule("low_battery"))
    await host.drain()
    [sent] = host.notifications
    assert button_titles(sent) == ["Snooze 1 h"]

    answer = await engine.async_handle_action(button(sent, "SNOOZE"), SAM)
    host.advance(hours=23, minutes=59)
    await host.drain()
    assert answer == "snoozed"
    assert sent_times(engine) == [START]

    host.advance(minutes=1)
    await host.drain()
    assert sent_times(engine) == [START, after(days=1)]


# ── The limits of the whole house ────────────────────────────────────────────


async def test_the_thirty_first_notification_in_an_hour_is_held_back(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture
) -> None:
    windows = numbered("binary_sensor.window", 31)
    for window in windows:
        host.set_state(window, "on")
    engine = run(host, sample_rule("left_open", minutes=1, entities=windows))

    host.advance(minutes=1)
    await host.drain()

    assert [sent.tag for sent in host.notifications] == [f"casaui_r1_{window}" for window in windows[:30]]
    assert told(engine) == [("notification", "sent")] * 30 + [("notification", "throttled")]
    held_back = engine.history()[0]
    assert (held_back["entity_id"], held_back["recipients"]) == ("binary_sensor.window_31", [])
    assert warnings(caplog) == ["Casa UI held back a notification of rule r1: the house sent 30 in the last hour"]


async def test_a_notification_held_back_is_not_sent_later_unless_its_rule_repeats(host: FakeEngineHost) -> None:
    # An open question, pinned as it is today: being held back counts as being
    # told, so without a repeat the thirty-first window is never reported, not
    # even once the hour is over. With a repeat it is tried again (see
    # test_a_safety_alarm_held_back_is_tried_again_at_each_repeat).
    windows = numbered("binary_sensor.window", 31)
    for window in windows:
        host.set_state(window, "on")
    run(host, sample_rule("left_open", minutes=1, entities=windows))

    host.advance(hours=6)
    await host.drain()

    assert len(host.notifications) == 30


async def test_the_house_limit_counts_the_last_hour(host: FakeEngineHost) -> None:
    windows = numbered("binary_sensor.window", 30)
    for window in windows:
        host.set_state(window, "on")
    engine = run(
        host,
        sample_rule("left_open", id="w", minutes=1, entities=windows),
        sample_rule("left_open", entities=[DOOR, FRONT_DOOR]),
    )
    # Thirty notifications one minute after START.
    host.advance(minutes=55)
    # Due at START + 60 minutes: 59 minutes after the thirty.
    change(host, engine, DOOR, "on")
    host.advance(minutes=1)
    # Due at START + 61 minutes: a full hour after them.
    change(host, engine, FRONT_DOOR, "on")

    host.advance(minutes=5)
    await host.drain()

    doors = [(entry["entity_id"], entry["outcome"]) for entry in reversed(engine.history())][30:]
    assert doors == [(DOOR, "throttled"), (FRONT_DOOR, "sent")]


async def test_safety_alarms_have_their_own_twenty_an_hour(host: FakeEngineHost) -> None:
    leaks = numbered("binary_sensor.leak", 21)
    for leak in leaks:
        host.set_state(leak, "on", LEAK_CLASS)

    engine = run(host, sample_rule("safety", entities=leaks, repeat_minutes=None))
    await host.drain()

    # The same open question as for the thirty-first window: this rule does not
    # repeat, so the twenty-first leak is never reported.
    assert [sent.tag for sent in host.notifications] == [f"casaui_r1_{leak}" for leak in leaks[:20]]
    assert told(engine) == [("notification", "sent")] * 20 + [("notification", "throttled")]


async def test_a_house_at_its_limit_still_sends_a_safety_alarm(host: FakeEngineHost) -> None:
    windows = numbered("binary_sensor.window", 30)
    for window in windows:
        host.set_state(window, "on")
    host.set_state(SMOKE, "off", SMOKE_CLASS)
    engine = run(
        host,
        sample_rule("left_open", id="w", minutes=1, entities=windows),
        sample_rule("safety", id="alarm", entities=[SMOKE]),
    )
    host.advance(minutes=1)

    change(host, engine, SMOKE, "on", SMOKE_CLASS)
    await host.drain()

    assert len(host.notifications) == 31
    assert host.notifications[-1].tag == "casaui_alarm_binary_sensor.kitchen_smoke"


async def test_twenty_safety_alarms_do_not_hold_back_an_ordinary_notification(host: FakeEngineHost) -> None:
    leaks = numbered("binary_sensor.leak", 20)
    for leak in leaks:
        host.set_state(leak, "on", LEAK_CLASS)
    host.set_state(DOOR, "on")
    run(
        host,
        sample_rule("safety", id="alarm", entities=leaks, repeat_minutes=None),
        sample_rule("left_open"),
    )

    host.advance(minutes=5)
    await host.drain()

    assert len(host.notifications) == 21
    assert host.notifications[-1].tag == DOOR_TAG


async def test_a_safety_alarm_held_back_is_tried_again_at_each_repeat(host: FakeEngineHost) -> None:
    leaks = numbered("binary_sensor.leak", 20)
    for leak in leaks:
        host.set_state(leak, "on", LEAK_CLASS)
    host.set_state(SMOKE, "off", SMOKE_CLASS)
    engine = run(
        host,
        sample_rule("safety", id="leaks", entities=leaks, repeat_minutes=None),
        sample_rule("safety", id="smoke", entities=[SMOKE], repeat_minutes=10),
    )
    host.advance(minutes=1)

    change(host, engine, SMOKE, "on", SMOKE_CLASS)
    host.advance(hours=1)
    await host.drain()

    smoke = [(entry["at"], entry["outcome"]) for entry in reversed(engine.history()) if entry["rule_id"] == "smoke"]
    held_back = [(after(minutes=minutes).isoformat(), "throttled") for minutes in (1, 11, 21, 31, 41, 51)]
    # An hour after the twenty leaks the alarm finally goes out.
    assert smoke == [*held_back, (after(minutes=61).isoformat(), "sent")]


async def test_a_rule_nobody_receives_uses_up_the_house_limit_all_the_same(host: FakeEngineHost) -> None:
    # Known defect, pinned as it is today: a notification that reaches no phone
    # (Alex has no companion app here) still counts toward the 30 an hour, so a
    # rule that notifies nobody can hold back the ones that would be read.
    windows = numbered("binary_sensor.window", 30)
    for window in windows:
        host.set_state(window, "on")
    host.set_state(DOOR, "on")
    engine = run(
        host,
        sample_rule("left_open", id="w", minutes=1, entities=windows, recipients=["person.alex"]),
        sample_rule("left_open"),
    )

    host.advance(minutes=5)
    await host.drain()

    assert host.notifications == []
    assert told(engine) == [("notification", "no_recipients")] * 30 + [("notification", "throttled")]


# ── Buttons ──────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "action",
    [
        pytest.param("OTHER_r1_OFF_0123456789abcdef", id="another app's action"),
        pytest.param("casaui_r1_off_0123456789abcdef", id="lower case"),
        pytest.param("", id="empty"),
        pytest.param(None, id="none"),
        pytest.param(7, id="a number"),
    ],
)
async def test_an_action_that_is_not_casa_uis_is_ignored(host: FakeEngineHost, action: Any) -> None:
    engine, _sent = await light_left_on(host)
    saves = host.runtime_saves

    assert await engine.async_handle_action(action, SAM) == "ignored"
    assert presses(engine) == []
    assert host.runtime_saves == saves


async def test_a_button_the_engine_never_issued_is_expired_and_runs_nothing(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)

    answer = await engine.async_handle_action("CASAUI_r1_OFF_0123456789abcdef", SAM)

    assert answer == "expired"
    assert host.service_calls == []
    assert presses(engine) == []
    # The real button is untouched by the guess.
    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "done"


@pytest.mark.parametrize(
    "presser",
    [pytest.param(ALEX, id="another user"), pytest.param(None, id="no user")],
)
async def test_a_button_pressed_by_someone_the_notification_was_not_sent_to_is_refused(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture, presser: str | None
) -> None:
    engine, sent = await light_left_on(host)

    answer = await engine.async_handle_action(button(sent, "OFF"), presser)

    assert answer == "refused"
    assert host.service_calls == []
    assert engine.history()[0] == {
        "at": after(minutes=30).isoformat(),
        "event": "action",
        "rule_id": "r1",
        "rule_name": "",
        "rule_kind": "left_on",
        "entity_id": LIGHT,
        "entity_name": "Living light",
        "recipients": [],
        "outcome": "refused",
        "verb": "off",
        "user_id": presser,
    }
    assert warnings(caplog) == [
        "Casa UI refused a notification button (rule r1, off) from a user the notification was not sent to"
    ]
    # A refusal spends nothing: the person it was sent to can still press it.
    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "done"


async def test_the_turn_off_button_runs_the_service_as_the_person_who_pressed_it(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)
    assert (verbs(sent), button_titles(sent)) == (["OFF", "SNOOZE"], ["Turn off", "Snooze 1 h"])

    answer = await engine.async_handle_action(button(sent, "OFF"), SAM)

    assert answer == "done"
    assert host.service_calls == [("light", "turn_off", LIGHT, SAM)]
    assert presses(engine) == [("off", "done")]
    assert engine.history()[0]["user_id"] == SAM


async def test_a_notification_sent_to_two_people_may_be_answered_by_either(host: FakeEngineHost) -> None:
    host.add_recipient("person.alex", ALEX_PHONE, user_id=ALEX)
    host.set_state(LIGHT, "on")
    engine = run(host, light_rule(recipients=["person.sam", "person.alex"]))
    host.advance(minutes=30)
    await host.drain()

    answer = await engine.async_handle_action(button(host.notifications[0], "OFF"), ALEX)

    assert answer == "done"
    assert host.service_calls == [("light", "turn_off", LIGHT, ALEX)]


async def test_a_phone_signed_in_as_nobody_cannot_use_the_buttons(host: FakeEngineHost) -> None:
    # The kitchen tablet's app has no Home Assistant user behind it.
    host.add_recipient("mobile_app_kitchen_tablet", KITCHEN_TABLET)
    host.set_state(LIGHT, "on")
    engine = run(host, light_rule(recipients=["mobile_app_kitchen_tablet"]))
    host.advance(minutes=30)
    await host.drain()
    [sent] = host.notifications

    assert verbs(sent) == ["OFF", "SNOOZE"]
    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "refused"
    assert host.service_calls == []


async def test_a_service_that_fails_is_reported_as_failed_and_the_button_is_spent(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture
) -> None:
    engine, sent = await light_left_on(host)
    host.service_error = RuntimeError("the light does not answer")

    answer = await engine.async_handle_action(button(sent, "OFF"), SAM)

    assert answer == "failed"
    assert host.service_calls == [("light", "turn_off", LIGHT, SAM)]
    assert warnings(caplog) == [
        "Casa UI could not run light.turn_off on light.living from a notification: the light does not answer"
    ]
    # Spent before the service ran, so a second press does not try again.
    host.service_error = None
    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "expired"
    assert presses(engine) == [("off", "failed"), ("off", "expired")]
    assert len(host.service_calls) == 1


async def test_snooze_sends_the_notification_again_an_hour_later(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=7)
    await host.drain()

    answer = await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    assert answer == "snoozed"
    assert engine.status()["r1"]["snoozed"] == 1

    host.advance(minutes=59, seconds=59)
    await host.drain()
    assert sent_times(engine) == [after(minutes=5)]

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(minutes=5), after(minutes=67)]
    assert messages(host)[1] == "Refrigerator door: open for 1 h 7 min."
    assert engine.status()["r1"]["snoozed"] == 0

    # Once, not from then on: the rule does not repeat, so that was the last of it.
    host.advance(days=1)
    await host.drain()
    assert len(host.notifications) == 2
    assert host.timer_times == []


async def test_a_snooze_that_ends_with_the_house_at_its_limit_is_held_back_like_any_other(host: FakeEngineHost) -> None:
    windows = numbered("binary_sensor.window", 30)
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"), sample_rule("left_open", id="w", minutes=1, entities=windows))
    host.advance(minutes=10)
    await host.drain()
    # Told 5 minutes after START; snoozed now, until 70 minutes after it.
    await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    host.advance(minutes=55)
    # Thirty windows, reported at 66 minutes: the hour before the snooze ends is full.
    for window in windows:
        change(host, engine, window, "on")

    host.advance(hours=3)
    await host.drain()

    door = [(entry["at"], entry["outcome"]) for entry in reversed(engine.history()) if entry["entity_id"] == DOOR]
    assert door == [
        (after(minutes=5).isoformat(), "sent"),
        (after(minutes=10).isoformat(), "snoozed"),
        (after(minutes=70).isoformat(), "throttled"),
    ]
    assert len(host.notifications) == 31
    assert engine.status()["r1"]["snoozed"] == 0


async def test_one_press_spends_every_button_of_that_notification(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)

    assert await engine.async_handle_action(button(sent, "SNOOZE"), SAM) == "snoozed"
    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "expired"
    assert await engine.async_handle_action(button(sent, "SNOOZE"), SAM) == "expired"

    assert host.service_calls == []
    assert presses(engine) == [("snooze", "snoozed"), ("off", "expired"), ("snooze", "expired")]


async def test_a_button_still_works_just_under_twelve_hours_later(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)

    host.advance(hours=11, minutes=59, seconds=59)

    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "done"


async def test_a_button_is_expired_twelve_hours_after_its_notification(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)

    host.advance(hours=12)

    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "expired"
    assert host.service_calls == []
    assert presses(engine) == [("off", "expired")]


async def test_a_button_of_a_notification_that_was_cleared_is_expired(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)
    change(host, engine, LIGHT, "off")
    await host.drain()

    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "expired"
    assert host.service_calls == []


@pytest.mark.parametrize(
    "remaining",
    [
        pytest.param([], id="the rule was removed"),
        pytest.param([light_rule(enabled=False)], id="the rule was switched off"),
    ],
)
async def test_a_button_of_a_rule_that_no_longer_runs_does_nothing(
    host: FakeEngineHost, remaining: list[dict[str, Any]]
) -> None:
    engine, sent = await light_left_on(host)
    engine.apply_rules(rules(*remaining))
    await host.drain()

    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "expired"
    assert host.service_calls == []


async def test_the_seen_button_stops_the_reminders_until_the_alarm_sounds_anew(host: FakeEngineHost) -> None:
    host.auto_entity_ids["safety"] = [SMOKE]
    host.set_state(SMOKE, "on", SMOKE_CLASS)
    engine = run(host, sample_rule("safety"))
    host.advance(minutes=20)
    await host.drain()
    assert sent_times(engine) == [START, after(minutes=10), after(minutes=20)]

    answer = await engine.async_handle_action(button(host.notifications[-1], "ACK"), SAM)
    host.advance(hours=3)
    # The sensor reporting the same alarm again and a refresh change nothing.
    change(host, engine, SMOKE, "on", SMOKE_CLASS)
    engine.refresh()
    host.advance(hours=3)
    await host.drain()
    assert answer == "acknowledged"
    assert presses(engine) == [("ack", "acknowledged")]
    assert len(host.notifications) == 3

    change(host, engine, SMOKE, "off", SMOKE_CLASS)
    change(host, engine, SMOKE, "on", SMOKE_CLASS)
    await host.drain()
    assert len(host.notifications) == 4


@pytest.mark.parametrize(
    ("features", "offered"),
    [
        pytest.param(OPEN_AND_CLOSE, ["Close", "Snooze 1 h"], id="it can close"),
        pytest.param(OPEN_ONLY, ["Snooze 1 h"], id="it cannot close"),
    ],
)
async def test_a_garage_door_left_open_offers_to_close_it_when_it_can(
    host: FakeEngineHost, features: dict[str, Any], offered: list[str]
) -> None:
    host.set_state(GARAGE, "open", features)
    run(host, sample_rule("left_open", entities=[GARAGE]))

    host.advance(minutes=5)
    await host.drain()

    assert button_titles(host.notifications[0]) == offered


async def test_the_close_button_closes_the_garage_door(host: FakeEngineHost) -> None:
    host.set_state(GARAGE, "open", OPEN_AND_CLOSE)
    engine = run(host, sample_rule("left_open", entities=[GARAGE]))
    host.advance(minutes=5)
    await host.drain()

    answer = await engine.async_handle_action(button(host.notifications[0], "CLOSE"), SAM)

    assert answer == "done"
    assert host.service_calls == [("cover", "close_cover", GARAGE, SAM)]


async def test_a_custom_rules_button_acts_on_the_entity_the_rule_names(host: FakeEngineHost) -> None:
    host.set_state(TV, "idle")
    engine = run(host, sample_rule("custom", action={"verb": "off", "entity_id": TV_SOCKET}))
    host.advance(minutes=10)
    await host.drain()
    [sent] = host.notifications
    assert button_titles(sent) == ["Turn off", "Snooze 1 h"]

    answer = await engine.async_handle_action(button(sent, "OFF"), SAM)

    assert answer == "done"
    assert host.service_calls == [("switch", "turn_off", TV_SOCKET, SAM)]
    # The history names what the button acted on, not what triggered the rule.
    assert engine.history()[0]["entity_id"] == TV_SOCKET


@pytest.mark.parametrize(
    ("features", "offered"),
    [
        pytest.param(OPEN_AND_CLOSE, ["Close", "Snooze 1 h"], id="it can close"),
        pytest.param(OPEN_ONLY, ["Snooze 1 h"], id="it cannot close"),
    ],
)
async def test_a_custom_rule_offers_to_close_the_entity_it_names_only_when_that_one_can(
    host: FakeEngineHost, features: dict[str, Any], offered: list[str]
) -> None:
    # What decides is the state of the garage door the button would close, not
    # the state of the TV that triggers the rule.
    host.set_state(TV, "idle")
    host.set_state(GARAGE, "open", features)
    run(host, sample_rule("custom", action={"verb": "close", "entity_id": GARAGE}))

    host.advance(minutes=10)
    await host.drain()

    assert button_titles(host.notifications[0]) == offered


# ── A device that stops answering ────────────────────────────────────────────


async def test_two_entities_of_one_device_that_stops_answering_give_one_notification(host: FakeEngineHost) -> None:
    motion_sensor_stops_answering(host)
    engine = run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, HALL_MOTION]))

    # Well past the five minutes that keep one subject from being told twice.
    host.advance(hours=2)
    await host.drain()

    [sent] = host.notifications
    assert (sent.tag, sent.payload["title"], sent.payload["message"]) == (
        "casaui_r1_device-motion",
        "A device stopped answering",
        "Hall motion sensor has not answered for 30 minutes.",
    )
    assert sent_times(engine) == [after(minutes=30)]
    assert told(engine) == [("notification", "sent")]


async def test_a_devices_notification_is_cleared_only_when_all_its_entities_answer_again(host: FakeEngineHost) -> None:
    motion_sensor_stops_answering(host)
    engine = run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, HALL_MOTION]))
    host.advance(minutes=30)
    await host.drain()

    change(host, engine, MOTION_BATTERY, "80")
    await host.drain()
    assert clears(host) == []

    change(host, engine, HALL_MOTION, "off")
    await host.drain()
    assert clears(host) == [(SAM_PHONE, clear_of("casaui_r1_device-motion"))]


async def test_entities_of_different_devices_are_reported_one_by_one(host: FakeEngineHost) -> None:
    # The TV has no device in Home Assistant: it goes by its own id and name.
    host.entity_devices[MOTION_BATTERY] = MOTION_DEVICE
    host.set_state(MOTION_BATTERY, "unavailable")
    host.set_state(TV, "unavailable")
    run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, TV]))

    host.advance(minutes=30)
    await host.drain()

    assert [(sent.tag, sent.payload["message"]) for sent in host.notifications] == [
        ("casaui_r1_device-motion", "Hall motion sensor has not answered for 30 minutes."),
        ("casaui_r1_media_player.tv", "TV has not answered for 30 minutes."),
    ]


async def test_two_rules_watching_one_device_each_report_it(host: FakeEngineHost) -> None:
    # "Another entity already told the news" holds inside one rule only.
    host.add_recipient("person.alex", ALEX_PHONE, user_id=ALEX)
    motion_sensor_stops_answering(host)
    both = [MOTION_BATTERY, HALL_MOTION]
    run(
        host,
        sample_rule("unavailable", entities=both),
        sample_rule("unavailable", id="r2", entities=both, recipients=["person.alex"]),
    )

    host.advance(hours=2)
    await host.drain()

    assert [(sent.service, sent.tag) for sent in host.notifications] == [
        (SAM_PHONE, "casaui_r1_device-motion"),
        (ALEX_PHONE, "casaui_r2_device-motion"),
    ]


async def test_a_device_with_one_watched_entity_is_reminded_at_the_repeat_interval(host: FakeEngineHost) -> None:
    host.entity_devices[MOTION_BATTERY] = MOTION_DEVICE
    host.set_state(MOTION_BATTERY, "unavailable")
    engine = run(host, sample_rule("unavailable", repeat_minutes=60))

    host.advance(hours=3)
    await host.drain()

    assert sent_times(engine) == [after(minutes=30), after(minutes=90), after(minutes=150)]


async def test_a_device_with_two_watched_entities_is_reminded_at_the_repeat_interval(host: FakeEngineHost) -> None:
    motion_sensor_stops_answering(host)
    engine = run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, HALL_MOTION], repeat_minutes=60))

    host.advance(hours=3)
    await host.drain()

    assert sent_times(engine) == [after(minutes=30), after(minutes=90), after(minutes=150)]


async def test_a_snooze_holds_for_every_watched_entity_of_the_device(host: FakeEngineHost) -> None:
    motion_sensor_stops_answering(host)
    engine = run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, HALL_MOTION], repeat_minutes=60))
    host.advance(minutes=35)
    await host.drain()

    # Snoozed five minutes after it came, so until 95 minutes in. The other
    # entity's own reminder falls at 90: it waits for the snooze to end, and
    # the device is then told about once, not twice.
    answer = await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    host.advance(minutes=145)
    await host.drain()

    assert answer == "snoozed"
    assert sent_times(engine) == [after(minutes=30), after(minutes=95), after(minutes=155)]


async def test_snoozing_a_device_with_two_watched_entities_brings_its_notification_back(host: FakeEngineHost) -> None:
    motion_sensor_stops_answering(host)
    engine = run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, HALL_MOTION]))
    host.advance(minutes=30)
    await host.drain()

    answer = await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    host.advance(hours=1)
    await host.drain()

    assert answer == "snoozed"
    assert sent_times(engine) == [after(minutes=30), after(minutes=90)]


# Until 1.11 the buttons belonged to the entity that sent the notification:
# once that entity answered again they were spent, though the notification
# stayed on the phone for the device's other entity, and its Snooze button
# answered 'expired'.
async def test_a_devices_notification_keeps_its_buttons_while_it_is_still_shown(host: FakeEngineHost) -> None:
    motion_sensor_stops_answering(host)
    engine = run(host, sample_rule("unavailable", entities=[MOTION_BATTERY, HALL_MOTION]))
    host.advance(minutes=30)
    await host.drain()

    change(host, engine, MOTION_BATTERY, "80")
    await host.drain()
    assert clears(host) == []

    assert await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM) == "snoozed"


async def test_no_device_is_reported_as_gone_while_home_assistant_is_still_starting(host: FakeEngineHost) -> None:
    host.set_state(MOTION_BATTERY, "unavailable")
    host.set_state(TV, "unavailable")
    engine = run(host, sample_rule("unavailable", minutes=1, entities=[MOTION_BATTERY, TV]))
    engine.hold_unavailable_until(after(minutes=10))
    host.advance(minutes=5)
    await host.drain()
    assert host.notifications == []

    # The TV's integration finished loading; the motion sensor stays away.
    change(host, engine, TV, "off")
    host.advance(minutes=4, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(minutes=10)]
    assert messages(host) == ["Motion battery has not answered for 10 minutes."]


async def test_the_hold_after_a_start_is_only_for_devices_that_stopped_answering(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    engine.hold_unavailable_until(after(minutes=10))

    host.advance(minutes=5)
    await host.drain()

    assert sent_times(engine) == [after(minutes=5)]


# ── Lights left on while nobody is home ──────────────────────────────────────


async def test_a_light_is_reported_once_everyone_has_been_away_for_the_grace_time(host: FakeEngineHost) -> None:
    host.set_state(LIGHT, "on")
    host.set_presence(False)
    engine = run(host, sample_rule("left_on"))
    host.advance(minutes=20)
    assert engine.status()["r1"]["active"] == 0

    host.set_presence(True)
    engine.on_presence_changed()
    host.advance(minutes=9, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    [sent] = host.notifications
    assert sent.payload["message"] == "Living light: on while nobody is home."
    assert button_titles(sent) == ["Turn off", "Snooze 1 h"]


async def test_a_light_turned_on_after_everyone_left_counts_from_when_it_came_on(host: FakeEngineHost) -> None:
    host.set_state(LIGHT, "off")
    host.set_presence(True)
    engine = run(host, sample_rule("left_on"))
    host.advance(minutes=30)

    change(host, engine, LIGHT, "on")
    host.advance(hours=1)
    await host.drain()

    assert sent_times(engine) == [after(minutes=40)]


async def test_someone_coming_home_takes_the_notification_off(host: FakeEngineHost) -> None:
    host.set_state(LIGHT, "on")
    host.set_presence(True)
    engine = run(host, sample_rule("left_on"))
    host.advance(minutes=10)
    await host.drain()
    assert len(host.notifications) == 1

    host.set_presence(False)
    engine.on_presence_changed()
    await host.drain()

    assert [sent.is_clear for sent in host.notifications] == [False, True]


async def test_not_knowing_where_people_are_neither_starts_nor_ends_it(host: FakeEngineHost) -> None:
    # Nobody's whereabouts are known when the rules start.
    host.set_state(LIGHT, "on")
    engine = run(host, sample_rule("left_on", minutes=0))
    host.advance(hours=1)
    await host.drain()
    assert host.notifications == []

    host.set_presence(True)
    engine.on_presence_changed()
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False]

    host.set_presence(None)
    engine.on_presence_changed()
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False]


# ── The words ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("rule", "entity_id", "state", "attributes", "title", "message"),
    [
        pytest.param(
            light_rule(),
            LIGHT,
            "on",
            {},
            "Something was left on",
            "Living light: on for 30 minutes.",
            id="left on",
        ),
        pytest.param(
            sample_rule("unavailable"),
            MOTION_BATTERY,
            "unavailable",
            {},
            "A device stopped answering",
            "Motion battery has not answered for 30 minutes.",
            id="unavailable",
        ),
        pytest.param(
            sample_rule("low_battery", entities=[MOTION_BATTERY]),
            MOTION_BATTERY,
            "15.4",
            BATTERY,
            "Low battery",
            "Motion battery: battery at 15 %.",
            id="a battery level",
        ),
        pytest.param(
            sample_rule("low_battery", entities=[MOTION_BATTERY_LOW]),
            MOTION_BATTERY_LOW,
            "on",
            {"device_class": "battery"},
            "Low battery",
            "Motion sensor battery: the battery is almost empty.",
            id="a battery that only says low",
        ),
        pytest.param(
            sample_rule("custom"),
            TV,
            "idle",
            {},
            "Casa UI",
            "TV: idle for 10 minutes.",
            id="custom after a while",
        ),
        pytest.param(
            sample_rule("custom", minutes=0),
            TV,
            "idle",
            {},
            "Casa UI",
            "TV: idle.",
            id="custom at once",
        ),
    ],
)
async def test_what_each_kind_of_rule_says(
    host: FakeEngineHost,
    rule: dict[str, Any],
    entity_id: str,
    state: str,
    attributes: dict[str, Any],
    title: str,
    message: str,
) -> None:
    host.set_state(entity_id, state, attributes)
    run(host, rule)

    host.advance(minutes=rule["minutes"])
    await host.drain()

    [sent] = host.notifications
    assert (sent.payload["title"], sent.payload["message"]) == (title, message)


@pytest.mark.parametrize(
    ("device_class", "title"),
    [
        ("moisture", "Water leak"),
        ("smoke", "Smoke detected"),
        ("carbon_monoxide", "Carbon monoxide"),
        ("gas", "Gas detected"),
        ("safety", "Safety alarm"),
        ("problem", "Safety alarm"),
        (None, "Safety alarm"),
    ],
)
async def test_a_safety_alarm_is_titled_by_what_it_detected(
    host: FakeEngineHost, device_class: str | None, title: str
) -> None:
    host.set_state(SMOKE, "on", {"device_class": device_class})

    # Whatever the rule is called: unlike the other kinds, its name is not the title.
    run(host, sample_rule("safety", name="Kitchen", entities=[SMOKE]))
    await host.drain()

    [sent] = host.notifications
    assert sent.payload["title"] == title
    assert sent.payload["message"] == "Kitchen smoke detector raised the alarm. Check it now."


async def test_a_battery_is_named_by_its_device_when_it_has_one(host: FakeEngineHost) -> None:
    host.entity_devices[MOTION_BATTERY] = MOTION_DEVICE
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)

    run(host, sample_rule("low_battery"))
    await host.drain()

    [sent] = host.notifications
    assert sent.payload["message"] == "Hall motion sensor: battery at 15 %."
    # The tag stays the entity's: only "stopped answering" is told per device.
    assert sent.tag == "casaui_r1_sensor.motion_battery"


async def test_a_custom_message_fills_in_name_state_and_duration_and_leaves_the_rest(host: FakeEngineHost) -> None:
    # A name that looks like a placeholder is put in as it is, not expanded.
    host.entity_names[TV] = "{state} TV"
    host.set_state(TV, "idle")
    words = "{name} is {state} for {duration}, see {manual} and {Name}"
    run(host, sample_rule("custom", name="Television", message=words))

    host.advance(minutes=10)
    await host.drain()

    [sent] = host.notifications
    assert sent.payload["title"] == "Television"
    assert sent.payload["message"] == "{state} TV is idle for 10 minutes, see {manual} and {Name}"


@pytest.mark.parametrize(
    ("language", "title", "message", "snooze"),
    [
        pytest.param("ro", "Ceva a rămas deschis", "Refrigerator door: deschis de 5 minute.", "Amână 1 h", id="ro"),
        pytest.param("de", "Something was left open", "Refrigerator door: open for 5 minutes.", "Snooze 1 h", id="de"),
    ],
)
async def test_a_notification_speaks_the_servers_language_or_english(
    language: str, title: str, message: str, snooze: str
) -> None:
    host = house(language=language)
    host.set_state(DOOR, "on")
    run(host, sample_rule("left_open"))

    host.advance(minutes=5)
    await host.drain()

    [sent] = host.notifications
    assert (sent.payload["title"], sent.payload["message"], button_titles(sent)) == (title, message, [snooze])


# ── Rules that change while they run ─────────────────────────────────────────


async def test_editing_a_rule_does_not_send_its_notification_again(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()

    engine.apply_rules(rules(sample_rule("left_open", name="Fridge", minutes=10)))
    host.advance(hours=1)
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False]

    # Still the same episode: closing the door clears what was sent before the edit.
    change(host, engine, DOOR, "off")
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False, True]


async def test_a_shorter_wait_set_while_the_door_is_open_counts_from_when_it_opened(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", minutes=30))
    host.advance(minutes=10)

    engine.apply_rules(rules(sample_rule("left_open", minutes=5)))
    await host.drain()

    assert messages(host) == ["Refrigerator door: open for 10 minutes."]


async def test_removing_a_rule_clears_its_notification(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", repeat_minutes=15))
    host.advance(minutes=5)
    await host.drain()

    engine.apply_rules([])
    host.advance(hours=1)
    await host.drain()

    assert [sent.is_clear for sent in host.notifications] == [False, True]
    assert engine.status() == {}
    assert host.timer_times == []


@pytest.mark.parametrize(
    ("rule", "entity_id", "state", "attributes"),
    [
        pytest.param(sample_rule("safety", entities=[SMOKE]), SMOKE, "on", SMOKE_CLASS, id="a safety alarm"),
        pytest.param(
            sample_rule("low_battery", entities=[MOTION_BATTERY]), MOTION_BATTERY, "15", BATTERY, id="a low battery"
        ),
    ],
)
async def test_removing_a_rule_does_not_clear_a_safety_alarm_or_a_low_battery(
    host: FakeEngineHost, rule: dict[str, Any], entity_id: str, state: str, attributes: dict[str, Any]
) -> None:
    host.set_state(entity_id, state, attributes)
    engine = run(host, rule)
    await host.drain()

    engine.apply_rules([])
    host.advance(days=2)
    await host.drain()

    # As when the alarm stops or the battery is recharged: nothing is cleared.
    assert [sent.is_clear for sent in host.notifications] == [False]
    assert host.timer_times == []


async def test_switching_a_rule_off_clears_its_notification_and_stops_its_reminders(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", repeat_minutes=15))
    host.advance(minutes=5)
    await host.drain()

    engine.apply_rules(rules(sample_rule("left_open", repeat_minutes=15, enabled=False)))
    host.advance(hours=1)
    await host.drain()

    assert [sent.is_clear for sent in host.notifications] == [False, True]
    assert engine.status()["r1"] == {
        "last_sent_at": after(minutes=5).isoformat(),
        "entities": 0,
        "active": 0,
        "snoozed": 0,
    }


async def test_a_rule_that_is_off_watches_nothing_and_sends_nothing(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    host.set_state(LIGHT, "on")
    host.set_presence(True)

    run(host, sample_rule("left_open", enabled=False), sample_rule("left_on", id="r2", enabled=False))
    host.advance(hours=1)
    await host.drain()

    assert host.notifications == []
    # No entity, and no need to know who is home either.
    assert host.tracked == [(set(), False)]


async def test_an_entity_taken_out_of_a_rule_is_cleared_and_the_others_stay(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    host.set_state(FRONT_DOOR, "on")
    engine = run(host, sample_rule("left_open", entities=[DOOR, FRONT_DOOR]))
    host.advance(minutes=5)
    await host.drain()

    engine.apply_rules(rules(sample_rule("left_open", entities=[DOOR])))
    await host.drain()

    assert clears(host) == [(SAM_PHONE, clear_of("casaui_r1_binary_sensor.front_door"))]
    assert engine.status()["r1"]["active"] == 1


def test_the_host_is_told_what_to_watch_only_when_that_changes(host: FakeEngineHost) -> None:
    engine = run(host, sample_rule("left_open"))
    engine.apply_rules(rules(sample_rule("left_open", name="Fridge")))
    assert host.tracked == [({DOOR}, False)]

    # One more door, and a rule that needs to know who is home.
    engine.apply_rules(rules(sample_rule("left_open", entities=[DOOR, FRONT_DOOR]), sample_rule("left_on", id="r2")))
    assert host.tracked[1:] == [({DOOR, FRONT_DOOR, LIGHT}, True)]

    engine.apply_rules([])
    assert host.tracked[2:] == [(set(), False)]


async def test_a_new_battery_sensor_is_picked_up_at_the_next_refresh(host: FakeEngineHost) -> None:
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "80", BATTERY)
    engine = run(host, sample_rule("low_battery"))
    host.advance(minutes=30)

    host.auto_entity_ids["low_battery"] = [DOOR_BATTERY, MOTION_BATTERY]
    host.set_state(DOOR_BATTERY, "10", BATTERY)
    engine.refresh()
    await host.drain()

    assert messages(host) == ["Front door battery: battery at 10 %."]
    assert host.tracked == [({MOTION_BATTERY}, False), ({DOOR_BATTERY, MOTION_BATTERY}, False)]


async def test_a_battery_sensor_that_left_the_house_is_dropped_at_the_next_refresh(host: FakeEngineHost) -> None:
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)
    engine = run(host, sample_rule("low_battery"))
    await host.drain()
    assert engine.status()["r1"]["active"] == 1

    host.auto_entity_ids["low_battery"] = []
    engine.refresh()
    host.advance(days=3)
    await host.drain()

    assert engine.status()["r1"] == {"last_sent_at": START.isoformat(), "entities": 0, "active": 0, "snoozed": 0}
    assert len(host.notifications) == 1


async def test_a_refresh_catches_a_state_change_the_engine_was_not_told_about(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "off")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=1)
    host.set_state(DOOR, "on")
    host.advance(minutes=1)

    engine.refresh()
    host.advance(hours=1)
    await host.drain()

    # From when the door opened, not from the refresh that noticed it.
    assert sent_times(engine) == [after(minutes=6)]


async def test_a_refresh_neither_repeats_nor_delays_a_notification(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", repeat_minutes=15))

    # Home Assistant refreshes once an hour; every minute here, to be sure.
    for _minute in range(40):
        host.advance(minutes=1)
        engine.refresh()
    await host.drain()

    assert sent_times(engine) == [after(minutes=5), after(minutes=20), after(minutes=35)]


async def test_after_shutdown_the_engine_does_nothing_until_rules_are_applied_again(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    host.set_state(LIGHT, "on")
    both = (sample_rule("left_open"), sample_rule("left_on", id="r2"))
    engine = run(host, *both)

    engine.shutdown()
    assert host.timer_times == []
    # One minute in, the door's five minutes and the light's ten are still ahead:
    # an engine that listened to any of these would set a timer.
    host.advance(minutes=1)
    engine.refresh()
    engine.on_state_changed(DOOR)
    host.set_presence(True)
    engine.on_presence_changed()
    assert host.timer_times == []
    host.advance(minutes=29)
    await host.drain()
    assert host.notifications == []

    engine.apply_rules(rules(*both))
    await host.drain()
    assert messages(host) == ["Refrigerator door: open for 30 minutes.", "Living light: on while nobody is home."]


async def test_a_snooze_pressed_after_shutdown_still_sets_a_timer(host: FakeEngineHost) -> None:
    # Known defect, pinned as it is today: shutdown() cancels every timer, but
    # a button handled after it sets a new one that nobody cancels. The timer
    # does nothing when it runs; under Home Assistant it is a timer left
    # behind by an entry that was unloaded.
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    engine.shutdown()

    answer = await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)

    assert answer == "snoozed"
    assert host.timer_times == [after(minutes=65)]
    host.advance(hours=2)
    await host.drain()
    assert len(host.notifications) == 1


# ── How a notification went: the history and the status ──────────────────────


async def test_the_history_tells_each_notification_and_how_it_went(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", name="Fridge"))

    host.advance(minutes=5)
    assert told(engine) == [("notification", "sending")]

    await host.drain()
    [entry] = engine.history()
    assert re.fullmatch(r"[0-9a-f]{16}", entry.pop("id"))
    assert [entry] == [
        {
            "at": "2026-03-02T09:05:00+00:00",
            "event": "notification",
            "rule_id": "r1",
            "rule_name": "Fridge",
            "rule_kind": "left_open",
            "entity_id": DOOR,
            "entity_name": "Refrigerator door",
            "recipients": ["Sam's phone"],
            "outcome": "sent",
            "verb": None,
            "user_id": None,
        }
    ]


async def test_one_phone_that_cannot_be_reached_does_not_stop_the_others(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture
) -> None:
    host.add_recipient("person.sam", SAM_TABLET, label="Sam's tablet", user_id=SAM)
    host.notify_errors[SAM_PHONE] = RuntimeError("the phone is unreachable")
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))

    host.advance(minutes=5)
    await host.drain()

    assert [sent.service for sent in host.notifications] == [SAM_TABLET]
    assert (engine.history()[0]["outcome"], engine.history()[0]["recipients"]) == (
        "partial",
        ["Sam's phone", "Sam's tablet"],
    )
    assert warnings(caplog) == ["Casa UI could not notify Sam's phone (r1): the phone is unreachable"]


async def test_a_notification_no_phone_received_is_failed_and_not_tried_again(host: FakeEngineHost) -> None:
    host.notify_errors[SAM_PHONE] = RuntimeError("the phone is unreachable")
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    assert told(engine) == [("notification", "failed")]

    # An open question, pinned as it is today: the episode counts as told
    # before anything is delivered, so without a repeat nobody hears of it.
    del host.notify_errors[SAM_PHONE]
    host.advance(days=1)
    await host.drain()

    assert host.notifications == []
    assert host.timer_times == []


async def test_a_rule_whose_recipients_have_no_phone_is_recorded_and_sends_nothing(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture
) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open", recipients=["person.alex"]))

    host.advance(minutes=5)

    assert host.pending_tasks == 0
    assert (engine.history()[0]["outcome"], engine.history()[0]["recipients"]) == ("no_recipients", [])
    assert warnings(caplog) == ["Casa UI rule r1 has no recipient with the companion app to notify"]
    assert engine.runtime_data()["pending"] == []

    # Nothing was shown, so closing the door has nothing to clear.
    change(host, engine, DOOR, "off")
    assert host.pending_tasks == 0


async def test_the_history_keeps_the_last_hundred_entries_newest_first(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)

    for _press in range(100):
        host.advance(seconds=1)
        await engine.async_handle_action(button(sent, "OFF"), ALEX)

    history = engine.history()
    assert len(history) == 100
    # The notification itself, the oldest entry, made room for the hundredth press.
    assert {entry["event"] for entry in history} == {"action"}
    assert [history[0]["at"], history[-1]["at"]] == [
        after(minutes=30, seconds=100).isoformat(),
        after(minutes=30, seconds=1).isoformat(),
    ]


async def test_the_history_handed_out_is_a_copy(host: FakeEngineHost) -> None:
    engine, _sent = await light_left_on(host)

    engine.history()[0]["outcome"] = "changed by the caller"
    engine.history().clear()

    assert told(engine) == [("notification", "sent")]


async def test_the_status_tells_what_each_rule_is_doing(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "off")
    host.set_state(FRONT_DOOR, "on")
    engine = run(host, sample_rule("left_open", entities=[DOOR, FRONT_DOOR]), sample_rule("left_on", id="r2"))
    assert engine.status() == {
        "r1": {"last_sent_at": None, "entities": 2, "active": 1, "snoozed": 0},
        "r2": {"last_sent_at": None, "entities": 1, "active": 0, "snoozed": 0},
    }

    host.advance(minutes=5)
    await host.drain()
    await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)

    assert engine.status()["r1"] == {
        "last_sent_at": "2026-03-02T09:05:00+00:00",
        "entities": 2,
        "active": 1,
        "snoozed": 1,
    }


async def test_the_host_is_asked_to_save_after_each_thing_worth_keeping(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    saves = [host.runtime_saves]

    host.advance(minutes=5)
    saves.append(host.runtime_saves)
    await host.drain()
    saves.append(host.runtime_saves)
    await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    saves.append(host.runtime_saves)
    change(host, engine, DOOR, "off")
    saves.append(host.runtime_saves)
    await host.drain()

    # The rules applied, the notification, its delivery, the button, the end.
    assert saves[0] >= 1
    assert all(later > earlier for earlier, later in zip(saves, saves[1:]))


# ── The test notification ────────────────────────────────────────────────────


async def test_a_test_notification_goes_to_one_recipient_with_a_button(host: FakeEngineHost) -> None:
    engine = run(host)

    answer = await engine.async_send_test("person.sam")

    assert answer == {"status": "sent", "targets": ["Sam's phone"]}
    [sent] = host.notifications
    [got_it] = sent.action_ids
    assert sent.service == SAM_PHONE
    assert sent.payload == {
        "title": "Casa UI",
        "message": "A test notification from Casa UI. Press “Got it” to check the buttons.",
        "data": {
            "tag": "casaui_test_check",
            "group": "casaui",
            "url": f"/casaui/notificare-{engine.history()[0]['id']}",
            "clickAction": f"/casaui/notificare-{engine.history()[0]['id']}",
            "actions": [{"action": got_it, "title": "Got it"}],
            "push": {"interruption-level": "time-sensitive"},
        },
    }
    assert re.fullmatch(r"CASAUI_test_TEST_[0-9a-f]{16}", got_it)
    assert told(engine) == [("test", "sent")]
    # A test does not count toward the thirty an hour of the house.
    assert engine.runtime_data()["house_log"] == []


async def test_pressing_the_test_button_is_received_once(host: FakeEngineHost) -> None:
    engine = run(host)
    await engine.async_send_test("person.sam")
    [got_it] = host.notifications[0].action_ids

    assert await engine.async_handle_action(got_it, ALEX) == "refused"
    assert await engine.async_handle_action(got_it, SAM) == "received"
    assert await engine.async_handle_action(got_it, SAM) == "expired"

    assert presses(engine) == [("test", "refused"), ("test", "received"), ("test", "expired")]
    received = engine.history()[1]
    assert (received["rule_id"], received["entity_id"], received["user_id"]) == ("test", None, SAM)


async def test_the_sixth_test_in_ten_minutes_is_throttled(host: FakeEngineHost) -> None:
    engine = run(host)

    answers = [await engine.async_send_test("person.sam") for _attempt in range(6)]

    assert [answer["status"] for answer in answers] == ["sent"] * 5 + ["throttled"]
    assert answers[5] == {"status": "throttled", "targets": []}
    assert len(host.notifications) == 5
    assert told(engine) == [("test", "sent")] * 5

    host.advance(minutes=9, seconds=59)
    assert (await engine.async_send_test("person.sam"))["status"] == "throttled"

    host.advance(seconds=1)
    assert (await engine.async_send_test("person.sam"))["status"] == "sent"


async def test_a_test_to_someone_without_a_phone_says_so_and_counts_as_a_test(host: FakeEngineHost) -> None:
    engine = run(host)

    answers = [await engine.async_send_test("person.alex") for _attempt in range(5)]

    assert answers == [{"status": "no_recipients", "targets": []}] * 5
    assert told(engine) == [("test", "no_recipients")] * 5
    assert host.notifications == []
    # Five tests that reached nobody leave no room for one that would.
    assert (await engine.async_send_test("person.sam"))["status"] == "throttled"


async def test_a_test_that_cannot_be_delivered_says_failed(host: FakeEngineHost) -> None:
    host.notify_errors[SAM_PHONE] = RuntimeError("the phone is unreachable")
    engine = run(host)

    answer = await engine.async_send_test("person.sam")

    assert answer == {"status": "failed", "targets": ["Sam's phone"]}
    assert host.notifications == []


async def test_a_test_notification_goes_out_even_when_the_house_is_at_its_limit(host: FakeEngineHost) -> None:
    windows = numbered("binary_sensor.window", 31)
    for window in windows:
        host.set_state(window, "on")
    engine = run(host, sample_rule("left_open", minutes=1, entities=windows))
    host.advance(minutes=1)
    await host.drain()
    assert told(engine)[-1] == ("notification", "throttled")

    answer = await engine.async_send_test("person.sam")

    assert answer["status"] == "sent"
    assert host.notifications[-1].tag == "casaui_test_check"


# ── Across a restart of Home Assistant ───────────────────────────────────────


async def test_the_saved_state_keeps_each_episode_and_each_waiting_button(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    [snooze] = host.notifications[0].action_ids

    saved = engine.runtime_data()
    history = saved.pop("history")

    told_at = after(minutes=5).isoformat()
    assert saved == {
        "version": 1,
        "episodes": [
            {
                "rule_id": "r1",
                "entity_id": DOOR,
                "kind": "left_open",
                "subject": DOOR,
                "since": START.isoformat(),
                "notified_at": told_at,
                "count": 1,
                "snoozed_until": None,
                "acknowledged": False,
                "sent_to": [SAM_PHONE],
            }
        ],
        "pending": [
            {
                "action_id": snooze,
                "notification": snooze.rsplit("_", 1)[-1],
                "rule_id": "r1",
                "entity_id": DOOR,
                "verb": "SNOOZE",
                "domain": None,
                "service": None,
                "target_entity": None,
                "users": [SAM],
                "expires_at": after(hours=12, minutes=5).isoformat(),
            }
        ],
        "last_sent": {f"r1|{DOOR}": told_at},
        "rule_last_sent": {"r1": told_at},
        "house_log": [[told_at, False]],
    }
    assert [(entry["at"], entry["event"], entry["outcome"]) for entry in history] == [(told_at, "notification", "sent")]
    # Home Assistant's storage writes it as JSON: nothing in it may be lost on the way.
    whole = engine.runtime_data()
    assert json.loads(json.dumps(whole)) == whole


async def test_the_saved_state_drops_what_is_too_old_to_matter(host: FakeEngineHost) -> None:
    engine, _sent = await light_left_on(host)
    saved = engine.runtime_data()
    assert (len(saved["pending"]), len(saved["house_log"]), len(saved["last_sent"])) == (2, 1, 1)

    # The hour the house limit counts is over.
    host.advance(hours=1)
    assert engine.runtime_data()["house_log"] == []

    # So are the twelve hours of the buttons.
    host.advance(hours=11)
    assert engine.runtime_data()["pending"] == []

    # Two days on, no gap between two notifications needs the time of this one.
    host.advance(hours=36)
    assert len(engine.runtime_data()["last_sent"]) == 1
    host.advance(seconds=1)
    assert engine.runtime_data()["last_sent"] == {}

    # The light is still on: its episode stays.
    assert len(engine.runtime_data()["episodes"]) == 1


async def test_a_restart_does_not_send_a_notification_again(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()

    saved = stop(engine)
    host.moment += timedelta(minutes=10)
    engine = run(host, sample_rule("left_open"), saved=saved)
    host.advance(days=1)
    await host.drain()

    assert len(host.notifications) == 1
    assert engine.status()["r1"] == {
        "last_sent_at": after(minutes=5).isoformat(),
        "entities": 1,
        "active": 1,
        "snoozed": 0,
    }
    assert told(engine) == [("notification", "sent")]


async def test_a_notification_still_on_its_way_at_a_restart_stays_sending_in_the_history(host: FakeEngineHost) -> None:
    # Known defect, pinned as it is today: the state is saved when Home
    # Assistant stops, and a delivery that finishes after that never reaches
    # the saved history, which says "sending" for good.
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)

    saved = stop(engine)
    await host.drain()
    engine = run(host, sample_rule("left_open"), saved=saved)

    assert [sent.service for sent in host.notifications] == [SAM_PHONE]
    assert told(engine) == [("notification", "sending")]


async def test_a_notification_sent_before_a_restart_is_cleared_when_the_door_closes_after_it(
    host: FakeEngineHost,
) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    engine = run(host, sample_rule("left_open"), saved=stop(engine))

    change(host, engine, DOOR, "off")
    await host.drain()

    assert clears(host) == [(SAM_PHONE, clear_of(DOOR_TAG))]


async def test_a_door_closed_while_home_assistant_was_down_is_cleared_at_the_start(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()

    saved = stop(engine)
    host.moment += timedelta(minutes=10)
    host.set_state(DOOR, "off")
    engine = run(host, sample_rule("left_open"), saved=saved)
    await host.drain()

    assert [sent.is_clear for sent in host.notifications] == [False, True]
    assert engine.status()["r1"]["active"] == 0


async def test_a_button_sent_before_a_restart_still_works_after_it(host: FakeEngineHost) -> None:
    engine, sent = await light_left_on(host)
    engine = run(host, light_rule(), saved=stop(engine))

    assert await engine.async_handle_action(button(sent, "OFF"), ALEX) == "refused"
    assert await engine.async_handle_action(button(sent, "OFF"), SAM) == "done"
    assert host.service_calls == [("light", "turn_off", LIGHT, SAM)]


async def test_a_service_button_pressed_before_the_rules_start_again_is_lost(host: FakeEngineHost) -> None:
    # Known defect, pinned as it is today: after a restart Home Assistant hands
    # the engine its saved state when the integration loads, and its rules only
    # once everything has started (notifications.py, async_start). A Turn off
    # pressed in between finds no rule, answers "expired" and is spent, so it
    # does not work once the rules run either.
    engine, sent = await light_left_on(host)
    restarted = NotificationEngine(host)
    restarted.load_runtime(stop(engine))

    early = await restarted.async_handle_action(button(sent, "OFF"), SAM)
    restarted.apply_rules(rules(light_rule()))
    late = await restarted.async_handle_action(button(sent, "OFF"), SAM)

    assert (early, late) == ("expired", "expired")
    assert host.service_calls == []


async def test_a_snooze_pressed_before_the_rules_start_again_puts_nothing_off(host: FakeEngineHost) -> None:
    # Known defect, the same gap: the press is answered "snoozed" and spent, but
    # with no rule to set the timer by nothing is put off, and the reminder
    # comes at its usual time.
    host.set_state(DOOR, "on")
    rule = sample_rule("left_open", repeat_minutes=15)
    engine = run(host, rule)
    host.advance(minutes=5)
    await host.drain()
    restarted = NotificationEngine(host)
    restarted.load_runtime(stop(engine))

    answer = await restarted.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    restarted.apply_rules(rules(rule))
    host.advance(minutes=15)
    await host.drain()

    assert answer == "snoozed"
    assert restarted.status()["r1"]["snoozed"] == 0
    assert sent_times(restarted) == [after(minutes=5), after(minutes=20)]


async def test_a_snooze_pressed_after_a_restart_brings_the_notification_back(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    engine = run(host, sample_rule("left_open"), saved=stop(engine))

    answer = await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    host.advance(hours=1)
    await host.drain()

    assert answer == "snoozed"
    assert messages(host) == ["Refrigerator door: open for 5 minutes.", "Refrigerator door: open for 1 h 5 min."]


async def test_a_snooze_that_was_running_goes_on_after_a_restart(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    await engine.async_handle_action(button(host.notifications[0], "SNOOZE"), SAM)
    host.advance(minutes=20)

    engine = run(host, sample_rule("left_open"), saved=stop(engine))
    assert engine.status()["r1"]["snoozed"] == 1
    host.advance(minutes=39, seconds=59)
    await host.drain()
    assert len(host.notifications) == 1

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(minutes=5), after(minutes=65)]


async def test_an_alarm_marked_as_seen_stays_quiet_after_a_restart(host: FakeEngineHost) -> None:
    host.set_state(SMOKE, "on", SMOKE_CLASS)
    rule = sample_rule("safety", entities=[SMOKE])
    engine = run(host, rule)
    await host.drain()
    await engine.async_handle_action(button(host.notifications[0], "ACK"), SAM)

    engine = run(host, rule, saved=stop(engine))
    host.advance(hours=3)
    await host.drain()

    assert sent_times(engine) == [START]
    assert host.timer_times == []


async def test_a_wait_that_was_running_goes_on_after_a_restart(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=2)

    engine = run(host, sample_rule("left_open"), saved=stop(engine))
    host.advance(minutes=2, seconds=59)
    await host.drain()
    assert host.notifications == []

    host.advance(seconds=1)
    await host.drain()
    assert sent_times(engine) == [after(minutes=5)]


async def test_a_notification_that_came_due_while_home_assistant_was_down_goes_out_at_the_start(
    host: FakeEngineHost,
) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=2)

    saved = stop(engine)
    host.moment += timedelta(minutes=18)
    run(host, sample_rule("left_open"), saved=saved)
    await host.drain()

    assert messages(host) == ["Refrigerator door: open for 20 minutes."]


async def test_the_house_limit_is_still_counted_after_a_restart(host: FakeEngineHost) -> None:
    windows = numbered("binary_sensor.window", 30)
    for window in windows:
        host.set_state(window, "on")
    host.set_state(DOOR, "off")
    both = (sample_rule("left_open", id="w", minutes=1, entities=windows), sample_rule("left_open"))
    engine = run(host, *both)
    host.advance(minutes=1)
    await host.drain()

    engine = run(host, *both, saved=stop(engine))
    change(host, engine, DOOR, "on")
    host.advance(minutes=5)
    await host.drain()

    assert len(host.notifications) == 30
    assert (engine.history()[0]["entity_id"], engine.history()[0]["outcome"]) == (DOOR, "throttled")


async def test_a_battery_told_before_a_restart_is_not_told_again_that_day(host: FakeEngineHost) -> None:
    host.auto_entity_ids["low_battery"] = [MOTION_BATTERY]
    host.set_state(MOTION_BATTERY, "15", BATTERY)
    engine = run(host, sample_rule("low_battery"))
    await host.drain()
    host.advance(minutes=10)
    change(host, engine, MOTION_BATTERY, "25", BATTERY)

    saved = stop(engine)
    host.moment += timedelta(minutes=50)
    engine = run(host, sample_rule("low_battery"), saved=saved)
    host.advance(hours=1)
    change(host, engine, MOTION_BATTERY, "15", BATTERY)

    host.advance(hours=21, minutes=59)
    await host.drain()
    assert len(host.notifications) == 1

    host.advance(minutes=1)
    await host.drain()
    assert sent_times(engine) == [START, after(days=1)]


@pytest.mark.parametrize(
    "saved",
    [
        pytest.param({"version": 2, "episodes": [saved_episode()]}, id="another version"),
        pytest.param({"episodes": [saved_episode()]}, id="no version"),
        pytest.param([saved_episode()], id="a list"),
        pytest.param("version 1", id="text"),
    ],
)
def test_a_saved_state_that_cannot_be_read_is_left_out_with_a_warning(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture, saved: Any
) -> None:
    engine = NotificationEngine(host)

    engine.load_runtime(saved)

    assert warnings(caplog) == [UNREADABLE]
    assert engine.runtime_data()["episodes"] == []


def test_no_saved_state_at_all_is_a_first_start_without_a_warning(
    host: FakeEngineHost, caplog: pytest.LogCaptureFixture
) -> None:
    engine = NotificationEngine(host)

    engine.load_runtime(None)

    assert warnings(caplog) == []
    assert engine.runtime_data() == {
        "version": 1,
        "episodes": [],
        "pending": [],
        "last_sent": {},
        "rule_last_sent": {},
        "house_log": [],
        "history": [],
    }


def test_damaged_entries_of_the_saved_state_are_left_out_and_the_rest_is_kept(host: FakeEngineHost) -> None:
    good_episode = saved_episode(notified_at=START.isoformat(), count=1, sent_to=[SAM_PHONE])
    good_button = saved_button("CASAUI_r1_SNOOZE_0123456789abcdef")
    moment = START.isoformat()
    engine = NotificationEngine(host)

    engine.load_runtime(
        {
            "version": 1,
            "episodes": [
                good_episode,
                "not an episode",
                saved_episode(entity_id=FRONT_DOOR, since="yesterday"),
                saved_episode(entity_id=FRONT_DOOR, since=None),
                saved_episode(entity_id=FRONT_DOOR, kind=""),
                saved_episode(entity_id=FRONT_DOOR, rule_id=""),
                saved_episode(entity_id=FRONT_DOOR, subject=None),
                saved_episode(entity_id=7),
            ],
            "pending": [
                good_button,
                None,
                saved_button("OTHER_r1_SNOOZE_0123456789abcdef"),
                saved_button("CASAUI_r1_SNOOZE_1111111111111111", users=SAM),
                saved_button("CASAUI_r1_SNOOZE_2222222222222222", expires_at="never"),
                saved_button("CASAUI_r1_SNOOZE_3333333333333333", verb=None),
            ],
            "last_sent": {f"r1|{DOOR}": moment, f"r1|{FRONT_DOOR}": "never"},
            "rule_last_sent": {"r1": moment, "r2": 5},
            "house_log": [[moment, False], [moment, "no"], [moment], "not a pair", ["never", True]],
            "history": [{"event": "notification", "outcome": "sent"}, "not an entry"],
        }
    )

    assert engine.runtime_data() == {
        "version": 1,
        "episodes": [good_episode],
        "pending": [good_button],
        "last_sent": {f"r1|{DOOR}": moment},
        "rule_last_sent": {"r1": moment},
        "house_log": [[moment, False]],
        "history": [{"event": "notification", "outcome": "sent"}],
    }


def test_odd_values_inside_a_saved_episode_fall_back_to_safe_ones(host: FakeEngineHost) -> None:
    engine = NotificationEngine(host)
    odd = saved_episode(
        # A time without a zone is read as UTC.
        since="2026-03-02T08:00:00",
        notified_at="not a time",
        count=True,
        snoozed_until=5,
        acknowledged="yes",
        sent_to=SAM_PHONE,
    )
    front_door = saved_episode(entity_id=FRONT_DOOR, subject=FRONT_DOOR)

    engine.load_runtime(
        {"version": 1, "episodes": [odd, {**front_door, "count": -1, "sent_to": [SAM_PHONE, 7, None]}]}
    )

    assert engine.runtime_data()["episodes"] == [
        saved_episode(since="2026-03-02T08:00:00+00:00"),
        {**front_door, "sent_to": [SAM_PHONE]},
    ]


def test_a_saved_history_longer_than_a_hundred_entries_keeps_the_newest(host: FakeEngineHost) -> None:
    entries = [
        {"at": after(minutes=number).isoformat(), "event": "notification", "outcome": "sent"} for number in range(101)
    ]
    engine = NotificationEngine(host)

    engine.load_runtime({"version": 1, "history": entries})

    assert engine.runtime_data()["history"] == entries[1:]


@pytest.mark.parametrize(
    ("rule_id", "running"),
    [
        pytest.param("gone", sample_rule("left_open"), id="its rule is gone"),
        pytest.param("r1", light_rule(enabled=False), id="its rule is switched off"),
    ],
)
async def test_a_saved_service_button_of_a_rule_that_does_not_run_runs_nothing(
    host: FakeEngineHost, rule_id: str, running: dict[str, Any]
) -> None:
    # Only the button was saved, with no episode whose end would spend it when
    # the rules start: the check made at the press is all that stops it.
    turn_off = saved_button(
        f"CASAUI_{rule_id}_OFF_0123456789abcdef",
        rule_id=rule_id,
        entity_id=LIGHT,
        verb="OFF",
        domain="light",
        service="turn_off",
        target_entity=LIGHT,
    )
    engine = run(host, running, saved={"version": 1, "pending": [turn_off]})

    assert await engine.async_handle_action(turn_off["action_id"], SAM) == "expired"
    assert host.service_calls == []
    assert presses(engine) == [("off", "expired")]


@pytest.mark.parametrize("missing", ["domain", "service", "target_entity"])
async def test_a_saved_service_button_that_lost_what_it_runs_does_nothing(host: FakeEngineHost, missing: str) -> None:
    # A number where the text should be is read as nothing at all.
    turn_off = saved_button(
        "CASAUI_r1_OFF_0123456789abcdef",
        entity_id=LIGHT,
        verb="OFF",
        **{"domain": "light", "service": "turn_off", "target_entity": LIGHT, missing: 7},
    )
    engine = run(host, light_rule(), saved={"version": 1, "pending": [turn_off]})

    assert await engine.async_handle_action(turn_off["action_id"], SAM) == "expired"
    assert host.service_calls == []


async def test_at_most_three_hundred_buttons_wait_at_once_and_the_oldest_gives_way(host: FakeEngineHost) -> None:
    # 299 snooze buttons of earlier notifications, each expiring a minute after the one before.
    waiting = [
        saved_button(
            f"CASAUI_old_SNOOZE_{number:016x}",
            rule_id="old",
            entity_id=f"light.old_{number}",
            expires_at=after(minutes=number).isoformat(),
        )
        for number in range(1, 300)
    ]
    host.set_state(LIGHT, "on", changed=START - timedelta(minutes=30))

    # The light's notification adds two buttons: 301.
    engine = run(host, light_rule(), saved={"version": 1, "pending": waiting})
    await host.drain()

    assert len(host.notifications) == 1
    assert len(engine.runtime_data()["pending"]) == 300
    assert await engine.async_handle_action(waiting[0]["action_id"], SAM) == "expired"
    assert await engine.async_handle_action(waiting[1]["action_id"], SAM) == "snoozed"


async def test_only_the_last_three_hundred_spent_buttons_are_remembered(host: FakeEngineHost) -> None:
    # 301 buttons whose twelve hours are over, each of a rule of its own (b0 to
    # b300) and b0's the longest ago: the next press spends them all, in that order.
    over = [
        saved_button(
            f"CASAUI_b{number}_SNOOZE_{number:016x}",
            rule_id=f"b{number}",
            expires_at=after(minutes=number - 301).isoformat(),
        )
        for number in range(301)
    ]
    engine = run(host, saved={"version": 1, "pending": over})

    answers = [await engine.async_handle_action(late["action_id"], SAM) for late in (over[0], over[1], over[300])]

    # All three are expired, but the oldest was forgotten to make room: like a
    # button the engine never issued, its press leaves no trace in the history.
    assert answers == ["expired"] * 3
    assert [entry["rule_id"] for entry in reversed(engine.history())] == ["b1", "b300"]


# ── casaui.notify ────────────────────────────────────────────────────────────


async def test_an_automation_notification_opens_its_casa_ui_page(host: FakeEngineHost) -> None:
    engine = run(host)

    answer = await engine.async_send_message(
        title="Întreținere plătită",
        message="669,85 lei · chitanța 633518747164",
        recipients=["person.sam"],
        page="ebloc",
        tag="ebloc_plata",
        subtitle="e-bloc.ro",
        passive=True,
    )

    assert answer == {"status": "sent", "targets": ["Sam's phone"]}
    [sent] = host.notifications
    assert sent.service == SAM_PHONE
    assert sent.payload == {
        "title": "Întreținere plătită",
        "message": "669,85 lei · chitanța 633518747164",
        "data": {
            "tag": "casaui_notify_ebloc_plata",
            "group": "casaui",
            "url": f"/casaui/notificare-{engine.history()[0]['id']}",
            "clickAction": f"/casaui/notificare-{engine.history()[0]['id']}",
            "subtitle": "e-bloc.ro",
            "push": {"interruption-level": "passive"},
        },
    }
    [entry] = engine.history()
    assert (entry["event"], entry["rule_name"], entry["outcome"]) == ("notify", "Întreținere plătită", "sent")


async def test_a_notification_s_page_shows_what_it_said_to_whom_it_was_sent(host: FakeEngineHost) -> None:
    engine = run(host)
    await engine.async_send_message(
        title="Umidificator, fără apă", message="Rezervorul e gol.", recipients=["person.sam"],
        page="../config", entity_id="humidifier.lv600s",
    )
    [entry] = engine.history()
    item = engine.item(entry["id"], SAM, is_admin=False)
    assert item is not None
    assert {key: item[key] for key in ("title", "message", "page", "entity_id", "buttons")} == {
        "title": "Umidificator, fără apă",
        "message": "Rezervorul e gol.",
        # An unknown page is not offered.
        "page": None,
        "entity_id": "humidifier.lv600s",
        "buttons": [],
    }
    assert engine.item(entry["id"], ALEX, is_admin=False) is None
    assert engine.item(entry["id"], ALEX, is_admin=True) is not None
    assert engine.item("0" * 16, SAM, is_admin=True) is None


async def test_a_rule_s_page_offers_its_buttons_while_they_work(host: FakeEngineHost) -> None:
    host.set_state(DOOR, "on")
    engine = run(host, sample_rule("left_open"))
    host.advance(minutes=5)
    await host.drain()
    [entry] = engine.history()
    [snooze] = host.notifications[0].action_ids

    item = engine.item(entry["id"], SAM, is_admin=False)
    assert item is not None and item["buttons"] == [{"action_id": snooze, "title": "Snooze 1 h"}]
    assert item["entity_id"] == DOOR and item["page"] == "activitate"
    # An administrator who was not told sees the notification, not its buttons.
    assert engine.item(entry["id"], ALEX, is_admin=True)["buttons"] == []  # type: ignore[index]

    assert await engine.async_handle_action(snooze, SAM) == "snoozed"
    assert engine.item(entry["id"], SAM, is_admin=False)["buttons"] == []  # type: ignore[index]


async def test_an_automation_cannot_flood_the_phones(host: FakeEngineHost) -> None:
    """188 receipts after a restart: ten notifications, then one line in the history."""
    engine = run(host)

    answers = [
        await engine.async_send_message(title="Plata nouă", message=f"Chitanța {number}", recipients=["person.sam"])
        for number in range(188)
    ]

    assert len(host.notifications) == 10
    assert [answer["status"] for answer in answers].count("throttled") == 178
    assert [entry["outcome"] for entry in engine.history()].count("throttled") == 1

    # Ten minutes later the house may be told again.
    host.advance(minutes=10)
    answer = await engine.async_send_message(title="Plata nouă", message="Chitanța 999", recipients=["person.sam"])
    assert answer["status"] == "sent"


async def test_the_same_notification_twice_in_a_minute_is_sent_once(host: FakeEngineHost) -> None:
    engine = run(host)
    first = await engine.async_send_message(title="Ușa", message="Deschisă", recipients=["person.sam"])
    second = await engine.async_send_message(title="Ușa", message="Deschisă", recipients=["person.sam"])
    assert (first["status"], second["status"]) == ("sent", "throttled")
    host.advance(minutes=1)
    third = await engine.async_send_message(title="Ușa", message="Deschisă", recipients=["person.sam"])
    assert third["status"] == "sent"
