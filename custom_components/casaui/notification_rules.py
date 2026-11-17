"""Casa UI's notification rules: the document, its checks and the conditions.

The rules live in one document the administrators edit on Settings >
Administration > Notifications and the integration runs (notification_engine.py),
so they work with the app closed. There is no free-form YAML: every rule is one
of six templates, and each template has exactly its own fields.

    {
      "schema": "casaui-notifications",
      "version": 1,
      "rules": [
        {
          "id": "k3f9a2",                 # [a-z0-9]{1,24}, unique, not "test"
          "kind": "left_open",            # see KINDS
          "name": "Frigider",             # 0-60 characters; empty: the template's title
          "enabled": true,
          "entities": ["binary_sensor.refrigerator_door"],
          "minutes": 5,                   # how long the condition must hold
          "recipients": ["person.sam", "mobile_app_kitchen_tablet"],
          "quiet_hours": {"start": "22:00", "end": "07:00"},   # or null
          "repeat_minutes": null          # or how often to remind while it holds
          # plus the kind's own fields (KIND_FIELDS)
        }
      ]
    }

This module is plain Python so the local harness can test it; nothing here
imports Home Assistant.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, time, timedelta
import math
import re
from typing import Any

SCHEMA = "casaui-notifications"
SCHEMA_VERSION = 1
MAX_RULES = 50
MAX_ENTITIES_PER_RULE = 50
MAX_RECIPIENTS_PER_RULE = 10
MAX_NAME_CHARS = 60
MAX_STATE_CHARS = 64
MAX_MESSAGE_CHARS = 160

LEFT_OPEN = "left_open"
LEFT_ON = "left_on"
UNAVAILABLE = "unavailable"
LOW_BATTERY = "low_battery"
SAFETY = "safety"
CUSTOM = "custom"
KINDS = (LEFT_OPEN, LEFT_ON, UNAVAILABLE, LOW_BATTERY, SAFETY, CUSTOM)

COMMON_FIELDS = (
    "id",
    "kind",
    "name",
    "enabled",
    "entities",
    "minutes",
    "recipients",
    "quiet_hours",
    "repeat_minutes",
)
KIND_FIELDS: dict[str, tuple[str, ...]] = {
    LEFT_OPEN: (),
    LEFT_ON: ("mode",),
    UNAVAILABLE: (),
    LOW_BATTERY: ("threshold",),
    SAFETY: (),
    CUSTOM: ("state", "action", "message"),
}

LEFT_ON_AWAY = "away"
LEFT_ON_DURATION = "duration"
LEFT_ON_MODES = (LEFT_ON_AWAY, LEFT_ON_DURATION)

# The inclusive bounds of "minutes" per kind (and per mode for left_on). Low
# battery and safety sensors notify at once.
MINUTES_BOUNDS: dict[str, tuple[int, int]] = {
    LEFT_OPEN: (1, 1440),
    UNAVAILABLE: (1, 1440),
    LOW_BATTERY: (0, 0),
    SAFETY: (0, 0),
    CUSTOM: (0, 1440),
}
LEFT_ON_MINUTES_BOUNDS: dict[str, tuple[int, int]] = {
    # A grace period after the last person left, so leaving is not reported.
    LEFT_ON_AWAY: (0, 240),
    # 30 minutes to 48 hours.
    LEFT_ON_DURATION: (30, 2880),
}
REPEAT_BOUNDS = (15, 1440)
SAFETY_REPEAT_BOUNDS = (5, 1440)
THRESHOLD_BOUNDS = (5, 50)

# Which entities each template may watch. Low battery and safety rules with no
# entities watch every matching sensor of the house (auto_entities below).
KIND_DOMAINS: dict[str, frozenset[str] | None] = {
    LEFT_OPEN: frozenset({"binary_sensor", "cover"}),
    LEFT_ON: frozenset({"light", "switch", "fan", "media_player", "climate", "input_boolean", "humidifier"}),
    UNAVAILABLE: None,
    LOW_BATTERY: frozenset({"sensor", "binary_sensor"}),
    SAFETY: frozenset({"binary_sensor"}),
    CUSTOM: None,
}
AUTO_ENTITY_KINDS = frozenset({LOW_BATTERY, SAFETY})
SAFETY_DEVICE_CLASSES = frozenset({"moisture", "smoke", "carbon_monoxide", "gas", "safety"})

# The actions a button may run, per target domain. Deliberately only the ones
# that make a house safer or quieter: nothing opens, unlocks or disarms.
VERB_OFF = "off"
VERB_ON = "on"
VERB_CLOSE = "close"
VERB_LOCK = "lock"
CUSTOM_VERBS = (VERB_OFF, VERB_ON, VERB_CLOSE, VERB_LOCK)
VERB_SERVICES: dict[str, dict[str, str]] = {
    VERB_OFF: {
        "light": "turn_off",
        "switch": "turn_off",
        "fan": "turn_off",
        "media_player": "turn_off",
        "climate": "turn_off",
        "input_boolean": "turn_off",
        "humidifier": "turn_off",
        "siren": "turn_off",
    },
    VERB_ON: {
        "light": "turn_on",
        "switch": "turn_on",
        "fan": "turn_on",
        "input_boolean": "turn_on",
        "humidifier": "turn_on",
    },
    VERB_CLOSE: {"cover": "close_cover", "valve": "close_valve"},
    VERB_LOCK: {"lock": "lock"},
}
# cover.CoverEntityFeature.CLOSE and valve.ValveEntityFeature.CLOSE.
CLOSE_FEATURE = 2

RULE_ID = re.compile(r"[a-z0-9]{1,24}")
RESERVED_RULE_IDS = frozenset({"test"})
ENTITY_ID = re.compile(r"[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}")
PERSON_RECIPIENT = re.compile(r"person\.[a-z0-9_]{1,64}")
DEVICE_RECIPIENT = re.compile(r"mobile_app_[a-z0-9_]{1,64}")
# [0-9], not \d: in Python \d also matches the digits of other scripts.
CLOCK_TIME = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")

UNKNOWN_STATES = frozenset({"unavailable", "unknown"})
MEDIA_ON_STATES = frozenset({"on", "playing", "paused", "buffering"})


class InvalidRulesError(ValueError):
    """The document is not a valid notifications document; the message says why."""


# ── The document ─────────────────────────────────────────────────────────────


def empty_document() -> dict[str, Any]:
    return {"schema": SCHEMA, "version": SCHEMA_VERSION, "rules": []}


def _is_int(value: Any) -> bool:
    # bool is an int subclass; True must not pass for 1.
    return type(value) is int


def _check_text(value: Any, field: str, max_chars: int, *, required: bool) -> None:
    if not isinstance(value, str):
        raise InvalidRulesError(f"{field} must be text")
    if required and not value.strip():
        raise InvalidRulesError(f"{field} must not be empty")
    if len(value) > max_chars:
        raise InvalidRulesError(f"{field} must be at most {max_chars} characters")
    if CONTROL_CHARACTERS.search(value):
        raise InvalidRulesError(f"{field} must be one line of plain text")


def _check_bounded_int(value: Any, field: str, bounds: tuple[int, int]) -> None:
    low, high = bounds
    if not _is_int(value) or not low <= value <= high:
        raise InvalidRulesError(f"{field} must be a whole number from {low} to {high}")


def _check_unique_list(value: Any, field: str, pattern: re.Pattern[str] | None, max_items: int) -> list[str]:
    if not isinstance(value, list):
        raise InvalidRulesError(f"{field} must be a list")
    if len(value) > max_items:
        raise InvalidRulesError(f"{field} may have at most {max_items} items")
    for item in value:
        if not isinstance(item, str) or (pattern is not None and not pattern.fullmatch(item)):
            raise InvalidRulesError(f"{field} has an item that is not valid: {str(item)[:80]!r}")
    if len(set(value)) != len(value):
        raise InvalidRulesError(f"{field} lists an item twice")
    return value


def _is_recipient(value: str) -> bool:
    return bool(PERSON_RECIPIENT.fullmatch(value) or DEVICE_RECIPIENT.fullmatch(value))


def _check_quiet_hours(value: Any, prefix: str) -> None:
    if value is None:
        return
    if not isinstance(value, dict) or set(value) != {"start", "end"}:
        raise InvalidRulesError(f"{prefix}.quiet_hours must be null or exactly {{start, end}}")
    for key in ("start", "end"):
        if not isinstance(value[key], str) or not CLOCK_TIME.fullmatch(value[key]):
            raise InvalidRulesError(f"{prefix}.quiet_hours.{key} must be a time as HH:MM")
    if value["start"] == value["end"]:
        raise InvalidRulesError(f"{prefix}.quiet_hours must start and end at different times")


def _check_custom_action(value: Any, prefix: str) -> None:
    if value is None:
        return
    if not isinstance(value, dict) or set(value) != {"verb", "entity_id"}:
        raise InvalidRulesError(f"{prefix}.action must be null or exactly {{verb, entity_id}}")
    verb = value["verb"]
    if verb not in CUSTOM_VERBS:
        raise InvalidRulesError(f"{prefix}.action.verb must be one of {', '.join(CUSTOM_VERBS)}")
    target = value["entity_id"]
    if target is not None:
        if not isinstance(target, str) or not ENTITY_ID.fullmatch(target):
            raise InvalidRulesError(f"{prefix}.action.entity_id must be null or an entity id")
        if target.split(".", 1)[0] not in VERB_SERVICES[verb]:
            raise InvalidRulesError(f"{prefix}.action cannot {verb} a {target.split('.', 1)[0]} entity")


def validate_rule(rule: Any, index: int) -> None:
    """Raises InvalidRulesError naming the first problem of one rule."""
    prefix = f"rules[{index}]"
    if not isinstance(rule, dict):
        raise InvalidRulesError(f"{prefix} must be an object")
    kind = rule.get("kind")
    if kind not in KINDS:
        raise InvalidRulesError(f"{prefix}.kind must be one of {', '.join(KINDS)}")
    expected = set(COMMON_FIELDS) | set(KIND_FIELDS[kind])
    if set(rule) != expected:
        missing = sorted(expected - set(rule))
        extra = sorted(set(rule) - expected)
        raise InvalidRulesError(f"{prefix} must have exactly its template's fields (missing {missing}, extra {extra})")

    rule_id = rule["id"]
    if not isinstance(rule_id, str) or not RULE_ID.fullmatch(rule_id) or rule_id in RESERVED_RULE_IDS:
        raise InvalidRulesError(f"{prefix}.id must be 1-24 lower-case letters or digits")
    _check_text(rule["name"], f"{prefix}.name", MAX_NAME_CHARS, required=False)
    if not isinstance(rule["enabled"], bool):
        raise InvalidRulesError(f"{prefix}.enabled must be true or false")

    entities = _check_unique_list(rule["entities"], f"{prefix}.entities", ENTITY_ID, MAX_ENTITIES_PER_RULE)
    if not entities and kind not in AUTO_ENTITY_KINDS:
        raise InvalidRulesError(f"{prefix}.entities must name at least one entity")
    domains = KIND_DOMAINS[kind]
    if domains is not None:
        for entity_id in entities:
            if entity_id.split(".", 1)[0] not in domains:
                raise InvalidRulesError(f"{prefix}.entities: a {kind} rule cannot watch {entity_id}")

    if kind == LEFT_ON:
        if rule["mode"] not in LEFT_ON_MODES:
            raise InvalidRulesError(f"{prefix}.mode must be one of {', '.join(LEFT_ON_MODES)}")
        _check_bounded_int(rule["minutes"], f"{prefix}.minutes", LEFT_ON_MINUTES_BOUNDS[rule["mode"]])
    else:
        _check_bounded_int(rule["minutes"], f"{prefix}.minutes", MINUTES_BOUNDS[kind])

    recipients = _check_unique_list(rule["recipients"], f"{prefix}.recipients", None, MAX_RECIPIENTS_PER_RULE)
    if not recipients:
        raise InvalidRulesError(f"{prefix}.recipients must name at least one person or device")
    if not all(_is_recipient(recipient) for recipient in recipients):
        raise InvalidRulesError(f"{prefix}.recipients may only name person.* entities and mobile_app_* services")

    _check_quiet_hours(rule["quiet_hours"], prefix)
    if kind == LOW_BATTERY and rule["repeat_minutes"] is not None:
        # A low battery is repeated once a day while it stays low, never more.
        raise InvalidRulesError(f"{prefix}.repeat_minutes must be null for a low battery rule")
    if rule["repeat_minutes"] is not None:
        bounds = SAFETY_REPEAT_BOUNDS if kind == SAFETY else REPEAT_BOUNDS
        _check_bounded_int(rule["repeat_minutes"], f"{prefix}.repeat_minutes", bounds)

    if kind == LOW_BATTERY:
        _check_bounded_int(rule["threshold"], f"{prefix}.threshold", THRESHOLD_BOUNDS)
    if kind == CUSTOM:
        _check_text(rule["state"], f"{prefix}.state", MAX_STATE_CHARS, required=True)
        _check_text(rule["message"], f"{prefix}.message", MAX_MESSAGE_CHARS, required=False)
        _check_custom_action(rule["action"], prefix)
        action = rule["action"]
        if action is not None and action["entity_id"] is None:
            # The button acts on the entity that triggered, so each must support it.
            for entity_id in entities:
                if entity_id.split(".", 1)[0] not in VERB_SERVICES[action["verb"]]:
                    raise InvalidRulesError(
                        f"{prefix}.action cannot {action['verb']} {entity_id}; name the entity to act on"
                    )


def validate_document(value: Any) -> None:
    """Raises InvalidRulesError naming the first problem of the document."""
    if not isinstance(value, dict):
        raise InvalidRulesError("the document must be an object")
    if set(value) != {"schema", "version", "rules"}:
        raise InvalidRulesError("the document must have exactly schema, version and rules")
    if value["schema"] != SCHEMA or not _is_int(value["version"]) or value["version"] != SCHEMA_VERSION:
        raise InvalidRulesError(f"the document must be {SCHEMA} version {SCHEMA_VERSION}")
    rules = value["rules"]
    if not isinstance(rules, list):
        raise InvalidRulesError("rules must be a list")
    if len(rules) > MAX_RULES:
        raise InvalidRulesError(f"there may be at most {MAX_RULES} rules")
    for index, rule in enumerate(rules):
        validate_rule(rule, index)
    ids = [rule["id"] for rule in rules]
    if len(set(ids)) != len(ids):
        raise InvalidRulesError("two rules have the same id")


def is_notifications_document(value: Any) -> bool:
    try:
        validate_document(value)
    except InvalidRulesError:
        return False
    return True


def member_view(document: Mapping[str, Any] | None, names: Mapping[str, str]) -> list[dict[str, Any]]:
    """The rules as every signed-in user may read them.

    What each rule watches and when, whether it is on, and who receives it by
    name. Nothing an administrator's screen needs to change it: no custom
    message text, no recipient ids, no fingerprint and no runtime state.
    """
    view: list[dict[str, Any]] = []
    for rule in (document or {}).get("rules", []):
        action = rule.get("action")
        view.append(
            {
                "id": rule["id"],
                "kind": rule["kind"],
                "name": rule["name"],
                "enabled": rule["enabled"],
                "entities": list(rule["entities"]),
                "minutes": rule["minutes"],
                "mode": rule.get("mode"),
                "threshold": rule.get("threshold"),
                "state": rule.get("state"),
                "action": action["verb"] if action else None,
                "quiet_hours": dict(rule["quiet_hours"]) if rule["quiet_hours"] else None,
                "repeat_minutes": rule["repeat_minutes"],
                "recipients": [names.get(recipient, recipient) for recipient in rule["recipients"]],
            }
        )
    return view


# ── Rules as the engine reads them ───────────────────────────────────────────


@dataclass(frozen=True)
class QuietHours:
    start: time
    end: time

    def contains(self, moment: datetime) -> bool:
        """Whether a local time of day falls inside, across midnight too."""
        now = moment.time().replace(second=0, microsecond=0)
        if self.start < self.end:
            return self.start <= now < self.end
        return now >= self.start or now < self.end

    def next_end(self, moment: datetime) -> datetime:
        """The next local moment the quiet hours end, after ``moment``."""
        candidate = moment.replace(hour=self.end.hour, minute=self.end.minute, second=0, microsecond=0)
        if candidate <= moment:
            candidate += timedelta(days=1)
        return candidate


@dataclass(frozen=True)
class CustomAction:
    verb: str
    entity_id: str | None


@dataclass(frozen=True)
class Rule:
    """One validated rule."""

    id: str
    kind: str
    name: str
    enabled: bool
    entities: tuple[str, ...]
    minutes: int
    recipients: tuple[str, ...]
    quiet_hours: QuietHours | None
    repeat_minutes: int | None
    mode: str | None = None
    threshold: int | None = None
    state: str | None = None
    action: CustomAction | None = None
    message: str = ""

    @property
    def auto_entities(self) -> bool:
        return self.kind in AUTO_ENTITY_KINDS and not self.entities

    @property
    def delay(self) -> timedelta:
        return timedelta(minutes=self.minutes)

    @property
    def snoozable(self) -> bool:
        # A leak, smoke or CO alarm is never put off by an hour.
        return self.kind != SAFETY

    @property
    def respects_quiet_hours(self) -> bool:
        return self.kind != SAFETY

    @property
    def clears_when_resolved(self) -> bool:
        # A recharged battery needs no news, and a safety alarm that stopped
        # must stay visible: someone has to look at what happened.
        return self.kind in (LEFT_OPEN, LEFT_ON, UNAVAILABLE, CUSTOM)

    @property
    def watches_presence(self) -> bool:
        return self.kind == LEFT_ON and self.mode == LEFT_ON_AWAY


def _clock(value: str) -> time:
    hours, minutes = value.split(":")
    return time(int(hours), int(minutes))


def parse_rules(document: Mapping[str, Any] | None) -> list[Rule]:
    """The rules of a document that passed validate_document (or none)."""
    if not document:
        return []
    rules: list[Rule] = []
    for raw in document.get("rules", []):
        quiet = raw["quiet_hours"]
        action = raw.get("action")
        rules.append(
            Rule(
                id=raw["id"],
                kind=raw["kind"],
                name=raw["name"].strip(),
                enabled=raw["enabled"],
                entities=tuple(raw["entities"]),
                minutes=raw["minutes"],
                recipients=tuple(raw["recipients"]),
                quiet_hours=QuietHours(_clock(quiet["start"]), _clock(quiet["end"])) if quiet else None,
                repeat_minutes=raw["repeat_minutes"],
                mode=raw.get("mode"),
                threshold=raw.get("threshold"),
                state=raw.get("state"),
                action=CustomAction(action["verb"], action["entity_id"]) if action else None,
                message=(raw.get("message") or "").strip(),
            )
        )
    return rules


# ── Entity states and conditions ─────────────────────────────────────────────


@dataclass(frozen=True)
class Snapshot:
    """What the engine needs of one entity's state."""

    entity_id: str
    state: str
    last_changed: datetime
    attributes: Mapping[str, Any]

    @property
    def domain(self) -> str:
        return self.entity_id.split(".", 1)[0]

    @property
    def device_class(self) -> str | None:
        value = self.attributes.get("device_class")
        return value if isinstance(value, str) else None


@dataclass(frozen=True)
class Presence:
    """Whether everyone is away, and since when; None while nobody is known."""

    away: bool | None
    since: datetime | None


def presence_from_people(people: list[Snapshot]) -> Presence:
    """Everyone is away when no tracked person is home.

    People whose state is unknown (no tracker, or a tracker that has not
    reported) do not count either way. The time is when the last one left.
    """
    known = [person for person in people if person.state not in UNKNOWN_STATES]
    if not known:
        return Presence(None, None)
    if any(person.state == "home" for person in known):
        return Presence(False, None)
    return Presence(True, max(person.last_changed for person in known))


def is_on(snapshot: Snapshot) -> bool:
    if snapshot.domain == "media_player":
        return snapshot.state in MEDIA_ON_STATES
    if snapshot.domain == "climate":
        return snapshot.state != "off"
    return snapshot.state == "on"


def battery_level(snapshot: Snapshot) -> float | None:
    try:
        level = float(snapshot.state)
    except (TypeError, ValueError):
        return None
    # Neither NaN nor an infinity is a level: the engine rounds what this answers.
    return level if math.isfinite(level) else None


def condition(rule: Rule, snapshot: Snapshot | None, presence: Presence) -> bool | None:
    """Whether the rule's condition holds for one entity.

    None means "not known now" (unavailable, unknown, gone): an episode that
    started is neither ended nor restarted by it, so a device that drops off
    the network for a moment does not send the same news again.
    """
    if snapshot is None:
        return None
    state = snapshot.state
    if rule.kind == UNAVAILABLE:
        if state == "unavailable":
            return True
        return None if state == "unknown" else False
    if rule.kind == CUSTOM:
        if state == rule.state:
            return True
        return None if state in UNKNOWN_STATES else False
    if state in UNKNOWN_STATES:
        return None
    if rule.kind == LEFT_OPEN:
        if snapshot.domain == "cover":
            return state == "open"
        return state == "on"
    if rule.kind == LEFT_ON:
        if not is_on(snapshot):
            return False
        if rule.mode == LEFT_ON_DURATION:
            return True
        return presence.away
    if rule.kind == LOW_BATTERY:
        if snapshot.domain == "binary_sensor":
            return state == "on"
        level = battery_level(snapshot)
        if level is None:
            return None
        return level < (rule.threshold or 0)
    if rule.kind == SAFETY:
        return state == "on"
    return None


def condition_since(rule: Rule, snapshot: Snapshot, presence: Presence) -> datetime:
    """When the condition started to hold, as far as the states tell."""
    if rule.watches_presence and presence.since is not None:
        return max(snapshot.last_changed, presence.since)
    return snapshot.last_changed


def is_auto_candidate(kind: str, snapshot: Snapshot, platform: str | None) -> bool:
    """Whether an entity belongs to a low battery or safety rule without entities.

    Phones report their own battery through the companion app, which would
    only repeat what the phone already says, so those are left out.
    """
    if kind == LOW_BATTERY:
        if platform == "mobile_app":
            return False
        if snapshot.domain == "binary_sensor":
            return snapshot.device_class == "battery"
        return (
            snapshot.domain == "sensor"
            and snapshot.device_class == "battery"
            and snapshot.attributes.get("unit_of_measurement") == "%"
        )
    if kind == SAFETY:
        return snapshot.domain == "binary_sensor" and snapshot.device_class in SAFETY_DEVICE_CLASSES
    return False


@dataclass(frozen=True)
class ActionPlan:
    """A button the notification offers: which service it runs on what."""

    verb: str
    domain: str
    service: str
    entity_id: str


def close_supported(snapshot: Snapshot | None) -> bool:
    if snapshot is None:
        return False
    features = snapshot.attributes.get("supported_features")
    # A live entity holds its features as a flag (CoverEntityFeature), which is
    # an int but not of type int; a stored state holds the bare number.
    return isinstance(features, int) and not isinstance(features, bool) and bool(features & CLOSE_FEATURE)


def action_plan(rule: Rule, snapshot: Snapshot | None, target: Snapshot | None = None) -> ActionPlan | None:
    """The one service button a notification of this rule offers, if any.

    ``target`` is the state of a custom rule's separate action entity.
    """
    if snapshot is None:
        return None
    if rule.kind == LEFT_OPEN and snapshot.domain == "cover" and close_supported(snapshot):
        return ActionPlan(VERB_CLOSE, "cover", "close_cover", snapshot.entity_id)
    if rule.kind == LEFT_ON:
        service = VERB_SERVICES[VERB_OFF].get(snapshot.domain)
        if service:
            return ActionPlan(VERB_OFF, snapshot.domain, service, snapshot.entity_id)
    if rule.kind == CUSTOM and rule.action is not None:
        entity_id = rule.action.entity_id or snapshot.entity_id
        domain = entity_id.split(".", 1)[0]
        service = VERB_SERVICES[rule.action.verb].get(domain)
        if service is None:
            return None
        if rule.action.verb == VERB_CLOSE:
            close_target = target if rule.action.entity_id else snapshot
            if not close_supported(close_target):
                return None
        return ActionPlan(rule.action.verb, domain, service, entity_id)
    return None
