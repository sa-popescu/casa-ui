"""The client log over the websocket: who may report, who may read, what reaches the log.

casaui/client_log/report takes 1 to 20 reports from any signed-in user, writes
each one it accepts to Home Assistant's log under
custom_components.casaui.frontend and answers {accepted, rejected, throttled}.
casaui/client_log/list answers the reports kept since the start, newest first,
to an administrator only: they name the users and the devices of the house.

Three people can sign in: an administrator, Sam (a member of the house) and a
read-only user. WHO_MAY, just below, is the one place that says who may send
what.

What a report may carry, the redaction and the rate limits are tested without
Home Assistant, in tests/python/plain/test_client_reports.py. This file is
about the wiring: the two commands, the log and the people.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
import logging
import time
from typing import Any, cast
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser
from pytest_homeassistant_custom_component.typing import MockHAClientWebSocket, WebSocketGenerator

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

from custom_components.casaui.client_log import DATA_JOURNAL, _ws_client_log_report, async_register_client_log
from custom_components.casaui.client_reports import ClientReportJournal
from custom_components.casaui.const import DOMAIN

ALLOWED = "allowed"
ADMINISTRATOR, MEMBER, READ_ONLY = "administrator", "member", "read-only user"
ROLES = (ADMINISTRATOR, MEMBER, READ_ONLY)

# Who may send what, TODAY: answered (ALLOWED) or the error code of the refusal.
# Reporting is open to everyone who can sign in, a read-only user included: a
# wall tablet reports under whoever is signed in on it.
#
# fmt: off
WHO_MAY: dict[str, tuple[str, str, str]] = {
    # what is asked   administrator  member           read-only user
    "report":        (ALLOWED,       ALLOWED,         ALLOWED),
    "list":          (ALLOWED,       "unauthorized",  "unauthorized"),
}
# fmt: on

# The two commands by the names the app sends (src/services/clientLogProtocol.ts).
REPORT_TYPE = "casaui/client_log/report"
LIST_TYPE = "casaui/client_log/list"
# The logger an administrator filters on, and the one the deploy check sets apart.
FRONTEND_LOGGER = "custom_components.casaui.frontend"
# The integration's own logger for these commands.
COMMANDS_LOGGER = "custom_components.casaui.client_log"

# A reply that does not come within this many seconds fails the test instead of hanging it.
ANSWER_WITHIN = 30

THROTTLED_SAM = "Casa UI error reports from Sam are arriving faster than the rate limit; 20 were dropped"
# What the command itself says of a call with too few or too many reports. Home
# Assistant's schema refuses such a call first, in words of its own.
OWN_REFUSAL = "Send 1 to 20 reports."


# ── The messages ─────────────────────────────────────────────────────────────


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


def said(message: str) -> dict[str, Any]:
    """A valid report with this message and no stack, so its log record is one line."""
    return sample_report(message=message, stack=None)


def twenty() -> list[dict[str, Any]]:
    """As many valid reports as one call may carry."""
    return [said(f"report {number}") for number in range(1, 21)]


def report_call(*reports: Any) -> dict[str, Any]:
    return {"type": REPORT_TYPE, "reports": list(reports)}


LIST: dict[str, Any] = {"type": LIST_TYPE}


def counts(accepted: int = 0, rejected: int = 0, throttled: int = 0) -> dict[str, int]:
    """What became of a call's reports, as the command answers it."""
    return {"accepted": accepted, "rejected": rejected, "throttled": throttled}


async def ask(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, Any]:
    """Sends one message and answers Home Assistant's reply to it."""
    # A copy: the client writes the message's id into what it is given.
    await client.send_json_auto_id(dict(message))
    return await client.receive_json(timeout=ANSWER_WITHIN)


async def answered(client: MockHAClientWebSocket, message: dict[str, Any]) -> Any:
    """What a request was answered with; fails when it was refused."""
    reply = await ask(client, message)
    assert reply["success"], f"refused: {reply['error']}"
    return reply["result"]


async def refused(client: MockHAClientWebSocket, message: dict[str, Any]) -> dict[str, str]:
    """The error a request was refused with, its code and message; fails when it was answered."""
    reply = await ask(client, message)
    assert not reply["success"], f"answered: {reply['result']}"
    return reply["error"]


def outcome(reply: dict[str, Any]) -> str:
    """How a request ended, in the table's words: ALLOWED, or the error code of the refusal."""
    return ALLOWED if reply["success"] else reply["error"]["code"]


# ── The log ──────────────────────────────────────────────────────────────────


def frontend_records(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    """The reports as Home Assistant's log holds them, oldest first."""
    return [record for record in caplog.records if record.name == FRONTEND_LOGGER]


def logged_messages(caplog: pytest.LogCaptureFixture) -> list[str]:
    """What each logged report says after its count; the sample reports all count 2."""
    return [record.getMessage().partition(", x2: ")[2] for record in frontend_records(caplog)]


def throttle_warnings(caplog: pytest.LogCaptureFixture) -> list[str]:
    """What the integration itself warned about while taking reports."""
    return [
        record.getMessage()
        for record in caplog.records
        if record.name == COMMANDS_LOGGER and record.levelno == logging.WARNING
    ]


# ── The commands and the people ──────────────────────────────────────────────


@pytest.fixture
async def client_log(hass: HomeAssistant) -> ClientReportJournal:
    """The two commands and their journal, registered without the config entry.

    What async_setup_entry does for the client log and nothing more. With a
    config entry (`casaui_entry`) the commands are there already; a test takes
    one or the other.
    """
    assert await async_setup_component(hass, "websocket_api", {})
    async_register_client_log(hass)
    return hass.data[DOMAIN][DATA_JOURNAL]


class StillClock:
    """Seconds for the journal's rate limits: they pass only when a test adds to `seconds`."""

    def __init__(self) -> None:
        self.seconds = 1000.0

    def monotonic(self) -> float:
        return self.seconds


@pytest.fixture
def journal_clock(hass: HomeAssistant, client_log: ClientReportJournal) -> StillClock:
    """Puts a journal that reads a clock the test moves where the commands look for theirs.

    The journal async_register_client_log makes reads time.monotonic, and a
    user's allowance grows by one report every ten seconds: on a slow run a
    fourth call could find a report's worth where the test expects none.
    """
    clock = StillClock()
    hass.data[DOMAIN][DATA_JOURNAL] = ClientReportJournal(monotonic=clock.monotonic)
    return clock


def steady_token(hass: HomeAssistant, user: MockUser) -> str:
    """An access token for the user's one session, stamped a minute ago.

    Home Assistant stamps a token with the system clock and refuses one stamped
    more than ten seconds ahead of it. Where that clock steps back and forth
    (the WSL these tests run in on the laptop does, by half a minute), a token
    made just before a step back is refused just after it. A token stamped a
    minute ago is good on both sides of such a step. The devices' websocket
    tests sign in the same way.
    """
    (session,) = user.refresh_tokens.values()
    with patch("time.time", return_value=time.time() - 60):
        return hass.auth.async_create_access_token(session)


@pytest.fixture
def people(
    hass_admin_user: MockUser,
    hass_access_token: str,
    member_user: MockUser,
    member_token: str,
    hass_read_only_user: MockUser,
    hass_read_only_access_token: str,
) -> dict[str, MockUser]:
    """The three who can sign in, by role.

    The three token fixtures are taken for what they do, not for their value:
    each gives its user the session steady_token signs in with.
    """
    return {ADMINISTRATOR: hass_admin_user, MEMBER: member_user, READ_ONLY: hass_read_only_user}


SignIn = Callable[[str], Awaitable[MockHAClientWebSocket]]


@pytest.fixture
def sign_in(hass: HomeAssistant, hass_ws_client: WebSocketGenerator, people: dict[str, MockUser]) -> SignIn:
    """Opens a websocket connection for one of the three: `client = await sign_in(MEMBER)`."""

    async def connect(role: str) -> MockHAClientWebSocket:
        return await hass_ws_client(hass, steady_token(hass, people[role]))

    return connect


@pytest.fixture
async def administrator(client_log: ClientReportJournal, sign_in: SignIn) -> MockHAClientWebSocket:
    """An administrator's connection (the harness's own user, named Mock User), the client log registered."""
    return await sign_in(ADMINISTRATOR)


@pytest.fixture
async def member(client_log: ClientReportJournal, sign_in: SignIn) -> MockHAClientWebSocket:
    """Sam's connection: a member of the house, not an administrator. The client log is registered."""
    return await sign_in(MEMBER)


class RecordingConnection:
    """As much of a websocket connection as the report command uses, kept for the test to read."""

    def __init__(self, user: MockUser) -> None:
        self.user = user
        self.errors: list[tuple[int, str, str]] = []
        self.results: list[tuple[int, Any]] = []

    def send_error(self, msg_id: int, code: str, message: str) -> None:
        self.errors.append((msg_id, code, message))

    def send_result(self, msg_id: int, result: Any = None) -> None:
        self.results.append((msg_id, result))


# ── Who may send what ────────────────────────────────────────────────────────


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("asked", WHO_MAY)
async def test_who_may_report_and_who_may_read_the_reports(
    asked: str, role: str, client_log: ClientReportJournal, sign_in: SignIn
) -> None:
    client = await sign_in(role)

    reply = await ask(client, {"report": report_call(sample_report()), "list": LIST}[asked])

    assert outcome(reply) == WHO_MAY[asked][ROLES.index(role)]


@pytest.mark.parametrize("role", ROLES)
async def test_a_report_is_kept_and_logged_under_whoever_is_signed_in(
    role: str,
    client_log: ClientReportJournal,
    sign_in: SignIn,
    people: dict[str, MockUser],
    caplog: pytest.LogCaptureFixture,
) -> None:
    # The name is whatever Home Assistant holds for that user: Sam for the
    # member, the harness's own for the other two. A user without a name is
    # further down.
    sender = people[role]
    assert sender.name
    client = await sign_in(role)

    result = await answered(client, report_call(said("boom")))

    assert result == counts(accepted=1)
    (kept,) = client_log.recent()["reports"]
    assert (kept["user_id"], kept["user_name"]) == (sender.id, sender.name)
    (record,) = frontend_records(caplog)
    assert record.getMessage().startswith(f"Casa UI crash on {sender.name}, ")


async def test_someone_who_may_not_read_the_reports_is_told_why_and_shown_nothing(
    member: MockHAClientWebSocket,
) -> None:
    await answered(member, report_call(sample_report()))

    reply = await ask(member, LIST)

    assert reply["error"] == {"code": "unauthorized", "message": "Only an administrator can read the Casa UI reports."}
    assert "result" not in reply


# ── A report ─────────────────────────────────────────────────────────────────


async def test_an_accepted_error_is_one_error_record_under_the_frontend_logger(
    member: MockHAClientWebSocket, caplog: pytest.LogCaptureFixture
) -> None:
    result = await answered(member, report_call(sample_report()))

    assert result == counts(accepted=1)
    (record,) = frontend_records(caplog)
    assert record.levelno == logging.ERROR
    assert record.getMessage() == (
        "Casa UI crash on Sam, Chrome 131 / Android 14, 0.1.0-beta.29, /settings/advanced, x2: "
        "TypeError: Cannot read properties of undefined\n"
        "    at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)"
    )


async def test_a_warning_is_logged_as_a_warning_and_names_the_device_before_the_user(
    member: MockHAClientWebSocket, caplog: pytest.LogCaptureFixture
) -> None:
    report = sample_report(level="warning", kind="bridge", message="The connection keeps dropping", stack=None)

    await answered(member, report_call({**report, "device": "Kitchen tablet"}))

    (record,) = frontend_records(caplog)
    assert record.levelno == logging.WARNING
    assert record.getMessage() == (
        "Casa UI bridge on Kitchen tablet (Sam), Chrome 131 / Android 14, 0.1.0-beta.29, /settings/advanced, x2: "
        "The connection keeps dropping"
    )


async def test_a_report_is_redacted_again_before_it_is_logged_or_kept(
    member: MockHAClientWebSocket, client_log: ClientReportJournal, caplog: pytest.LogCaptureFixture
) -> None:
    # A caller of its own, not the app: nothing was redacted before it was sent.
    await answered(member, report_call(said("fetch https://192.0.2.10:8123/api/states failed: token=abc.def")))

    redacted = "fetch /api/states failed: token=[redacted]"
    assert logged_messages(caplog) == [redacted]
    assert [kept["message"] for kept in client_log.recent()["reports"]] == [redacted]


async def test_reports_that_do_not_fit_are_counted_and_the_rest_of_the_call_is_taken(
    member: MockHAClientWebSocket, caplog: pytest.LogCaptureFixture
) -> None:
    call = report_call(said("first"), "not a report", sample_report(level="info"), said("second"))

    result = await answered(member, call)

    assert result == counts(accepted=2, rejected=2)
    assert logged_messages(caplog) == ["first", "second"]


async def test_twenty_reports_in_one_call_are_all_taken(
    member: MockHAClientWebSocket, caplog: pytest.LogCaptureFixture
) -> None:
    result = await answered(member, report_call(*twenty()))

    assert result == counts(accepted=20)
    assert len(frontend_records(caplog)) == 20


# ── A call in the wrong shape ────────────────────────────────────────────────


@pytest.mark.parametrize(
    "message",
    [
        pytest.param({"type": REPORT_TYPE}, id="no reports at all"),
        pytest.param(report_call(), id="an empty list"),
        pytest.param(report_call(*twenty(), said("report 21")), id="21 reports"),
        pytest.param({"type": REPORT_TYPE, "reports": "TypeError: boom"}, id="text for the reports"),
        pytest.param({"type": REPORT_TYPE, "reports": {"0": sample_report()}}, id="an object for the reports"),
        pytest.param({**report_call(sample_report()), "user_id": "someone-else"}, id="a field of its own"),
    ],
)
async def test_a_report_call_in_the_wrong_shape_is_refused_whole(
    message: dict[str, Any],
    member: MockHAClientWebSocket,
    client_log: ClientReportJournal,
    caplog: pytest.LogCaptureFixture,
) -> None:
    error = await refused(member, message)

    assert error["code"] == "invalid_format"
    # Refused by the schema, before the command ran: the command's own check
    # answers the same code, so only the words tell which of the two it was.
    assert error["message"] != OWN_REFUSAL
    # Nothing of it is taken or counted, not even as rejected.
    assert client_log.recent() == {"reports": [], "totals": counts()}
    assert frontend_records(caplog) == []


async def test_a_list_call_that_carries_anything_more_is_refused(administrator: MockHAClientWebSocket) -> None:
    error = await refused(administrator, {**LIST, "limit": 5})

    assert error["code"] == "invalid_format"


@pytest.mark.parametrize(
    "reports",
    [
        pytest.param([], id="an empty list"),
        pytest.param([sample_report()] * 21, id="21 reports"),
        pytest.param("TypeError: boom", id="text for the reports"),
    ],
)
async def test_the_command_counts_the_reports_itself_for_a_caller_that_got_past_the_schema(
    reports: Any, hass: HomeAssistant, client_log: ClientReportJournal, hass_admin_user: MockUser
) -> None:
    # Home Assistant checks the schema before it calls the command, so no
    # websocket message gets this far; the command is called directly.
    connection = RecordingConnection(hass_admin_user)

    _ws_client_log_report(
        hass, cast(websocket_api.ActiveConnection, connection), {"id": 7, "type": REPORT_TYPE, "reports": reports}
    )

    assert connection.errors == [(7, "invalid_format", OWN_REFUSAL)]
    assert connection.results == []
    assert client_log.recent()["totals"] == counts()


# ── Too many ─────────────────────────────────────────────────────────────────


async def test_the_fourth_call_of_twenty_from_one_user_is_throttled_and_the_log_says_so_once(
    member: MockHAClientWebSocket, journal_clock: StillClock, caplog: pytest.LogCaptureFixture
) -> None:
    answers = [await answered(member, report_call(*twenty())) for _call in range(5)]

    assert answers == [counts(accepted=20)] * 3 + [counts(throttled=20)] * 2
    assert len(frontend_records(caplog)) == 60
    # The fifth call was throttled too, and the log does not repeat itself.
    assert throttle_warnings(caplog) == [THROTTLED_SAM]


async def test_ten_minutes_later_a_user_throttled_again_is_mentioned_again(
    member: MockHAClientWebSocket, journal_clock: StillClock, caplog: pytest.LogCaptureFixture
) -> None:
    for _call in range(4):
        await answered(member, report_call(*twenty()))

    # Ten minutes fill Sam's allowance again, and are also how long the log keeps quiet about Sam.
    journal_clock.seconds += 600
    answers = [await answered(member, report_call(*twenty())) for _call in range(4)]

    assert answers == [counts(accepted=20)] * 3 + [counts(throttled=20)]
    assert throttle_warnings(caplog) == [THROTTLED_SAM, THROTTLED_SAM]


async def test_one_user_s_flood_does_not_cost_another_their_report(
    member: MockHAClientWebSocket, administrator: MockHAClientWebSocket, journal_clock: StillClock
) -> None:
    for _call in range(4):
        await answered(member, report_call(*twenty()))

    assert await answered(administrator, report_call(sample_report())) == counts(accepted=1)


async def test_a_sender_without_a_name_is_an_unknown_user_in_the_record_and_an_id_in_the_warning(
    hass: HomeAssistant, client_log: ClientReportJournal, journal_clock: StillClock, caplog: pytest.LogCaptureFixture
) -> None:
    # Home Assistant allows a user without a name. None of the three who sign
    # in here is one, so the command is called directly, as that user.
    connection = RecordingConnection(MockUser(id="user-without-a-name", name=None))

    for call in range(1, 5):
        _ws_client_log_report(
            hass,
            cast(websocket_api.ActiveConnection, connection),
            {"id": call, "type": REPORT_TYPE, "reports": twenty()},
        )

    assert [result for _call, result in connection.results] == [counts(accepted=20)] * 3 + [counts(throttled=20)]
    assert frontend_records(caplog)[0].getMessage().startswith("Casa UI crash on unknown user, ")
    assert throttle_warnings(caplog) == [
        "Casa UI error reports from user-without-a-name are arriving faster than the rate limit; 20 were dropped"
    ]


# ── Reading the reports ──────────────────────────────────────────────────────


async def test_before_anything_is_reported_the_list_is_empty(administrator: MockHAClientWebSocket) -> None:
    assert await answered(administrator, LIST) == {"reports": [], "totals": counts()}


async def test_a_listed_report_is_the_report_with_who_sent_it_and_when(
    member: MockHAClientWebSocket, administrator: MockHAClientWebSocket, people: dict[str, MockUser]
) -> None:
    await answered(member, report_call(sample_report()))

    (listed,) = (await answered(administrator, LIST))["reports"]

    received_at = listed.pop("received_at")
    assert listed == {**sample_report(), "user_id": people[MEMBER].id, "user_name": "Sam"}
    # Home Assistant's own time of arrival, in UTC.
    assert datetime.fromisoformat(received_at).utcoffset() == timedelta(0)


async def test_an_administrator_reads_everyone_s_reports_newest_first_with_the_totals(
    member: MockHAClientWebSocket, administrator: MockHAClientWebSocket, people: dict[str, MockUser]
) -> None:
    await answered(member, report_call(said("first"), sample_report(count=0), said("second")))
    await answered(administrator, report_call(said("third")))

    listing = await answered(administrator, LIST)

    assert [(listed["message"], listed["user_id"]) for listed in listing["reports"]] == [
        ("third", people[ADMINISTRATOR].id),
        ("second", people[MEMBER].id),
        ("first", people[MEMBER].id),
    ]
    assert listing["totals"] == counts(accepted=3, rejected=1)


# ── Inside the config entry ──────────────────────────────────────────────────


async def test_the_config_entry_brings_both_commands(casaui_entry: MockConfigEntry, sign_in: SignIn) -> None:
    member = await sign_in(MEMBER)
    administrator = await sign_in(ADMINISTRATOR)

    result = await answered(member, report_call(said("boom")))
    listing = await answered(administrator, LIST)

    assert result == counts(accepted=1)
    assert [(listed["message"], listed["user_name"]) for listed in listing["reports"]] == [("boom", "Sam")]


async def test_the_reports_outlive_a_reload_of_the_entry(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, sign_in: SignIn
) -> None:
    # The commands and their journal are made once per start of Home Assistant,
    # not once per setup of the entry, so a reload keeps what was reported.
    administrator = await sign_in(ADMINISTRATOR)
    await answered(administrator, report_call(said("before the reload")))

    assert await hass.config_entries.async_reload(casaui_entry.entry_id)
    await hass.async_block_till_done()
    await answered(administrator, report_call(said("after the reload")))

    listing = await answered(administrator, LIST)
    assert [listed["message"] for listed in listing["reports"]] == ["after the reload", "before the reload"]
    assert listing["totals"] == counts(accepted=2)


# ── A known defect ───────────────────────────────────────────────────────────


async def test_today_one_report_with_a_list_for_its_level_costs_the_whole_call(
    member: MockHAClientWebSocket, client_log: ClientReportJournal, caplog: pytest.LogCaptureFixture
) -> None:
    # Known defect, pinned as it is today. A report that does not fit should be
    # counted as rejected and the two good ones taken. But a level (or a kind)
    # that is a list makes validate_report raise TypeError, which nothing here
    # catches (client_reports.py lines 154 and 156): Home Assistant answers
    # "unknown_error" and writes a traceback, and the good reports are lost.
    # The plain suite holds the same defect as an expected failure
    # (test_client_reports.py); fixing it changes both.
    call = report_call(said("first"), sample_report(level=["error"]), said("second"))

    error = await refused(member, call)

    assert error["code"] == "unknown_error"
    assert client_log.recent() == {"reports": [], "totals": counts()}
    assert frontend_records(caplog) == []
    # The traceback in the log: one for every such call, whatever the rate limits say.
    raised = [record.exc_info[0] for record in caplog.records if record.exc_info]
    assert raised == [TypeError]
