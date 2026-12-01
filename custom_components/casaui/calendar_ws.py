"""The house's calendars in the app: their events, and adding, changing and deleting one.

* ``casaui/calendar/events`` ``{entity_ids, start, end}``: each calendar with
  its name, its colour (Home Assistant's calendar settings) and what can be
  done in it, and the events between ``start`` and ``end`` with their ids.
* ``casaui/calendar/event/create`` ``{entity_id, event}``
* ``casaui/calendar/event/update`` ``{entity_id, uid, recurrence_id?, scope, original_start?, event}``
* ``casaui/calendar/event/delete`` ``{entity_id, uid, recurrence_id?, scope, original_start?}``

``event`` is ``{summary, start, end, all_day, location?, description?}``:
dates ("YYYY-MM-DD", the end day not included) for a whole-day event, ISO
times with their offset otherwise. ``scope`` is ``this`` (only that
occurrence of an event that repeats) or ``series``.

A calendar that supports changing or deleting in Home Assistant (a local
calendar, Google) is changed through Home Assistant. A CalDAV calendar
(iCloud) only supports adding there, so it is changed through the CalDAV
connection Home Assistant already holds (calendar_caldav.py). Anything else
is read-only, and says so.

Reading needs the right to read the calendar, changing it the right to
control it. A refusal's message is one of ERROR_CODES, worded by the app.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from functools import partial
import logging
from typing import Any

import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from .calendar_caldav import (
    CalDavEditError,
    EventChange,
    delete_occurrence,
    is_recurring,
    parse_recurrence_id,
    update_event,
)

_LOGGER = logging.getLogger(__name__)

EVENTS_TYPE = "casaui/calendar/events"
CREATE_TYPE = "casaui/calendar/event/create"
UPDATE_TYPE = "casaui/calendar/event/update"
DELETE_TYPE = "casaui/calendar/event/delete"

ERROR_CODES = (
    "not_found",
    "read_only",
    "invalid",
    "event_missing",
    "series_all_day",
    "cannot_connect",
    "unauthorized",
)

# Home Assistant's CalendarEntityFeature.
FEATURE_CREATE = 1
FEATURE_DELETE = 2
FEATURE_UPDATE = 4

MAX_CALENDARS = 30
MAX_RANGE_DAYS = 400

ENTITY_ID = vol.All(str, vol.Match(r"^calendar\.[a-z0-9_]{1,200}$"))
UID = vol.All(str, vol.Length(min=1, max=512))
RECURRENCE_ID = vol.All(str, vol.Length(min=1, max=64))
WHEN = vol.All(str, vol.Length(min=10, max=40))
EVENT = vol.Schema(
    {
        vol.Required("summary"): vol.All(str, vol.Strip, vol.Length(min=1, max=255)),
        vol.Required("start"): WHEN,
        vol.Required("end"): WHEN,
        vol.Required("all_day"): bool,
        vol.Optional("location", default=""): vol.All(str, vol.Strip, vol.Length(max=255)),
        vol.Optional("description", default=""): vol.All(str, vol.Length(max=4000)),
    }
)
SCOPE = vol.In(("this", "series"))


class _Refused(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _component(hass: HomeAssistant) -> Any:
    from homeassistant.components.calendar import DATA_COMPONENT  # noqa: PLC0415

    return hass.data.get(DATA_COMPONENT)


def _entity(hass: HomeAssistant, entity_id: str) -> Any:
    component = _component(hass)
    entity = component.get_entity(entity_id) if component else None
    if entity is None:
        raise _Refused("not_found")
    return entity


def _caldav_calendar(entity: Any) -> Any | None:
    """The CalDAV calendar behind a CalDAV entity, None for any other calendar."""
    platform = getattr(getattr(entity, "platform", None), "platform_name", None)
    calendar = getattr(getattr(entity, "coordinator", None), "calendar", None)
    if platform != "caldav" or calendar is None:
        return None
    return calendar


def _abilities(entity: Any) -> dict[str, Any]:
    features = int(getattr(entity, "supported_features", 0) or 0)
    caldav = _caldav_calendar(entity) is not None
    can_update = bool(features & FEATURE_UPDATE) or caldav
    can_delete = bool(features & FEATURE_DELETE) or caldav
    return {
        "can_create": bool(features & FEATURE_CREATE),
        "can_update": can_update,
        "can_delete": can_delete,
        # What "the whole series" means here: every occurrence (CalDAV), or
        # this one and the ones after it (Home Assistant's own calendars).
        "series": "all" if caldav else "future",
    }


def _color(registry: er.EntityRegistry, entity_id: str) -> str | None:
    entry = registry.async_get(entity_id)
    options = entry.options.get("calendar", {}) if entry else {}
    color = options.get("color") if isinstance(options, dict) else None
    return color if isinstance(color, str) and color.startswith("#") and len(color) <= 9 else None


def _parse_when(value: str, all_day: bool) -> date | datetime:
    try:
        if all_day:
            return date.fromisoformat(value[:10])
        moment = datetime.fromisoformat(value)
    except ValueError as error:
        raise _Refused("invalid") from error
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt_util.get_default_time_zone())
    return dt_util.as_local(moment)


def _change(event: dict[str, Any]) -> EventChange:
    all_day = event["all_day"]
    start = _parse_when(event["start"], all_day)
    end = _parse_when(event["end"], all_day)
    if end <= start:
        if all_day and end == start:
            end = start + timedelta(days=1)
        else:
            raise _Refused("invalid")
    return EventChange(
        summary=event["summary"],
        start=start,
        end=end,
        location=event.get("location", ""),
        description=event.get("description", ""),
    )


def _iso(value: date | datetime) -> str:
    return value.isoformat()


def _event_view(entity_id: str, event: Any) -> dict[str, Any]:
    return {
        "entity_id": entity_id,
        "uid": event.uid,
        "recurrence_id": event.recurrence_id,
        "rrule": event.rrule,
        "summary": event.summary,
        "start": _iso(event.start),
        "end": _iso(event.end),
        "all_day": event.all_day,
        "location": event.location or "",
        "description": event.description or "",
    }


def _allowed(connection: websocket_api.ActiveConnection, entity_id: str, policy: str) -> bool:
    user = connection.user
    return user.is_admin or user.permissions.check_entity(entity_id, policy)


def _fail(connection: websocket_api.ActiveConnection, msg: dict[str, Any], code: str) -> None:
    error = websocket_api.ERR_UNAUTHORIZED if code == "unauthorized" else websocket_api.ERR_HOME_ASSISTANT_ERROR
    connection.send_error(msg["id"], error, code)


@websocket_api.websocket_command(
    {
        vol.Required("type"): EVENTS_TYPE,
        vol.Required("entity_ids"): vol.All([ENTITY_ID], vol.Length(min=1, max=MAX_CALENDARS)),
        vol.Required("start"): WHEN,
        vol.Required("end"): WHEN,
    }
)
@websocket_api.async_response
async def _ws_events(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        start = _parse_when(msg["start"], False)
        end = _parse_when(msg["end"], False)
    except _Refused:
        _fail(connection, msg, "invalid")
        return
    if end <= start or end - start > timedelta(days=MAX_RANGE_DAYS):
        _fail(connection, msg, "invalid")
        return
    registry = er.async_get(hass)
    calendars: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    for entity_id in dict.fromkeys(msg["entity_ids"]):
        if not _allowed(connection, entity_id, POLICY_READ):
            continue
        component = _component(hass)
        entity = component.get_entity(entity_id) if component else None
        if entity is None:
            continue
        state = hass.states.get(entity_id)
        view: dict[str, Any] = {
            "entity_id": entity_id,
            "name": state.name if state is not None else entity_id,
            "color": _color(registry, entity_id),
            **_abilities(entity),
            "available": True,
        }
        if not _allowed(connection, entity_id, POLICY_CONTROL):
            view.update(can_create=False, can_update=False, can_delete=False)
        try:
            found = await entity.async_get_events(hass, start, end)
        except HomeAssistantError as error:
            _LOGGER.debug("The events of %s could not be read: %s", entity_id, error)
            view["available"] = False
            found = []
        calendars.append(view)
        events.extend(_event_view(entity_id, event) for event in found)
    connection.send_result(msg["id"], {"calendars": calendars, "events": events})


async def _caldav_resource(hass: HomeAssistant, calendar: Any, uid: str, near: date | datetime | None) -> Any:
    """The event's resource, by its UID; or among the events around ``near`` when the server cannot look a UID up."""

    def find() -> Any:
        for lookup in ("get_event_by_uid", "event_by_uid"):
            method = getattr(calendar, lookup, None)
            if method is None:
                continue
            try:
                resource = method(uid)
                if not getattr(resource, "data", None):
                    resource.load()
                return resource
            except Exception as error:  # noqa: BLE001 - the library raises its own errors, and requests'
                # Not found (or a server that cannot look a UID up): search around the event below.
                # Anything else (the network, the password) is the server's answer.
                if not isinstance(error, LookupError) and "NotFound" not in type(error).__name__ and "Report" not in type(error).__name__:
                    raise
                _LOGGER.debug("Looking up %s by its UID failed: %s", uid, error)
            break
        if near is None:
            return None
        middle = near if isinstance(near, datetime) else datetime(near.year, near.month, near.day, tzinfo=dt_util.get_default_time_zone())
        for resource in calendar.search(start=middle - timedelta(days=2), end=middle + timedelta(days=2), event=True, expand=False):
            try:
                components = resource.icalendar_instance.walk("VEVENT")
            except Exception:  # noqa: BLE001
                continue
            if any(str(component.get("UID", "")) == uid for component in components):
                return resource
        return None

    try:
        resource = await hass.async_add_executor_job(find)
    except Exception as error:  # noqa: BLE001
        _LOGGER.warning("The CalDAV server could not be reached: %s", error)
        raise _Refused("cannot_connect") from error
    if resource is None:
        raise _Refused("event_missing")
    return resource


def _save(resource: Any) -> None:
    try:
        resource.save(only_this_recurrence=False, increase_seqno=False)
    except TypeError:
        resource.save()


async def _run(hass: HomeAssistant, job: Any) -> None:
    try:
        await hass.async_add_executor_job(job)
    except CalDavEditError as error:
        raise _Refused(error.code) from error
    except Exception as error:  # noqa: BLE001 - the library raises its own errors, and requests'
        _LOGGER.warning("The CalDAV server refused the change: %s", error)
        raise _Refused("cannot_connect") from error


async def _refresh(entity: Any) -> None:
    coordinator = getattr(entity, "coordinator", None)
    if coordinator is not None and hasattr(coordinator, "async_request_refresh"):
        await coordinator.async_request_refresh()


def _ha_event(change: EventChange) -> dict[str, Any]:
    event: dict[str, Any] = {"summary": change.summary, "dtstart": change.start, "dtend": change.end}
    if change.location:
        event["location"] = change.location
    if change.description:
        event["description"] = change.description
    return event


async def _create(hass: HomeAssistant, entity: Any, msg: dict[str, Any]) -> None:
    if not _abilities(entity)["can_create"]:
        raise _Refused("read_only")
    try:
        await entity.async_create_event(**_ha_event(_change(msg["event"])))
    except HomeAssistantError as error:
        _LOGGER.warning("%s refused the new event: %s", entity.entity_id, error)
        raise _Refused("cannot_connect") from error
    await _refresh(entity)


def _original_start(msg: dict[str, Any]) -> date | datetime | None:
    value = msg.get("original_start")
    if not value:
        return None
    return _parse_when(value, len(value) == 10)


async def _update(hass: HomeAssistant, entity: Any, msg: dict[str, Any]) -> None:
    change = _change(msg["event"])
    whole = msg["scope"] == "series"
    features = int(getattr(entity, "supported_features", 0) or 0)
    if features & FEATURE_UPDATE:
        recurrence_id = msg.get("recurrence_id")
        await entity.async_update_event(
            msg["uid"],
            _ha_event(change),
            recurrence_id=recurrence_id,
            recurrence_range="THISANDFUTURE" if whole and recurrence_id else None,
        )
        return
    calendar = _caldav_calendar(entity)
    if calendar is None:
        raise _Refused("read_only")
    recurrence = parse_recurrence_id(msg.get("recurrence_id"))
    original = _original_start(msg)
    resource = await _caldav_resource(hass, calendar, msg["uid"], original or recurrence)
    local = dt_util.get_default_time_zone()

    def job() -> None:
        ical = resource.icalendar_instance
        update_event(ical, change, recurrence=recurrence, whole_series=whole, original_start=original, local=local)
        resource.icalendar_instance = ical
        _save(resource)

    await _run(hass, job)
    await _refresh(entity)


async def _delete(hass: HomeAssistant, entity: Any, msg: dict[str, Any]) -> None:
    whole = msg["scope"] == "series"
    features = int(getattr(entity, "supported_features", 0) or 0)
    if features & FEATURE_DELETE:
        recurrence_id = msg.get("recurrence_id")
        await entity.async_delete_event(
            msg["uid"],
            recurrence_id=recurrence_id,
            recurrence_range="THISANDFUTURE" if whole and recurrence_id else None,
        )
        return
    calendar = _caldav_calendar(entity)
    if calendar is None:
        raise _Refused("read_only")
    recurrence = parse_recurrence_id(msg.get("recurrence_id"))
    resource = await _caldav_resource(hass, calendar, msg["uid"], _original_start(msg) or recurrence)
    local = dt_util.get_default_time_zone()

    def job() -> None:
        ical = resource.icalendar_instance
        if whole or recurrence is None or not is_recurring(ical):
            resource.delete()
            return
        if delete_occurrence(ical, recurrence, local=local):
            resource.icalendar_instance = ical
            _save(resource)
        else:
            resource.delete()

    await _run(hass, job)
    await _refresh(entity)


def _write_command(handler: Any) -> Any:
    @websocket_api.async_response
    async def command(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        if not _allowed(connection, msg["entity_id"], POLICY_CONTROL):
            _fail(connection, msg, "unauthorized")
            return
        try:
            entity = _entity(hass, msg["entity_id"])
            await handler(hass, entity, msg)
        except _Refused as refusal:
            _fail(connection, msg, refusal.code)
            return
        except CalDavEditError as error:
            _fail(connection, msg, error.code)
            return
        except (HomeAssistantError, ValueError) as error:
            _LOGGER.warning("%s refused the change: %s", msg["entity_id"], error)
            _fail(connection, msg, "invalid")
            return
        connection.send_result(msg["id"], {"done": True})

    return command


_ws_create = websocket_api.websocket_command(
    {vol.Required("type"): CREATE_TYPE, vol.Required("entity_id"): ENTITY_ID, vol.Required("event"): EVENT}
)(_write_command(_create))

_ws_update = websocket_api.websocket_command(
    {
        vol.Required("type"): UPDATE_TYPE,
        vol.Required("entity_id"): ENTITY_ID,
        vol.Required("uid"): UID,
        vol.Optional("recurrence_id"): RECURRENCE_ID,
        vol.Required("scope"): SCOPE,
        vol.Optional("original_start"): WHEN,
        vol.Required("event"): EVENT,
    }
)(_write_command(_update))

_ws_delete = websocket_api.websocket_command(
    {
        vol.Required("type"): DELETE_TYPE,
        vol.Required("entity_id"): ENTITY_ID,
        vol.Required("uid"): UID,
        vol.Optional("recurrence_id"): RECURRENCE_ID,
        vol.Required("scope"): SCOPE,
        vol.Optional("original_start"): WHEN,
    }
)(_write_command(_delete))


@callback
def async_register_calendar_ws(hass: HomeAssistant) -> None:
    for command in (_ws_events, _ws_create, _ws_update, _ws_delete):
        websocket_api.async_register_command(hass, command)
