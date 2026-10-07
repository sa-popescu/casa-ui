"""The client log without Home Assistant: what a report may carry and how many are taken.

A tablet or a phone that sees Casa UI break sends a few reports. The command is
open to every signed-in user, so client_reports.py trusts nothing the app
claims: each report is checked field by field and redacted again, and it is
taken only while the sender's and the house's rate limits allow it. What is
taken becomes one record of Home Assistant's log and stays in memory for the
administrators.

The app checks and redacts the same way before it sends
(src/services/clientLogProtocol.ts and clientLogRedaction.ts). The sample
report, the refused ones and the redaction strings below are the app's own, so
a change on one side shows on the other.
"""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
from typing import Any

import pytest

from casaui_plain.client_reports import (
    ClientReportJournal,
    InvalidReportError,
    SubmitOutcome,
    TokenBucket,
    log_report,
    redact_text,
    report_size,
    validate_report,
)
from plain_fakes import ADMIN, MEMBER, FakeClock

VALID = "valid"
# What validate_report says of a report it refuses.
NOT_AN_OBJECT = "a report is an object"
WRONG_FIELDS = "a report has exactly the documented fields"
NOT_JSON = "a report is plain JSON"
TOO_LARGE = "a report is at most 4096 bytes"
BAD_LEVEL = "level is error or warning"
BAD_KIND = "kind is not one Casa UI reports"
BAD_MESSAGE = "message is text of at most 500 characters"
EMPTY_MESSAGE = "message is not empty"
BAD_STACK = "stack is null or text of at most 2000 characters"
LONG_STACK = "stack has at most 40 lines"
BAD_VERSION = "version is a build number"
BAD_ROUTE = "route is a path without query or fragment"
BAD_USER_AGENT = "user_agent is a browser family"
BAD_DEVICE = "device is null or text of at most 60 characters"
BAD_COUNT = "count is a whole number from 1 to 100000"
BAD_TIMES = "first_seen and last_seen are ISO 8601 times with a time zone"
TIMES_REVERSED = "first_seen is not after last_seen"

# Who sends: a user's id and name, as Home Assistant knows them.
SAM = (MEMBER.id, "Sam")
ALEX = (ADMIN.id, "Alex")
KIM = ("user-kim", "Kim")
ROBIN = ("user-robin", "Robin")
JO = ("user-jo", "Jo")

# Secrets of the kind the redaction is for, all invented.
JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"
# 43 characters, like the session of a TV relay.
SESSION_ID = "aB3_-" * 8 + "xyz"
FINGERPRINT = "0f" * 32
# 32 characters, like the id of a Casa UI device.
DEVICE_ID = "0123456789abcdef0123456789abcdef"

# Characters JSON writes in more than one way: a quote, a backslash, a line
# break, a tab, two control characters, an accent, an emoji, a line separator.
AWKWARD = "a\"b\\c\n\t\x01\x7fé😀\N{LINE SEPARATOR}/"

LOGGER = logging.getLogger("casaui_plain.tests.client_reports")
# The start of every record below: the sample report, sent from Sam's session.
RECORD_START = "Casa UI crash on Sam, Chrome 131 / Android 14, 0.1.0-beta.29, /settings/advanced, x2: "


def sample_report(**overrides: Any) -> dict[str, Any]:
    """A valid report with the given fields replaced.

    The same report as sampleClientLogReport in src/services/clientLogProtocol.fixture.ts.
    """
    return {
        "level": "error",
        "kind": "crash",
        "message": "TypeError: Cannot read properties of undefined",
        "stack": "at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)",
        "version": "0.1.0-beta.29",
        "route": "/settings/advanced",
        "user_agent": "Chrome 131 / Android 14",
        "device": None,
        "count": 2,
        "first_seen": "2026-09-30T08:00:00.000Z",
        "last_seen": "2026-09-30T08:05:00.000Z",
        **overrides,
    }


def verdict_on(report: Any) -> str:
    """What validate_report says of a report: VALID, or the problem it names."""
    try:
        validate_report(report)
    except InvalidReportError as problem:
        return str(problem)
    return VALID


def verdict(**overrides: Any) -> str:
    """The same for the sample report with these fields."""
    return verdict_on(sample_report(**overrides))


def checked(**overrides: Any) -> dict[str, Any]:
    """The sample report with these fields, as validate_report hands it back."""
    return validate_report(sample_report(**overrides))


def padded_to(size: int) -> dict[str, Any]:
    """The sample report with a stack that brings it to exactly `size` bytes."""
    report = sample_report(stack="")
    missing = size - report_size(report)
    # ț takes two bytes, so fewer characters than a stack may have fill the report.
    report["stack"] = "ț" * (missing // 2) + "x" * (missing % 2)
    return report


def numbered(first: int, last: int) -> list[dict[str, Any]]:
    """Valid reports whose messages count from `first` to `last`."""
    return [sample_report(message=f"report {number}") for number in range(first, last + 1)]


def messages(entries: list[dict[str, Any]]) -> list[str]:
    return [entry["message"] for entry in entries]


def counts(accepted: int = 0, rejected: int = 0, throttled: int = 0) -> dict[str, int]:
    """What became of a call's reports, as the command answers it."""
    return {"accepted": accepted, "rejected": rejected, "throttled": throttled}


def flood(journal: ClientReportJournal, user: tuple[str, str]) -> SubmitOutcome:
    """A hundred valid reports in one go: more than a user's allowance ever holds."""
    return journal.submit(numbered(1, 100), *user)


def kept_entry(**fields: Any) -> dict[str, Any]:
    """The sample report as the journal keeps it, sent from Sam's session unless told otherwise."""
    return {
        **sample_report(),
        "received_at": "2026-03-02T09:00:00+00:00",
        "user_id": MEMBER.id,
        "user_name": "Sam",
        **fields,
    }


def logged(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    """The records log_report wrote through LOGGER, oldest first."""
    return [record for record in caplog.records if record.name == LOGGER.name]


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def journal(clock: FakeClock) -> ClientReportJournal:
    """A journal whose two clocks stand still until the test moves `clock`."""
    return ClientReportJournal(monotonic=clock.monotonic, wall_clock=clock.now)


# ── A report that passes ─────────────────────────────────────────────────────


def test_the_app_s_sample_report_passes_and_comes_back_as_it_was_sent() -> None:
    assert validate_report(sample_report()) == sample_report()


def test_a_report_may_come_without_a_stack_and_with_a_device_label() -> None:
    # The second report the app's own test accepts.
    report = sample_report(stack=None, device="Tabletă bucătărie", level="warning", kind="bridge")

    assert validate_report(report) == report


@pytest.mark.parametrize("level", ["error", "warning"])
@pytest.mark.parametrize("kind", ["crash", "unhandled", "chunk_load", "bridge", "command", "render"])
def test_every_level_and_kind_casa_ui_reports_passes(level: str, kind: str) -> None:
    assert verdict(level=level, kind=kind) == VALID


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"message": "x" * 500}, id="a message of 500 characters"),
        pytest.param({"stack": "x" * 2000}, id="a stack of 2000 characters"),
        pytest.param({"stack": "\n".join(["at f (/a.js:1:1)"] * 40)}, id="a stack of 40 lines"),
        pytest.param({"version": "1" * 40}, id="a version of 40 characters"),
        pytest.param({"version": "1.2.3-rc.4+build_5"}, id="a version with every sign it may have"),
        pytest.param({"route": "/"}, id="the first page"),
        pytest.param({"route": "/" + "a" * 119}, id="a route of 120 characters"),
        pytest.param({"route": "/settings/devices/:id"}, id="a route with an id taken out"),
        pytest.param({"route": "/rooms/living-room_2/:id/v1.0"}, id="a route with every sign it may have"),
        pytest.param({"user_agent": "A" * 80}, id="a user agent of 80 characters"),
        pytest.param(
            {"user_agent": "Home Assistant app / Android 13 (wv)_1.0-beta"},
            id="a user agent with every sign it may have",
        ),
        pytest.param({"device": "x" * 60}, id="a device label of 60 characters"),
        pytest.param({"count": 1}, id="seen once"),
        pytest.param({"count": 100_000}, id="seen 100000 times"),
        pytest.param({"first_seen": "2026-09-30T08:05:00.000Z"}, id="first and last seen at the same moment"),
        pytest.param({"first_seen": "2026-09-30T08:00:00.00000000000000+00:00"}, id="a time of 40 characters"),
    ],
)
def test_a_report_at_the_edge_of_a_limit_still_passes(overrides: dict[str, Any]) -> None:
    assert verdict(**overrides) == VALID


def test_what_comes_back_is_a_report_of_its_own_and_the_one_sent_is_left_alone() -> None:
    sent = sample_report(message="fetch https://192.0.2.10:8123/api/states?since=1 failed")

    answer = validate_report(sent)

    assert answer["message"] == "fetch /api/states failed"
    assert sent["message"] == "fetch https://192.0.2.10:8123/api/states?since=1 failed"


# ── A report that is refused ─────────────────────────────────────────────────


@pytest.mark.parametrize("value", [None, "TypeError: boom", 7, ["level", "kind"], [sample_report()]])
def test_anything_but_an_object_is_refused(value: Any) -> None:
    assert verdict_on(value) == NOT_AN_OBJECT


@pytest.mark.parametrize("field", sorted(sample_report()))
def test_a_report_without_one_of_its_eleven_fields_is_refused(field: str) -> None:
    # stack and device included: without a value they are null, not left out.
    report = sample_report()
    del report[field]

    assert verdict_on(report) == WRONG_FIELDS


def test_a_report_with_one_field_more_is_refused() -> None:
    # The app's example: nothing of the house rides along with a report.
    assert verdict(states={"light.living": "on"}) == WRONG_FIELDS


# Each row changes the sample report in one way. The sixteen reports the app's
# own test refuses (clientLogProtocol.test.ts) are all among them.
REFUSED: list[tuple[str, dict[str, Any], str]] = [
    ("an unknown level", {"level": "info"}, BAD_LEVEL),
    ("a level in capitals", {"level": "ERROR"}, BAD_LEVEL),
    ("no level", {"level": None}, BAD_LEVEL),
    ("an unknown kind", {"kind": "toast"}, BAD_KIND),
    ("no kind", {"kind": None}, BAD_KIND),
    ("a blank message", {"message": "   "}, EMPTY_MESSAGE),
    ("an empty message", {"message": ""}, EMPTY_MESSAGE),
    ("a message of control characters", {"message": "\x00\n\t"}, EMPTY_MESSAGE),
    # An address alone: the redaction leaves nothing of it.
    ("a message with nothing left after redaction", {"message": "https://192.0.2.10:8123"}, EMPTY_MESSAGE),
    ("a message of 501 characters", {"message": "x" * 501}, BAD_MESSAGE),
    ("no message", {"message": None}, BAD_MESSAGE),
    ("a message that is a number", {"message": 404}, BAD_MESSAGE),
    ("a stack of 2001 characters", {"stack": "x" * 2001}, BAD_STACK),
    ("a stack of 41 lines", {"stack": "\n".join(["at f"] * 41)}, LONG_STACK),
    ("a stack given as a list of lines", {"stack": ["at f", "at g"]}, BAD_STACK),
    ("a version with a space", {"version": "0.1 beta"}, BAD_VERSION),
    ("an empty version", {"version": ""}, BAD_VERSION),
    ("a version of 41 characters", {"version": "1" * 41}, BAD_VERSION),
    ("a version that is a number", {"version": 29}, BAD_VERSION),
    ("a route with a query", {"route": "/settings?token=abc"}, BAD_ROUTE),
    # The question mark alone is enough: nothing else here is outside what a route may have.
    ("a route with a question mark", {"route": "/settings?advanced"}, BAD_ROUTE),
    ("a route with a fragment", {"route": "/settings#top"}, BAD_ROUTE),
    ("a relative route", {"route": "settings"}, BAD_ROUTE),
    ("an empty route", {"route": ""}, BAD_ROUTE),
    ("a whole address for a route", {"route": "https://192.0.2.10:8123/settings"}, BAD_ROUTE),
    ("a route with a space", {"route": "/living room"}, BAD_ROUTE),
    ("a route of 121 characters", {"route": "/" + "a" * 120}, BAD_ROUTE),
    ("no route", {"route": None}, BAD_ROUTE),
    ("a raw user agent", {"user_agent": "Mozilla/5.0 (Linux; Android 14)"}, BAD_USER_AGENT),
    ("an empty user agent", {"user_agent": ""}, BAD_USER_AGENT),
    ("a user agent of 81 characters", {"user_agent": "A" * 81}, BAD_USER_AGENT),
    ("no user agent", {"user_agent": None}, BAD_USER_AGENT),
    ("a long device label", {"device": "x" * 61}, BAD_DEVICE),
    ("a device that is a number", {"device": 7}, BAD_DEVICE),
    ("a zero count", {"count": 0}, BAD_COUNT),
    ("a count below zero", {"count": -1}, BAD_COUNT),
    ("a count of 100001", {"count": 100_001}, BAD_COUNT),
    ("a fractional count", {"count": 1.5}, BAD_COUNT),
    ("a count written with a decimal point", {"count": 2.0}, BAD_COUNT),
    ("a count as text", {"count": "2"}, BAD_COUNT),
    # True is 1 for Python, and still not a count.
    ("true for a count", {"count": True}, BAD_COUNT),
    ("no count", {"count": None}, BAD_COUNT),
    ("a time without a zone", {"first_seen": "2026-09-30T08:00:00"}, BAD_TIMES),
    ("a last time without a zone", {"last_seen": "2026-09-30T08:05:00"}, BAD_TIMES),
    ("a date alone", {"first_seen": "2026-09-30"}, BAD_TIMES),
    ("a time in words", {"first_seen": "this morning"}, BAD_TIMES),
    ("an empty time", {"last_seen": ""}, BAD_TIMES),
    ("a time in seconds", {"first_seen": 1790755200}, BAD_TIMES),
    # One digit more than the 40 character time that passes above.
    ("a time of 41 characters", {"first_seen": "2026-09-30T08:00:00.000000000000000+00:00"}, BAD_TIMES),
    ("first seen after last seen", {"first_seen": "2026-09-30T09:00:00.000Z"}, TIMES_REVERSED),
    ("more than 4 KB of UTF-8", {"message": "ș" * 400, "stack": "ț" * 1800}, TOO_LARGE),
]


@pytest.mark.parametrize(
    ("overrides", "problem"), [pytest.param(overrides, problem, id=label) for label, overrides, problem in REFUSED]
)
def test_one_field_outside_its_limits_refuses_the_report(overrides: dict[str, Any], problem: str) -> None:
    assert verdict(**overrides) == problem


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"stack": {"at f", "at g"}}, id="a set"),
        pytest.param({"message": b"TypeError: boom"}, id="bytes"),
        # Half of a surrogate pair is not UTF-8; the app replaces it before it sends.
        pytest.param({"message": "x\ud800y"}, id="half of a surrogate pair"),
    ],
)
def test_a_report_that_cannot_be_written_as_json_is_refused(overrides: dict[str, Any]) -> None:
    assert verdict(**overrides) == NOT_JSON


# Known defect. client_reports.py lines 154 and 156 look the level and the kind
# up in a frozenset, and a list or an object cannot be looked up in one: the
# check raises TypeError, not InvalidReportError. submit() only catches the
# second, so one such report costs the whole call (the websocket suite pins what
# the caller sees, in tests/python/ha/test_client_log_ws.py).
@pytest.mark.xfail(
    strict=True,
    raises=TypeError,
    reason="Known defect: a list or an object for level or kind raises TypeError (client_reports.py:154 and 156)",
)
@pytest.mark.parametrize(
    ("overrides", "problem"),
    [
        pytest.param({"level": ["error"]}, BAD_LEVEL, id="a list for a level"),
        pytest.param({"level": {"error": True}}, BAD_LEVEL, id="an object for a level"),
        pytest.param({"kind": ["crash"]}, BAD_KIND, id="a list for a kind"),
        pytest.param({"kind": {}}, BAD_KIND, id="an object for a kind"),
    ],
)
def test_a_level_or_kind_that_is_a_list_or_an_object_is_refused_like_any_other(
    overrides: dict[str, Any], problem: str
) -> None:
    assert verdict(**overrides) == problem


# Known defect. VERSION_PATTERN, ROUTE_PATTERN and USER_AGENT_PATTERN
# (client_reports.py lines 70 to 73) end in `$`, which in Python also matches
# just before a final line break; the app's same expressions do not. The three
# fields are written to the log as they come, so one report can break its
# record into as many as four lines: after a route that ends in a line break
# the log goes on with a line of its own, ", x2: " and the message.
@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known defect: `$` lets one final line break through in these three fields (client_reports.py:70 to 73)",
)
@pytest.mark.parametrize(
    ("field", "value", "problem"),
    [
        pytest.param("version", "0.1.0-beta.29\n", BAD_VERSION, id="version"),
        pytest.param("route", "/settings/advanced\n", BAD_ROUTE, id="route"),
        pytest.param("user_agent", "Chrome 131 / Android 14\n", BAD_USER_AGENT, id="user_agent"),
    ],
)
def test_a_version_a_route_or_a_user_agent_that_ends_in_a_line_break_is_refused(
    field: str, value: str, problem: str
) -> None:
    assert verdict(**{field: value}) == problem


# ── How large a report is ────────────────────────────────────────────────────


def test_a_report_is_measured_in_utf8_bytes_of_its_compact_json() -> None:
    # The app's JSON.stringify and TextEncoder give the same three numbers.
    assert report_size(sample_report()) == 357
    assert report_size(sample_report(message=AWKWARD)) == 339
    assert report_size(sample_report(device="Tabletă bucătărie")) == 375


def test_a_report_of_exactly_4096_bytes_passes_and_one_byte_more_is_refused() -> None:
    assert verdict_on(padded_to(4096)) == VALID
    assert verdict_on(padded_to(4097)) == TOO_LARGE


# ── What is kept of each text ────────────────────────────────────────────────


def test_a_message_is_redacted_and_put_on_one_line() -> None:
    # The first two are the app's own examples (redactClientMessage).
    assert checked(message="boom\n2026-09-30 10:00:00 ERROR fake")["message"] == "boom 2026-09-30 10:00:00 ERROR fake"
    assert checked(message="\x00\x1b[31m  red  ")["message"] == "[31m red"
    assert checked(message="save failed:\r\n  password=hunter2 next")["message"] == (
        "save failed: password=[redacted] next"
    )
    # The last control character of ASCII, the one after the letters.
    assert checked(message="left\x7fright")["message"] == "left right"


def test_today_the_limits_are_counted_as_sent_and_redaction_can_leave_more() -> None:
    # Known gap, pinned as it is today (client_reports.py lines 160 to 162 and
    # 168 to 174 count before they redact). "[redacted]" is longer than a short
    # secret: 62 lines of "token=a" are 496 characters as sent and 1053 once
    # each has become "token=[redacted]", and a stack line of 1994 characters
    # comes back with 4844. The app's own list of reports skips an entry whose
    # message is over 500 and shows no stack over 2000 (parseEntry in
    # clientLogProtocol.ts), so an administrator sees such a report whole in
    # Home Assistant's log only. The app redacts before it cuts, so it never
    # sends one; a caller of its own can.
    message = checked(message="token=a\n" * 62)["message"]
    stack = checked(stack=" ".join(["state="] * 285))["stack"]

    assert message == " ".join(["token=[redacted]"] * 62)
    assert len(message) == 1053
    assert stack == " ".join(["state=[redacted]"] * 285)
    assert len(stack) == 4844


def test_each_line_of_a_stack_is_redacted_and_trimmed_and_blank_lines_go() -> None:
    stack = (
        "TypeError: boom\r\n"
        "    at render (https://ha.local/casaui_static/assets/index-B8xKq2mZ.js:12:345)\n"
        "\n"
        "  at load (/casaui_static/assets/a.js?v=12:3:4)\n"
    )

    assert checked(stack=stack)["stack"] == (
        "TypeError: boom\n"
        "at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)\n"
        "at load (/casaui_static/assets/a.js:3:4)"
    )


def test_a_token_in_a_stack_costs_the_rest_of_its_own_line_only() -> None:
    stack = "fetch failed: token=abc.def and more\nat load (/a.js:3:4)"

    assert checked(stack=stack)["stack"] == "fetch failed: token=[redacted]\nat load (/a.js:3:4)"


def test_a_stack_is_redacted_line_by_line_and_a_message_as_one_text() -> None:
    # Where it shows: "Bearer" ends one line and its token starts the next. As
    # one text the token goes. Line by line it stays, here and in the app alike
    # (redactClientStack), so neither side takes it out of a stack.
    text = "Authorization: Bearer\nabc.def-ghi"

    assert checked(message=text)["message"] == "Authorization: Bearer [redacted]"
    assert checked(stack=text)["stack"] == "Authorization: Bearer\nabc.def-ghi"


def test_a_stack_of_blank_lines_is_no_stack() -> None:
    assert checked(stack="\n \n")["stack"] is None


def test_blank_lines_do_not_count_towards_the_forty_lines_of_a_stack() -> None:
    # 41 lines as sent, 40 once the blank one is gone. The app counts the lines
    # as sent, so it never sends this stack; a caller of its own could.
    stack = "\n".join(["at f (/a.js:1:1)"] * 20 + [""] + ["at g (/b.js:1:1)"] * 20)

    assert len(checked(stack=stack)["stack"].split("\n")) == 40


def test_a_device_label_is_redacted_and_put_on_one_line() -> None:
    assert checked(device="Kitchen\ttablet token=abc")["device"] == "Kitchen tablet token=[redacted]"


def test_a_blank_device_label_is_no_device() -> None:
    assert checked(device="   ")["device"] is None


def test_the_two_times_are_compared_as_moments_and_come_back_as_they_were_written() -> None:
    # 10:00 three hours ahead of UTC is 07:00 UTC, an hour before 08:00 UTC.
    report = checked(first_seen="2026-09-30T10:00:00+03:00", last_seen="2026-09-30T08:00:00Z")

    assert (report["first_seen"], report["last_seen"]) == ("2026-09-30T10:00:00+03:00", "2026-09-30T08:00:00Z")


# Known gap, pinned as it is today. A time is read with datetime.fromisoformat
# (client_reports.py line 126), which takes more shapes than the one the app
# writes and checks (TIMESTAMP_PATTERN in clientLogProtocol.ts): any single
# character may stand between the date and the time. The time is then kept as
# it was written (lines 214 and 215), so the last row leaves a line break in a
# kept report. It is the one text of a report that is neither held to a
# pattern nor put on one line. It reaches the administrators' list, not the log.
@pytest.mark.parametrize(
    "written",
    [
        pytest.param("2026-09-30 08:00:00+00:00", id="a space between the date and the time"),
        pytest.param("20260930T080000Z", id="no dashes and no colons"),
        pytest.param("2026-09-30\n08:00:00+00:00", id="a line break between the date and the time"),
    ],
)
def test_today_a_time_in_a_shape_the_app_never_writes_passes_and_is_kept_as_written(written: str) -> None:
    assert checked(first_seen=written)["first_seen"] == written


# ── Redaction ────────────────────────────────────────────────────────────────

# The 16 strings of src/services/clientLogRedaction.test.ts (redactClientText),
# in its order and under its four headings. Both sides must give these answers.
SHARED_REDACTIONS: list[tuple[str, str]] = [
    # removes origins, so no remote access host reaches the log
    ("GET https://abc123.ui.nabu.casa/api/states failed", "GET /api/states failed"),
    ("wss://home.duckdns.org:8123/api/websocket closed", "/api/websocket closed"),
    # strips query strings and fragments but keeps a frame's line and column
    (
        "at x (https://ha.local:8123/casaui_static/assets/a.js?v=12:3:4)",
        "at x (/casaui_static/assets/a.js:3:4)",
    ),
    ("/auth/authorize?client_id=x&state=secret failed", "/auth/authorize failed"),
    ("/casaui#access_token=abc&expires_in=1800", "/casaui"),
    ("What? It failed", "What? It failed"),
    # drops everything after token= or code= on its line
    ("callback failed: token=abc.def and more", "callback failed: token=[redacted]"),
    ("oauth code=XYZ123&foo=1", "oauth code=[redacted]"),
    ("refresh_token=zzz", "refresh_token=[redacted]"),
    ("one token=abc\ntwo", "one token=[redacted]\ntwo"),
    # redacts secret assignments, bearer tokens, JWTs and long opaque ids
    ("password=hunter2 next", "password=[redacted] next"),
    ("Authorization: Bearer abc.def-ghi", "Authorization: Bearer [redacted]"),
    (f"jwt {JWT} end", "jwt [redacted] end"),
    (f"/api/casaui/tv/{SESSION_ID}/channels", "/api/casaui/tv/[redacted]/channels"),
    (f"fingerprint {FINGERPRINT}", "fingerprint [redacted]"),
    ("useHaPanelBridgeConnectionLongName", "useHaPanelBridgeConnectionLongName"),
]


@pytest.mark.parametrize(("text", "redacted"), SHARED_REDACTIONS)
def test_text_is_redacted_exactly_as_the_app_redacts_it(text: str, redacted: str) -> None:
    assert redact_text(text) == redacted


@pytest.mark.parametrize("redacted", [redacted for _text, redacted in SHARED_REDACTIONS])
def test_redacting_what_the_app_already_redacted_changes_nothing(redacted: str) -> None:
    # Every report is redacted twice, by the app and here.
    assert redact_text(redacted) == redacted


@pytest.mark.parametrize(
    ("text", "redacted"),
    [
        # An origin, whatever the scheme.
        ("http://192.0.2.10:8123/api/states failed", "/api/states failed"),
        ("ws://192.0.2.10:8123/api/websocket closed", "/api/websocket closed"),
        ("blob:https://192.0.2.10:8123/5f1c failed", "/5f1c failed"),
        ("HTTPS://192.0.2.10/api", "/api"),
        # A secret keeps its name and loses its value, up to the next delimiter.
        ("client_secret=abc&next=1", "client_secret=[redacted]&next=1"),
        ("api_key=abc apikey=def", "api_key=[redacted] apikey=[redacted]"),
        ("authSig=ghi signature=jkl", "authSig=[redacted] signature=[redacted]"),
        # A comma is not a delimiter: it goes with the value.
        ("passwd=hunter2, then nothing", "passwd=[redacted] then nothing"),
        ("oauth state=xyz done", "oauth state=[redacted] done"),
        ("BEARER abc.def", "Bearer [redacted]"),
        # The id of a Casa UI device is long enough to go; one character less stays.
        (f"device {DEVICE_ID} went away", "device [redacted] went away"),
        (f"device {DEVICE_ID[:31]} went away", f"device {DEVICE_ID[:31]} went away"),
        # A long number is no id: an id has digits and letters both.
        (f"sum {'12345678' * 5} overflowed", f"sum {'12345678' * 5} overflowed"),
        # A secret in a sentence of another language, set apart from its words.
        (f"Sesiunea {DEVICE_ID} a expirat", "Sesiunea [redacted] a expirat"),
        ("Cerere întreruptă: Bearer abc.def", "Cerere întreruptă: Bearer [redacted]"),
    ],
)
def test_more_of_what_the_redaction_takes_out(text: str, redacted: str) -> None:
    assert redact_text(text) == redacted


# Known difference between the two sides, pinned as this side behaves today.
# The expressions are the same text, but Python's \w and \b count ș, é or 会 as
# letters and JavaScript's count ASCII only. Where such a letter touches a
# secret the app sees the start of a word and this side sees none, so this side
# leaves the secret in. The two also disagree on two characters as white space.
# The app's answer is next to each row (run in Node 24). Roadmap: decide which
# side is right before changing either; re.ASCII would make this side agree on
# the letters and on the next-line character, not on the byte order mark.
@pytest.mark.parametrize(
    ("text", "kept_today"),
    [
        # The app: "sesiuneș[redacted]"
        (f"sesiuneș{DEVICE_ID}", f"sesiuneș{DEVICE_ID}"),
        # The app: "[redacted]ă"
        (f"{DEVICE_ID}ă", f"{DEVICE_ID}ă"),
        # The app: "会话[redacted]"
        (f"会话{DEVICE_ID}", f"会话{DEVICE_ID}"),
        # The app: "șBearer [redacted]"
        ("șBearer abc.def", "șBearer abc.def"),
        # The app: "jetoné[redacted]". Here only the signature goes, as a long id.
        (f"jetoné{JWT}", "jetonéeyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.[redacted]"),
        # The app: "password=[redacted] next". A next-line character is white space here only.
        ("password=abc\x85def next", "password=[redacted]\x85def next"),
        # The app: "password=[redacted]<BOM>def next". A byte order mark is white space there only.
        ("password=abc\N{ZERO WIDTH NO-BREAK SPACE}def next", "password=[redacted] next"),
    ],
)
def test_today_a_letter_outside_ascii_next_to_a_secret_changes_what_is_redacted(text: str, kept_today: str) -> None:
    assert redact_text(text) == kept_today


# ── The token bucket ─────────────────────────────────────────────────────────


def test_a_bucket_starts_full() -> None:
    bucket = TokenBucket(10, 0.5, now=0.0)

    assert bucket.available(0.0) == 10
    assert bucket.is_full(0.0)


def test_what_is_taken_comes_back_at_the_refill_rate_in_whole_tokens() -> None:
    bucket = TokenBucket(10, 0.5, now=0.0)

    bucket.take(10, 0.0)

    assert bucket.available(0.0) == 0
    # Three quarters of a token, after a second and a half, are not one yet.
    assert bucket.available(1.5) == 0
    assert bucket.available(2.0) == 1
    assert bucket.available(9.0) == 4
    assert not bucket.is_full(9.0)


def test_a_bucket_never_holds_more_than_its_burst() -> None:
    bucket = TokenBucket(10, 0.5, now=0.0)
    bucket.take(3, 0.0)

    assert bucket.available(6.0) == 10
    assert bucket.available(3600.0) == 10
    assert bucket.is_full(3600.0)


def test_taking_more_than_there_is_empties_the_bucket_and_leaves_no_debt() -> None:
    bucket = TokenBucket(10, 0.5, now=0.0)

    bucket.take(25, 0.0)

    assert bucket.available(0.0) == 0
    assert bucket.available(2.0) == 1


def test_a_clock_that_steps_back_adds_nothing() -> None:
    bucket = TokenBucket(10, 0.5, now=100.0)
    bucket.take(10, 100.0)

    assert bucket.available(40.0) == 0


# ── The journal: what is taken ───────────────────────────────────────────────


def test_an_accepted_report_is_kept_with_who_sent_it_and_when(journal: ClientReportJournal) -> None:
    outcome = journal.submit([sample_report()], *SAM)

    # The clock stands at its start: Monday 2026-03-02, 09:00 UTC.
    kept = kept_entry(received_at="2026-03-02T09:00:00+00:00", user_id="user-sam", user_name="Sam")
    assert outcome.accepted == [kept]
    assert journal.recent()["reports"] == [kept]


def test_the_time_a_report_arrived_is_the_wall_clock_s(journal: ClientReportJournal, clock: FakeClock) -> None:
    clock.advance(90)

    outcome = journal.submit([sample_report()], *SAM)

    assert outcome.accepted[0]["received_at"] == "2026-03-02T09:01:30+00:00"


def test_a_journal_given_no_clocks_stamps_a_report_in_utc() -> None:
    outcome = ClientReportJournal().submit([sample_report()], *SAM)

    assert datetime.fromisoformat(outcome.accepted[0]["received_at"]).utcoffset() == timedelta(0)


def test_a_sender_without_a_name_is_kept_without_one(journal: ClientReportJournal) -> None:
    outcome = journal.submit([sample_report()], "user-sam", None)

    assert (outcome.accepted[0]["user_id"], outcome.accepted[0]["user_name"]) == ("user-sam", None)


def test_what_is_kept_is_the_redacted_report(journal: ClientReportJournal) -> None:
    journal.submit([sample_report(message="callback failed: token=abc.def and more")], *SAM)

    assert messages(journal.recent()["reports"]) == ["callback failed: token=[redacted]"]


def test_reports_that_do_not_fit_are_counted_and_the_rest_of_the_call_is_taken(
    journal: ClientReportJournal,
) -> None:
    outcome = journal.submit(
        [sample_report(message="first"), "not a report", sample_report(level="info"), sample_report(message="second")],
        *SAM,
    )

    assert messages(outcome.accepted) == ["first", "second"]
    assert outcome.answer() == counts(accepted=2, rejected=2)


def test_reports_that_do_not_fit_cost_nothing_of_the_allowance(journal: ClientReportJournal) -> None:
    assert journal.submit(["not a report"] * 500, *SAM).answer() == counts(rejected=500)

    assert journal.submit(numbered(1, 60), *SAM).answer() == counts(accepted=60)


# ── The journal: how many ────────────────────────────────────────────────────


def test_the_sixty_first_report_of_one_user_is_throttled(journal: ClientReportJournal) -> None:
    outcome = journal.submit(numbered(1, 61), *SAM)

    assert outcome.answer() == counts(accepted=60, throttled=1)
    # The first sixty are the ones taken.
    assert messages(outcome.accepted) == messages(numbered(1, 60))


def test_one_user_s_flood_costs_the_house_the_sixty_taken_and_no_more(journal: ClientReportJournal) -> None:
    # Three hundred sent, sixty taken: the other 180 of the house's 240 are still there.
    for _call in range(3):
        flood(journal, SAM)

    answers = [journal.submit(numbered(1, 60), *user).answer() for user in (ALEX, KIM, ROBIN)]

    assert answers == [counts(accepted=60)] * 3


def test_a_user_who_spent_their_allowance_gets_no_new_one_when_someone_else_reports(
    journal: ClientReportJournal,
) -> None:
    # The journal forgets the users whose allowance is full again, and only those.
    journal.submit(numbered(1, 60), *SAM)
    journal.submit(numbered(1, 1), *ALEX)

    assert journal.submit(numbered(1, 1), *SAM).answer() == counts(throttled=1)


def test_a_throttled_sender_s_reports_are_still_checked_one_by_one(journal: ClientReportJournal) -> None:
    # Today every report is checked before the allowance is looked at
    # (client_reports.py lines 293 to 301), so what does not fit is counted as
    # rejected even when nothing more is taken. Known weakness of that order:
    # the rate limits do not limit the checking, and the check for long ids
    # (line 98) can take a tenth of a second on one long line. Looking at the
    # allowance first would change this answer.
    flood(journal, SAM)

    assert journal.submit(["not a report", sample_report()], *SAM).answer() == counts(rejected=1, throttled=1)


def test_a_user_s_allowance_comes_back_at_six_a_minute(journal: ClientReportJournal, clock: FakeClock) -> None:
    journal.submit(numbered(1, 60), *SAM)

    clock.advance(60)
    after_a_minute = journal.submit(numbered(1, 10), *SAM).answer()
    # Ten minutes fill it again; an hour does not fill it any further.
    clock.advance(3600)
    after_an_hour = journal.submit(numbered(1, 61), *SAM).answer()

    assert after_a_minute == counts(accepted=6, throttled=4)
    assert after_an_hour == counts(accepted=60, throttled=1)


def test_the_house_takes_240_at_once_whoever_sends_them(journal: ClientReportJournal) -> None:
    answers = [journal.submit(numbered(1, 60), *user).answer() for user in (SAM, ALEX, KIM, ROBIN)]
    # Jo has sent nothing so far, but the house's allowance is spent.
    jo_s = journal.submit(numbered(1, 1), *JO).answer()

    assert answers == [counts(accepted=60)] * 4
    assert jo_s == counts(throttled=1)


def test_the_house_s_allowance_comes_back_at_thirty_a_minute(journal: ClientReportJournal, clock: FakeClock) -> None:
    for user in (SAM, ALEX, KIM, ROBIN):
        journal.submit(numbered(1, 60), *user)

    clock.advance(60)

    assert journal.submit(numbered(1, 40), *JO).answer() == counts(accepted=30, throttled=10)


def test_what_the_house_s_limit_stopped_costs_the_sender_nothing_of_their_own(
    journal: ClientReportJournal, clock: FakeClock
) -> None:
    for user in (SAM, ALEX, KIM, ROBIN):
        journal.submit(numbered(1, 60), *user)

    stopped = journal.submit(numbered(1, 60), *JO).answer()
    # Eight minutes fill the house's allowance again. They would give Jo back
    # only 48 of their own, had the sixty the house stopped been taken from it.
    clock.advance(480)
    later = journal.submit(numbered(1, 60), *JO).answer()

    assert stopped == counts(throttled=60)
    assert later == counts(accepted=60)


# ── The journal: when the log should say that a user is throttled ────────────


def test_a_call_within_the_limits_asks_for_no_notice(journal: ClientReportJournal) -> None:
    assert journal.submit(numbered(1, 60), *SAM).throttle_notice is False


def test_a_throttled_user_is_mentioned_once_in_ten_minutes(journal: ClientReportJournal, clock: FakeClock) -> None:
    first = flood(journal, SAM)
    clock.advance(599)
    a_second_short = flood(journal, SAM)
    clock.advance(1)
    ten_minutes_later = flood(journal, SAM)

    # All three were throttled; only the first and the last ask for the notice.
    assert min(first.throttled, a_second_short.throttled, ten_minutes_later.throttled) > 0
    assert (first.throttle_notice, a_second_short.throttle_notice, ten_minutes_later.throttle_notice) == (
        True,
        False,
        True,
    )


def test_each_throttled_user_is_mentioned_on_their_own(journal: ClientReportJournal) -> None:
    assert flood(journal, SAM).throttle_notice is True
    assert flood(journal, ALEX).throttle_notice is True
    assert flood(journal, SAM).throttle_notice is False


def test_a_user_the_house_s_limit_stopped_is_mentioned_like_one_who_sent_too_many(
    journal: ClientReportJournal,
) -> None:
    # Today the notice does not tell the two apart: Jo sent one report.
    for user in (SAM, ALEX, KIM, ROBIN):
        journal.submit(numbered(1, 60), *user)

    assert journal.submit(numbered(1, 1), *JO).throttle_notice is True


# ── The journal: what an administrator reads ─────────────────────────────────


def test_a_journal_nothing_was_sent_to_is_empty(journal: ClientReportJournal) -> None:
    assert journal.recent() == {"reports": [], "totals": counts()}


def test_the_list_is_newest_first_also_within_one_call(journal: ClientReportJournal, clock: FakeClock) -> None:
    journal.submit(numbered(1, 2), *SAM)
    clock.advance(30)
    journal.submit(numbered(3, 4), *ALEX)

    assert messages(journal.recent()["reports"]) == ["report 4", "report 3", "report 2", "report 1"]


def test_the_list_keeps_the_last_200_reports_and_the_totals_count_them_all(journal: ClientReportJournal) -> None:
    for index, user in enumerate((SAM, ALEX, KIM, ROBIN)):
        journal.submit(numbered(index * 60 + 1, index * 60 + 60), *user)

    recent = journal.recent()

    assert messages(recent["reports"]) == [f"report {number}" for number in range(240, 40, -1)]
    assert recent["totals"] == counts(accepted=240)


def test_a_journal_can_be_told_to_keep_fewer(clock: FakeClock) -> None:
    journal = ClientReportJournal(monotonic=clock.monotonic, wall_clock=clock.now, recent_limit=3)

    journal.submit(numbered(1, 5), *SAM)

    assert messages(journal.recent()["reports"]) == ["report 5", "report 4", "report 3"]


def test_the_totals_add_up_over_the_calls_since_the_start(journal: ClientReportJournal) -> None:
    journal.submit([*numbered(1, 50), "not a report"], *SAM)
    journal.submit([*numbered(51, 70), sample_report(count=0), sample_report(kind="toast")], *SAM)

    assert journal.recent()["totals"] == counts(accepted=60, rejected=3, throttled=10)


def test_what_the_list_hands_out_is_a_copy(journal: ClientReportJournal) -> None:
    journal.submit([sample_report()], *SAM)
    handed_out = journal.recent()

    handed_out["reports"][0]["message"] = "changed by the reader"
    handed_out["reports"].clear()
    handed_out["totals"]["accepted"] = 99

    assert messages(journal.recent()["reports"]) == ["TypeError: Cannot read properties of undefined"]
    assert journal.recent()["totals"] == counts(accepted=1)


# ── The log record ───────────────────────────────────────────────────────────


def test_a_report_is_one_record_with_its_stack_indented_below(caplog: pytest.LogCaptureFixture) -> None:
    log_report(LOGGER, kept_entry(stack="TypeError: boom\nat render (/a.js:12:345)\nat load (/b.js:3:4)"))

    (record,) = logged(caplog)
    assert record.getMessage() == (
        RECORD_START + "TypeError: Cannot read properties of undefined\n"
        "    TypeError: boom\n"
        "    at render (/a.js:12:345)\n"
        "    at load (/b.js:3:4)"
    )


def test_a_report_without_a_stack_is_one_line(caplog: pytest.LogCaptureFixture) -> None:
    log_report(LOGGER, kept_entry(stack=None))

    (record,) = logged(caplog)
    assert record.getMessage() == RECORD_START + "TypeError: Cannot read properties of undefined"


@pytest.mark.parametrize(("level", "logged_as"), [("error", logging.ERROR), ("warning", logging.WARNING)])
def test_an_error_is_logged_as_an_error_and_a_warning_as_a_warning(
    level: str, logged_as: int, caplog: pytest.LogCaptureFixture
) -> None:
    log_report(LOGGER, kept_entry(level=level))

    (record,) = logged(caplog)
    assert record.levelno == logged_as


@pytest.mark.parametrize(
    ("device", "user_name", "origin"),
    [
        (None, "Sam", "Sam"),
        ("Kitchen tablet", "Sam", "Kitchen tablet (Sam)"),
        (None, None, "unknown user"),
        (None, "", "unknown user"),
        ("Kitchen tablet", None, "Kitchen tablet (unknown user)"),
    ],
)
def test_the_record_names_the_device_and_whose_session_it_was(
    device: str | None, user_name: str | None, origin: str, caplog: pytest.LogCaptureFixture
) -> None:
    log_report(LOGGER, kept_entry(device=device, user_name=user_name, kind="bridge", count=17, stack=None))

    (record,) = logged(caplog)
    assert record.getMessage() == (
        f"Casa UI bridge on {origin}, Chrome 131 / Android 14, 0.1.0-beta.29, /settings/advanced, x17: "
        "TypeError: Cannot read properties of undefined"
    )


def test_a_stack_line_dressed_as_a_log_record_stays_indented_under_its_report(
    journal: ClientReportJournal, caplog: pytest.LogCaptureFixture
) -> None:
    forged = "2026-09-30 10:00:00.000 ERROR (MainThread) [homeassistant.core] Something else broke"
    outcome = journal.submit([sample_report(message=f"boom\n{forged}", stack=f"TypeError: boom\n{forged}")], *SAM)

    log_report(LOGGER, outcome.accepted[0])

    (record,) = logged(caplog)
    assert record.getMessage().split("\n") == [
        f"{RECORD_START}boom {forged}",
        "    TypeError: boom",
        f"    {forged}",
    ]
