"""Runs Casa UI's notification rules: episodes, timers, sending and buttons.

For every rule and every entity it watches there is at most one "episode":
the time the rule's condition holds, from the moment it starts until a known
state ends it. An episode notifies once its delay has passed (outside the
rule's quiet hours), again after each repeat interval or snooze, and clears
its notification when it ends. States that say nothing (unavailable, unknown)
neither end nor restart an episode, so a device that drops off the network
for a moment does not send the same news twice.

Every button carries an action id this engine issued,
``CASAUI_<rule>_<VERB>_<nonce>``, with 64 random bits. A button press is
honoured only if that exact id is still pending (the latest notification of
that rule and entity, at most 12 hours old), only from a Home Assistant user
the notification was sent to, and only once: using one button spends every
button of that notification.

Never a loop: one notification per rule and subject every 5 minutes at most
(1 for safety alarms, one a day for batteries), 30 an hour for the whole house
(20 more for safety alarms), and buttons only ever act when a person presses
them.

The runtime state (episodes, pending buttons, the last sends and the history)
is saved, so a restart re-arms the timers from the current states without
repeating what was already sent.

Plain Python: the host (notifications.py in Home Assistant, a fake in the
local harness) provides the clock, states, timers and the services.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
import copy
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
import logging
import secrets
from typing import Any, Protocol

from . import notification_texts as texts
from .notification_rules import (
    CUSTOM,
    LEFT_ON,
    LEFT_ON_DURATION,
    LEFT_OPEN,
    LOW_BATTERY,
    SAFETY,
    SAFETY_DEVICE_CLASSES,
    UNAVAILABLE,
    ActionPlan,
    Presence,
    Rule,
    Snapshot,
    action_plan,
    battery_level,
    condition,
    condition_since,
)

_LOGGER = logging.getLogger(__name__)

ACTION_PREFIX = "CASAUI_"
TEST_RULE_ID = "test"
VERB_SNOOZE = "SNOOZE"
VERB_ACK = "ACK"
VERB_TEST = "TEST"

SNOOZE_FOR = timedelta(hours=1)
ACTION_TTL = timedelta(hours=12)
MAX_PENDING_ACTIONS = 300
MAX_SPENT_ACTIONS = 300
MIN_GAP = timedelta(minutes=5)
SAFETY_MIN_GAP = timedelta(minutes=1)
BATTERY_GAP = timedelta(hours=24)
HOUSE_WINDOW = timedelta(hours=1)
HOUSE_LIMIT = 30
SAFETY_HOUSE_LIMIT = 20
TEST_WINDOW = timedelta(minutes=10)
TEST_LIMIT = 5
# casaui.notify, the action automations send through: never a flood, whatever
# an automation does. At most NOTIFY_LIMIT messages per NOTIFY_WINDOW for the
# whole house, and the same title and message only once per NOTIFY_REPEAT_GAP.
NOTIFY_RULE_ID = "notify"
NOTIFY_WINDOW = timedelta(minutes=10)
NOTIFY_LIMIT = 10
NOTIFY_REPEAT_GAP = timedelta(minutes=1)
# The pages a notification can open: /casaui/<page> below the panel, which
# Casa UI opens (src/navigation/panelDeepLinks.ts keeps the same list).
NOTIFY_PAGES = frozenset(
    {
        "acasa",
        "activitate",
        "camere",
        "dispozitive",
        "media",
        "securitate",
        "consum",
        "automatizari",
        "setari",
        "notificari",
        "conturi",
        "ebloc",
        "supraveghetor",
        "masina",
    }
)
# Where a rule's notification leads: the activity sheet, with what needs attention.
RULES_PAGE = "activitate"
MAX_HISTORY = 100
LAST_SENT_RETENTION = timedelta(hours=48)
QUIET_LOG_INTERVAL = timedelta(minutes=1)
RUNTIME_VERSION = 1


@dataclass(frozen=True)
class Target:
    """One phone or tablet with the companion app: a mobile_app notify service."""

    service: str
    label: str
    # The Home Assistant user the app is signed in as; its button presses
    # arrive with this user in their context.
    user_id: str | None


class EngineHost(Protocol):
    """What the engine needs from Home Assistant."""

    def now(self) -> datetime:
        """The current time, aware, in UTC."""

    def to_local(self, moment: datetime) -> datetime:
        """The same moment in Home Assistant's time zone."""

    def language(self) -> str:
        """Home Assistant's server language."""

    def state(self, entity_id: str) -> Snapshot | None: ...

    def presence(self) -> Presence: ...

    def entity_name(self, entity_id: str) -> str: ...

    def device(self, entity_id: str) -> tuple[str | None, str | None]:
        """The entity's device id and name, when it has a device."""

    def auto_entities(self, kind: str) -> list[str]:
        """Every entity a low battery or safety rule without entities watches."""

    def resolve_recipients(self, recipients: Iterable[str]) -> list[Target]: ...

    def schedule(self, when: datetime, callback: Callable[[], None]) -> Callable[[], None]:
        """Runs callback at when (UTC); returns a function that cancels it."""

    def create_task(self, coroutine: Awaitable[Any]) -> None: ...

    async def async_notify(self, service: str, payload: dict[str, Any]) -> None:
        """Calls notify.<service>; raises when Home Assistant refuses it."""

    async def async_call_service(self, domain: str, service: str, entity_id: str, user_id: str) -> None:
        """Runs a button's service as the user who pressed it."""

    def save_runtime(self) -> None:
        """Saves runtime_data() soon (a delayed save)."""

    def update_tracking(self, entity_ids: set[str], presence: bool) -> None:
        """Listens to these entities (and to the people, when presence is set)."""


@dataclass
class Episode:
    rule_id: str
    entity_id: str
    kind: str
    subject: str
    since: datetime
    notified_at: datetime | None = None
    count: int = 0
    snoozed_until: datetime | None = None
    acknowledged: bool = False
    # The notify services the last notification went to, to clear it later.
    sent_to: tuple[str, ...] = ()
    timer: Callable[[], None] | None = field(default=None, repr=False, compare=False)

    @property
    def key(self) -> tuple[str, str]:
        return (self.rule_id, self.entity_id)


@dataclass(frozen=True)
class PendingAction:
    action_id: str
    notification: str
    rule_id: str
    entity_id: str
    verb: str
    domain: str | None
    service: str | None
    target_entity: str | None
    users: tuple[str, ...]
    expires_at: datetime


@dataclass(frozen=True)
class IssuedButton:
    action_id: str
    title: str


def _iso(moment: datetime | None) -> str | None:
    return moment.astimezone(timezone.utc).isoformat() if moment else None


def _parse_time(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        moment = datetime.fromisoformat(value)
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def tag_for(rule_id: str, subject: str) -> str:
    """The notification tag: one notification per rule and entity (or device)."""
    return f"casaui_{rule_id}_{subject}"


NOTIFICATION_ID_REGEX = r"^[0-9a-f]{16}\Z"


def page_url(page: str | None, notification_id: str | None = None) -> str:
    """The address a tap opens: the notification's own page in Casa UI (what
    it says, what it is about and its buttons), else one of Casa UI's pages."""
    if notification_id:
        return f"/casaui/notificare-{notification_id}"
    return f"/casaui/{page}" if page in NOTIFY_PAGES else "/casaui"


def build_payload(
    title: str,
    message: str,
    tag: str,
    buttons: list[IssuedButton],
    *,
    critical: bool,
    page: str | None = RULES_PAGE,
    subtitle: str | None = None,
    passive: bool = False,
    notification_id: str | None = None,
) -> dict[str, Any]:
    """The notify service data for the iOS and Android companion apps."""
    url = page_url(page, notification_id)
    data: dict[str, Any] = {
        "tag": tag,
        "group": "casaui",
        # Tapping the notification opens Casa UI on its page (iOS reads url,
        # Android clickAction).
        "url": url,
        "clickAction": url,
    }
    if subtitle:
        # iOS shows it under the title; Android has no such line.
        data["subtitle"] = subtitle
    if buttons:
        data["actions"] = [{"action": button.action_id, "title": button.title} for button in buttons]
    if critical:
        # Through Do Not Disturb and silent mode on iOS; delivered at once on Android.
        data["push"] = {
            "interruption-level": "critical",
            "sound": {"name": "default", "critical": 1, "volume": 1.0},
        }
        data["ttl"] = 0
        data["priority"] = "high"
        data["channel"] = "casaui_alarm"
        data["importance"] = "high"
    elif passive:
        # News that can wait (a payment, a reminder): no sound, no lit screen.
        data["push"] = {"interruption-level": "passive"}
    else:
        data["push"] = {"interruption-level": "time-sensitive"}
    return {"title": title, "message": message, "data": data}


def clear_payload(tag: str) -> dict[str, Any]:
    return {"message": "clear_notification", "data": {"tag": tag}}


class NotificationEngine:
    """Casa UI's notification rules, running."""

    def __init__(self, host: EngineHost) -> None:
        self._host = host
        self._rules: dict[str, Rule] = {}
        self._rule_entities: dict[str, tuple[str, ...]] = {}
        self._watch: dict[str, list[str]] = {}
        self._episodes: dict[tuple[str, str], Episode] = {}
        self._pending: dict[str, PendingAction] = {}
        self._spent: dict[str, tuple[str, str]] = {}
        self._last_sent: dict[str, datetime] = {}
        self._rule_last_sent: dict[str, datetime] = {}
        self._house_log: list[tuple[datetime, bool]] = []
        self._test_log: list[datetime] = []
        self._notify_log: list[tuple[datetime, str]] = []
        self._notify_throttled_since: datetime | None = None
        self._history: list[dict[str, Any]] = []
        self._tracking: tuple[frozenset[str], bool] | None = None
        self._last_quiet_log: datetime | None = None
        self._last_unknown_log: datetime | None = None
        # After Home Assistant starts, devices come back one integration at a
        # time (Zigbee can take minutes): no "stopped answering" news until then.
        self._unavailable_hold_until: datetime | None = None
        self._stopped = False

    # ── Lifecycle ────────────────────────────────────────────────────────────

    def load_runtime(self, data: Any) -> None:
        """Takes back what runtime_data() saved before a restart.

        A damaged or older file is not fatal: whatever cannot be read is left
        out, which at worst sends a notification once more.
        """
        if not isinstance(data, dict) or data.get("version") != RUNTIME_VERSION:
            if data is not None:
                _LOGGER.warning("The saved Casa UI notification state is not readable; starting afresh")
            return
        for raw in data.get("episodes") or []:
            episode = self._episode_from_storage(raw)
            if episode is not None:
                self._episodes[episode.key] = episode
        for raw in data.get("pending") or []:
            pending = self._pending_from_storage(raw)
            if pending is not None:
                self._pending[pending.action_id] = pending
        for store, raw_map in ((self._last_sent, data.get("last_sent")), (self._rule_last_sent, data.get("rule_last_sent"))):
            if isinstance(raw_map, dict):
                for key, value in raw_map.items():
                    moment = _parse_time(value)
                    if isinstance(key, str) and moment is not None:
                        store[key] = moment
        for raw in data.get("house_log") or []:
            if isinstance(raw, list) and len(raw) == 2 and isinstance(raw[1], bool):
                moment = _parse_time(raw[0])
                if moment is not None:
                    self._house_log.append((moment, raw[1]))
        history = data.get("history")
        if isinstance(history, list):
            self._history = [entry for entry in history if isinstance(entry, dict)][-MAX_HISTORY:]

    def runtime_data(self) -> dict[str, Any]:
        now = self._host.now()
        self._prune(now)
        return {
            "version": RUNTIME_VERSION,
            "episodes": [
                {
                    "rule_id": episode.rule_id,
                    "entity_id": episode.entity_id,
                    "kind": episode.kind,
                    "subject": episode.subject,
                    "since": _iso(episode.since),
                    "notified_at": _iso(episode.notified_at),
                    "count": episode.count,
                    "snoozed_until": _iso(episode.snoozed_until),
                    "acknowledged": episode.acknowledged,
                    "sent_to": list(episode.sent_to),
                }
                for episode in self._episodes.values()
            ],
            "pending": [
                {
                    "action_id": pending.action_id,
                    "notification": pending.notification,
                    "rule_id": pending.rule_id,
                    "entity_id": pending.entity_id,
                    "verb": pending.verb,
                    "domain": pending.domain,
                    "service": pending.service,
                    "target_entity": pending.target_entity,
                    "users": list(pending.users),
                    "expires_at": _iso(pending.expires_at),
                }
                for pending in self._pending.values()
            ],
            "last_sent": {key: _iso(value) for key, value in self._last_sent.items()},
            "rule_last_sent": {key: _iso(value) for key, value in self._rule_last_sent.items()},
            "house_log": [[_iso(moment), safety] for moment, safety in self._house_log],
            "history": list(self._history),
        }

    def apply_rules(self, rules: list[Rule]) -> None:
        """Runs these rules from now on: re-arms every timer from the states.

        Episodes of rules and entities that stay keep their progress, so
        editing a rule does not repeat a notification. Those of removed or
        disabled rules end, and their notifications are cleared.
        """
        self._stopped = False
        for episode in self._episodes.values():
            self._cancel_timer(episode)
        self._rules = {rule.id: rule for rule in rules}
        self._resolve_entities()
        for episode in list(self._episodes.values()):
            rule = self._rules.get(episode.rule_id)
            if rule is None or not rule.enabled or episode.entity_id not in self._rule_entities.get(rule.id, ()):
                self._end_episode(episode, rule)
        self._evaluate_all()
        self._update_tracking()
        self._changed()
        enabled = sum(1 for rule in rules if rule.enabled)
        _LOGGER.info(
            "Casa UI notifications: %d rules (%d on), watching %d entities",
            len(rules),
            enabled,
            len(self._watch),
        )

    def refresh(self) -> None:
        """The periodic pass: new battery or safety sensors, missed events, expiries."""
        if self._stopped:
            return
        before = dict(self._rule_entities)
        self._resolve_entities()
        for episode in list(self._episodes.values()):
            if episode.entity_id not in self._rule_entities.get(episode.rule_id, ()):
                self._end_episode(episode, self._rules.get(episode.rule_id))
        self._evaluate_all()
        if before != self._rule_entities:
            self._update_tracking()
        self._prune(self._host.now())
        self._changed()

    def hold_unavailable_until(self, moment: datetime) -> None:
        """Holds back "stopped answering" notifications until moment (after a start)."""
        self._unavailable_hold_until = moment

    def shutdown(self) -> None:
        self._stopped = True
        for episode in self._episodes.values():
            self._cancel_timer(episode)

    # ── Inputs ───────────────────────────────────────────────────────────────

    def on_state_changed(self, entity_id: str) -> None:
        if self._stopped:
            return
        for rule_id in self._watch.get(entity_id, ()):
            rule = self._rules.get(rule_id)
            if rule is not None and rule.enabled:
                self._evaluate(rule, entity_id)

    def on_presence_changed(self) -> None:
        if self._stopped:
            return
        for rule in self._rules.values():
            if rule.enabled and rule.watches_presence:
                for entity_id in self._rule_entities.get(rule.id, ()):
                    self._evaluate(rule, entity_id)

    async def async_handle_action(self, action_id: Any, user_id: str | None) -> str:
        """A button pressed on a phone (the mobile_app_notification_action event).

        Answers what happened: ignored (not Casa UI's), expired, refused,
        received (the test button), snoozed, acknowledged, done or failed.
        """
        if not isinstance(action_id, str) or not action_id.startswith(ACTION_PREFIX):
            return "ignored"
        now = self._host.now()
        self._prune(now)
        pending = self._pending.get(action_id)
        if pending is None:
            spent = self._spent.get(action_id)
            if spent is not None:
                rule_id, verb = spent
                self._record_action(rule_id, None, verb, "expired", user_id, now)
            elif self._last_unknown_log is None or now - self._last_unknown_log >= QUIET_LOG_INTERVAL:
                self._last_unknown_log = now
                _LOGGER.info("Casa UI ignored a notification button it does not know or that expired")
            return "expired"
        if user_id is None or user_id not in pending.users:
            _LOGGER.warning(
                "Casa UI refused a notification button (rule %s, %s) from a user the notification was not sent to",
                pending.rule_id,
                pending.verb.lower(),
            )
            self._record_action(pending.rule_id, pending.entity_id, pending.verb, "refused", user_id, now)
            return "refused"

        # One press spends every button of that notification.
        for other_id, other in list(self._pending.items()):
            if other.notification == pending.notification:
                self._spend(other_id, other)
        self._changed()

        if pending.verb == VERB_TEST:
            self._record_action(TEST_RULE_ID, None, pending.verb, "received", user_id, now)
            _LOGGER.info("Casa UI received the test notification's button")
            return "received"
        episode = self._episodes.get((pending.rule_id, pending.entity_id))
        rule = self._rules.get(pending.rule_id)
        if pending.verb == VERB_SNOOZE:
            if episode is not None and rule is not None:
                episode.snoozed_until = now + SNOOZE_FOR
                self._schedule(episode, rule)
            self._record_action(pending.rule_id, pending.entity_id, pending.verb, "snoozed", user_id, now)
            _LOGGER.info("Casa UI snoozed rule %s for %s by an hour", pending.rule_id, pending.entity_id)
            self._changed()
            return "snoozed"
        if pending.verb == VERB_ACK:
            if episode is not None:
                episode.acknowledged = True
                self._cancel_timer(episode)
            self._record_action(pending.rule_id, pending.entity_id, pending.verb, "acknowledged", user_id, now)
            self._changed()
            return "acknowledged"

        # A service button: only while its rule still exists and runs.
        if rule is None or not rule.enabled or not (pending.domain and pending.service and pending.target_entity):
            self._record_action(pending.rule_id, pending.entity_id, pending.verb, "expired", user_id, now)
            return "expired"
        try:
            await self._host.async_call_service(pending.domain, pending.service, pending.target_entity, user_id)
        except Exception as error:  # noqa: BLE001 - reported in the history and the log
            _LOGGER.warning(
                "Casa UI could not run %s.%s on %s from a notification: %s",
                pending.domain,
                pending.service,
                pending.target_entity,
                error,
            )
            self._record_action(pending.rule_id, pending.target_entity, pending.verb, "failed", user_id, now)
            return "failed"
        _LOGGER.info(
            "Casa UI ran %s.%s on %s from a notification of rule %s",
            pending.domain,
            pending.service,
            pending.target_entity,
            pending.rule_id,
        )
        self._record_action(pending.rule_id, pending.target_entity, pending.verb, "done", user_id, now)
        return "done"

    async def async_send_test(self, recipient: str) -> dict[str, Any]:
        """Sends one test notification with a button to one person or device."""
        now = self._host.now()
        self._test_log = [moment for moment in self._test_log if now - moment < TEST_WINDOW]
        if len(self._test_log) >= TEST_LIMIT:
            return {"status": "throttled", "targets": []}
        self._test_log.append(now)
        targets = self._host.resolve_recipients([recipient])
        labels = [target.label for target in targets]
        entry = self._record(
            {
                "event": "test",
                "rule_id": None,
                "rule_name": "",
                "rule_kind": None,
                "entity_id": None,
                "entity_name": None,
                "recipients": labels,
                "outcome": "sending" if targets else "no_recipients",
                "verb": None,
                "user_id": None,
            },
            now,
        )
        if not targets:
            self._changed()
            return {"status": "no_recipients", "targets": []}
        language = texts.resolve_language(self._host.language())
        nonce = secrets.token_hex(8)
        users = tuple(sorted({target.user_id for target in targets if target.user_id}))
        button = self._issue(
            nonce,
            TEST_RULE_ID,
            "",
            VERB_TEST,
            None,
            users,
            now,
            texts.text(language, "button.test"),
        )
        title, message = texts.text(language, "title.test"), texts.text(language, "message.test")
        self._describe(entry, nonce, title, message, None, "notificari", None, [button], users)
        payload = build_payload(
            title,
            message,
            tag_for(TEST_RULE_ID, "check"),
            [button],
            critical=False,
            page="notificari",
            notification_id=nonce,
        )
        await self._async_deliver(entry, targets, payload, "test")
        return {"status": entry["outcome"], "targets": labels}

    async def async_send_message(
        self,
        *,
        title: str,
        message: str,
        recipients: list[str],
        page: str | None = None,
        tag: str | None = None,
        subtitle: str | None = None,
        critical: bool = False,
        passive: bool = False,
        entity_id: str | None = None,
    ) -> dict[str, Any]:
        """casaui.notify: one notification an automation asked for, in Casa UI's form.

        Refused, not queued, past the house's limit, so an automation that runs
        wild (a list of 188 receipts after a restart) sends ten at most.
        """
        now = self._host.now()
        self._notify_log = [(moment, key) for moment, key in self._notify_log if now - moment < NOTIFY_WINDOW]
        key = f"{title}\n{message}"
        repeated = any(logged == key and now - moment < NOTIFY_REPEAT_GAP for moment, logged in self._notify_log)
        if repeated or len(self._notify_log) >= NOTIFY_LIMIT:
            # One line in the history and the log per flood, not one per message.
            if self._notify_throttled_since is None or now - self._notify_throttled_since >= NOTIFY_WINDOW:
                self._notify_throttled_since = now
                self._record(self._message_entry(title, [], "throttled"), now)
                self._changed()
                _LOGGER.warning(
                    "casaui.notify refused %r: %s",
                    title,
                    "the same notification was just sent" if repeated
                    else f"more than {NOTIFY_LIMIT} notifications in {int(NOTIFY_WINDOW.total_seconds() // 60)} minutes",
                )
            return {"status": "throttled", "targets": []}
        self._notify_log.append((now, key))
        targets = self._host.resolve_recipients(recipients)
        labels = [target.label for target in targets]
        entry = self._record(self._message_entry(title, labels, "sending" if targets else "no_recipients"), now)
        if entity_id:
            entry["entity_id"] = entity_id
            entry["entity_name"] = self._host.entity_name(entity_id)
        nonce = secrets.token_hex(8)
        users = tuple(sorted({target.user_id for target in targets if target.user_id}))
        self._describe(entry, nonce, title, message, subtitle, page, entity_id, [], users)
        if not targets:
            self._changed()
            return {"status": "no_recipients", "targets": []}
        payload = build_payload(
            title,
            message,
            tag_for(NOTIFY_RULE_ID, tag or secrets.token_hex(4)),
            [],
            critical=critical,
            page=page,
            subtitle=subtitle,
            passive=passive and not critical,
            notification_id=nonce,
        )
        await self._async_deliver(entry, targets, payload, NOTIFY_RULE_ID)
        return {"status": entry["outcome"], "targets": labels}

    @staticmethod
    def _describe(
        entry: dict[str, Any],
        nonce: str,
        title: str,
        message: str,
        subtitle: str | None,
        page: str | None,
        entity_id: str | None,
        buttons: list[IssuedButton],
        users: tuple[str, ...],
    ) -> None:
        """What the notification's own page in Casa UI shows (item())."""
        entry["id"] = nonce
        entry["detail"] = {
            "title": title,
            "message": message,
            "subtitle": subtitle,
            "page": page if page in NOTIFY_PAGES else None,
            "entity_id": entity_id,
            "buttons": [{"action_id": button.action_id, "title": button.title} for button in buttons],
            "users": list(users),
        }

    def item(self, notification_id: str, user_id: str | None, is_admin: bool) -> dict[str, Any] | None:
        """One notification as its page shows it, to a person it was sent to or an administrator.

        Its buttons are answered only while they still work and only to a
        person who may press them; the action ids go to nobody else.
        """
        entry = next(
            (
                item for item in reversed(self._history)
                if item.get("id") == notification_id and isinstance(item.get("detail"), dict)
            ),
            None,
        )
        if entry is None:
            return None
        detail = entry["detail"]
        users = detail.get("users") or []
        if not is_admin and user_id not in users:
            return None
        self._prune(self._host.now())
        buttons = [
            {"action_id": button["action_id"], "title": button["title"]}
            for button in detail.get("buttons") or []
            if (pending := self._pending.get(button.get("action_id"))) is not None and user_id in pending.users
        ]
        return {
            "id": notification_id,
            "at": entry.get("at"),
            "event": entry.get("event"),
            "rule_kind": entry.get("rule_kind"),
            "title": detail.get("title") or "",
            "message": detail.get("message") or "",
            "subtitle": detail.get("subtitle"),
            "page": detail.get("page"),
            "entity_id": detail.get("entity_id"),
            "entity_name": entry.get("entity_name"),
            "recipients": entry.get("recipients") or [],
            "buttons": buttons,
        }

    @staticmethod
    def _message_entry(title: str, labels: list[str], outcome: str) -> dict[str, Any]:
        return {
            "event": "notify",
            "rule_id": None,
            # The app reads at most 60 characters of a name.
            "rule_name": title[:60],
            "rule_kind": None,
            "entity_id": None,
            "entity_name": None,
            "recipients": labels,
            "outcome": outcome,
            "verb": None,
            "user_id": None,
        }

    # ── Outputs ──────────────────────────────────────────────────────────────

    def history(self) -> list[dict[str, Any]]:
        """The last 100 notifications, tests and button presses, newest first."""
        # What a notification said and its buttons stay with item().
        return [{key: value for key, value in entry.items() if key != "detail"} for entry in reversed(self._history)]

    def status(self) -> dict[str, dict[str, Any]]:
        now = self._host.now()
        answer: dict[str, dict[str, Any]] = {}
        for rule in self._rules.values():
            episodes = [episode for episode in self._episodes.values() if episode.rule_id == rule.id]
            answer[rule.id] = {
                "last_sent_at": _iso(self._rule_last_sent.get(rule.id)),
                "entities": len(self._rule_entities.get(rule.id, ())),
                "active": len(episodes),
                "snoozed": sum(1 for episode in episodes if episode.snoozed_until and episode.snoozed_until > now),
            }
        return answer

    # ── Evaluation ───────────────────────────────────────────────────────────

    def _resolve_entities(self) -> None:
        self._rule_entities = {}
        watch: dict[str, list[str]] = {}
        for rule in self._rules.values():
            if not rule.enabled:
                continue
            entities = tuple(self._host.auto_entities(rule.kind)) if rule.auto_entities else rule.entities
            self._rule_entities[rule.id] = entities
            for entity_id in entities:
                watch.setdefault(entity_id, []).append(rule.id)
        self._watch = watch

    def _update_tracking(self) -> None:
        presence = any(rule.enabled and rule.watches_presence for rule in self._rules.values())
        tracking = (frozenset(self._watch), presence)
        if tracking != self._tracking:
            self._tracking = tracking
            self._host.update_tracking(set(self._watch), presence)

    def _evaluate_all(self) -> None:
        for rule in self._rules.values():
            if rule.enabled:
                for entity_id in self._rule_entities.get(rule.id, ()):
                    self._evaluate(rule, entity_id)

    def _subject(self, rule: Rule, entity_id: str) -> str:
        # A device that stops answering is one piece of news, however many of
        # its entities the rule watches.
        if rule.kind == UNAVAILABLE:
            device_id, _name = self._host.device(entity_id)
            if device_id:
                return device_id
        return entity_id

    def _evaluate(self, rule: Rule, entity_id: str) -> None:
        snapshot = self._host.state(entity_id)
        presence = self._host.presence()
        holds = condition(rule, snapshot, presence)
        episode = self._episodes.get((rule.id, entity_id))
        if holds is None:
            return
        if holds is False:
            if episode is not None:
                self._end_episode(episode, rule)
            return
        assert snapshot is not None
        if episode is None:
            episode = Episode(
                rule_id=rule.id,
                entity_id=entity_id,
                kind=rule.kind,
                subject=self._subject(rule, entity_id),
                since=condition_since(rule, snapshot, presence),
            )
            self._episodes[episode.key] = episode
            self._changed()
        self._schedule(episode, rule)

    def _due(self, episode: Episode, rule: Rule) -> datetime | None:
        if episode.acknowledged:
            return None
        if episode.snoozed_until is not None:
            return episode.snoozed_until
        if episode.notified_at is None:
            return episode.since + rule.delay
        if rule.kind == LOW_BATTERY:
            return episode.notified_at + BATTERY_GAP
        if rule.repeat_minutes:
            return episode.notified_at + timedelta(minutes=rule.repeat_minutes)
        return None

    def _schedule(self, episode: Episode, rule: Rule) -> None:
        self._cancel_timer(episode)
        due = self._due(episode, rule)
        if due is None:
            return
        if due <= self._host.now():
            self._fire(episode.key)
            return
        self._set_timer(episode, due)

    def _set_timer(self, episode: Episode, when: datetime) -> None:
        self._cancel_timer(episode)
        key = episode.key
        episode.timer = self._host.schedule(when.astimezone(timezone.utc), lambda: self._fire(key))

    @staticmethod
    def _cancel_timer(episode: Episode) -> None:
        if episode.timer is not None:
            cancel, episode.timer = episode.timer, None
            cancel()

    def _fire(self, key: tuple[str, str]) -> None:
        """An episode's time has come: notify, or say why not and when to retry."""
        episode = self._episodes.get(key)
        if episode is None or self._stopped:
            return
        episode.timer = None
        rule = self._rules.get(episode.rule_id)
        if rule is None or not rule.enabled:
            return
        snapshot = self._host.state(episode.entity_id)
        holds = condition(rule, snapshot, self._host.presence())
        if holds is False:
            self._end_episode(episode, rule)
            return
        if holds is None:
            # Evaluated again when the entity reports a real state.
            return
        assert snapshot is not None
        now = self._host.now()
        due = self._due(episode, rule)
        if due is None or due > now:
            self._schedule(episode, rule)
            return

        if rule.respects_quiet_hours and rule.quiet_hours is not None:
            local_now = self._host.to_local(now)
            if rule.quiet_hours.contains(local_now):
                self._set_timer(episode, rule.quiet_hours.next_end(local_now))
                if self._last_quiet_log is None or now - self._last_quiet_log >= QUIET_LOG_INTERVAL:
                    self._last_quiet_log = now
                    _LOGGER.info("Casa UI holds rule %s until its quiet hours end", rule.id)
                return

        if rule.kind == UNAVAILABLE and self._unavailable_hold_until and now < self._unavailable_hold_until:
            self._set_timer(episode, self._unavailable_hold_until)
            return

        if rule.kind == UNAVAILABLE:
            # A device with several watched entities is told about once, and
            # a snooze of its notification holds for all of them.
            siblings = self._siblings(episode)
            snoozed = max(
                (other.snoozed_until for other in siblings if other.snoozed_until is not None and other.snoozed_until > now),
                default=None,
            )
            if snoozed is not None:
                self._set_timer(episode, snoozed)
                return
            sibling = self._reported_sibling(episode, siblings)
            if sibling is not None:
                # Another entity of the same device already told the news,
                # this time round: this one counts from the same moment, so
                # the next reminder is due for all of them together.
                episode.notified_at = sibling.notified_at
                episode.snoozed_until = None
                episode.sent_to = sibling.sent_to
                self._changed()
                self._schedule(episode, rule)
                return

        gap = BATTERY_GAP if rule.kind == LOW_BATTERY else SAFETY_MIN_GAP if rule.kind == SAFETY else MIN_GAP
        last = self._last_sent.get(f"{rule.id}|{episode.subject}")
        if last is not None and now - last < gap:
            if rule.kind == LOW_BATTERY:
                # Already told today: the daily reminder counts from then.
                episode.notified_at = last
                episode.snoozed_until = None
                self._changed()
                self._schedule(episode, rule)
            else:
                self._set_timer(episode, last + gap)
            return

        if not self._house_allows(rule.kind == SAFETY, now):
            episode.notified_at = now
            episode.count += 1
            episode.snoozed_until = None
            self._record(self._notification_entry(rule, episode, [], "throttled"), now)
            _LOGGER.warning(
                "Casa UI held back a notification of rule %s: the house sent %d in the last hour",
                rule.id,
                SAFETY_HOUSE_LIMIT if rule.kind == SAFETY else HOUSE_LIMIT,
            )
            self._changed()
            self._schedule(episode, rule)
            return

        self._send(episode, rule, snapshot, now)

    def _siblings(self, episode: Episode) -> list[Episode]:
        """The episodes of the same rule about the same device."""
        return [
            other
            for other in self._episodes.values()
            if other is not episode and other.rule_id == episode.rule_id and other.subject == episode.subject
        ]

    @staticmethod
    def _reported_sibling(episode: Episode, siblings: list[Episode]) -> Episode | None:
        """The sibling that told the news since this episode last counted as told.

        One that told it earlier, or at the same moment, told the news of an
        earlier round: taking it for this round silenced every reminder and
        every snooze of a device with two watched entities.
        """
        newer = [
            other
            for other in siblings
            if other.notified_at is not None and (episode.notified_at is None or other.notified_at > episode.notified_at)
        ]
        return max(newer, key=lambda other: other.notified_at, default=None)  # type: ignore[arg-type, return-value]

    def _house_allows(self, safety: bool, now: datetime) -> bool:
        self._house_log = [(moment, kind) for moment, kind in self._house_log if now - moment < HOUSE_WINDOW]
        used = sum(1 for _moment, kind in self._house_log if kind == safety)
        return used < (SAFETY_HOUSE_LIMIT if safety else HOUSE_LIMIT)

    # ── Sending ──────────────────────────────────────────────────────────────

    def _send(self, episode: Episode, rule: Rule, snapshot: Snapshot, now: datetime) -> None:
        targets = self._host.resolve_recipients(rule.recipients)
        language = texts.resolve_language(self._host.language())
        title, message = self._compose(rule, episode, snapshot, language, now)
        self._drop_pending(rule.id, episode.entity_id)

        buttons: list[IssuedButton] = []
        nonce = secrets.token_hex(8)
        users = tuple(sorted({target.user_id for target in targets if target.user_id}))
        if targets:
            separate_target = rule.action.entity_id if rule.kind == CUSTOM and rule.action else None
            plan = action_plan(rule, snapshot, self._host.state(separate_target) if separate_target else None)
            if plan is not None:
                buttons.append(
                    self._issue(nonce, rule.id, episode.entity_id, plan.verb.upper(), plan, users, now,
                                texts.text(language, f"button.{plan.verb}"))
                )
            if rule.snoozable:
                buttons.append(
                    self._issue(nonce, rule.id, episode.entity_id, VERB_SNOOZE, None, users, now,
                                texts.text(language, "button.snooze"))
                )
            elif rule.repeat_minutes:
                buttons.append(
                    self._issue(nonce, rule.id, episode.entity_id, VERB_ACK, None, users, now,
                                texts.text(language, "button.ack"))
                )

        tag = tag_for(rule.id, episode.subject)
        payload = build_payload(title, message, tag, buttons, critical=rule.kind == SAFETY, notification_id=nonce)
        episode.notified_at = now
        episode.count += 1
        episode.snoozed_until = None
        episode.sent_to = tuple(target.service for target in targets)
        self._last_sent[f"{rule.id}|{episode.subject}"] = now
        self._rule_last_sent[rule.id] = now
        self._house_log.append((now, rule.kind == SAFETY))
        entry = self._record(
            self._notification_entry(rule, episode, [target.label for target in targets],
                                     "sending" if targets else "no_recipients"),
            now,
        )
        self._describe(entry, nonce, title, message, None, RULES_PAGE, episode.entity_id, buttons, users)
        if not targets:
            _LOGGER.warning("Casa UI rule %s has no recipient with the companion app to notify", rule.id)
        self._changed()
        self._schedule(episode, rule)
        if targets:
            self._host.create_task(self._async_deliver(entry, targets, payload, rule.id))

    def _compose(
        self, rule: Rule, episode: Episode, snapshot: Snapshot, language: str, now: datetime
    ) -> tuple[str, str]:
        name = self._host.entity_name(episode.entity_id)
        elapsed = int((now - episode.since).total_seconds() // 60)
        duration = texts.format_duration(language, max(elapsed, rule.minutes))
        values = {"name": name, "duration": duration}
        if rule.kind == LEFT_OPEN:
            return rule.name or texts.text(language, "title.left_open"), texts.text(language, "message.left_open", values)
        if rule.kind == LEFT_ON:
            key = "message.left_on_duration" if rule.mode == LEFT_ON_DURATION else "message.left_on_away"
            return rule.name or texts.text(language, "title.left_on"), texts.text(language, key, values)
        if rule.kind == UNAVAILABLE:
            device = self._host.device(episode.entity_id)[1] or name
            return rule.name or texts.text(language, "title.unavailable"), texts.text(
                language, "message.unavailable", {"device": device, "duration": duration}
            )
        if rule.kind == LOW_BATTERY:
            device = self._host.device(episode.entity_id)[1] or name
            level = battery_level(snapshot) if snapshot.domain == "sensor" else None
            message = (
                texts.text(language, "message.low_battery_level", {"device": device, "level": round(level)})
                if level is not None
                else texts.text(language, "message.low_battery", {"device": device})
            )
            return rule.name or texts.text(language, "title.low_battery"), message
        if rule.kind == SAFETY:
            device_class = snapshot.device_class
            key = f"title.safety.{device_class}" if device_class in SAFETY_DEVICE_CLASSES - {"safety"} else "title.safety"
            return texts.text(language, key), texts.text(language, "message.safety", values)
        # A custom rule: the administrator's own words, or the template's.
        values["state"] = snapshot.state
        if rule.message:
            message = texts.PLACEHOLDER.sub(
                lambda match: str(values.get(match.group(1), match.group(0))), rule.message
            )
        else:
            key = "message.custom_duration" if rule.minutes > 0 else "message.custom_now"
            message = texts.text(language, key, values)
        return rule.name or texts.text(language, "title.custom"), message

    def _issue(
        self,
        nonce: str,
        rule_id: str,
        entity_id: str,
        verb: str,
        plan: ActionPlan | None,
        users: tuple[str, ...],
        now: datetime,
        title: str,
    ) -> IssuedButton:
        action_id = f"{ACTION_PREFIX}{rule_id}_{verb}_{nonce}"
        self._pending[action_id] = PendingAction(
            action_id=action_id,
            notification=nonce,
            rule_id=rule_id,
            entity_id=entity_id,
            verb=verb,
            domain=plan.domain if plan else None,
            service=plan.service if plan else None,
            target_entity=plan.entity_id if plan else None,
            users=users,
            expires_at=now + ACTION_TTL,
        )
        while len(self._pending) > MAX_PENDING_ACTIONS:
            oldest_id = min(self._pending, key=lambda item: self._pending[item].expires_at)
            self._spend(oldest_id, self._pending[oldest_id])
        return IssuedButton(action_id, title)

    async def _async_deliver(
        self, entry: dict[str, Any], targets: list[Target], payload: dict[str, Any], what: str
    ) -> None:
        failures = 0
        for target in targets:
            try:
                await self._host.async_notify(target.service, copy.deepcopy(payload))
            except Exception as error:  # noqa: BLE001 - one phone must not stop the others
                failures += 1
                _LOGGER.warning("Casa UI could not notify %s (%s): %s", target.label, what, error)
        if failures == 0:
            entry["outcome"] = "sent"
        elif failures == len(targets):
            entry["outcome"] = "failed"
        else:
            entry["outcome"] = "partial"
        _LOGGER.info(
            "Casa UI notification %s: %s to %d device(s)",
            what,
            entry["outcome"],
            len(targets),
        )
        self._changed()

    async def _async_clear(self, tag: str, services: tuple[str, ...]) -> None:
        for service in services:
            try:
                await self._host.async_notify(service, clear_payload(tag))
            except Exception as error:  # noqa: BLE001 - a stale notification is harmless
                _LOGGER.debug("Casa UI could not clear a notification on %s: %s", service, error)

    def _end_episode(self, episode: Episode, rule: Rule | None) -> None:
        self._cancel_timer(episode)
        self._episodes.pop(episode.key, None)
        # The other entities of the same device that the notification is
        # still about: it stays on the phones for them.
        still_told = [
            other
            for other in self._episodes.values()
            if other.rule_id == episode.rule_id and other.subject == episode.subject and other.notified_at
        ]
        if still_told:
            # The buttons belong to the notification, not to the entity that
            # happened to send it: they go on with the one told most recently.
            heir = max(still_told, key=lambda other: other.notified_at)  # type: ignore[arg-type, return-value]
            self._hand_pending_over(episode.rule_id, episode.entity_id, heir.entity_id)
        else:
            self._drop_pending(episode.rule_id, episode.entity_id)
        clears = rule.clears_when_resolved if rule is not None else episode.kind in (LEFT_OPEN, LEFT_ON, UNAVAILABLE, CUSTOM)
        if episode.notified_at is not None and episode.sent_to and clears and not still_told:
            self._host.create_task(self._async_clear(tag_for(episode.rule_id, episode.subject), episode.sent_to))
        self._changed()

    # ── Pending buttons, history and saving ──────────────────────────────────

    def _spend(self, action_id: str, pending: PendingAction) -> None:
        self._pending.pop(action_id, None)
        self._spent[action_id] = (pending.rule_id, pending.verb)
        while len(self._spent) > MAX_SPENT_ACTIONS:
            self._spent.pop(next(iter(self._spent)))

    def _drop_pending(self, rule_id: str, entity_id: str) -> None:
        for action_id, pending in list(self._pending.items()):
            if pending.rule_id == rule_id and pending.entity_id == entity_id:
                self._spend(action_id, pending)

    def _hand_pending_over(self, rule_id: str, entity_id: str, heir_entity_id: str) -> None:
        """The buttons of one entity's notification go on under another entity of the same device."""
        for action_id, pending in list(self._pending.items()):
            if pending.rule_id == rule_id and pending.entity_id == entity_id:
                self._pending[action_id] = replace(pending, entity_id=heir_entity_id)

    def _prune(self, now: datetime) -> None:
        for action_id, pending in list(self._pending.items()):
            if pending.expires_at <= now:
                self._spend(action_id, pending)
        for key, moment in list(self._last_sent.items()):
            if now - moment > LAST_SENT_RETENTION:
                del self._last_sent[key]
        for key in [key for key in self._rule_last_sent if self._rules and key not in self._rules]:
            del self._rule_last_sent[key]
        self._house_log = [(moment, kind) for moment, kind in self._house_log if now - moment < HOUSE_WINDOW]

    def _notification_entry(
        self, rule: Rule, episode: Episode, recipients: list[str], outcome: str
    ) -> dict[str, Any]:
        return {
            "event": "notification",
            "rule_id": rule.id,
            "rule_name": rule.name,
            "rule_kind": rule.kind,
            "entity_id": episode.entity_id,
            "entity_name": self._host.entity_name(episode.entity_id),
            "recipients": recipients,
            "outcome": outcome,
            "verb": None,
            "user_id": None,
        }

    def _record_action(
        self, rule_id: str, entity_id: str | None, verb: str, outcome: str, user_id: str | None, now: datetime
    ) -> None:
        rule = self._rules.get(rule_id)
        self._record(
            {
                "event": "action",
                "rule_id": rule_id,
                "rule_name": rule.name if rule else "",
                "rule_kind": rule.kind if rule else None,
                "entity_id": entity_id or None,
                "entity_name": self._host.entity_name(entity_id) if entity_id else None,
                "recipients": [],
                "outcome": outcome,
                "verb": verb.lower(),
                "user_id": user_id,
            },
            now,
        )
        self._changed()

    def _record(self, entry: dict[str, Any], now: datetime) -> dict[str, Any]:
        entry = {"at": _iso(now), **entry}
        self._history.append(entry)
        del self._history[:-MAX_HISTORY]
        return entry

    def _changed(self) -> None:
        self._host.save_runtime()

    # ── Reading the saved state back ─────────────────────────────────────────

    @staticmethod
    def _episode_from_storage(raw: Any) -> Episode | None:
        if not isinstance(raw, dict):
            return None
        since = _parse_time(raw.get("since"))
        rule_id, entity_id = raw.get("rule_id"), raw.get("entity_id")
        kind, subject = raw.get("kind"), raw.get("subject")
        if since is None or not all(isinstance(value, str) and value for value in (rule_id, entity_id, kind, subject)):
            return None
        count = raw.get("count")
        sent_to = raw.get("sent_to")
        return Episode(
            rule_id=rule_id,
            entity_id=entity_id,
            kind=kind,
            subject=subject,
            since=since,
            notified_at=_parse_time(raw.get("notified_at")),
            count=count if type(count) is int and count >= 0 else 0,
            snoozed_until=_parse_time(raw.get("snoozed_until")),
            acknowledged=raw.get("acknowledged") is True,
            sent_to=tuple(item for item in sent_to if isinstance(item, str)) if isinstance(sent_to, list) else (),
        )

    @staticmethod
    def _pending_from_storage(raw: Any) -> PendingAction | None:
        if not isinstance(raw, dict):
            return None
        expires_at = _parse_time(raw.get("expires_at"))
        action_id = raw.get("action_id")
        users = raw.get("users")
        if (
            expires_at is None
            or not isinstance(action_id, str)
            or not action_id.startswith(ACTION_PREFIX)
            or not isinstance(users, list)
        ):
            return None
        text_fields = ("notification", "rule_id", "entity_id", "verb")
        if not all(isinstance(raw.get(name), str) for name in text_fields):
            return None
        optional = {name: raw.get(name) if isinstance(raw.get(name), str) else None for name in ("domain", "service", "target_entity")}
        return PendingAction(
            action_id=action_id,
            notification=raw["notification"],
            rule_id=raw["rule_id"],
            entity_id=raw["entity_id"],
            verb=raw["verb"],
            domain=optional["domain"],
            service=optional["service"],
            target_entity=optional["target_entity"],
            users=tuple(user for user in users if isinstance(user, str)),
            expires_at=expires_at,
        )
