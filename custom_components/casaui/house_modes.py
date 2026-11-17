"""Casa UI house modes: the document, its storage, and running a mode.

A house mode ("Acasă", "Plecat", "Noapte", "Vacanță") is a named list of
actions an administrator chose in Casa UI: lights on or off, climate settings,
covers, media, scenes and scripts, locks. Activating a mode runs its actions
here, in Home Assistant, so the dashboard, the ``select`` entity, the
``casaui.activate_mode`` action and the automatic triggers all behave alike.

The document is ``{"modes": [mode, ...]}``, every mode exactly::

    {
      "id": "away",                        # [a-z0-9_]{1,32}, unique
      "name": "Plecat",                    # 1-40 characters, unique ignoring case
      "icon": "away",                      # one of MODE_ICONS
      "actions": [action, ...],            # at most 30, run in order (see waves)
      "triggers": {
        "away": null | {"minutes": 0-720}, # everyone left, for that long
        "arrive": false | true,            # the first person came home
        "time": null | "HH:MM",            # every day at that local time
        "sun": null | {"event": "sunset" | "sunrise", "offset": -180..180},
        "from_modes": [mode id, ...]       # only from these modes; [] = any
      }
    }

and every action exactly one of::

    {"kind": "lights", "power": "on" | "off", "scope", "targets", "brightness": null | 1-100}
    {"kind": "climate", "scope", "targets", "hvac_mode": null | HVAC_MODES, "temperature": null | 4-100}
    {"kind": "covers", "position": "open" | "close", "scope", "targets"}
    {"kind": "media", "command": "pause" | "turn_off", "scope", "targets"}
    {"kind": "locks", "command": "lock", "scope", "targets"}
    {"kind": "run", "entity": "scene.<id>" | "script.<id>"}

with ``scope`` "all" (``targets`` empty), "areas" (area ids) or "entities"
(entity ids of the action's domain). Nothing automatic is on by default.

Modes never unlock: a lock tile asks for the PIN or passkey Casa UI keeps,
and a mode must not go around it. A document saved before this rule may still
hold ``"command": "unlock"``; it is read, but refused when saved again, and
the action is skipped with a warning when the mode runs. "All climate" and a
room's climate reach room heating and cooling only (is_room_climate): a milk
formula maker or a water heater that Home Assistant shows as climate is
switched only when an administrator names it.

Stored under .storage/casaui_modes with a fingerprint (SHA-256 of the
canonical JSON, as the shared documents): a write names the fingerprint it was
based on and is applied only if that is still what is stored, under one lock.

This module is plain Python so the local harness can test it. modes.py wires
it into Home Assistant and select.py exposes the active mode as an entity.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Iterable, Mapping
import copy
from dataclasses import dataclass, field, replace
import logging
import math
import re
import time
from typing import Any, Protocol

from .shared_store import canonical_json, fingerprint_of, utc_now_iso

_LOGGER = logging.getLogger(__name__)

MIN_MODES = 1
MAX_MODES = 12
MAX_ACTIONS = 30
MAX_TARGETS = 50
MAX_NAME_CHARS = 40
MAX_AWAY_MINUTES = 720
MAX_SUN_OFFSET_MINUTES = 180
MIN_TEMPERATURE = 4
MAX_TEMPERATURE = 100
MAX_DOCUMENT_BYTES = 64 * 1024
# One activation never sends more than this many service calls.
MAX_CALLS_PER_ACTIVATION = 200
# Failures kept in a result and in the select entity's attributes.
MAX_REPORTED_FAILURES = 20
MAX_ERROR_CHARS = 200

MODE_ID_PATTERN = re.compile(r"[a-z0-9_]{1,32}")
AREA_ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,64}")
ENTITY_ID_PATTERN = re.compile(r"[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}")
# [0-9], not \d: in Python \d also matches the digits of other scripts.
TIME_PATTERN = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]")
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")

MODE_ICONS = ("home", "away", "night", "vacation", "morning", "evening", "movie", "guests", "work", "eco")
SCOPES = ("all", "areas", "entities")
HVAC_MODES = ("off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only")
SUN_EVENTS = ("sunset", "sunrise")

# The Home Assistant domain each device action works on.
ACTION_DOMAINS = {
    "lights": "light",
    "climate": "climate",
    "covers": "cover",
    "media": "media_player",
    "locks": "lock",
}
RUN_DOMAINS = ("scene", "script")
ACTION_KEYS: dict[str, tuple[str, ...]] = {
    "lights": ("kind", "power", "scope", "targets", "brightness"),
    "climate": ("kind", "scope", "targets", "hvac_mode", "temperature"),
    "covers": ("kind", "position", "scope", "targets"),
    "media": ("kind", "command", "scope", "targets"),
    "locks": ("kind", "command", "scope", "targets"),
    "run": ("kind", "entity"),
}
MODE_KEYS = ("id", "name", "icon", "actions", "triggers")
TRIGGER_KEYS = ("away", "arrive", "time", "sun", "from_modes")

UNKNOWN_STATES = frozenset({"unknown", "unavailable"})
HOME = "home"


class HouseModesError(Exception):
    """Base class for the refusals below."""


class ModesPermissionError(HouseModesError):
    """The user may read and activate the modes but not change them."""


class InvalidModesError(HouseModesError):
    """The value is not a valid modes document; the message says where."""


class UnknownModeError(HouseModesError):
    """No mode has that id."""


class ModesUser(Protocol):
    id: str
    is_admin: bool


class ModesBackend(Protocol):
    async def async_load(self) -> Any: ...

    async def async_save(self, data: dict[str, Any]) -> None: ...


# ── The document ─────────────────────────────────────────────────────────────


def _is_number(value: Any) -> bool:
    # bool is an int subclass; true must not pass for 1. A whole number is
    # finite as it is: math.isfinite() fails on one too large for a float.
    return type(value) is int or (type(value) is float and math.isfinite(value))


def _exact_keys(value: Any, keys: Iterable[str], where: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise InvalidModesError(f"{where} must be an object")
    expected = set(keys)
    if set(value) != expected:
        missing = sorted(expected - set(value))
        extra = sorted(set(value) - expected)
        detail = "; ".join(
            part
            for part in (
                f"missing {', '.join(missing)}" if missing else "",
                f"unexpected {', '.join(extra)}" if extra else "",
            )
            if part
        )
        raise InvalidModesError(f"{where} has the wrong fields ({detail})")
    return value


def _check_targets(action: dict[str, Any], domain: str, where: str) -> None:
    scope = action["scope"]
    targets = action["targets"]
    if scope not in SCOPES:
        raise InvalidModesError(f"{where}.scope must be one of {', '.join(SCOPES)}")
    if not isinstance(targets, list) or not all(isinstance(target, str) for target in targets):
        raise InvalidModesError(f"{where}.targets must be a list of ids")
    if len(set(targets)) != len(targets):
        raise InvalidModesError(f"{where}.targets repeats an id")
    if scope == "all":
        if targets:
            raise InvalidModesError(f"{where}.targets must be empty for scope all")
        return
    if not 1 <= len(targets) <= MAX_TARGETS:
        raise InvalidModesError(f"{where}.targets must name 1 to {MAX_TARGETS} ids")
    if scope == "areas":
        if not all(AREA_ID_PATTERN.fullmatch(target) for target in targets):
            raise InvalidModesError(f"{where}.targets holds an invalid area id")
        return
    if not all(ENTITY_ID_PATTERN.fullmatch(target) and target.split(".", 1)[0] == domain for target in targets):
        raise InvalidModesError(f"{where}.targets must be {domain} entities")


def _check_action(action: Any, where: str, *, allow_unlock: bool = False) -> None:
    # Text before the lookup: a list or an object as kind cannot be a key.
    kind = action.get("kind") if isinstance(action, dict) else None
    if not isinstance(kind, str) or kind not in ACTION_KEYS:
        raise InvalidModesError(f"{where}.kind must be one of {', '.join(ACTION_KEYS)}")
    _exact_keys(action, ACTION_KEYS[kind], where)
    if kind == "run":
        entity = action["entity"]
        if not (
            isinstance(entity, str)
            and ENTITY_ID_PATTERN.fullmatch(entity)
            and entity.split(".", 1)[0] in RUN_DOMAINS
        ):
            raise InvalidModesError(f"{where}.entity must be a scene or a script")
        return
    _check_targets(action, ACTION_DOMAINS[kind], where)
    if kind == "lights":
        if action["power"] not in ("on", "off"):
            raise InvalidModesError(f"{where}.power must be on or off")
        brightness = action["brightness"]
        if brightness is not None:
            if action["power"] == "off":
                raise InvalidModesError(f"{where}.brightness must be null when turning lights off")
            if type(brightness) is not int or not 1 <= brightness <= 100:
                raise InvalidModesError(f"{where}.brightness must be a whole percentage from 1 to 100")
    elif kind == "climate":
        hvac_mode = action["hvac_mode"]
        temperature = action["temperature"]
        if hvac_mode is not None and hvac_mode not in HVAC_MODES:
            raise InvalidModesError(f"{where}.hvac_mode must be one of {', '.join(HVAC_MODES)}")
        if temperature is not None:
            if not _is_number(temperature) or not MIN_TEMPERATURE <= temperature <= MAX_TEMPERATURE:
                raise InvalidModesError(
                    f"{where}.temperature must be a number from {MIN_TEMPERATURE} to {MAX_TEMPERATURE}"
                )
            if abs(temperature * 10 - round(temperature * 10)) > 1e-6:
                raise InvalidModesError(f"{where}.temperature takes at most one decimal")
            if hvac_mode == "off":
                raise InvalidModesError(f"{where}.temperature must be null when turning climate off")
        if hvac_mode is None and temperature is None:
            raise InvalidModesError(f"{where} must set a mode, a temperature or both")
    elif kind == "covers":
        if action["position"] not in ("open", "close"):
            raise InvalidModesError(f"{where}.position must be open or close")
    elif kind == "media":
        if action["command"] not in ("pause", "turn_off"):
            raise InvalidModesError(f"{where}.command must be pause or turn_off")
    elif kind == "locks":
        if action["command"] == "unlock" and allow_unlock:
            return
        if action["command"] != "lock":
            raise InvalidModesError(f"{where}.command must be lock: house modes never unlock")


def _check_triggers(triggers: Any, mode_id: str, mode_ids: set[str], where: str) -> None:
    _exact_keys(triggers, TRIGGER_KEYS, where)
    away = triggers["away"]
    if away is not None:
        _exact_keys(away, ("minutes",), f"{where}.away")
        if type(away["minutes"]) is not int or not 0 <= away["minutes"] <= MAX_AWAY_MINUTES:
            raise InvalidModesError(f"{where}.away.minutes must be 0 to {MAX_AWAY_MINUTES}")
    if type(triggers["arrive"]) is not bool:
        raise InvalidModesError(f"{where}.arrive must be true or false")
    moment = triggers["time"]
    if moment is not None and not (isinstance(moment, str) and TIME_PATTERN.fullmatch(moment)):
        raise InvalidModesError(f"{where}.time must be HH:MM")
    sun = triggers["sun"]
    if sun is not None:
        _exact_keys(sun, ("event", "offset"), f"{where}.sun")
        if sun["event"] not in SUN_EVENTS:
            raise InvalidModesError(f"{where}.sun.event must be sunset or sunrise")
        offset = sun["offset"]
        if type(offset) is not int or not -MAX_SUN_OFFSET_MINUTES <= offset <= MAX_SUN_OFFSET_MINUTES:
            raise InvalidModesError(
                f"{where}.sun.offset must be {-MAX_SUN_OFFSET_MINUTES} to {MAX_SUN_OFFSET_MINUTES} minutes"
            )
    from_modes = triggers["from_modes"]
    if not isinstance(from_modes, list) or len(from_modes) > MAX_MODES:
        raise InvalidModesError(f"{where}.from_modes must be a list of mode ids")
    # Text before the set: a list or an object among them cannot be in one.
    if not all(isinstance(other, str) for other in from_modes):
        raise InvalidModesError(f"{where}.from_modes must name other modes of this document")
    if len(set(from_modes)) != len(from_modes):
        raise InvalidModesError(f"{where}.from_modes repeats a mode")
    for other in from_modes:
        if other == mode_id or other not in mode_ids:
            raise InvalidModesError(f"{where}.from_modes must name other modes of this document")


def _check_name(name: Any, where: str) -> str:
    if (
        not isinstance(name, str)
        or not name.strip()
        or name != name.strip()
        or len(name) > MAX_NAME_CHARS
        or CONTROL_CHARACTERS.search(name)
    ):
        raise InvalidModesError(f"{where}.name must be 1 to {MAX_NAME_CHARS} characters without edge spaces")
    return name


def validate_modes(modes: Any, *, allow_unlock: bool = False) -> None:
    """Raises InvalidModesError unless ``modes`` is a valid list of modes.

    ``allow_unlock`` only reads a document stored before modes stopped
    unlocking; nothing new may unlock.
    """
    if not isinstance(modes, list) or not MIN_MODES <= len(modes) <= MAX_MODES:
        raise InvalidModesError(f"modes must be a list of {MIN_MODES} to {MAX_MODES} modes")
    ids: set[str] = set()
    names: set[str] = set()
    for index, mode in enumerate(modes):
        where = f"modes[{index}]"
        _exact_keys(mode, MODE_KEYS, where)
        mode_id = mode["id"]
        if not isinstance(mode_id, str) or not MODE_ID_PATTERN.fullmatch(mode_id):
            raise InvalidModesError(f"{where}.id must be 1 to 32 of a-z, 0-9 and _")
        if mode_id in ids:
            raise InvalidModesError(f"{where}.id repeats another mode's id")
        ids.add(mode_id)
        folded = _check_name(mode["name"], where).casefold()
        if folded in names:
            raise InvalidModesError(f"{where}.name repeats another mode's name")
        names.add(folded)
        if mode["icon"] not in MODE_ICONS:
            raise InvalidModesError(f"{where}.icon must be one of {', '.join(MODE_ICONS)}")
        actions = mode["actions"]
        if not isinstance(actions, list) or len(actions) > MAX_ACTIONS:
            raise InvalidModesError(f"{where}.actions must be a list of at most {MAX_ACTIONS} actions")
        for action_index, action in enumerate(actions):
            _check_action(action, f"{where}.actions[{action_index}]", allow_unlock=allow_unlock)
    for index, mode in enumerate(modes):
        _check_triggers(mode["triggers"], mode["id"], ids, f"modes[{index}].triggers")


def validate_modes_document(value: Any, *, allow_unlock: bool = False) -> None:
    """Raises InvalidModesError unless ``value`` is ``{"modes": [...]}`` within the limits."""
    _exact_keys(value, ("modes",), "the document")
    validate_modes(value["modes"], allow_unlock=allow_unlock)
    try:
        size = len(canonical_json(value).encode("utf-8"))
    except (TypeError, ValueError) as error:
        raise InvalidModesError(f"the document cannot be stored as JSON: {error}") from error
    if size > MAX_DOCUMENT_BYTES:
        raise InvalidModesError(f"the document is {size} bytes, above the {MAX_DOCUMENT_BYTES} byte limit")


# ── The first document ───────────────────────────────────────────────────────

DEFAULT_MODE_NAMES: dict[str, dict[str, str]] = {
    "ro": {"home": "Acasă", "away": "Plecat", "night": "Noapte", "vacation": "Vacanță"},
    "en": {"home": "Home", "away": "Away", "night": "Night", "vacation": "Vacation"},
    "it": {"home": "Casa", "away": "Fuori casa", "night": "Notte", "vacation": "Vacanza"},
    "fr": {"home": "Maison", "away": "Absent", "night": "Nuit", "vacation": "Vacances"},
}


def _no_triggers() -> dict[str, Any]:
    return {"away": None, "arrive": False, "time": None, "sun": None, "from_modes": []}


def default_modes_document(language: str | None) -> dict[str, Any]:
    """The four modes a house starts with, named in its language.

    Only actions nobody would be surprised by: leaving or going to bed turns
    the lights off and pauses what is playing. Climate, covers and locks are
    left for the administrator to add, and nothing switches by itself.
    """
    prefix = (language or "").split("-", 1)[0].lower()
    names = DEFAULT_MODE_NAMES.get(prefix, DEFAULT_MODE_NAMES["en"])
    lights_off = {"kind": "lights", "power": "off", "scope": "all", "targets": [], "brightness": None}
    media_pause = {"kind": "media", "command": "pause", "scope": "all", "targets": []}
    actions = {
        "home": [],
        "away": [lights_off, media_pause],
        "night": [lights_off],
        "vacation": [lights_off, media_pause],
    }
    return {
        "modes": [
            {
                "id": mode_id,
                "name": names[mode_id],
                "icon": mode_id,
                "actions": copy.deepcopy(actions[mode_id]),
                "triggers": _no_triggers(),
            }
            for mode_id in ("home", "away", "night", "vacation")
        ]
    }


def is_unlock_action(action: Mapping[str, Any]) -> bool:
    return action.get("kind") == "locks" and action.get("command") == "unlock"


def legacy_unlock_count(document: Mapping[str, Any]) -> int:
    """How many unlock actions an older stored document still holds."""
    return sum(1 for mode in document.get("modes", []) for action in mode.get("actions", []) if is_unlock_action(action))


# The HVAC modes of a device that heats or cools a room. "heat" alone is also
# what a formula maker or a water heater reports, hence the temperature check.
ROOM_HVAC_MODES = frozenset({"heat", "cool", "heat_cool", "auto", "dry", "fan_only"})
# The lowest set point a room thermostat offers stays well below this; a
# device whose range starts above it heats water or milk, not a room.
ROOM_CLIMATE_MAX_MIN_TEMP = {"°C": 35.0, "°F": 95.0}


def is_room_climate(hvac_modes: Any, min_temp: Any, temperature_unit: str | None) -> bool:
    """Whether a climate entity is room heating or cooling, for "all" and room targets."""
    if not isinstance(hvac_modes, (list, tuple)) or not any(mode in ROOM_HVAC_MODES for mode in hvac_modes):
        return False
    limit = ROOM_CLIMATE_MAX_MIN_TEMP.get(temperature_unit or "°C", ROOM_CLIMATE_MAX_MIN_TEMP["°C"])
    return not (_is_number(min_temp) and min_temp > limit)


def find_mode(document: Mapping[str, Any], mode_id: str) -> dict[str, Any] | None:
    return next((mode for mode in document.get("modes", []) if mode.get("id") == mode_id), None)


def find_mode_by_name(document: Mapping[str, Any], name: str) -> dict[str, Any] | None:
    folded = name.strip().casefold()
    return next((mode for mode in document.get("modes", []) if mode.get("name", "").casefold() == folded), None)


# ── Storage with compare-and-set ─────────────────────────────────────────────


@dataclass(frozen=True)
class ModesRecord:
    """The stored modes, and which one the house is in."""

    value: dict[str, Any]
    # Raised on every change of the modes; activations do not change it.
    revision: int
    updated_at: str | None
    updated_by: str | None
    fingerprint: str
    active_mode: str | None
    last_activation: dict[str, Any] | None

    def snapshot(self, entity_id: str | None) -> dict[str, Any]:
        """What the websocket commands answer with."""
        return {
            "modes": copy.deepcopy(self.value["modes"]),
            "fingerprint": self.fingerprint,
            "revision": self.revision,
            "updated_at": self.updated_at,
            "active_mode": self.active_mode,
            "last_activation": copy.deepcopy(self.last_activation),
            "entity_id": entity_id,
        }

    def to_storage(self) -> dict[str, Any]:
        return {
            "value": self.value,
            "revision": self.revision,
            "updated_at": self.updated_at,
            "updated_by": self.updated_by,
            "active": {"mode_id": self.active_mode, "last_activation": self.last_activation},
        }


@dataclass(frozen=True)
class ModesWriteOutcome:
    status: str  # "saved" or "conflict"
    record: ModesRecord


class HouseModesStore:
    """The modes document: reads, compare-and-set writes, the active mode, one lock."""

    def __init__(
        self,
        backend: ModesBackend,
        *,
        language: Callable[[], str | None] = lambda: None,
        clock: Callable[[], str] = utc_now_iso,
    ) -> None:
        self._backend = backend
        self._language = language
        self._clock = clock
        self._lock = asyncio.Lock()
        self._record: ModesRecord | None = None

    @property
    def cached(self) -> ModesRecord | None:
        """The record last read or written, without waiting for the lock."""
        return self._record

    async def async_read(self) -> ModesRecord:
        async with self._lock:
            return await self._async_current()

    async def async_write(
        self, modes: Any, expected_fingerprint: str | None, user: ModesUser
    ) -> ModesWriteOutcome:
        """Stores ``modes`` if the document still has ``expected_fingerprint``.

        The permission and the shape are checked before anything is read, so a
        refused write has no side effect at all.
        """
        if not getattr(user, "is_admin", False):
            raise ModesPermissionError(
                "Unauthorized: only a Home Assistant administrator can change the house modes."
            )
        value = {"modes": modes}
        validate_modes_document(value)
        async with self._lock:
            current = await self._async_current()
            if current.fingerprint != expected_fingerprint:
                return ModesWriteOutcome("conflict", current)
            stored = copy.deepcopy(value)
            active = current.active_mode if find_mode(stored, current.active_mode or "") else None
            record = replace(
                current,
                value=stored,
                revision=current.revision + 1,
                updated_at=self._clock(),
                updated_by=getattr(user, "id", None),
                fingerprint=fingerprint_of(stored) or "",
                active_mode=active,
            )
            await self._async_save(record)
            return ModesWriteOutcome("saved", record)

    async def async_set_active(self, mode_id: str | None, activation: dict[str, Any] | None) -> ModesRecord:
        """Records the mode the house is in now and how it got there.

        A mode that is no longer in the document (an administrator deleted
        it while it ran) is not put back as the mode the house is in; how
        its activation went is recorded all the same.
        """
        async with self._lock:
            current = await self._async_current()
            active = mode_id if mode_id is not None and find_mode(current.value, mode_id) else None
            record = replace(current, active_mode=active, last_activation=copy.deepcopy(activation))
            await self._async_save(record)
            return record

    async def _async_save(self, record: ModesRecord) -> None:
        await self._backend.async_save(record.to_storage())
        self._record = record

    async def _async_current(self) -> ModesRecord:
        """Called with the lock held."""
        if self._record is None:
            stored = await self._backend.async_load()
            if stored is None:
                self._record = await self._async_seed()
            else:
                self._record = self._record_from_storage(stored)
        return self._record

    async def _async_seed(self) -> ModesRecord:
        value = default_modes_document(self._language())
        validate_modes_document(value)
        record = ModesRecord(
            value=value,
            revision=1,
            updated_at=self._clock(),
            updated_by=None,
            fingerprint=fingerprint_of(value) or "",
            active_mode=None,
            last_activation=None,
        )
        await self._backend.async_save(record.to_storage())
        _LOGGER.info("Created the default Casa UI house modes")
        return record

    def _record_from_storage(self, stored: Any) -> ModesRecord:
        if not isinstance(stored, dict):
            raise InvalidModesError("the stored house modes file is damaged")
        value = stored.get("value")
        try:
            # Read with the unlock actions an older release allowed; saving
            # the document again refuses them, and they never run.
            validate_modes_document(value, allow_unlock=True)
        except InvalidModesError as error:
            # Never replaced silently: an administrator has to look at it.
            raise InvalidModesError(f"the stored house modes are damaged: {error}") from error
        if legacy_unlock_count(value):
            _LOGGER.warning(
                "The stored house modes hold %d unlock action(s); house modes no longer unlock, so they are "
                "skipped until an administrator removes them in Casa UI",
                legacy_unlock_count(value),
            )
        revision = stored.get("revision")
        active = stored.get("active") if isinstance(stored.get("active"), dict) else {}
        active_mode = active.get("mode_id")
        if not (isinstance(active_mode, str) and find_mode(value, active_mode)):
            active_mode = None
        last_activation = active.get("last_activation")
        return ModesRecord(
            value=value,
            revision=revision if type(revision) is int and revision >= 0 else 0,
            updated_at=stored.get("updated_at") if isinstance(stored.get("updated_at"), str) else None,
            updated_by=stored.get("updated_by") if isinstance(stored.get("updated_by"), str) else None,
            fingerprint=fingerprint_of(value) or "",
            active_mode=active_mode,
            last_activation=last_activation if isinstance(last_activation, dict) else None,
        )


# ── Planning an activation ───────────────────────────────────────────────────


@dataclass(frozen=True)
class EntityView:
    """What planning needs to know about one entity of the house."""

    state: str
    area_id: str | None = None
    # Reachable through "all" or an area: not hidden, not a configuration or
    # diagnostic entity. Home Assistant expands area targets the same way.
    indirect: bool = True
    # For climate: room heating or cooling (is_room_climate). Anything else is
    # reached only when named.
    room_climate: bool = True


HouseView = Mapping[str, EntityView]


@dataclass(frozen=True)
class PlannedCall:
    action_index: int
    kind: str
    domain: str
    service: str
    data: dict[str, Any]
    entity_id: str


@dataclass
class ActivationPlan:
    # Run one after the other; the calls inside a wave run in parallel.
    waves: list[list[PlannedCall]] = field(default_factory=list)
    # Already in the wanted state, or unavailable behind "all" or an area.
    skipped: int = 0
    # Named targets that cannot be reached: missing or unavailable.
    failures: list[dict[str, Any]] = field(default_factory=list)

    @property
    def call_count(self) -> int:
        return sum(len(wave) for wave in self.waves)


def action_domain(action: Mapping[str, Any]) -> str:
    """The domain an action touches; "*" for a scene or script, which may touch anything."""
    return ACTION_DOMAINS.get(action.get("kind", ""), "*")


def build_waves(actions: list[Mapping[str, Any]]) -> list[list[int]]:
    """Groups action indexes into waves that are safe to run in parallel.

    Actions are taken in the order the administrator listed them. The next
    action joins the current wave unless it touches a domain the wave already
    touches, or either is a scene or script: "all lights off" then "hall light
    on at 10 %" must stay in that order, while lights, climate, covers and
    media can go at once.
    """
    waves: list[list[int]] = []
    current: list[int] = []
    domains: set[str] = set()
    for index, action in enumerate(actions):
        domain = action_domain(action)
        if current and (domain == "*" or "*" in domains or domain in domains):
            waves.append(current)
            current, domains = [], set()
        current.append(index)
        domains.add(domain)
    if current:
        waves.append(current)
    return waves


def _already_there(action: Mapping[str, Any], state: str) -> bool:
    """Whether the entity needs no call for this action."""
    kind = action["kind"]
    if kind == "lights":
        if action["power"] == "off":
            return state == "off"
        return state == "on" and action["brightness"] is None
    if kind == "climate":
        return action["hvac_mode"] == "off" and state == "off"
    if kind == "covers":
        return state == ("open" if action["position"] == "open" else "closed")
    if kind == "media":
        # Only a player that is playing can be paused; one that is off stays off.
        if action["command"] == "pause":
            return state != "playing"
        return state == "off"
    if kind == "locks":
        return state == "locked"
    return False


def _service_for(action: Mapping[str, Any], entity_id: str) -> tuple[str, str, dict[str, Any]]:
    kind = action["kind"]
    data: dict[str, Any] = {"entity_id": entity_id}
    if kind == "lights":
        if action["power"] == "off":
            return "light", "turn_off", data
        if action["brightness"] is not None:
            data["brightness_pct"] = action["brightness"]
        return "light", "turn_on", data
    if kind == "climate":
        hvac_mode = action["hvac_mode"]
        temperature = action["temperature"]
        if temperature is None:
            return "climate", "set_hvac_mode", {**data, "hvac_mode": hvac_mode}
        data["temperature"] = temperature
        if hvac_mode is not None:
            data["hvac_mode"] = hvac_mode
        return "climate", "set_temperature", data
    if kind == "covers":
        return "cover", "open_cover" if action["position"] == "open" else "close_cover", data
    if kind == "media":
        return "media_player", "media_pause" if action["command"] == "pause" else "turn_off", data
    if kind == "locks":
        return "lock", action["command"], data
    domain = entity_id.split(".", 1)[0]
    return domain, "turn_on", data


def _resolve_targets(action: Mapping[str, Any], house: HouseView) -> tuple[list[str], bool]:
    """The entity ids an action names, and whether they were named one by one."""
    if action["kind"] == "run":
        return [action["entity"]], True
    domain = ACTION_DOMAINS[action["kind"]]
    scope = action["scope"]
    if scope == "entities":
        return list(action["targets"]), True
    areas = set(action["targets"]) if scope == "areas" else None
    prefix = f"{domain}."
    return sorted(
        entity_id
        for entity_id, entity in house.items()
        if entity_id.startswith(prefix)
        and entity.indirect
        and (domain != "climate" or entity.room_climate)
        and (areas is None or entity.area_id in areas)
    ), False


def failure(action_index: int, kind: str, entity_id: str | None, error: str) -> dict[str, Any]:
    return {"action": action_index, "kind": kind, "entity_id": entity_id, "error": error[:MAX_ERROR_CHARS]}


def plan_activation(mode: Mapping[str, Any], house: HouseView) -> ActivationPlan:
    """The service calls a mode needs now, given the house as it is."""
    plan = ActivationPlan()
    actions = mode["actions"]
    budget = MAX_CALLS_PER_ACTIVATION
    # What the waves before this one are about to change. The house is looked
    # at once, before anything runs, so "it is already off" says nothing about
    # a light an earlier action turns on, nor about anything once a scene or a
    # script has run.
    changed_earlier: set[str] = set()
    ran_earlier = False
    for wave_indexes in build_waves(actions):
        wave: list[PlannedCall] = []
        for index in wave_indexes:
            action = actions[index]
            if is_unlock_action(action):
                # Left from an older release: modes never unlock.
                _LOGGER.warning(
                    "House mode %s: action %d would unlock locks; house modes no longer unlock, so it is skipped",
                    mode.get("name"),
                    index + 1,
                )
                plan.skipped += 1
                continue
            entity_ids, named = _resolve_targets(action, house)
            for entity_id in entity_ids:
                entity = house.get(entity_id)
                if entity is None:
                    plan.failures.append(failure(index, action["kind"], entity_id, "not_found"))
                    continue
                if entity.state in UNKNOWN_STATES and action["kind"] != "run":
                    if named:
                        plan.failures.append(failure(index, action["kind"], entity_id, "unavailable"))
                    else:
                        plan.skipped += 1
                    continue
                if (
                    not ran_earlier
                    and entity_id not in changed_earlier
                    and _already_there(action, entity.state)
                ):
                    plan.skipped += 1
                    continue
                if budget <= 0:
                    plan.failures.append(failure(index, action["kind"], entity_id, "too_many_calls"))
                    continue
                budget -= 1
                domain, service, data = _service_for(action, entity_id)
                wave.append(PlannedCall(index, action["kind"], domain, service, data, entity_id))
        if wave:
            plan.waves.append(wave)
            changed_earlier.update(call.entity_id for call in wave)
            ran_earlier = ran_earlier or any(call.kind == "run" for call in wave)
    return plan


# ── Running it ───────────────────────────────────────────────────────────────

CallService = Callable[[str, str, dict[str, Any]], Awaitable[Any]]


def error_text(error: BaseException) -> str:
    if isinstance(error, TimeoutError):
        return "timeout"
    text = " ".join(str(error).split()) or type(error).__name__
    return text[:MAX_ERROR_CHARS]


@dataclass
class RunProgress:
    """Counts while a plan runs; read by an answer that cannot wait for the end."""

    total: int = 0
    succeeded: int = 0
    failures: list[dict[str, Any]] = field(default_factory=list)

    @property
    def pending(self) -> int:
        return max(0, self.total - self.succeeded - len(self.failures))


async def async_run_plan(
    plan: ActivationPlan,
    call_service: CallService,
    *,
    call_timeout: float = 10.0,
    max_parallel: int = 8,
    progress: RunProgress | None = None,
) -> RunProgress:
    """Runs the waves in order and each wave's calls in parallel.

    Every call is on its own: one that fails or times out is recorded and the
    others carry on. At most ``max_parallel`` calls are in flight, which keeps
    a Zigbee network from being flooded by "all lights off".
    """
    progress = progress or RunProgress()
    progress.total = plan.call_count
    semaphore = asyncio.Semaphore(max_parallel)

    async def run(call: PlannedCall) -> None:
        async with semaphore:
            try:
                async with asyncio.timeout(call_timeout):
                    await call_service(call.domain, call.service, dict(call.data))
            except asyncio.CancelledError:
                raise
            except Exception as error:  # noqa: BLE001 - each call reports its own failure
                progress.failures.append(failure(call.action_index, call.kind, call.entity_id, error_text(error)))
                return
        progress.succeeded += 1

    for wave in plan.waves:
        await asyncio.gather(*(run(call) for call in wave))
    return progress


# ── Activating a mode ────────────────────────────────────────────────────────


@dataclass(frozen=True)
class ActivationContext:
    """Who or what asked for the mode."""

    source: str  # "user" (Casa UI), "service", "select" or "trigger"
    user_id: str | None = None
    user_name: str | None = None
    trigger: str | None = None  # "away", "arrive", "time" or "sun"


def activation_status(succeeded: int, failed: int, pending: int) -> str:
    if pending:
        return "running"
    if failed and not succeeded:
        return "failed"
    if failed:
        return "partial"
    return "ok"


def should_auto_activate(record: ModesRecord, mode_id: str) -> bool:
    """Whether an automatic trigger may switch the house to ``mode_id`` now.

    Never the mode the house is already in, and only from the modes the
    administrator listed (any mode when the list is empty; no mode at all
    counts as any).
    """
    mode = find_mode(record.value, mode_id)
    if mode is None or record.active_mode == mode_id:
        return False
    from_modes = mode["triggers"]["from_modes"]
    return not from_modes or record.active_mode is None or record.active_mode in from_modes


class HouseModesRuntime:
    """Activates modes one at a time and tells listeners when the state changed."""

    def __init__(
        self,
        store: HouseModesStore,
        *,
        house_view: Callable[[], HouseView],
        call_service: Callable[[str, str, dict[str, Any], ActivationContext], Awaitable[Any]],
        clock: Callable[[], str] = utc_now_iso,
        monotonic: Callable[[], float] = time.monotonic,
        call_timeout: float = 10.0,
        max_parallel: int = 8,
    ) -> None:
        self.store = store
        self._house_view = house_view
        self._call_service = call_service
        self._clock = clock
        self._monotonic = monotonic
        self._call_timeout = call_timeout
        self._max_parallel = max_parallel
        # One activation at a time: a second tap waits for the first to finish
        # and then runs, so the house ends in the mode chosen last.
        self._lock = asyncio.Lock()
        self._listeners: list[Callable[[], None]] = []
        self._running: dict[str, Any] | None = None
        self._progress: RunProgress | None = None

    def add_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(listener)

        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    def notify(self) -> None:
        for listener in list(self._listeners):
            try:
                listener()
            except Exception:  # noqa: BLE001 - one listener must not stop the others
                _LOGGER.exception("A house mode listener failed")

    def progress_result(self) -> dict[str, Any] | None:
        """The activation running now, with the counts so far."""
        if self._running is None or self._progress is None:
            return None
        return self._result(self._running, self._progress, finished_at=None)

    def _result(self, base: dict[str, Any], progress: RunProgress, *, finished_at: str | None) -> dict[str, Any]:
        failures = base["planned_failures"] + progress.failures
        pending = progress.pending if finished_at is None else 0
        return {
            "mode_id": base["mode_id"],
            "mode_name": base["mode_name"],
            "status": activation_status(progress.succeeded, len(failures), pending),
            "actions": base["actions"],
            "calls": progress.total,
            "succeeded": progress.succeeded,
            "failed": len(failures),
            "failures": copy.deepcopy(failures[:MAX_REPORTED_FAILURES]),
            "skipped": base["skipped"],
            "pending": pending,
            "started_at": base["started_at"],
            "finished_at": finished_at,
            "source": base["source"],
            "trigger": base["trigger"],
            "user_id": base["user_id"],
            "user_name": base["user_name"],
        }

    async def async_activate(
        self,
        mode_ref: str,
        context: ActivationContext,
        *,
        only_if: Callable[[ModesRecord, str], bool] | None = None,
        match_name: bool = False,
    ) -> dict[str, Any] | None:
        """Runs a mode's actions and records the outcome.

        ``mode_ref`` is a mode id (or, with ``match_name``, a mode name).
        ``only_if`` is decided under the activation lock, so an automatic
        trigger that waited behind another activation checks the mode the
        house is in by then; when it declines, nothing runs and None is
        answered.
        """
        async with self._lock:
            record = await self.store.async_read()
            mode = find_mode(record.value, mode_ref)
            if mode is None and match_name:
                mode = find_mode_by_name(record.value, mode_ref)
            if mode is None:
                raise UnknownModeError(f"There is no house mode {mode_ref!r}.")
            mode_id = mode["id"]
            if only_if is not None and not only_if(record, mode_id):
                return None

            started = self._monotonic()
            plan = plan_activation(mode, self._house_view())
            base = {
                "mode_id": mode_id,
                "mode_name": mode["name"],
                "actions": len(mode["actions"]),
                "skipped": plan.skipped,
                "planned_failures": plan.failures,
                "started_at": self._clock(),
                "source": context.source,
                "trigger": context.trigger,
                "user_id": context.user_id,
                "user_name": context.user_name,
            }
            progress = RunProgress(total=plan.call_count)
            self._running, self._progress = base, progress
            try:
                # The house is in the new mode from the moment it was chosen;
                # the entity and the dashboards show it at once. Inside the
                # try: a start that cannot be saved must not stay "running".
                await self.store.async_set_active(mode_id, self._result(base, progress, finished_at=None))
                self.notify()
                await async_run_plan(
                    plan,
                    lambda domain, service, data: self._call_service(domain, service, data, context),
                    call_timeout=self._call_timeout,
                    max_parallel=self._max_parallel,
                    progress=progress,
                )
            finally:
                self._running = self._progress = None
            result = self._result(base, progress, finished_at=self._clock())
            await self.store.async_set_active(mode_id, result)
            self.notify()
            _LOGGER.info(
                "House mode %s activated by %s (%s) in %.1f s: %d done, %d failed, %d skipped",
                mode["name"],
                context.user_name or context.user_id or context.trigger or "Home Assistant",
                context.source,
                self._monotonic() - started,
                result["succeeded"],
                result["failed"],
                result["skipped"],
            )
            if result["failed"]:
                _LOGGER.warning(
                    "House mode %s: %s",
                    mode["name"],
                    "; ".join(f"{item['entity_id']}: {item['error']}" for item in result["failures"]),
                )
            return result


# ── Presence ─────────────────────────────────────────────────────────────────


def presence_summary(states: Mapping[str, str | None]) -> str:
    """"home" when someone is home, "away" when every known person is out.

    A person whose state is unknown (no tracker, or the tracker went quiet)
    does not count either way; with nobody known the answer is "unknown".
    """
    known = [state for state in states.values() if state is not None and state not in UNKNOWN_STATES]
    if not known:
        return "unknown"
    return "home" if HOME in known else "away"


def _is_known_away(state: str | None) -> bool:
    return state is not None and state not in UNKNOWN_STATES and state != HOME


def presence_transition(
    before: Mapping[str, str | None], after: Mapping[str, str | None], person: str
) -> str | None:
    """"arrive" when the first person came home, "away" when the last one left.

    Only a real move counts: a tracker coming back from unknown, or Home
    Assistant restoring states at start, is not an arrival or a departure.
    """
    old, new = before.get(person), after.get(person)
    if new == HOME and _is_known_away(old) and presence_summary(before) == "away":
        return "arrive"
    if old == HOME and _is_known_away(new) and presence_summary(after) == "away":
        return "away"
    return None
