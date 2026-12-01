"""Changing and deleting an event of a CalDAV calendar (iCloud, Nextcloud, Fastmail...).

Home Assistant's CalDAV integration only adds events (its calendars support
CREATE_EVENT and nothing else), so Casa UI changes and deletes them itself,
through the same CalDAV connection the integration opened: the event's
resource is found by its UID, its iCalendar is edited here and written back.

Everything in this module is plain: it takes the resource's parsed
iCalendar (``icalendar.Calendar``) and edits it in place. calendar_ws.py does
the reading and writing, in an executor job.

An event that repeats is one resource: the master VEVENT with its RRULE, and
one VEVENT per occurrence changed on its own (with RECURRENCE-ID).

* One occurrence deleted: an EXDATE on the master (and its own VEVENT gone).
* One occurrence changed: its own VEVENT, a copy of the master's details.
* The whole series changed: the master, moved by as much as the occurrence
  that was edited was moved.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Any

# What an occurrence's own VEVENT does not copy from the master.
_SERIES_ONLY = {"RRULE", "RDATE", "EXDATE", "EXRULE", "DTSTART", "DTEND", "DURATION", "RECURRENCE-ID", "SEQUENCE"}


class CalDavEditError(Exception):
    """A change that cannot be made; ``code`` is what the app words."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class EventChange:
    """The event as the person left it. Dates are a whole day each, the end not included."""

    summary: str
    start: date | datetime
    end: date | datetime
    location: str = ""
    description: str = ""

    @property
    def all_day(self) -> bool:
        return not isinstance(self.start, datetime)


def _is_datetime(value: Any) -> bool:
    return isinstance(value, datetime)


def parse_recurrence_id(value: str | None) -> date | datetime | None:
    """Home Assistant's RECURRENCE-ID text ("2026-12-05", "2026-12-05 10:00:00+02:00", "20261205T080000Z")."""
    if not value:
        return None
    text = value.strip()
    for parse in (
        datetime.fromisoformat,
        lambda raw: datetime.strptime(raw, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC),
        lambda raw: datetime.strptime(raw, "%Y%m%dT%H%M%S"),
        lambda raw: datetime.strptime(raw, "%Y%m%d"),
    ):
        try:
            parsed = parse(text)
        except ValueError:
            continue
        if len(text) in (8, 10) and parsed.hour == parsed.minute == parsed.second == 0:
            return parsed.date()
        return parsed
    raise CalDavEditError("invalid")


def _vevents(calendar: Any) -> list[Any]:
    return [component for component in calendar.subcomponents if getattr(component, "name", "") == "VEVENT"]


def _master(calendar: Any) -> Any | None:
    return next((component for component in _vevents(calendar) if "RECURRENCE-ID" not in component), None)


def _dt(component: Any, key: str) -> Any:
    prop = component.get(key)
    return getattr(prop, "dt", None) if prop is not None else None


def is_recurring(calendar: Any) -> bool:
    master = _master(calendar)
    return master is not None and ("RRULE" in master or "RDATE" in master)


def _same_moment(left: Any, right: Any, local: tzinfo) -> bool:
    if left is None or right is None:
        return False
    if not _is_datetime(left) or not _is_datetime(right):
        left_day = left.date() if _is_datetime(left) else left
        right_day = right.date() if _is_datetime(right) else right
        return left_day == right_day and _is_datetime(left) == _is_datetime(right)

    def aware(value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=local)

    return aware(left) == aware(right)


def _like(reference: Any, value: date | datetime, local: tzinfo) -> date | datetime:
    """``value`` in the same kind as ``reference``: a date, a floating time or a time in its zone."""
    if not _is_datetime(reference):
        return value.date() if _is_datetime(value) else value
    if not _is_datetime(value):
        value = datetime(value.year, value.month, value.day, tzinfo=local)
    if value.tzinfo is None:
        value = value.replace(tzinfo=local)
    if reference.tzinfo is None:
        return value.astimezone(local).replace(tzinfo=None)
    return value.astimezone(reference.tzinfo)


def _override(calendar: Any, recurrence: date | datetime, local: tzinfo) -> Any | None:
    return next(
        (
            component
            for component in _vevents(calendar)
            if "RECURRENCE-ID" in component and _same_moment(_dt(component, "RECURRENCE-ID"), recurrence, local)
        ),
        None,
    )


def _set(component: Any, key: str, value: Any) -> None:
    if key in component:
        del component[key]
    if value not in (None, ""):
        component.add(key, value)


def _stamp(component: Any, now: datetime) -> None:
    _set(component, "DTSTAMP", now)
    _set(component, "LAST-MODIFIED", now)
    sequence = component.get("SEQUENCE")
    _set(component, "SEQUENCE", (int(sequence) if sequence is not None else 0) + 1)


def _write_time(value: date | datetime) -> date | datetime:
    # A time is written in UTC: every server reads it, and no VTIMEZONE is needed.
    return value.astimezone(UTC) if _is_datetime(value) else value


def _apply(component: Any, change: EventChange, start: date | datetime, end: date | datetime, now: datetime) -> None:
    _set(component, "SUMMARY", change.summary)
    _set(component, "LOCATION", change.location)
    _set(component, "DESCRIPTION", change.description)
    if "DURATION" in component:
        del component["DURATION"]
    _set(component, "DTSTART", start)
    _set(component, "DTEND", end)
    _stamp(component, now)


def update_event(
    calendar: Any,
    change: EventChange,
    *,
    recurrence: date | datetime | None,
    whole_series: bool,
    original_start: date | datetime | None,
    local: tzinfo,
    now: datetime | None = None,
) -> None:
    """Edits the resource's iCalendar in place."""
    now = now or datetime.now(UTC)
    master = _master(calendar)
    if recurrence is None or not is_recurring(calendar):
        target = master or (_override(calendar, recurrence, local) if recurrence else None) or next(iter(_vevents(calendar)), None)
        if target is None:
            raise CalDavEditError("event_missing")
        _apply(target, change, _write_time(change.start), _write_time(change.end), now)
        return

    if not whole_series:
        target = _override(calendar, recurrence, local)
        if target is None:
            target = type(master)()
            for key, value in master.items():
                if key not in _SERIES_ONLY:
                    target.add(key, value)
            target.add("RECURRENCE-ID", _like(_dt(master, "DTSTART"), recurrence, local))
            target.add("SEQUENCE", int(master.get("SEQUENCE", 0)))
            calendar.add_component(target)
        _apply(target, change, _write_time(change.start), _write_time(change.end), now)
        return

    master_start = _dt(master, "DTSTART")
    if _is_datetime(master_start) == change.all_day:
        # A series of whole days cannot become a series at an hour, nor the other way round.
        raise CalDavEditError("series_all_day")
    moved_from = original_start if original_start is not None else recurrence
    if change.all_day:
        shift = timedelta(days=(change.start - (moved_from.date() if _is_datetime(moved_from) else moved_from)).days)
        new_start = master_start + shift
        new_end = new_start + (change.end - change.start)
    else:
        start = change.start if change.start.tzinfo else change.start.replace(tzinfo=local)
        origin = _like(start, moved_from, local)
        anchor = master_start if master_start.tzinfo else master_start.replace(tzinfo=local)
        new_start = _like(master_start, anchor + (start - origin), local)
        new_end = new_start + (change.end - change.start)
    _apply(master, change, new_start, new_end, now)


def delete_occurrence(calendar: Any, recurrence: date | datetime, *, local: tzinfo, now: datetime | None = None) -> bool:
    """Deletes one occurrence of a repeating event; False when nothing is left and the resource should go."""
    now = now or datetime.now(UTC)
    own = _override(calendar, recurrence, local)
    if own is not None:
        calendar.subcomponents.remove(own)
    master = _master(calendar)
    if master is None:
        return bool(_vevents(calendar))
    master.add("EXDATE", _like(_dt(master, "DTSTART"), recurrence, local))
    _stamp(master, now)
    return True
