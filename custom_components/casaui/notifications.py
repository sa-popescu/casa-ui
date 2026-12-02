"""Casa UI's actionable notifications in Home Assistant.

The rules are one document under .storage/casaui_notifications, written with
compare-and-set like the shared documents (shared_store.py). The engine
(notification_engine.py) runs them in Home Assistant, so they work with the
app closed; its runtime state lives under .storage/casaui_notifications_state.

Websocket commands. ``summary`` is for every signed-in user; the other four
are for administrators only (their answers name the people and phones of the
house, and they change or test the rules):

* ``casaui/notifications/summary`` answers ``{rules}``: each rule as a member
  may read it (what it watches and when, on or off, who receives it by name),
  with no custom message, recipient ids, fingerprint or runtime state.

* ``casaui/notifications/get`` answers ``{document, value, revision,
  updated_at, fingerprint, recipients, rule_status, language}``: the stored
  rules (``value`` null while there are none), the people and companion app
  devices that can receive notifications, per rule when it last sent and how
  many entities it watches, and the language notifications are written in.
* ``casaui/notifications/set`` ``{value, expected_fingerprint}`` stores the
  rules only if the document still has ``expected_fingerprint`` (null: there
  was none) and runs them at once. It answers ``{status: "saved" |
  "conflict", document, value, revision, updated_at, fingerprint}``.
* ``casaui/notifications/test`` ``{recipient}`` sends one test notification,
  with a button, to a person (``person.*``) or a device (``mobile_app_*``)
  and answers ``{status: "sent" | "partial" | "failed" | "no_recipients" |
  "throttled", targets}``.
* ``casaui/notifications/history`` answers ``{entries}``: the last 100
  notifications, tests and button presses, newest first.

Two more for every signed-in user, about the notifications sent to them (an
administrator may read any): ``casaui/notifications/item``
``{notification_id}`` answers what one notification said, what it is about,
the page it leads to and the buttons the reader may still press (a tap on it
opens this page in Casa UI, /casaui/notificare-<id>), and
``casaui/notifications/act`` ``{action_id}`` presses one of them, answering
``{outcome}`` as a press on the phone would.

The ``casaui.notify`` action sends one notification for an automation, in
Casa UI's form: the recipients by person or phone, a tap that opens a Casa UI
page (``page``), a tag that replaces the previous notification with the same
tag, and the engine's flood limit (notification_engine.async_send_message).

Button presses arrive as the companion app's ``mobile_app_notification_action``
event; the engine honours only the action ids it issued and still holds.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
import logging
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import (
    Context,
    Event,
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
    callback,
)
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.event import (
    async_track_point_in_utc_time,
    async_track_state_change_event,
    async_track_time_interval,
)
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util, slugify

from . import notification_texts as texts
from .const import DOMAIN
from .notification_engine import NOTIFICATION_ID_REGEX, NOTIFY_PAGES, NotificationEngine, Target
from .notification_rules import (
    DEVICE_RECIPIENT,
    PERSON_RECIPIENT,
    InvalidRulesError,
    Presence,
    Snapshot,
    is_auto_candidate,
    is_notifications_document,
    member_view,
    parse_rules,
    presence_from_people,
    validate_document,
)
from .webpush import SERVICE_PREFIX as PUSH_SERVICE_PREFIX, manager_of as push_manager_of
from .shared_store import (
    DocumentPermissionError,
    DocumentSpec,
    InvalidDocumentError,
    SharedDocumentStore,
)

_LOGGER = logging.getLogger(__name__)

DOCUMENT_ID = "notifications"
STORAGE_KEY = "casaui_notifications"
RUNTIME_STORAGE_KEY = "casaui_notifications_state"
STORAGE_VERSION = 1
RUNTIME_SAVE_DELAY = 10
REFRESH_INTERVAL = timedelta(hours=1)
# After a start, devices come back one integration at a time; Zigbee can take
# several minutes. "Stopped answering" news waits this long.
STARTUP_UNAVAILABLE_HOLD = timedelta(minutes=10)
ACTION_EVENT = "mobile_app_notification_action"
DATA_MANAGER = "notifications"
# \Z, not $: in Python $ also matches just before a final line break.
FINGERPRINT_REGEX = r"^[0-9a-f]{64}\Z"

GET_TYPE = "casaui/notifications/get"
SET_TYPE = "casaui/notifications/set"
TEST_TYPE = "casaui/notifications/test"
HISTORY_TYPE = "casaui/notifications/history"
SUMMARY_TYPE = "casaui/notifications/summary"
ITEM_TYPE = "casaui/notifications/item"
ACT_TYPE = "casaui/notifications/act"

SERVICE_NOTIFY = "notify"
NOTIFY_LEVELS = ("passive", "normal", "critical")
NOTIFY_TAG_REGEX = r"^[a-z0-9_]{1,40}\Z"


def _recipient(value: Any) -> str:
    text = cv.string(value).strip()
    if PERSON_RECIPIENT.fullmatch(text) or DEVICE_RECIPIENT.fullmatch(text):
        return text
    raise vol.Invalid("a recipient is a person.* or a mobile_app_* phone")


NOTIFY_SCHEMA = vol.Schema(
    {
        vol.Required("title"): vol.All(cv.string, vol.Length(min=1, max=120)),
        vol.Required("message"): vol.All(cv.string, vol.Length(min=1, max=1000)),
        vol.Optional("to"): vol.All(cv.ensure_list, [_recipient], vol.Length(min=1, max=20)),
        vol.Optional("page"): vol.In(sorted(NOTIFY_PAGES)),
        vol.Optional("subtitle"): vol.All(cv.string, vol.Length(max=120)),
        vol.Optional("tag"): vol.All(cv.string, vol.Match(NOTIFY_TAG_REGEX)),
        vol.Optional("level", default="normal"): vol.In(NOTIFY_LEVELS),
        vol.Optional("entity_id"): cv.entity_id,
    }
)

NOTIFICATIONS_SPEC = DocumentSpec(
    document_id=DOCUMENT_ID,
    storage_key=STORAGE_KEY,
    is_valid=is_notifications_document,
    revisioned=False,
)


class _StoreBackend:
    """The rules document's file under .storage/, written through a temporary file."""

    def __init__(self, hass: HomeAssistant, key: str) -> None:
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, key, atomic_writes=True)

    async def async_load(self) -> Any:
        return await self._store.async_load()

    async def async_save(self, data: dict[str, Any]) -> None:
        await self._store.async_save(data)


# ── Who can receive notifications ────────────────────────────────────────────


@dataclass(frozen=True)
class Directory:
    """The companion app devices of the house and the people they belong to."""

    targets: dict[str, Target]
    people: list[dict[str, Any]]
    devices: list[dict[str, Any]]

    def resolve(self, recipients: Iterable[str]) -> list[Target]:
        services: list[str] = []
        people = {person["id"]: person for person in self.people}
        for recipient in recipients:
            if PERSON_RECIPIENT.fullmatch(recipient):
                candidates = people.get(recipient, {}).get("services", [])
            elif DEVICE_RECIPIENT.fullmatch(recipient):
                candidates = [recipient]
            else:
                candidates = []
            services.extend(service for service in candidates if service in self.targets and service not in services)
        return [self.targets[service] for service in services]

    def answer(self) -> dict[str, Any]:
        return {"people": self.people, "devices": self.devices}


def discover_directory(hass: HomeAssistant) -> Directory:
    """Every companion app with a notify service, and whose it is.

    A device belongs to a person when the app is signed in as that person's
    Home Assistant user, or when the device's tracker is one of the person's
    trackers (Settings > People).
    """
    notify_services = hass.services.async_services_for_domain("notify")
    targets: dict[str, Target] = {}
    service_by_entry: dict[str, str] = {}
    for entry in hass.config_entries.async_entries("mobile_app"):
        device_name = entry.data.get("device_name")
        if not isinstance(device_name, str) or not device_name.strip():
            continue
        service = f"mobile_app_{slugify(device_name)}"
        if service not in notify_services:
            continue
        user_id = entry.data.get("user_id")
        targets[service] = Target(
            service=service,
            label=entry.title or device_name,
            user_id=user_id if isinstance(user_id, str) else None,
        )
        service_by_entry[entry.entry_id] = service

    registry = er.async_get(hass)
    people: list[dict[str, Any]] = []
    owner: dict[str, str] = {}
    for state in sorted(hass.states.async_all("person"), key=lambda item: item.name.casefold()):
        user_id = state.attributes.get("user_id")
        services = {
            target.service for target in targets.values() if isinstance(user_id, str) and target.user_id == user_id
        }
        trackers = state.attributes.get("device_trackers")
        for tracker in trackers if isinstance(trackers, list) else []:
            entry = registry.async_get(tracker) if isinstance(tracker, str) else None
            if entry is not None and entry.config_entry_id in service_by_entry:
                services.add(service_by_entry[entry.config_entry_id])
        # Casa UI's own app, where the person installed it and allowed
        # notifications: it replaces the companion app for this person, so
        # the notification has Casa UI's icon and is not received twice.
        push = push_manager_of(hass)
        app_subscriptions = push.subscriptions_of(user_id) if push is not None and isinstance(user_id, str) else []
        if app_subscriptions:
            for subscription in app_subscriptions:
                targets[subscription.service] = Target(
                    service=subscription.service, label=subscription.label, user_id=user_id
                )
            app_services = {subscription.service for subscription in app_subscriptions}
            for service in services:
                owner.setdefault(service, state.entity_id)
            services = app_services
        people.append({"id": state.entity_id, "name": state.name, "services": sorted(services)})
        for service in services:
            owner.setdefault(service, state.entity_id)
    # The phones a rule may name: the companion apps (an app subscription
    # is reached through its person).
    devices = [
        {"id": target.service, "name": target.label, "person": owner.get(target.service)}
        for target in sorted(targets.values(), key=lambda item: item.label.casefold())
        if not target.service.startswith(PUSH_SERVICE_PREFIX)
    ]
    return Directory(targets=targets, people=people, devices=devices)


# ── The engine's view of Home Assistant ──────────────────────────────────────


def _snapshot(state: Any) -> Snapshot:
    return Snapshot(
        entity_id=state.entity_id,
        state=state.state,
        last_changed=state.last_changed,
        attributes=state.attributes,
    )


class _HomeAssistantHost:
    """notification_engine.EngineHost on a running Home Assistant."""

    def __init__(self, hass: HomeAssistant, manager: NotificationsManager) -> None:
        self._hass = hass
        self._manager = manager

    def now(self) -> datetime:
        return dt_util.utcnow()

    def to_local(self, moment: datetime) -> datetime:
        return dt_util.as_local(moment)

    def language(self) -> str:
        return self._hass.config.language

    def state(self, entity_id: str) -> Snapshot | None:
        state = self._hass.states.get(entity_id)
        return _snapshot(state) if state is not None else None

    def presence(self) -> Presence:
        return presence_from_people([_snapshot(state) for state in self._hass.states.async_all("person")])

    def entity_name(self, entity_id: str) -> str:
        state = self._hass.states.get(entity_id)
        if state is not None:
            return state.name
        entry = er.async_get(self._hass).async_get(entity_id)
        if entry is not None:
            return entry.name or entry.original_name or entity_id
        return entity_id

    def device(self, entity_id: str) -> tuple[str | None, str | None]:
        entry = er.async_get(self._hass).async_get(entity_id)
        if entry is None or entry.device_id is None:
            return None, None
        device = dr.async_get(self._hass).async_get(entry.device_id)
        if device is None:
            return entry.device_id, None
        return device.id, device.name_by_user or device.name

    def auto_entities(self, kind: str) -> list[str]:
        registry = er.async_get(self._hass)
        found: list[str] = []
        for state in self._hass.states.async_all(["sensor", "binary_sensor"]):
            entry = registry.async_get(state.entity_id)
            if entry is not None and (entry.disabled_by is not None or entry.hidden_by is not None):
                continue
            if is_auto_candidate(kind, _snapshot(state), entry.platform if entry else None):
                found.append(state.entity_id)
        return sorted(found)

    def resolve_recipients(self, recipients: Iterable[str]) -> list[Target]:
        return discover_directory(self._hass).resolve(recipients)

    def schedule(self, when: datetime, callback_: Callable[[], None]) -> Callable[[], None]:
        @callback
        def _run(_now: datetime) -> None:
            callback_()

        return async_track_point_in_utc_time(self._hass, _run, when)

    def create_task(self, coroutine: Awaitable[Any]) -> None:
        self._hass.async_create_background_task(coroutine, "casaui_notifications")  # type: ignore[arg-type]

    async def async_notify(self, service: str, payload: dict[str, Any]) -> None:
        if service.startswith(PUSH_SERVICE_PREFIX):
            push = push_manager_of(self._hass)
            if push is None:
                raise RuntimeError("Casa UI's app notifications are not running")
            await push.async_send_notify(service, payload)
            return
        await self._hass.services.async_call("notify", service, payload, blocking=True)

    async def async_call_service(self, domain: str, service: str, entity_id: str, user_id: str) -> None:
        # As the person who pressed the button: Home Assistant checks their
        # permissions on the entity, and the logbook says who did it.
        await self._hass.services.async_call(
            domain, service, {"entity_id": entity_id}, blocking=True, context=Context(user_id=user_id)
        )

    def save_runtime(self) -> None:
        self._manager.schedule_runtime_save()

    def update_tracking(self, entity_ids: set[str], presence: bool) -> None:
        self._manager.track(entity_ids, presence)


# ── Lifecycle ────────────────────────────────────────────────────────────────


class NotificationsManager:
    """The rules document (once per start) and the engine (per config entry)."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store = SharedDocumentStore(NOTIFICATIONS_SPEC, _StoreBackend(hass, STORAGE_KEY))
        self._runtime_store: Store[dict[str, Any]] = Store(
            hass, STORAGE_VERSION, RUNTIME_STORAGE_KEY, atomic_writes=True
        )
        self.engine: NotificationEngine | None = None
        self._unsubscribers: list[Callable[[], None]] = []
        self._tracking_unsubscribe: Callable[[], None] | None = None

    async def async_start(self) -> None:
        if self.engine is not None:
            return
        engine = NotificationEngine(_HomeAssistantHost(self.hass, self))
        try:
            runtime = await self._runtime_store.async_load()
        except Exception as error:  # noqa: BLE001 - the rules still run without it
            _LOGGER.warning("The Casa UI notification state could not be read: %s", error)
            runtime = None
        engine.load_runtime(runtime)
        self.engine = engine
        starting = not self.hass.is_running
        self._unsubscribers.append(self.hass.bus.async_listen(ACTION_EVENT, self._handle_action_event))
        self._unsubscribers.append(
            async_track_time_interval(
                self.hass, self._handle_refresh, REFRESH_INTERVAL, cancel_on_shutdown=True
            )
        )

        async def _apply_when_started(_hass: HomeAssistant) -> None:
            # Once every integration has had its chance to load, so the rules
            # see real states rather than a house still starting.
            if self.engine is not engine:
                return
            if starting:
                engine.hold_unavailable_until(dt_util.utcnow() + STARTUP_UNAVAILABLE_HOLD)
            await self.async_apply_stored()

        self._unsubscribers.append(async_at_started(self.hass, _apply_when_started))

    async def async_apply_stored(self) -> None:
        engine = self.engine
        if engine is None:
            return
        try:
            record = await self.store.async_read()
        except InvalidDocumentError as error:
            _LOGGER.error("Casa UI notifications are off: %s", error)
            engine.apply_rules([])
            return
        engine.apply_rules(parse_rules(record.value))

    def apply(self, value: dict[str, Any] | None) -> None:
        if self.engine is not None:
            self.engine.apply_rules(parse_rules(value))

    async def async_stop(self) -> None:
        for unsubscribe in self._unsubscribers:
            unsubscribe()
        self._unsubscribers.clear()
        if self._tracking_unsubscribe is not None:
            self._tracking_unsubscribe()
            self._tracking_unsubscribe = None
        engine, self.engine = self.engine, None
        if engine is None:
            return
        engine.shutdown()
        try:
            await self._runtime_store.async_save(engine.runtime_data())
        except Exception as error:  # noqa: BLE001 - at worst one notification repeats
            _LOGGER.warning("The Casa UI notification state could not be saved: %s", error)

    def schedule_runtime_save(self) -> None:
        engine = self.engine
        if engine is not None:
            self._runtime_store.async_delay_save(engine.runtime_data, RUNTIME_SAVE_DELAY)

    def track(self, entity_ids: set[str], presence: bool) -> None:
        if self._tracking_unsubscribe is not None:
            self._tracking_unsubscribe()
            self._tracking_unsubscribe = None
        watched = set(entity_ids)
        if presence:
            watched.update(state.entity_id for state in self.hass.states.async_all("person"))
        if watched:
            self._tracking_unsubscribe = async_track_state_change_event(
                self.hass, sorted(watched), self._handle_state_event
            )

    @callback
    def _handle_state_event(self, event: Event) -> None:
        engine = self.engine
        if engine is None:
            return
        entity_id = event.data.get("entity_id")
        if not isinstance(entity_id, str):
            return
        engine.on_state_changed(entity_id)
        if entity_id.startswith("person."):
            engine.on_presence_changed()

    @callback
    def _handle_action_event(self, event: Event) -> None:
        engine = self.engine
        action = event.data.get("action")
        if engine is None or not isinstance(action, str) or not action.startswith("CASAUI_"):
            return
        self.hass.async_create_task(engine.async_handle_action(action, event.context.user_id))

    @callback
    def _handle_refresh(self, _now: datetime) -> None:
        if self.engine is not None:
            self.engine.refresh()


def _manager(hass: HomeAssistant) -> NotificationsManager:
    return hass.data[DOMAIN][DATA_MANAGER]


def _refuse_non_admin(connection: websocket_api.ActiveConnection, msg_id: int) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(
        msg_id,
        websocket_api.ERR_UNAUTHORIZED,
        "Unauthorized: only a Home Assistant administrator can manage Casa UI notifications.",
    )
    return True


# ── Websocket commands ───────────────────────────────────────────────────────


@websocket_api.websocket_command({vol.Required("type"): GET_TYPE})
@websocket_api.async_response
async def _ws_notifications_get(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_non_admin(connection, msg["id"]):
        return
    manager = _manager(hass)
    try:
        record = await manager.store.async_read()
    except InvalidDocumentError as error:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, str(error))
        return
    connection.send_result(
        msg["id"],
        {
            **record.snapshot(DOCUMENT_ID),
            "recipients": discover_directory(hass).answer(),
            "rule_status": manager.engine.status() if manager.engine else {},
            "language": texts.resolve_language(hass.config.language),
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): SET_TYPE,
        vol.Required("value"): dict,
        vol.Required("expected_fingerprint"): vol.Any(None, vol.All(str, vol.Match(FINGERPRINT_REGEX))),
    }
)
@websocket_api.async_response
async def _ws_notifications_set(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_non_admin(connection, msg["id"]):
        return
    try:
        # The detailed reason first; the store checks the same again.
        validate_document(msg["value"])
    except InvalidRulesError as error:
        connection.send_error(
            msg["id"], websocket_api.ERR_INVALID_FORMAT, f"The notification rules were refused: {error}"
        )
        return
    manager = _manager(hass)
    try:
        outcome = await manager.store.async_write(msg["value"], msg["expected_fingerprint"], connection.user)
    except DocumentPermissionError as error:
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, str(error))
        return
    except InvalidDocumentError as error:
        connection.send_error(
            msg["id"], websocket_api.ERR_INVALID_FORMAT, f"The notification rules were refused: {error}"
        )
        return
    if outcome.status == "saved":
        _LOGGER.info("Casa UI notification rules saved (revision %d)", outcome.record.revision)
        manager.apply(outcome.record.value)
    connection.send_result(msg["id"], {"status": outcome.status, **outcome.record.snapshot(DOCUMENT_ID)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): TEST_TYPE,
        vol.Required("recipient"): vol.All(str, vol.Length(max=80)),
    }
)
@websocket_api.async_response
async def _ws_notifications_test(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_non_admin(connection, msg["id"]):
        return
    recipient = msg["recipient"]
    if not (PERSON_RECIPIENT.fullmatch(recipient) or DEVICE_RECIPIENT.fullmatch(recipient)):
        connection.send_error(
            msg["id"], websocket_api.ERR_INVALID_FORMAT, "The recipient must be a person.* or a mobile_app_* device."
        )
        return
    engine = _manager(hass).engine
    if engine is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "Casa UI notifications are not running.")
        return
    connection.send_result(msg["id"], await engine.async_send_test(recipient))


@websocket_api.websocket_command({vol.Required("type"): SUMMARY_TYPE})
@websocket_api.async_response
async def _ws_notifications_summary(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    # Any signed-in user: the household sees which rules exist and who they
    # reach, read-only. Nothing here can change or trigger a notification.
    try:
        record = await _manager(hass).store.async_read()
    except InvalidDocumentError as error:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, str(error))
        return
    directory = discover_directory(hass)
    names = {person["id"]: person["name"] for person in directory.people}
    names.update({device["id"]: device["name"] for device in directory.devices})
    connection.send_result(msg["id"], {"rules": member_view(record.value, names)})


@websocket_api.websocket_command({vol.Required("type"): HISTORY_TYPE})
@websocket_api.async_response
async def _ws_notifications_history(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if _refuse_non_admin(connection, msg["id"]):
        return
    engine = _manager(hass).engine
    entries = engine.history() if engine else []
    names: dict[str, str | None] = {}
    for entry in entries:
        user_id = entry.pop("user_id", None)
        if isinstance(user_id, str):
            if user_id not in names:
                user = await hass.auth.async_get_user(user_id)
                names[user_id] = user.name if user else None
            entry["user_name"] = names[user_id]
        else:
            entry["user_name"] = None
    connection.send_result(msg["id"], {"entries": entries})


@websocket_api.websocket_command(
    {vol.Required("type"): ITEM_TYPE, vol.Required("notification_id"): vol.Match(NOTIFICATION_ID_REGEX)}
)
@callback
def _ws_notifications_item(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    engine = _manager(hass).engine
    item = engine.item(msg["notification_id"], connection.user.id, connection.user.is_admin) if engine else None
    if item is None:
        # Gone from the history, or not sent to this person: the same answer.
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "This notification is no longer kept.")
        return
    connection.send_result(msg["id"], item)


@websocket_api.websocket_command(
    {vol.Required("type"): ACT_TYPE, vol.Required("action_id"): vol.All(str, vol.Length(min=1, max=200))}
)
@websocket_api.async_response
async def _ws_notifications_act(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """A notification's button, pressed on its page in Casa UI: as if pressed on the phone."""
    engine = _manager(hass).engine
    outcome = await engine.async_handle_action(msg["action_id"], connection.user.id) if engine else "expired"
    connection.send_result(msg["id"], {"outcome": outcome})


def async_register_notifications(hass: HomeAssistant) -> None:
    """Create the rules store and register the commands and the action, once per start."""
    hass.data.setdefault(DOMAIN, {})[DATA_MANAGER] = NotificationsManager(hass)

    async def notify(call: ServiceCall) -> ServiceResponse:
        engine = _manager(hass).engine
        if engine is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="notify_not_running")
        # Without "to": everyone in Settings > People who has the companion app.
        recipients = call.data.get("to") or [person["id"] for person in discover_directory(hass).people]
        result = await engine.async_send_message(
            title=call.data["title"].strip(),
            message=call.data["message"].strip(),
            recipients=recipients,
            page=call.data.get("page"),
            tag=call.data.get("tag"),
            subtitle=(call.data.get("subtitle") or "").strip() or None,
            critical=call.data["level"] == "critical",
            passive=call.data["level"] == "passive",
            entity_id=call.data.get("entity_id"),
        )
        return result if call.return_response else None

    hass.services.async_register(
        DOMAIN, SERVICE_NOTIFY, notify, schema=NOTIFY_SCHEMA, supports_response=SupportsResponse.OPTIONAL
    )
    for handler in (
        _ws_notifications_get,
        _ws_notifications_set,
        _ws_notifications_test,
        _ws_notifications_history,
        _ws_notifications_summary,
        _ws_notifications_item,
        _ws_notifications_act,
    ):
        websocket_api.async_register_command(hass, handler)


async def async_start_notifications(hass: HomeAssistant) -> None:
    """Runs the rules for this config entry; a failure leaves Casa UI running."""
    try:
        await _manager(hass).async_start()
    except Exception:  # noqa: BLE001 - notifications must not take the panel down
        _LOGGER.exception("Casa UI notifications could not start")


async def async_stop_notifications(hass: HomeAssistant) -> None:
    manager = hass.data.get(DOMAIN, {}).get(DATA_MANAGER)
    if manager is not None:
        await manager.async_stop()
