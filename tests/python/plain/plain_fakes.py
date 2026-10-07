"""What the plain tests share: storage, users, a clock and the engine's host.

The folder is on sys.path while pytest runs, so a test imports them by name:

    from plain_fakes import ADMIN, FakeBackend, FakeClock, FakeEngineHost

Nothing here waits for real time or opens a socket, and the data is invented
(CONTRIBUTING.md): ids of the sample house, no real names or addresses.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
import copy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import itertools
from typing import Any

from casaui_plain.notification_engine import Target
from casaui_plain.notification_rules import Presence, Snapshot

# A Monday at 09:00 UTC, which is noon in the fake house: outside the usual
# quiet hours, and far from midnight on both clocks.
START = datetime(2026, 3, 2, 9, 0, tzinfo=timezone.utc)
# The fake house's time zone. A fixed offset, because the tests must not need
# the tz database (the Windows Python has none).
LOCAL_ZONE = timezone(timedelta(hours=3))
# Far more timers than any scenario fires; reaching it means a timer loop.
MAX_TIMERS_PER_ADVANCE = 10_000


# ── Storage ──────────────────────────────────────────────────────────────────


class FakeBackend:
    """One document's storage file, kept in memory.

    Fits shared_store.DocumentBackend and house_modes.ModesBackend.
    """

    def __init__(self, stored: Any = None) -> None:
        # What the file holds; None means there is no file yet.
        self.stored: Any = copy.deepcopy(stored)
        # Every save that went through, oldest first.
        self.saves: list[dict[str, Any]] = []
        # How many times the file was read, failed reads included.
        self.loads = 0
        # Set one to make every read, or every save, fail with it.
        self.load_error: Exception | None = None
        self.save_error: Exception | None = None

    async def async_load(self) -> Any:
        self.loads += 1
        if self.load_error is not None:
            raise self.load_error
        return copy.deepcopy(self.stored)

    async def async_save(self, data: dict[str, Any]) -> None:
        if self.save_error is not None:
            raise self.save_error
        # Copies, so what a test reads later is what was saved then.
        self.saves.append(copy.deepcopy(data))
        self.stored = copy.deepcopy(data)


class FakeLegacyLocation:
    """The frontend system data key a shared document used to live under.

    Fits shared_store.LegacyLocation.
    """

    def __init__(self, value: Any = None) -> None:
        self.value: Any = value
        # How many times it was read, failed reads included.
        self.reads = 0
        # Set to make every read fail with it.
        self.error: Exception | None = None

    async def async_read(self) -> Any:
        self.reads += 1
        if self.error is not None:
            raise self.error
        return copy.deepcopy(self.value)


@dataclass(frozen=True)
class FakeUser:
    """The part of a Home Assistant user the stores look at."""

    id: str
    is_admin: bool


ADMIN = FakeUser("user-alex", is_admin=True)
MEMBER = FakeUser("user-sam", is_admin=False)


# ── Time ─────────────────────────────────────────────────────────────────────


class FakeClock:
    """Time that moves only when a test says so.

    Each plain module takes its clock as a parameter, in its own shape; pass
    the method that fits: `monotonic` and `time` are seconds as floats, `now`
    is an aware datetime in UTC, `iso` is that datetime as text.
    """

    def __init__(self, start: datetime = START, *, monotonic: float = 1000.0) -> None:
        self._start = start
        self._monotonic_start = monotonic
        self._elapsed = 0.0

    def monotonic(self) -> float:
        return self._monotonic_start + self._elapsed

    def now(self) -> datetime:
        return self._start + timedelta(seconds=self._elapsed)

    def time(self) -> float:
        """Seconds since 1970, as time.time() answers."""
        return self.now().timestamp()

    def iso(self) -> str:
        return self.now().isoformat()

    def advance(self, seconds: float) -> None:
        if seconds < 0:
            raise ValueError("the clock only moves forward")
        self._elapsed += seconds


# ── The notification engine's host ───────────────────────────────────────────


@dataclass(frozen=True)
class SentNotification:
    """One call of a notify service, as the engine made it."""

    service: str
    payload: dict[str, Any]

    @property
    def is_clear(self) -> bool:
        """Whether it takes a notification off the screen instead of showing one."""
        return self.payload.get("message") == "clear_notification"

    @property
    def tag(self) -> str | None:
        return self.payload.get("data", {}).get("tag")

    @property
    def action_ids(self) -> list[str]:
        """The ids of its buttons, in order. They carry a random part, so read them here."""
        return [action["action"] for action in self.payload.get("data", {}).get("actions", [])]


@dataclass(eq=False)
class _Timer:
    when: datetime
    order: int
    callback: Callable[[], None]


class FakeEngineHost:
    """notification_engine.EngineHost without Home Assistant.

    The clock stands still until advance() moves it, and advance() runs the
    timers that come due on the way, in time order. What the engine hands to
    create_task waits until the test awaits drain(). A typical test:

        host = FakeEngineHost()
        host.add_recipient("person.sam", "mobile_app_sam_phone", user_id="user-sam")
        engine = NotificationEngine(host)
        host.set_state("binary_sensor.refrigerator_door", "on")
        engine.apply_rules(parse_rules(sample_document(sample_rule("left_open"))))
        host.advance(minutes=5)
        await host.drain()
        assert [sent.service for sent in host.notifications] == ["mobile_app_sam_phone"]

    Setting a state here does not tell the engine; call on_state_changed, as
    Home Assistant's state listener would.
    """

    def __init__(self, start: datetime = START, *, language: str = "en") -> None:
        # The current time in UTC. Assign to it to jump without running timers
        # (Home Assistant was stopped meanwhile); advance() is the usual way.
        self.moment: datetime = start
        self.server_language = language
        # What the engine reads; fill them directly or with the helpers below.
        self.states: dict[str, Snapshot] = {}
        self.house_presence = Presence(None, None)
        self.entity_names: dict[str, str] = {}
        # entity id to (device id, device name), for entities that have a device.
        self.entity_devices: dict[str, tuple[str | None, str | None]] = {}
        self.auto_entity_ids: dict[str, list[str]] = {}
        self.recipients: dict[str, list[Target]] = {}
        # What the engine did, in order.
        self.notifications: list[SentNotification] = []
        # (domain, service, entity_id, user_id) of every button's service call.
        self.service_calls: list[tuple[str, str, str, str]] = []
        self.runtime_saves = 0
        # (entity ids, presence) of every update_tracking call.
        self.tracked: list[tuple[set[str], bool]] = []
        # Set to make a notify service, or every button's service call, fail.
        self.notify_errors: dict[str, Exception] = {}
        self.service_error: Exception | None = None
        self._timers: list[_Timer] = []
        self._order = itertools.count()
        self._tasks: list[Awaitable[Any]] = []

    # ── For the test ─────────────────────────────────────────────────────────

    def set_state(
        self,
        entity_id: str,
        state: str,
        attributes: dict[str, Any] | None = None,
        *,
        changed: datetime | None = None,
    ) -> Snapshot:
        """Gives an entity a state, changed now unless `changed` says when.

        As in Home Assistant, writing the state an entity already has keeps
        the time it last changed.
        """
        previous = self.states.get(entity_id)
        if changed is None:
            if previous is not None and previous.state == state:
                changed = previous.last_changed
            else:
                changed = self.moment
        snapshot = Snapshot(entity_id, state, changed, dict(attributes or {}))
        self.states[entity_id] = snapshot
        return snapshot

    def set_presence(self, away: bool | None, since: datetime | None = None) -> None:
        """Everyone away (since now unless told), someone home, or nobody known (None)."""
        self.house_presence = Presence(away, (since or self.moment) if away else None)

    def add_recipient(
        self, recipient: str, service: str, *, label: str | None = None, user_id: str | None = None
    ) -> Target:
        """One more phone a person or a device recipient reaches.

        `recipient` is what a rule names ("person.sam", "mobile_app_kitchen_tablet"),
        `service` the notify service, `user_id` who may press its buttons.
        """
        target = Target(service=service, label=label or service, user_id=user_id)
        self.recipients.setdefault(recipient, []).append(target)
        return target

    def advance(self, *, days: float = 0, hours: float = 0, minutes: float = 0, seconds: float = 0) -> None:
        """Moves the clock forward and runs the timers that come due on the way."""
        self.advance_to(self.moment + timedelta(days=days, hours=hours, minutes=minutes, seconds=seconds))

    def advance_to(self, target: datetime) -> None:
        """Runs every timer due by `target`, earliest first, each at its own time.

        A timer that schedules another one inside the same stretch gets that
        one run too, as a real clock would.
        """
        if target < self.moment:
            raise ValueError("the clock only moves forward")
        fired = 0
        while True:
            due = [timer for timer in self._timers if timer.when <= target]
            if not due:
                break
            timer = min(due, key=lambda item: (item.when, item.order))
            self._timers.remove(timer)
            # A timer set for a moment already past runs at the current time.
            self.moment = max(self.moment, timer.when)
            timer.callback()
            fired += 1
            if fired > MAX_TIMERS_PER_ADVANCE:
                raise AssertionError("the timers keep scheduling each other: the engine is in a loop")
        self.moment = target

    async def drain(self) -> None:
        """Runs what the engine handed to create_task, and what that starts in turn."""
        while self._tasks:
            await self._tasks.pop(0)

    @property
    def timer_times(self) -> list[datetime]:
        """When the timers still waiting are due, earliest first."""
        return sorted(timer.when for timer in self._timers)

    @property
    def pending_tasks(self) -> int:
        """How many tasks wait for drain()."""
        return len(self._tasks)

    # ── EngineHost ───────────────────────────────────────────────────────────

    def now(self) -> datetime:
        return self.moment

    def to_local(self, moment: datetime) -> datetime:
        return moment.astimezone(LOCAL_ZONE)

    def language(self) -> str:
        return self.server_language

    def state(self, entity_id: str) -> Snapshot | None:
        return self.states.get(entity_id)

    def presence(self) -> Presence:
        return self.house_presence

    def entity_name(self, entity_id: str) -> str:
        return self.entity_names.get(entity_id, entity_id)

    def device(self, entity_id: str) -> tuple[str | None, str | None]:
        return self.entity_devices.get(entity_id, (None, None))

    def auto_entities(self, kind: str) -> list[str]:
        return list(self.auto_entity_ids.get(kind, []))

    def resolve_recipients(self, recipients: Iterable[str]) -> list[Target]:
        # Each phone once, however many recipients reach it, as
        # notifications.Directory.resolve does.
        targets: list[Target] = []
        for recipient in recipients:
            for target in self.recipients.get(recipient, []):
                if all(target.service != other.service for other in targets):
                    targets.append(target)
        return targets

    def schedule(self, when: datetime, callback: Callable[[], None]) -> Callable[[], None]:
        timer = _Timer(when, next(self._order), callback)
        self._timers.append(timer)

        def cancel() -> None:
            if timer in self._timers:
                self._timers.remove(timer)

        return cancel

    def create_task(self, coroutine: Awaitable[Any]) -> None:
        self._tasks.append(coroutine)

    async def async_notify(self, service: str, payload: dict[str, Any]) -> None:
        error = self.notify_errors.get(service)
        if error is not None:
            raise error
        self.notifications.append(SentNotification(service, payload))

    async def async_call_service(self, domain: str, service: str, entity_id: str, user_id: str) -> None:
        # Recorded even when it fails: the call was made, as that user.
        self.service_calls.append((domain, service, entity_id, user_id))
        if self.service_error is not None:
            raise self.service_error

    def save_runtime(self) -> None:
        self.runtime_saves += 1

    def update_tracking(self, entity_ids: set[str], presence: bool) -> None:
        self.tracked.append((set(entity_ids), presence))


# ── Notification rules ───────────────────────────────────────────────────────

_RULE_COMMON: dict[str, Any] = {
    "id": "r1",
    "name": "",
    "enabled": True,
    "entities": [],
    "minutes": 0,
    "recipients": ["person.sam"],
    "quiet_hours": None,
    "repeat_minutes": None,
}
_RULE_BY_KIND: dict[str, dict[str, Any]] = {
    "left_open": {"minutes": 5, "entities": ["binary_sensor.refrigerator_door"]},
    "left_on": {"mode": "away", "minutes": 10, "entities": ["light.living"]},
    "unavailable": {"minutes": 30, "entities": ["sensor.motion_battery"]},
    "low_battery": {"threshold": 20},
    "safety": {"repeat_minutes": 10},
    "custom": {"minutes": 10, "entities": ["media_player.tv"], "state": "idle", "action": None, "message": ""},
}


def sample_rule(kind: str, **overrides: Any) -> dict[str, Any]:
    """A valid rule of one template, as the integration stores it.

    The same rules as sampleRule in src/services/notificationRulesProtocol.fixture.ts,
    so the app's tests and these start from one picture of a rule.
    """
    return copy.deepcopy({**_RULE_COMMON, "kind": kind, **_RULE_BY_KIND[kind], **overrides})


def sample_document(*rules: dict[str, Any]) -> dict[str, Any]:
    """The notifications document holding these rules."""
    return {"schema": "casaui-notifications", "version": 1, "rules": list(rules)}
