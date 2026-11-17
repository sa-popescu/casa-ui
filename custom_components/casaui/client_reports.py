"""Casa UI's client error reports, without Home Assistant.

A wall tablet or a phone that sees Casa UI break sends a small batch of
reports through ``casaui/client_log/report`` (client_log.py wires this module
into Home Assistant). A report is what one device saw, already deduplicated
and redacted by the app (src/services/clientLogCollector.ts)::

    {
      "level": "error" | "warning",
      "kind": "crash" | "unhandled" | "chunk_load" | "bridge" | "command" | "render",
      "message": str,              # 1-500 characters, one line
      "stack": str | None,         # at most 2000 characters and 40 lines
      "version": str,              # the Casa UI build, e.g. 0.1.0-beta.28
      "route": str,                # the page, a path without query or fragment
      "user_agent": str,           # the browser family, e.g. "Chrome 131 / Android 14"
      "device": str | None,        # a device label, when the app knows one
      "count": int,                # how many times it happened, 1-100000
      "first_seen": str,           # ISO 8601 with a time zone
      "last_seen": str,
    }

The command is open to every signed-in user, so nothing the app claims is
trusted: every report is checked again, redacted again, and taken only while
the sender's and the house's rate limits allow it. A report that does not fit
is dropped on its own and counted, so one bad report never costs the batch.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import logging
import re
import time
from typing import Any

MAX_REPORTS_PER_CALL = 20
# UTF-8 bytes of the report's compact JSON; the app aims below this.
MAX_REPORT_BYTES = 4096
RECENT_LIMIT = 200

LEVELS = frozenset({"error", "warning"})
KINDS = frozenset({"crash", "unhandled", "chunk_load", "bridge", "command", "render"})
REPORT_KEYS = frozenset(
    {
        "level",
        "kind",
        "message",
        "stack",
        "version",
        "route",
        "user_agent",
        "device",
        "count",
        "first_seen",
        "last_seen",
    }
)

MAX_MESSAGE_CHARS = 500
MAX_STACK_CHARS = 2000
MAX_STACK_LINES = 40
MAX_DEVICE_CHARS = 60
MAX_TIMESTAMP_CHARS = 40
MAX_COUNT = 100_000

# \Z, not $: in Python $ also matches just before a final line break, and
# these three are written to the log as they come.
VERSION_PATTERN = re.compile(r"^[0-9A-Za-z.+_-]{1,40}\Z")
# A path only: the app strips the query and the fragment and replaces ids with ":id".
ROUTE_PATTERN = re.compile(r"^/[A-Za-z0-9/_:.-]{0,119}\Z")
USER_AGENT_PATTERN = re.compile(r"^[A-Za-z0-9 ./_()-]{1,80}\Z")

# Per signed-in user and for the whole house, in reports. A device with a
# broken build sends a handful every few minutes; these only stop a flood.
USER_BURST = 60
USER_REFILL_PER_SECOND = 0.1  # 6 a minute
HOUSE_BURST = 240
HOUSE_REFILL_PER_SECOND = 0.5  # 30 a minute
# A throttled user is mentioned in the log at most this often.
THROTTLE_NOTICE_INTERVAL_SECONDS = 600.0

_CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")
_URL_ORIGIN = re.compile(r"\b(?:https?|wss?|blob:https?)://[^/\s)\"'<>]+", re.IGNORECASE)
# A query string or a fragment that carries key=value pairs, up to the next
# delimiter; a stack frame's ":line:column" after it is kept.
_QUERY = re.compile(r"[?#](?=[\w.%-]+=)[^\s)\"'<>]*?(:\d+:\d+)?(?=[\s)\"'<>]|$)")
# Whatever follows a token or a code is dropped up to the end of the line.
_TOKEN_OR_CODE = re.compile(r"\b(\w*(?:token|code))=[^\n]*", re.IGNORECASE)
_SECRET_ASSIGNMENT = re.compile(
    r"\b(\w*(?:password|passwd|secret|api_?key|auth_?sig|signature|state))=[^\s&#\"'<>]*",
    re.IGNORECASE,
)
_BEARER = re.compile(r"\bbearer\s+[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
_JWT = re.compile(r"\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*")
# Session ids, fingerprints, device ids: long runs with letters and digits.
# What is redacted is what this expression matches:
#   \b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b
# It is not run as written: its two lookaheads read the rest of a run again at
# every word boundary, so a long run of short words ("a-a-a-...") took time
# with the square of its length, and twenty such reports held Home Assistant
# for over a second. _redact_opaque_ids finds the same matches in one pass.
_ID_RUN = re.compile(r"[A-Za-z0-9_-]{32,}")
_MIN_ID_CHARS = 32
_ASCII_DIGITS = frozenset("0123456789")
_ASCII_LETTERS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")


def _is_word_character(character: str) -> bool:
    """What the expression's \b calls a word character."""
    return character == "_" or character.isalnum()


def _redact_opaque_ids(text: str) -> str:
    def is_boundary(index: int) -> bool:
        before = index > 0 and _is_word_character(text[index - 1])
        after = index < len(text) and _is_word_character(text[index])
        return before != after

    pieces: list[str] = []
    kept_from = 0
    for run in _ID_RUN.finditer(text):
        run_start, run_end = run.span()
        # A run holds at most one match: from its first word boundary to its last.
        start = next((index for index in range(run_start, run_end) if is_boundary(index)), None)
        if start is None:
            continue
        end = next((index for index in range(run_end, start, -1) if is_boundary(index)), None)
        if end is None or end - start < _MIN_ID_CHARS:
            continue
        rest = text[start:run_end]
        # The digit may also be the character right after the run (a digit of
        # another script is no part of the run, yet \d takes it).
        has_digit = any(character in _ASCII_DIGITS for character in rest) or (
            run_end < len(text) and text[run_end].isdecimal()
        )
        if not has_digit or not any(character in _ASCII_LETTERS for character in rest):
            continue
        pieces.append(text[kept_from:start])
        pieces.append("[redacted]")
        kept_from = end
    pieces.append(text[kept_from:])
    return "".join(pieces)


def redact_text(text: str) -> str:
    """The same redaction the app applies, done again on this side.

    Origins go (a remote access host names the house), then query strings and
    fragments with parameters, everything after ``token=`` or ``code=`` on its
    line, other secret assignments, bearer tokens, JWTs and long opaque ids.
    """
    text = _URL_ORIGIN.sub("", text)
    text = _QUERY.sub(lambda match: match.group(1) or "", text)
    text = _TOKEN_OR_CODE.sub(lambda match: f"{match.group(1)}=[redacted]", text)
    text = _SECRET_ASSIGNMENT.sub(lambda match: f"{match.group(1)}=[redacted]", text)
    text = _BEARER.sub("Bearer [redacted]", text)
    text = _JWT.sub("[redacted]", text)
    return _redact_opaque_ids(text)


def _one_line(text: str) -> str:
    """No control characters: a report cannot start a line of its own in the log."""
    return " ".join(_CONTROL_CHARACTERS.sub(" ", text).split())


def _parse_timestamp(value: Any) -> datetime | None:
    if not isinstance(value, str) or not 0 < len(value) <= MAX_TIMESTAMP_CHARS:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def report_size(report: dict[str, Any]) -> int:
    """UTF-8 bytes of the compact JSON, as the app measures it."""
    return len(json.dumps(report, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


class InvalidReportError(ValueError):
    """One report does not have the shape of a Casa UI client report."""


def validate_report(value: Any) -> dict[str, Any]:
    """The report, checked field by field and redacted, or InvalidReportError."""
    if not isinstance(value, dict):
        raise InvalidReportError("a report is an object")
    if set(value) != REPORT_KEYS:
        raise InvalidReportError("a report has exactly the documented fields")
    try:
        size = report_size(value)
    except (TypeError, ValueError) as error:
        raise InvalidReportError("a report is plain JSON") from error
    if size > MAX_REPORT_BYTES:
        raise InvalidReportError(f"a report is at most {MAX_REPORT_BYTES} bytes")

    # Text first: a list or an object cannot be looked up in a set at all.
    if not isinstance(value["level"], str) or value["level"] not in LEVELS:
        raise InvalidReportError("level is error or warning")
    if not isinstance(value["kind"], str) or value["kind"] not in KINDS:
        raise InvalidReportError("kind is not one Casa UI reports")

    message = value["message"]
    if not isinstance(message, str) or len(message) > MAX_MESSAGE_CHARS:
        raise InvalidReportError(f"message is text of at most {MAX_MESSAGE_CHARS} characters")
    message = _one_line(redact_text(message))
    if not message:
        raise InvalidReportError("message is not empty")

    stack = value["stack"]
    if stack is not None:
        if not isinstance(stack, str) or len(stack) > MAX_STACK_CHARS:
            raise InvalidReportError(f"stack is null or text of at most {MAX_STACK_CHARS} characters")
        lines = [_one_line(redact_text(line)) for line in stack.splitlines()]
        lines = [line for line in lines if line]
        if len(lines) > MAX_STACK_LINES:
            raise InvalidReportError(f"stack has at most {MAX_STACK_LINES} lines")
        stack = "\n".join(lines) or None

    version = value["version"]
    if not isinstance(version, str) or not VERSION_PATTERN.match(version):
        raise InvalidReportError("version is a build number")
    route = value["route"]
    if not isinstance(route, str) or not ROUTE_PATTERN.match(route):
        raise InvalidReportError("route is a path without query or fragment")
    user_agent = value["user_agent"]
    if not isinstance(user_agent, str) or not USER_AGENT_PATTERN.match(user_agent):
        raise InvalidReportError("user_agent is a browser family")

    device = value["device"]
    if device is not None:
        if not isinstance(device, str) or len(device) > MAX_DEVICE_CHARS:
            raise InvalidReportError(f"device is null or text of at most {MAX_DEVICE_CHARS} characters")
        device = _one_line(redact_text(device)) or None

    count = value["count"]
    # bool is an int in Python; true is not a count.
    if not isinstance(count, int) or isinstance(count, bool) or not 1 <= count <= MAX_COUNT:
        raise InvalidReportError(f"count is a whole number from 1 to {MAX_COUNT}")

    first_seen = _parse_timestamp(value["first_seen"])
    last_seen = _parse_timestamp(value["last_seen"])
    if first_seen is None or last_seen is None:
        raise InvalidReportError("first_seen and last_seen are ISO 8601 times with a time zone")
    if first_seen > last_seen:
        raise InvalidReportError("first_seen is not after last_seen")

    return {
        "level": value["level"],
        "kind": value["kind"],
        "message": message,
        "stack": stack,
        "version": version,
        "route": route,
        "user_agent": user_agent,
        "device": device,
        "count": count,
        "first_seen": value["first_seen"],
        "last_seen": value["last_seen"],
    }


class TokenBucket:
    """Up to ``burst`` at once, refilled at ``refill_per_second``."""

    def __init__(self, burst: int, refill_per_second: float, now: float) -> None:
        self._burst = float(burst)
        self._refill_per_second = refill_per_second
        self._tokens = float(burst)
        self._updated = now

    def available(self, now: float) -> int:
        elapsed = max(0.0, now - self._updated)
        self._tokens = min(self._burst, self._tokens + elapsed * self._refill_per_second)
        self._updated = now
        return int(self._tokens)

    def take(self, amount: int, now: float) -> None:
        self.available(now)
        self._tokens = max(0.0, self._tokens - amount)

    def is_full(self, now: float) -> bool:
        return self.available(now) >= int(self._burst)


@dataclass
class SubmitOutcome:
    """What became of one call's reports."""

    accepted: list[dict[str, Any]] = field(default_factory=list)
    rejected: int = 0
    throttled: int = 0
    # Set when the sender's throttling should be mentioned in the log.
    throttle_notice: bool = False

    def answer(self) -> dict[str, int]:
        return {"accepted": len(self.accepted), "rejected": self.rejected, "throttled": self.throttled}


class ClientReportJournal:
    """Checks, rate-limits and keeps the most recent client reports in memory.

    Nothing is written to disk: the reports go to Home Assistant's log, and
    this list only serves the administrators' view until the next restart.
    """

    def __init__(
        self,
        *,
        monotonic: Callable[[], float] = time.monotonic,
        wall_clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        recent_limit: int = RECENT_LIMIT,
    ) -> None:
        self._monotonic = monotonic
        self._wall_clock = wall_clock
        self._recent: deque[dict[str, Any]] = deque(maxlen=recent_limit)
        self._house_bucket = TokenBucket(HOUSE_BURST, HOUSE_REFILL_PER_SECOND, monotonic())
        self._user_buckets: dict[str, TokenBucket] = {}
        self._last_throttle_notice: dict[str, float] = {}
        self._totals = {"accepted": 0, "rejected": 0, "throttled": 0}

    def _user_bucket(self, user_id: str, now: float) -> TokenBucket:
        # Full buckets carry no state worth keeping; dropping them keeps the
        # map as small as the number of users currently reporting.
        for other_id in [key for key, bucket in self._user_buckets.items() if key != user_id and bucket.is_full(now)]:
            del self._user_buckets[other_id]
        bucket = self._user_buckets.get(user_id)
        if bucket is None:
            bucket = TokenBucket(USER_BURST, USER_REFILL_PER_SECOND, now)
            self._user_buckets[user_id] = bucket
        return bucket

    def submit(self, reports: Iterable[Any], user_id: str, user_name: str | None) -> SubmitOutcome:
        """Takes what fits; the caller logs ``outcome.accepted``."""
        outcome = SubmitOutcome()
        valid: list[dict[str, Any]] = []
        for report in reports:
            try:
                valid.append(validate_report(report))
            except InvalidReportError:
                outcome.rejected += 1

        now = self._monotonic()
        user_bucket = self._user_bucket(user_id, now)
        allowed = min(len(valid), user_bucket.available(now), self._house_bucket.available(now))
        user_bucket.take(allowed, now)
        self._house_bucket.take(allowed, now)
        outcome.throttled = len(valid) - allowed

        received_at = self._wall_clock().isoformat()
        for report in valid[:allowed]:
            entry = {**report, "received_at": received_at, "user_id": user_id, "user_name": user_name}
            self._recent.append(entry)
            outcome.accepted.append(entry)

        if outcome.throttled:
            last_notice = self._last_throttle_notice.get(user_id)
            if last_notice is None or now - last_notice >= THROTTLE_NOTICE_INTERVAL_SECONDS:
                self._last_throttle_notice[user_id] = now
                outcome.throttle_notice = True

        self._totals["accepted"] += len(outcome.accepted)
        self._totals["rejected"] += outcome.rejected
        self._totals["throttled"] += outcome.throttled
        return outcome

    def recent(self) -> dict[str, Any]:
        """The kept reports, newest first, and what happened since the start."""
        return {"reports": [dict(entry) for entry in reversed(self._recent)], "totals": dict(self._totals)}


def log_report(logger: logging.Logger, entry: dict[str, Any]) -> None:
    """One report as one record, so it shows in Settings > System > Logs.

    The stack follows on indented lines: no line of it can pass for a log
    record of its own.
    """
    level = logging.ERROR if entry["level"] == "error" else logging.WARNING
    user_name = entry["user_name"] or "unknown user"
    origin = f"{entry['device']} ({user_name})" if entry["device"] else user_name
    stack = entry["stack"]
    stack_text = "\n" + "\n".join(f"    {line}" for line in stack.splitlines()) if stack else ""
    logger.log(
        level,
        "Casa UI %s on %s, %s, %s, %s, x%d: %s%s",
        entry["kind"],
        origin,
        entry["user_agent"],
        entry["version"],
        entry["route"],
        entry["count"],
        entry["message"],
        stack_text,
    )
