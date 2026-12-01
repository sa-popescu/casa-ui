"""The calendars in the app: events with their ids, and adding, changing, deleting one.

Home Assistant's CalDAV calendars (iCloud) only support adding, so Casa UI
changes and deletes their events over the CalDAV connection itself
(calendar_caldav.py). Here a calendar of the "caldav" platform holds its
events in FakeDavCalendar, which stands for the caldav library's calendar
the same way the integration's coordinator holds it; a "local" calendar
supports every change in Home Assistant, and one of another platform only
reads.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest

icalendar = pytest.importorskip("icalendar")

from pytest_homeassistant_custom_component.common import MockModule, MockPlatform, mock_integration, mock_platform
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from homeassistant.components.calendar import CalendarEntity, CalendarEntityFeature, CalendarEvent
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component

from custom_components.casaui.calendar_caldav import (
    CalDavEditError,
    EventChange,
    delete_occurrence,
    parse_recurrence_id,
    update_event,
)
from custom_components.casaui.calendar_ws import async_register_calendar_ws

BUCHAREST = ZoneInfo("Europe/Bucharest")


def ics(*vevents: str) -> str:
    body = "".join(f"BEGIN:VEVENT\r\n{vevent.strip()}\r\nEND:VEVENT\r\n" for vevent in vevents)
    return f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\n{body}END:VCALENDAR\r\n"


SINGLE = ics("UID:single\r\nDTSTAMP:20261201T000000Z\r\nDTSTART:20261208T080000Z\r\nDTEND:20261208T083000Z\r\nSUMMARY:Dentist")
WEEKLY = ics(
    "UID:weekly\r\nDTSTAMP:20261201T000000Z\r\nDTSTART;TZID=Europe/Bucharest:20261202T180000\r\n"
    "DTEND;TZID=Europe/Bucharest:20261202T190000\r\nRRULE:FREQ=WEEKLY\r\nSUMMARY:Înot"
)
BIRTHDAY = ics("UID:birthday\r\nDTSTAMP:20261201T000000Z\r\nDTSTART;VALUE=DATE:20261205\r\nDTEND;VALUE=DATE:20261206\r\nRRULE:FREQ=YEARLY\r\nSUMMARY:Tudor")


def parsed(text: str) -> Any:
    return icalendar.Calendar.from_ical(text)


def vevents(calendar: Any) -> list[Any]:
    return list(calendar.walk("VEVENT"))


# --- calendar_caldav.py, plain -------------------------------------------------


def test_reads_home_assistants_recurrence_ids() -> None:
    assert parse_recurrence_id("2026-12-05") == date(2026, 12, 5)
    assert parse_recurrence_id("20261205") == date(2026, 12, 5)
    assert parse_recurrence_id("2026-12-09 18:00:00+02:00") == datetime(2026, 12, 9, 16, tzinfo=UTC)
    assert parse_recurrence_id("20261209T160000Z") == datetime(2026, 12, 9, 16, tzinfo=UTC)
    assert parse_recurrence_id(None) is None
    with pytest.raises(CalDavEditError):
        parse_recurrence_id("Tuesday")


def test_changes_an_event_that_does_not_repeat() -> None:
    calendar = parsed(SINGLE)
    change = EventChange("Dentist Tudor", datetime(2026, 12, 8, 11, tzinfo=BUCHAREST), datetime(2026, 12, 8, 12, tzinfo=BUCHAREST), "Clinica")
    update_event(calendar, change, recurrence=None, whole_series=False, original_start=None, local=BUCHAREST)
    [event] = vevents(calendar)
    assert str(event["SUMMARY"]) == "Dentist Tudor"
    assert str(event["LOCATION"]) == "Clinica"
    assert event["DTSTART"].dt == datetime(2026, 12, 8, 9, tzinfo=UTC)
    assert event["DTEND"].dt == datetime(2026, 12, 8, 10, tzinfo=UTC)
    assert int(event["SEQUENCE"]) == 1


def test_changes_one_occurrence_on_its_own() -> None:
    calendar = parsed(WEEKLY)
    occurrence = parse_recurrence_id("2026-12-09 18:00:00+02:00")
    change = EventChange("Înot (mai târziu)", datetime(2026, 12, 9, 19, tzinfo=BUCHAREST), datetime(2026, 12, 9, 20, tzinfo=BUCHAREST))
    update_event(calendar, change, recurrence=occurrence, whole_series=False, original_start=None, local=BUCHAREST)
    master, own = vevents(calendar)
    assert "RRULE" in master and str(master["SUMMARY"]) == "Înot"
    assert own["RECURRENCE-ID"].dt == datetime(2026, 12, 9, 18, tzinfo=BUCHAREST)
    assert "RRULE" not in own
    assert str(own["SUMMARY"]) == "Înot (mai târziu)"
    assert own["DTSTART"].dt == datetime(2026, 12, 9, 17, tzinfo=UTC)

    # The same occurrence changed again changes its own VEVENT, not a second one.
    again = EventChange("Înot", datetime(2026, 12, 9, 19, 30, tzinfo=BUCHAREST), datetime(2026, 12, 9, 20, tzinfo=BUCHAREST))
    update_event(calendar, again, recurrence=occurrence, whole_series=False, original_start=None, local=BUCHAREST)
    assert len(vevents(calendar)) == 2


def test_moves_the_whole_series_by_as_much_as_the_occurrence_moved() -> None:
    calendar = parsed(WEEKLY)
    occurrence = parse_recurrence_id("2026-12-16 18:00:00+02:00")
    change = EventChange("Înot", datetime(2026, 12, 16, 18, 30, tzinfo=BUCHAREST), datetime(2026, 12, 16, 20, tzinfo=BUCHAREST))
    update_event(calendar, change, recurrence=occurrence, whole_series=True, original_start=occurrence, local=BUCHAREST)
    [master] = vevents(calendar)
    assert master["DTSTART"].dt == datetime(2026, 12, 2, 18, 30, tzinfo=BUCHAREST)
    assert master["DTEND"].dt == datetime(2026, 12, 2, 20, tzinfo=BUCHAREST)
    assert "RRULE" in master


def test_a_series_keeps_whole_days_or_hours() -> None:
    calendar = parsed(BIRTHDAY)
    change = EventChange("Tudor", datetime(2026, 12, 5, 10, tzinfo=BUCHAREST), datetime(2026, 12, 5, 11, tzinfo=BUCHAREST))
    with pytest.raises(CalDavEditError) as refusal:
        update_event(calendar, change, recurrence=date(2026, 12, 5), whole_series=True, original_start=None, local=BUCHAREST)
    assert refusal.value.code == "series_all_day"


def test_deletes_one_occurrence_with_an_exdate() -> None:
    calendar = parsed(WEEKLY)
    occurrence = parse_recurrence_id("2026-12-09 18:00:00+02:00")
    update_event(
        calendar,
        EventChange("x", datetime(2026, 12, 9, 19, tzinfo=BUCHAREST), datetime(2026, 12, 9, 20, tzinfo=BUCHAREST)),
        recurrence=occurrence,
        whole_series=False,
        original_start=None,
        local=BUCHAREST,
    )
    assert delete_occurrence(calendar, occurrence, local=BUCHAREST) is True
    [master] = vevents(calendar)
    exdates = master["EXDATE"]
    assert [moment.dt for moment in exdates.dts] == [datetime(2026, 12, 9, 18, tzinfo=BUCHAREST)]


def test_deletes_one_whole_day_occurrence_with_a_date() -> None:
    calendar = parsed(BIRTHDAY)
    assert delete_occurrence(calendar, date(2027, 12, 5), local=BUCHAREST) is True
    [master] = vevents(calendar)
    assert [moment.dt for moment in master["EXDATE"].dts] == [date(2027, 12, 5)]


# --- calendar_ws.py, inside Home Assistant ------------------------------------


class FakeResource:
    """Stands for the caldav library's Event: its iCalendar, saved and deleted on the fake server."""

    def __init__(self, server: FakeDavCalendar, text: str) -> None:
        self.server = server
        self.data = text
        self._ical = parsed(text)

    @property
    def icalendar_instance(self) -> Any:
        return self._ical

    @icalendar_instance.setter
    def icalendar_instance(self, value: Any) -> None:
        self._ical = value

    @property
    def uid(self) -> str:
        return str(vevents(self._ical)[0]["UID"])

    def save(self, **_: Any) -> None:
        if self.server.offline:
            raise ConnectionError("offline")
        self.data = self._ical.to_ical().decode()
        self.server.saved.append(self.uid)

    def delete(self) -> None:
        if self.server.offline:
            raise ConnectionError("offline")
        self.server.resources.remove(self)
        self.server.deleted.append(self.uid)


class FakeDavCalendar:
    def __init__(self, *texts: str) -> None:
        self.resources = [FakeResource(self, text) for text in texts]
        self.saved: list[str] = []
        self.deleted: list[str] = []
        self.offline = False

    def get_event_by_uid(self, uid: str) -> FakeResource:
        if self.offline:
            raise ConnectionError("offline")
        for resource in self.resources:
            if resource.uid == uid:
                return resource
        raise LookupError(uid)

    def search(self, **_: Any) -> list[FakeResource]:
        return list(self.resources)


class FakeCoordinator:
    def __init__(self, calendar: FakeDavCalendar) -> None:
        self.calendar = calendar
        self.refreshed = 0

    async def async_request_refresh(self) -> None:
        self.refreshed += 1


class DavEntity(CalendarEntity):
    """Like the CalDAV integration's entity: adding only, its events read from the server."""

    _attr_supported_features = CalendarEntityFeature.CREATE_EVENT
    _attr_has_entity_name = False

    def __init__(self, name: str, calendar: FakeDavCalendar) -> None:
        self._attr_name = name
        self._attr_unique_id = name
        self.coordinator = FakeCoordinator(calendar)
        self.created: list[dict[str, Any]] = []

    @property
    def event(self) -> CalendarEvent | None:
        return None

    async def async_get_events(self, hass: HomeAssistant, start_date: datetime, end_date: datetime) -> list[CalendarEvent]:
        found = []
        for resource in self.coordinator.calendar.resources:
            for vevent in vevents(resource.icalendar_instance):
                found.append(
                    CalendarEvent(
                        summary=str(vevent["SUMMARY"]),
                        start=vevent["DTSTART"].dt,
                        end=vevent["DTEND"].dt,
                        uid=str(vevent["UID"]),
                        rrule=vevent["RRULE"].to_ical().decode() if "RRULE" in vevent else None,
                    )
                )
        return found

    async def async_create_event(self, **kwargs: Any) -> None:
        self.created.append(kwargs)


class LocalEntity(CalendarEntity):
    """A calendar Home Assistant changes and deletes in by itself."""

    _attr_supported_features = (
        CalendarEntityFeature.CREATE_EVENT | CalendarEntityFeature.UPDATE_EVENT | CalendarEntityFeature.DELETE_EVENT
    )
    _attr_name = "Local"
    _attr_unique_id = "local"

    def __init__(self) -> None:
        self.calls: list[tuple[str, Any, ...]] = []

    @property
    def event(self) -> CalendarEvent | None:
        return None

    async def async_get_events(self, hass: HomeAssistant, start_date: datetime, end_date: datetime) -> list[CalendarEvent]:
        return [CalendarEvent(summary="Gunoi", start=date(2026, 12, 3), end=date(2026, 12, 4), uid="g1")]

    async def async_update_event(self, uid: str, event: dict[str, Any], recurrence_id: str | None = None, recurrence_range: str | None = None) -> None:
        self.calls.append(("update", uid, event, recurrence_id, recurrence_range))

    async def async_delete_event(self, uid: str, recurrence_id: str | None = None, recurrence_range: str | None = None) -> None:
        self.calls.append(("delete", uid, recurrence_id, recurrence_range))


class ReadOnlyEntity(CalendarEntity):
    _attr_name = "Zile libere"
    _attr_unique_id = "holidays"

    @property
    def event(self) -> CalendarEvent | None:
        return None

    async def async_get_events(self, hass: HomeAssistant, start_date: datetime, end_date: datetime) -> list[CalendarEvent]:
        return [CalendarEvent(summary="Crăciun", start=date(2026, 12, 25), end=date(2026, 12, 26), uid="xmas")]


@pytest.fixture
async def calendars(hass: HomeAssistant) -> dict[str, Any]:
    await hass.config.async_set_time_zone("Europe/Bucharest")
    family = FakeDavCalendar(SINGLE, WEEKLY)
    entities = {"dav": DavEntity("Popescu family", family), "local": LocalEntity(), "holidays": ReadOnlyEntity()}

    def platform(name: str, entity: CalendarEntity) -> None:
        async def setup(hass: HomeAssistant, config: Any, add_entities: Any, discovery_info: Any = None) -> None:
            add_entities([entity])

        mock_integration(hass, MockModule(name))
        mock_platform(hass, f"{name}.calendar", MockPlatform(async_setup_platform=setup))

    platform("caldav", entities["dav"])
    platform("local_calendar", entities["local"])
    platform("holiday", entities["holidays"])
    assert await async_setup_component(
        hass, "calendar", {"calendar": [{"platform": "caldav"}, {"platform": "local_calendar"}, {"platform": "holiday"}]}
    )
    await hass.async_block_till_done()
    registry = er.async_get(hass)
    registry.async_update_entity_options("calendar.popescu_family", "calendar", {"color": "#E63B7A"})
    async_register_calendar_ws(hass)
    return {**entities, "server": family}


async def ask(client: Any, message: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(message)
    return await client.receive_json(timeout=30)


EVENT = {"summary": "Dentist", "start": "2026-12-08T09:00:00.000Z", "end": "2026-12-08T09:30:00.000Z", "all_day": False}


async def test_lists_the_events_with_their_ids_colours_and_abilities(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, calendars: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass)
    reply = await ask(
        client,
        {
            "type": "casaui/calendar/events",
            "entity_ids": ["calendar.popescu_family", "calendar.local", "calendar.zile_libere", "calendar.missing"],
            "start": "2026-12-01T00:00:00+02:00",
            "end": "2026-12-08T00:00:00+02:00",
        },
    )
    assert reply["success"], reply
    by_id = {calendar["entity_id"]: calendar for calendar in reply["result"]["calendars"]}
    expected = {"color": "#E63B7A", "can_create": True, "can_update": True, "can_delete": True, "series": "all"}
    assert {key: by_id["calendar.popescu_family"][key] for key in expected} == expected
    assert by_id["calendar.local"]["series"] == "future"
    assert (by_id["calendar.zile_libere"]["can_update"], by_id["calendar.zile_libere"]["can_delete"]) == (False, False)
    assert "calendar.missing" not in by_id
    uids = {event["uid"] for event in reply["result"]["events"]}
    assert uids == {"single", "weekly", "g1", "xmas"}


async def test_changes_and_deletes_an_icloud_event_over_caldav(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, calendars: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass)
    server: FakeDavCalendar = calendars["server"]
    reply = await ask(
        client,
        {"type": "casaui/calendar/event/update", "entity_id": "calendar.popescu_family", "uid": "single", "scope": "this", "event": {**EVENT, "summary": "Dentist Tudor"}},
    )
    assert reply["success"], reply
    assert server.saved == ["single"]
    assert "SUMMARY:Dentist Tudor" in server.resources[0].data
    assert calendars["dav"].coordinator.refreshed == 1

    reply = await ask(
        client,
        {
            "type": "casaui/calendar/event/delete",
            "entity_id": "calendar.popescu_family",
            "uid": "weekly",
            "scope": "this",
            "recurrence_id": "2026-12-09 18:00:00+02:00",
        },
    )
    assert reply["success"], reply
    assert server.saved == ["single", "weekly"] and server.deleted == []
    assert "EXDATE" in server.resources[1].data

    reply = await ask(client, {"type": "casaui/calendar/event/delete", "entity_id": "calendar.popescu_family", "uid": "weekly", "scope": "series"})
    assert reply["success"], reply
    assert server.deleted == ["weekly"]


async def test_says_why_a_change_did_not_happen(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, calendars: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass)
    server: FakeDavCalendar = calendars["server"]
    base = {"type": "casaui/calendar/event/delete", "scope": "this"}
    cases = [
        ({**base, "entity_id": "calendar.zile_libere", "uid": "xmas"}, "read_only"),
        ({**base, "entity_id": "calendar.nowhere", "uid": "x"}, "not_found"),
        ({**base, "entity_id": "calendar.popescu_family", "uid": "gone"}, "event_missing"),
    ]
    for message, code in cases:
        reply = await ask(client, message)
        assert not reply["success"] and reply["error"]["message"] == code, (message, reply)

    reply = await ask(
        client,
        {"type": "casaui/calendar/event/update", "entity_id": "calendar.popescu_family", "uid": "single", "scope": "this", "event": {**EVENT, "end": EVENT["start"]}},
    )
    assert reply["error"]["message"] == "invalid"

    server.offline = True
    reply = await ask(client, {**base, "entity_id": "calendar.popescu_family", "uid": "single"})
    assert reply["error"]["message"] == "cannot_connect"


async def test_adds_to_any_calendar_that_takes_new_events(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, calendars: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass)
    reply = await ask(
        client,
        {"type": "casaui/calendar/event/create", "entity_id": "calendar.popescu_family", "event": {"summary": "Vacanță", "start": "2026-12-24", "end": "2026-12-27", "all_day": True, "location": "Sinaia"}},
    )
    assert reply["success"], reply
    assert calendars["dav"].created == [
        {"summary": "Vacanță", "dtstart": date(2026, 12, 24), "dtend": date(2026, 12, 27), "location": "Sinaia"}
    ]
    reply = await ask(client, {"type": "casaui/calendar/event/create", "entity_id": "calendar.zile_libere", "event": EVENT})
    assert reply["error"]["message"] == "read_only"


async def test_a_local_calendar_is_changed_through_home_assistant(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, calendars: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass)
    reply = await ask(
        client,
        {"type": "casaui/calendar/event/update", "entity_id": "calendar.local", "uid": "g1", "scope": "series", "recurrence_id": "20261203", "event": EVENT},
    )
    assert reply["success"], reply
    reply = await ask(client, {"type": "casaui/calendar/event/delete", "entity_id": "calendar.local", "uid": "g1", "scope": "this"})
    assert reply["success"], reply
    update, delete = calendars["local"].calls
    assert update[0:2] == ("update", "g1") and update[3:] == ("20261203", "THISANDFUTURE")
    assert update[2]["dtstart"] == datetime(2026, 12, 8, 11, tzinfo=ZoneInfo("Europe/Bucharest"))
    assert delete == ("delete", "g1", None, None)


async def test_a_read_only_user_cannot_change_a_calendar(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, calendars: dict[str, Any], hass_read_only_access_token: str
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await ask(client, {"type": "casaui/calendar/event/delete", "entity_id": "calendar.popescu_family", "uid": "single", "scope": "this"})
    assert reply["error"]["message"] == "unauthorized"
    assert calendars["server"].deleted == []
    reply = await ask(
        client,
        {"type": "casaui/calendar/events", "entity_ids": ["calendar.popescu_family"], "start": "2026-12-01T00:00:00Z", "end": "2026-12-08T00:00:00Z"},
    )
    assert reply["success"] and reply["result"]["calendars"][0]["can_delete"] is False
