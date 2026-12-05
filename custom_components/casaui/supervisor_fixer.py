"""The supervisor's fixer: one problem at a time, from the log to a checked fix.

supervisor.py hands every look's observations to these functions; nothing here
needs Home Assistant, so every rule is tested on any machine
(tests/python/plain/test_supervisor_fixer.py).

A problem ("issue") is an error in Home Assistant's log (the same first line
is the same issue, however often it repeats), an integration entry that keeps
failing, or an open repair. Each look says which issues are still happening.
The fixer then:

1. picks the one issue most worth fixing that is still happening and has not
   been tried too often (passing network blips only once they persist);
2. asks the AI (an ai_task entity) for ONE action from an allow-list, showing
   it the error, the YAML around what the error names, the house's entries
   and add-ons, and what was already tried;
3. lets supervisor.py apply it (every change keeps a way back: a file backup,
   a re-enable), and
4. a few looks later checks whether the issue stopped: fixed, or tried again
   with another action, at most MAX_ATTEMPTS times, then left to a person.

The owner can also ask (Settings > System > Supervisor, or "Fix with AI" on
the log page): the AI then reads the question with every problem in the log
right now, warnings too, answers it, and works on the problems the question
is about, up to ASK_ISSUES of them, with the same actions (ask_plan,
ask_instructions, parse_ask).

What the AI may do, and nothing else:

* none / mute: nothing can be done from here (a device out of power) or the
  message is harmless; it is not asked about again.
* reload_entry, reload_yaml (a YAML domain, or all), restart_addon.
* disable_entity: an entity no automation, script or Casa UI page uses.
* edit_config: replace one exact excerpt of a YAML file it was shown, under
  Home Assistant's configuration check (supervisor.py puts the file back when
  the check finds a new error).

Nothing is ever deleted.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
import re
from typing import Any

# One issue gets at most this many AI fixes; then a person is told.
MAX_ATTEMPTS = 2
# After a fix, the issue must stay quiet this long to count as fixed.
VERIFY_AFTER = timedelta(minutes=15)
# An issue is only worth a question while it is still happening.
STILL_HAPPENING = timedelta(minutes=15)
# A network blip (a device or a cloud out of reach) is asked about only once
# it has been happening on this many looks (about half an hour).
BLIP_LOOKS = 6
# After "none", the same issue is asked about again only after this long.
ADVICE_QUIET = timedelta(hours=24)
# Changes (edits, disabled entities) the AI may make per day, all issues.
CHANGES_PER_DAY = 10
MAX_ISSUES = 300
# What the AI is shown of the configuration around the problem.
SNIPPET_RADIUS = 12
SNIPPET_BLOCK_LINES = 80
SNIPPETS_CHARS = 7000
MAX_EDIT_CHARS = 4000

STATUSES = ("watching", "fixing", "fixed", "advised", "gave_up", "muted")

NETWORK_BLIPS = re.compile(
    r"network unreachable|host is unreachable|device unreachable|unable to connect|"
    r"timeout while contacting dns|timed out|connection refused|cannot connect to host|"
    r"temporary failure in name resolution|name or service not known|max retries exceeded|"
    r"connect call failed|error communicating|failed to communicate",
    re.IGNORECASE,
)

ACTIONS = ("none", "mute", "reload_entry", "reload_yaml", "restart_addon", "disable_entity", "edit_config")
CHANGES = ("disable_entity", "edit_config")
# YAML domains reload_yaml may reload; "all" is homeassistant.reload_all.
RELOAD_DOMAINS = (
    "all",
    "automation",
    "script",
    "scene",
    "template",
    "group",
    "input_boolean",
    "input_button",
    "input_datetime",
    "input_number",
    "input_select",
    "input_text",
    "timer",
    "counter",
    "schedule",
    "zone",
    "person",
    "rest",
    "command_line",
    "homeassistant",
)
# Integrations the AI never reloads (a reload would stop the supervisor
# itself, or Home Assistant's own plumbing).
NEVER_TOUCH = frozenset({"casaui", "hassio", "backup", "cloud", "homeassistant", "mcp_server"})
# Entities a person watches or that something outside Home Assistant's own
# references may play (a camera cast to the TV): never disabled.
NEVER_DISABLE = frozenset(
    {
        "camera", "media_player", "alarm_control_panel", "lock", "climate", "cover", "person", "zone",
        "automation", "script", "ai_task", "siren", "water_heater", "vacuum", "valve",
    }
)

# A lookahead, so "stream.camera.x" still yields camera.x.
ENTITY_ID = re.compile(r"(?=\b([a-z_]{2,32})\.([a-z0-9_]{1,200})\b)")
DEVICE_ID = re.compile(r"\b[0-9a-f]{32}\b")
ENTITY_DOMAINS = frozenset(
    {
        "alarm_control_panel", "automation", "binary_sensor", "button", "calendar", "camera", "climate", "cover",
        "device_tracker", "event", "fan", "humidifier", "image", "input_boolean", "input_button", "input_datetime",
        "input_number", "input_select", "input_text", "lawn_mower", "light", "lock", "media_player", "number",
        "person", "remote", "scene", "script", "select", "sensor", "siren", "switch", "text", "time", "timer",
        "todo", "update", "vacuum", "valve", "water_heater", "weather", "zone", "counter", "schedule", "ai_task",
    }
)


def _parse(value: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None


@dataclass(frozen=True)
class Observation:
    """One problem as one look saw it."""

    key: str
    # "log", "entry" or "repair".
    kind: str
    subject: str
    message: str
    detail: str | None = None
    # Is it happening now (a log error whose count grew, an entry still
    # failing, a repair still open)?
    active: bool = True
    # A log error's count, for the next look to compare.
    count: int | None = None
    entry_id: str | None = None
    logger: str | None = None
    # A log line's level: WARNING issues are only looked at when the owner asks.
    level: str | None = None


def is_blip(text: str) -> bool:
    return bool(NETWORK_BLIPS.search(text))


def observe(issues: dict[str, dict[str, Any]], observations: Iterable[Observation], now: datetime) -> None:
    """Brings every issue up to date with this look."""
    stamp = now.isoformat()
    for item in observations:
        issue = issues.get(item.key)
        if issue is None:
            issue = {
                "key": item.key,
                "kind": item.kind,
                "subject": item.subject[:200],
                "status": "watching",
                "first_seen": stamp,
                "looks": 0,
                "attempts": [],
            }
            issues[item.key] = issue
            active = True
        elif item.kind == "log":
            previous = issue.get("count")
            active = item.count is None or not isinstance(previous, int) or item.count > previous
        else:
            active = item.active
        issue["message"] = item.message[:600]
        issue["detail"] = (item.detail or "")[:1500] or None
        issue["blip"] = is_blip(f"{item.message}\n{item.detail or ''}")
        if item.count is not None:
            issue["count"] = item.count
        if item.entry_id:
            issue["entry_id"] = item.entry_id
        if item.logger:
            issue["logger"] = item.logger
        if item.level:
            issue["level"] = item.level
        if issue.pop("settle", False) and item.kind == "log":
            # The first look after a fix can still count errors logged while
            # the fix was being applied: it sets the new baseline only.
            active = False
        if active:
            issue["last_active"] = stamp
            issue["looks"] = int(issue.get("looks") or 0) + 1
    # Keep the newest when there are too many.
    if len(issues) > MAX_ISSUES:
        oldest = sorted(issues.values(), key=lambda issue: str(issue.get("last_active") or issue.get("first_seen")))
        for issue in oldest[: len(issues) - MAX_ISSUES]:
            issues.pop(issue["key"], None)


def _active_since(issue: Mapping[str, Any], moment: datetime) -> bool:
    last = _parse(issue.get("last_active"))
    return last is not None and last > moment


@dataclass(frozen=True)
class Verdict:
    key: str
    # "fixed": quiet since the fix; "retry": not fixed, another try comes;
    # "gave_up": not fixed after MAX_ATTEMPTS, a person must look.
    outcome: str
    issue: Mapping[str, Any]


def verify(issues: dict[str, dict[str, Any]], now: datetime) -> list[Verdict]:
    """Judges the fixes whose wait is over, and reopens what came back."""
    verdicts = []
    for issue in issues.values():
        status = issue.get("status")
        if status == "fixing":
            acted = _parse(issue.get("acted_at"))
            if acted is None or now - acted < VERIFY_AFTER:
                continue
            attempts = issue.setdefault("attempts", [])
            if _active_since(issue, acted):
                if attempts:
                    attempts[-1]["result"] = "failed"
                if len(attempts) >= MAX_ATTEMPTS:
                    issue["status"] = "gave_up"
                    verdicts.append(Verdict(issue["key"], "gave_up", issue))
                else:
                    issue["status"] = "watching"
                    verdicts.append(Verdict(issue["key"], "retry", issue))
            else:
                if attempts:
                    attempts[-1]["result"] = "fixed"
                issue["status"] = "fixed"
                issue["fixed_at"] = now.isoformat()
                verdicts.append(Verdict(issue["key"], "fixed", issue))
        elif status == "fixed":
            fixed = _parse(issue.get("fixed_at"))
            if fixed is not None and _active_since(issue, fixed):
                # It came back: watched again, its earlier tries remembered.
                issue["status"] = "watching"
        elif status in ("advised", "gave_up"):
            since = _parse(issue.get("advised_at") or issue.get("acted_at"))
            if since is not None and now - since >= ADVICE_QUIET:
                issue["status"] = "watching"
                issue["attempts"] = []
    return verdicts


def changes_today(issues: Mapping[str, Mapping[str, Any]], now: datetime) -> int:
    count = 0
    for issue in issues.values():
        for attempt in issue.get("attempts") or []:
            at = _parse(attempt.get("at"))
            if attempt.get("action") in CHANGES and at is not None and now - at < timedelta(hours=24):
                count += 1
    return count


def pick(issues: Mapping[str, Mapping[str, Any]], now: datetime, ignored_entries: Iterable[str] = ()) -> str | None:
    """The one issue to ask the AI about now, or None."""
    ignored = set(ignored_entries)
    candidates = []
    for issue in issues.values():
        if issue.get("status") != "watching":
            continue
        last = _parse(issue.get("last_active"))
        if last is None or now - last > STILL_HAPPENING:
            continue
        if issue.get("entry_id") in ignored:
            continue
        if len(issue.get("attempts") or []) >= MAX_ATTEMPTS:
            continue
        if issue.get("kind") == "log" and issue.get("blip") and int(issue.get("looks") or 0) < BLIP_LOOKS:
            continue
        if issue.get("level") == "WARNING":
            continue
        # Entries and repairs first, then the log error that repeats most.
        rank = (0 if issue.get("kind") != "log" else 1, -int(issue.get("count") or 0), str(issue.get("first_seen")))
        candidates.append((rank, issue["key"]))
    return min(candidates)[1] if candidates else None


# ------------------------------------------------------ what the AI is shown


def tokens_of(text: str) -> list[str]:
    """The entity ids and device ids an error names, in order, once each."""
    seen: list[str] = []
    for match in ENTITY_ID.finditer(text):
        entity_id = f"{match.group(1)}.{match.group(2)}"
        if match.group(1) in ENTITY_DOMAINS and entity_id not in seen:
            seen.append(entity_id)
    for match in DEVICE_ID.finditer(text):
        if match.group(0) not in seen:
            seen.append(match.group(0))
    return seen[:12]


def _block(lines: list[str], index: int) -> tuple[int, int]:
    """The top-level YAML block around line `index` (an automation, a script),
    or SNIPPET_RADIUS lines each side when that block is long."""
    start = index
    while start > 0 and (not lines[start] or lines[start][0] in " \t#"):
        start -= 1
    end = index + 1
    while end < len(lines) and (not lines[end] or lines[end][0] in " \t#"):
        end += 1
    # A list item's own top line ("- id: ...") starts the next block.
    if end - start <= SNIPPET_BLOCK_LINES:
        return start, end
    return max(0, index - SNIPPET_RADIUS), min(len(lines), index + SNIPPET_RADIUS + 1)


def snippets(files: Mapping[str, str], tokens: Iterable[str]) -> list[tuple[str, str]]:
    """(path, excerpt) of the YAML around each token, merged, within SNIPPETS_CHARS."""
    tokens = [token for token in tokens if token]
    found: list[tuple[str, str]] = []
    used = 0
    for path, text in files.items():
        lines = text.split("\n")
        ranges: list[tuple[int, int]] = []
        for index, line in enumerate(lines):
            if line.lstrip().startswith("#"):
                continue
            if any(token in line for token in tokens):
                ranges.append(_block(lines, index))
        merged: list[list[int]] = []
        for start, end in sorted(ranges):
            if merged and start <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], end)
            else:
                merged.append([start, end])
        for start, end in merged:
            excerpt = "\n".join(lines[start:end])
            if used + len(excerpt) > SNIPPETS_CHARS:
                return found
            found.append((path, excerpt))
            used += len(excerpt)
    return found


LANGUAGE_NAMES = {"ro": "Romanian", "en": "English", "it": "Italian", "fr": "French"}


def _language(language: str | None) -> str:
    base = (language or "").split("-", 1)[0].split("_", 1)[0].lower()
    return base if base in LANGUAGE_NAMES else "en"


def instructions(
    language: str | None,
    issue: Mapping[str, Any],
    excerpts: Iterable[tuple[str, str]],
    entries: Iterable[str],
    addons: Iterable[str],
    can_change: bool,
    request: str | None = None,
) -> str:
    """What the AI is told about one issue (and, when the owner asked, their words)."""
    excerpts = list(excerpts)
    tried = [
        f"- {attempt.get('action')} {attempt.get('target') or ''}".rstrip() + f": {attempt.get('result') or 'pending'}"
        for attempt in issue.get("attempts") or []
    ]
    unreachable = bool(issue.get("blip"))
    actions = [
        "none: nothing here can fix it (a device without power or Wi-Fi, a cloud down); explain what a person should do",
        "mute: the message is harmless and needs nothing; it will no longer be reported",
        *([] if unreachable else ["reload_entry: target = an entry_id below"]),
        "reload_yaml: target = " + " | ".join(RELOAD_DOMAINS),
        "restart_addon: target = an add-on slug below",
    ]
    if can_change:
        actions.append(
            "disable_entity: target = one entity_id that only produces this error and that nothing uses "
            "(refused if an automation, a script or a Casa UI page uses it)"
        )
        if excerpts:
            actions.append(
                "edit_config: path = one of the files below; find = an exact excerpt copied from it, a few lines, "
                "unique in the file; replace = what goes instead (valid YAML, same indentation). Use it to fix a "
                "wrong or stale entity_id, device_id or service in an automation or script, or a broken template."
            )
    asked = (
        "The owner asked you just now to look at it, in these words: \"" + _one_line(request, 600) + "\". "
        "Follow what they ask when it is in the list below.\n"
        if request
        else ""
    )
    text = (
        "You keep a Home Assistant installation healthy for its owner (Casa UI). "
        + ("One problem is in the log. " if request else "One problem is still happening. ")
        + asked
        + "Choose exactly ONE action from the list that is likely to make it stop, and only one; "
        "prefer the smallest change. Never invent ids: use only those shown here.\n"
        f"Write summary and explanation in {LANGUAGE_NAMES[_language(language)]}, informally, without markdown; "
        "summary is one or two short sentences for a phone notification saying what is wrong and what you did.\n\n"
        "Actions:\n- " + "\n- ".join(actions) + "\n\n"
        f"Problem ({issue.get('kind')}, {issue.get('subject')}):\n{issue.get('message') or ''}\n"
    )
    if issue.get("detail"):
        text += f"Detail:\n{str(issue['detail'])[:1500]}\n"
    if unreachable:
        text += (
            "A device or a service does not answer on the network. Reloading its integration cannot bring it "
            "back and can lose its entities, so it is not offered; say what a person should check.\n"
        )
    if issue.get("count"):
        text += f"It happened {issue['count']} times since Home Assistant started.\n"
    if tried:
        text += "Already tried, did not help (choose something else):\n" + "\n".join(tried) + "\n"
    for path, excerpt in excerpts:
        text += f"\nFile {path}:\n```\n{excerpt}\n```\n"
    entry_lines = list(entries)[:40]
    text += "\nIntegration entries (entry_id domain \"title\" state):\n" + ("\n".join(entry_lines) or "(none)")
    text += "\nAdd-ons: " + (", ".join(sorted(addons)) or "(none)") + "\n"
    return text[:16000]


def structure() -> dict[str, Any]:
    """The answer ai_task.generate_data must give."""
    def text(description: str, required: bool = False) -> dict[str, Any]:
        return {"description": description, "required": required, "selector": {"text": {"multiline": True}}}

    return {
        "summary": text("One or two short sentences for a phone notification.", True),
        "action": {
            "description": "The one action to take.",
            "required": True,
            "selector": {"select": {"options": list(ACTIONS)}},
        },
        "target": text("entry_id, YAML domain, add-on slug or entity_id, as the action needs; else empty."),
        "path": text("edit_config only: the file."),
        "find": text("edit_config only: the exact excerpt to replace."),
        "replace": text("edit_config only: what goes instead."),
        "explanation": text("Why, and what a person should do if it does not help."),
    }


# ------------------------------------------------------ the owner's question

# Problems one question may send to the AI (one call each); the rest wait.
ASK_ISSUES = 5
# Problems the AI is shown, numbered, when it reads the question.
ASK_LIST = 15
ASK_FIX_ALL = re.compile(r"\b(all|toate|tutte|tous|toutes)\b", re.IGNORECASE)
ASK_STATUS = {
    "fixing": "a fix is being checked",
    "fixed": "fixed earlier",
    "advised": "you advised a person earlier",
    "gave_up": "earlier fixes did not help",
}


def _one_line(text: Any, limit: int) -> str:
    line = " ".join(str(text or "").split())
    return line if len(line) <= limit else f"{line[: limit - 1]}…"


def _rank(issue: Mapping[str, Any]) -> tuple[int, int, int, str]:
    """Entries and repairs first, then errors, then warnings; the most frequent first."""
    return (
        0 if issue.get("kind") != "log" else 1,
        1 if issue.get("level") == "WARNING" else 0,
        -int(issue.get("count") or 0),
        str(issue.get("first_seen")),
    )


@dataclass(frozen=True)
class AskPlan:
    """The problems in the log right now, for one question of the owner."""

    # Most important first.
    order: list[str]
    # Marked harmless earlier: left aside, only counted.
    muted: int


def ask_plan(
    issues: Mapping[str, Mapping[str, Any]], present: Iterable[str], ignored_entries: Iterable[str] = ()
) -> AskPlan:
    """Which of the issues seen right now the owner's question is about."""
    ignored = set(ignored_entries)
    keys: list[str] = []
    muted = 0
    for key in dict.fromkeys(present):
        issue = issues.get(key)
        if issue is None or issue.get("entry_id") in ignored:
            continue
        if issue.get("status") == "muted":
            muted += 1
            continue
        keys.append(key)
    keys.sort(key=lambda key: _rank(issues[key]))
    return AskPlan(order=keys, muted=muted)


@dataclass(frozen=True)
class AskSplit:
    # Sent to the AI, one call each, at most ASK_ISSUES.
    ask: list[str]
    # A fix of theirs is being checked: only said.
    fixing: list[str]
    # Fixed and not back since: only said.
    fixed: list[str]
    # Beyond ASK_ISSUES: for the next question.
    more: int


def split_selected(issues: Mapping[str, Mapping[str, Any]], selected: Iterable[str]) -> AskSplit:
    ask: list[str] = []
    fixing: list[str] = []
    fixed: list[str] = []
    more = 0
    for key in dict.fromkeys(selected):
        status = (issues.get(key) or {}).get("status")
        if status == "fixing":
            fixing.append(key)
        elif status == "fixed":
            fixed.append(key)
        elif len(ask) < ASK_ISSUES:
            ask.append(key)
        else:
            more += 1
    return AskSplit(ask, fixing, fixed, more)


def issue_line(issue: Mapping[str, Any]) -> str:
    """One problem as the AI reads it with a question: what, where, how often, how it stands."""
    level = issue.get("level") or ("error" if issue.get("kind") == "log" else issue.get("kind"))
    parts = [f"[{str(level).lower()}] {issue.get('subject') or ''}: {_one_line(issue.get('message'), 220)}"]
    if issue.get("count"):
        parts.append(f"{issue['count']} times")
    if status := ASK_STATUS.get(str(issue.get("status"))):
        parts.append(status)
    tried = [
        f"{attempt.get('action')} {attempt.get('target') or ''}".strip() + f" ({attempt.get('result') or 'pending'})"
        for attempt in issue.get("attempts") or []
    ]
    if tried:
        parts.append("tried: " + ", ".join(tried[-3:]))
    return " · ".join(parts)


def ask_instructions(
    language: str | None,
    message: str,
    problems: Iterable[str],
    entries: Iterable[str],
    addons: Iterable[str],
    recent: Iterable[str],
) -> str:
    """What the AI is told when the owner writes to it."""
    numbered = "\n".join(f"{index}. {line}" for index, line in enumerate(list(problems)[:ASK_LIST], 1))
    text = (
        "You keep a Home Assistant installation healthy for its owner (Casa UI). The owner wrote to you:\n"
        f"\"{_one_line(message, 1000)}\"\n\n"
        f"Answer them (reply) in {LANGUAGE_NAMES[_language(language)]}, informally, without markdown, in at most "
        "five short sentences. Base the answer only on what is shown here, and say so when you cannot know. "
        "Then say which of the numbered problems to work on now (fix): their numbers separated by commas, "
        "\"all\", or nothing when the owner only asked a question or nothing needs work. Working on a problem "
        "means a separate step chooses one action for it (reload an integration or YAML, restart an add-on, "
        "disable an unused entity, edit a YAML file with a backup, or only advise a person); do not describe "
        "those actions as done in your reply.\n\n"
        "Problems in the log right now, most important first:\n" + (numbered or "(none)") + "\n\n"
        "Integration entries that are not working (entry_id domain \"title\" state):\n"
        + ("\n".join(list(entries)[:30]) or "(none)")
        + "\nAdd-ons: "
        + (", ".join(sorted(addons)) or "(none)")
        + "\n"
    )
    recent = list(recent)[:8]
    if recent:
        text += "\nWhat the supervisor did lately, newest first:\n" + "\n".join(recent) + "\n"
    return text[:16000]


def ask_structure() -> dict[str, Any]:
    """The answer ai_task.generate_data must give to the owner's question."""
    return {
        "reply": {
            "description": "The answer to the owner, a few short sentences.",
            "required": True,
            "selector": {"text": {"multiline": True}},
        },
        "fix": {
            "description": "Numbers of the problems to work on now, comma separated, all, or empty.",
            "required": False,
            "selector": {"text": {}},
        },
    }


def parse_ask(data: Any, count: int) -> tuple[str, list[int]] | None:
    """The reply and the 0-based indexes of the problems to work on, of the first `count`."""
    if not isinstance(data, Mapping):
        return None
    reply = _strip_fence(str(data.get("reply") or "")).strip()
    fix = str(data.get("fix") or "").strip()
    chosen: list[int] = []
    if ASK_FIX_ALL.search(fix):
        chosen = list(range(min(count, ASK_LIST)))
    else:
        for number in re.findall(r"\d+", fix):
            index = int(number) - 1
            if 0 <= index < min(count, ASK_LIST) and index not in chosen:
                chosen.append(index)
    if not reply and not chosen:
        return None
    return reply[:2000], chosen


@dataclass(frozen=True)
class Choice:
    summary: str
    action: str
    target: str | None = None
    path: str | None = None
    find: str | None = None
    replace: str | None = None
    explanation: str | None = None
    # Why an action the AI chose was turned into "none".
    refused: str | None = None


@dataclass(frozen=True)
class Allowed:
    entries: frozenset[str]
    addons: frozenset[str]
    entities: frozenset[str]
    # path -> the file's whole text, for the files shown.
    files: Mapping[str, str]
    can_change: bool


def _strip_fence(value: str) -> str:
    value = value.strip("\n")
    if value.startswith("```"):
        value = value.split("\n", 1)[1] if "\n" in value else ""
        if value.rstrip().endswith("```"):
            value = value.rstrip()[:-3]
    return value.strip("\n")


def parse(data: Any, allowed: Allowed) -> Choice | None:
    """The AI's answer; an action outside the allow-list becomes none."""
    if not isinstance(data, Mapping):
        return None
    summary = str(data.get("summary") or "").strip()
    if not summary:
        return None
    action = str(data.get("action") or "none").strip()
    target = str(data.get("target") or "").strip() or None
    explanation = str(data.get("explanation") or "").strip()[:2000] or None

    def refuse(reason: str) -> Choice:
        return Choice(summary=summary[:500], action="none", explanation=explanation, refused=reason)

    if action not in ACTIONS:
        return refuse(f"unknown action {action}")
    if action in CHANGES and not allowed.can_change:
        return refuse("the day's changes are used up")
    if action == "reload_entry" and target not in allowed.entries:
        return refuse(f"no such entry {target}")
    if action == "reload_yaml" and target not in RELOAD_DOMAINS:
        return refuse(f"cannot reload {target}")
    if action == "restart_addon" and target not in allowed.addons:
        return refuse(f"no such add-on {target}")
    if action == "disable_entity" and (target not in allowed.entities or str(target).split(".", 1)[0] in NEVER_DISABLE):
        return refuse(f"{target} may not be disabled")
    if action == "edit_config":
        path = str(data.get("path") or "").strip()
        find = _strip_fence(str(data.get("find") or ""))
        replace = _strip_fence(str(data.get("replace") or ""))
        problem = edit_problem(allowed.files, path, find, replace)
        if problem:
            return refuse(problem)
        return Choice(summary[:500], action, None, path, find, replace, explanation)
    if action in ("none", "mute"):
        target = None
    return Choice(summary=summary[:500], action=action, target=target, explanation=explanation)


def edit_problem(files: Mapping[str, str], path: str, find: str, replace: str) -> str | None:
    """Why this edit cannot be applied, or None."""
    if path not in files:
        return f"{path or 'no file'} was not shown"
    if not find.strip():
        return "nothing to find"
    if len(find) > MAX_EDIT_CHARS or len(replace) > MAX_EDIT_CHARS:
        return "the edit is too long"
    if find == replace:
        return "the edit changes nothing"
    occurrences = files[path].count(find)
    if occurrences != 1:
        return f"the excerpt is in the file {occurrences} times, not once"
    if sorted(re.findall(r"!secret\s+\S+", find)) != sorted(re.findall(r"!secret\s+\S+", replace)):
        return "secrets are not changed"
    return None


def apply_edit(text: str, find: str, replace: str) -> str:
    if text.count(find) != 1:
        raise ValueError("the excerpt is not in the file exactly once")
    return text.replace(find, replace, 1)


def reload_for(path: str) -> str:
    """The YAML domain to reload after editing `path`."""
    name = path.rsplit("/", 1)[-1]
    return {"automations.yaml": "automation", "scripts.yaml": "script", "scenes.yaml": "scene"}.get(name, "all")


def diff_text(find: str, replace: str) -> str:
    """The edit as the journal shows it."""
    before = "\n".join(f"- {line}" for line in find.split("\n"))
    after = "\n".join(f"+ {line}" for line in replace.split("\n"))
    return f"{before}\n{after}"[:1500]
