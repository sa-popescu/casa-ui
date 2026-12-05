"""The supervisor's decisions, without Home Assistant.

supervisor.py looks at the house every few minutes and hands what it sees to
these functions: which integrations to reload, which errors are new, what goes
in the journal and what the push says. Kept apart so every rule can be tested
on any machine (tests/python/plain/test_supervisor_rules.py).

The supervisor only ever reloads an integration entry. It never deletes,
disables or edits anything; whatever it cannot fix that way it reports, so
someone (Andrei, or the scheduled assistant) can look.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
import hashlib
import re
from typing import Any

# How often it looks, and how long it waits after Home Assistant started:
# integrations are still coming up then, and would all look broken.
INTERVAL = timedelta(minutes=5)
START_DELAY = timedelta(minutes=3)

# An entry that failed setup is reloaded once it has failed for this long
# (Home Assistant retries by itself first), at most RELOAD_LIMIT times per
# RELOAD_WINDOW. After that it is reported once and left alone for the day.
FAILED_GRACE = timedelta(minutes=10)
RELOAD_LIMIT = 3
RELOAD_WINDOW = timedelta(hours=24)

# An entry whose entities are all unavailable for this long looks stuck: it
# loaded, but lost its device or its cloud. One reload usually brings it back.
DARK_GRACE = timedelta(minutes=20)

# Integrations whose entities go unavailable whenever their device is simply
# switched off (a television, a phone, a speaker): reloading would not help,
# and saying so every day would be noise.
OFF_IS_NORMAL = frozenset(
    {
        "androidtv",
        "androidtv_remote",
        "apple_tv",
        "braviatv",
        "cast",
        "dlna_dmr",
        "dlna_dms",
        "mobile_app",
        "philips_js",
        "roku",
        "samsungtv",
        "sonos",
        "webostv",
        "wake_on_lan",
        "ping",
        "device_tracker",
        "bluetooth",
        "ibeacon",
        "private_ble_device",
    }
)
# Never touched by the supervisor: Casa UI itself (a reload would stop the
# supervisor mid-run) and what Home Assistant needs to run at all.
NEVER_RELOAD = frozenset({"casaui", "hassio", "backup", "cloud", "homeassistant", "mcp_server"})

FAILED_STATES = frozenset({"setup_error", "setup_retry"})
LOG_LEVELS = frozenset({"ERROR", "CRITICAL"})

MAX_JOURNAL = 200
MAX_SEEN = 600
# The push lists this many problems; the rest are "and N more".
PUSH_LIST = 3

# The AI (an ai_task entity: Google Gemini) is asked at most once per look,
# at most this many times a day and never twice within AI_MIN_GAP, only about
# what the rules did not fix and what is not a passing network blip. Each
# question costs money on a paid Gemini key, so the house's entries it is
# shown are only those the problems are about. It may only pick one of
# AI_ACTIONS; anything else is ignored.
AI_DAILY_LIMIT = 8
AI_MIN_GAP = timedelta(minutes=30)
AI_ENTRY_LINES = 40
# Log errors that only say a device or a cloud was out of reach for a moment:
# the AI always answered "none" to them, so they are journaled, not asked.
NETWORK_BLIPS = re.compile(
    r"network unreachable|host is unreachable|device unreachable|unable to connect|"
    r"timeout while contacting dns|timed out|connection refused|cannot connect to host|"
    r"temporary failure in name resolution|name or service not known|max retries exceeded",
    re.IGNORECASE,
)
AI_ACTIONS = ("none", "reload_entry", "reload_automations", "reload_scripts", "restart_addon")

OUTCOMES = ("fixed", "failed", "reported")
SOURCES = ("casaui", "ai")


@dataclass(frozen=True)
class EntryView:
    """One integration entry as the supervisor sees it."""

    entry_id: str
    domain: str
    title: str
    state: str
    disabled: bool
    # (state, last_changed) of each of its enabled entities that has a state.
    entities: tuple[tuple[str, datetime], ...] = ()


@dataclass
class Memory:
    """What the supervisor remembers between its looks (stored)."""

    # entry_id -> ISO times of its reloads in the last RELOAD_WINDOW.
    reloads: dict[str, list[str]] = field(default_factory=dict)
    # entry_id -> ISO time it was reported as beyond the supervisor's help.
    given_up: dict[str, str] = field(default_factory=dict)
    # The log errors and repairs already in the journal.
    seen_log: list[str] = field(default_factory=list)
    seen_repairs: list[str] = field(default_factory=list)
    # entry_ids someone asked the supervisor to leave alone.
    ignored: list[str] = field(default_factory=list)
    # ISO times the AI was asked, for its daily limit.
    ai_calls: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: Mapping[str, Any] | None) -> Memory:
        data = data or {}

        def strings(value: Any) -> list[str]:
            return [str(item) for item in value] if isinstance(value, list) else []

        reloads = data.get("reloads")
        given_up = data.get("given_up")
        return cls(
            reloads={str(key): strings(value) for key, value in reloads.items()} if isinstance(reloads, dict) else {},
            given_up={str(key): str(value) for key, value in given_up.items()} if isinstance(given_up, dict) else {},
            seen_log=strings(data.get("seen_log"))[-MAX_SEEN:],
            seen_repairs=strings(data.get("seen_repairs"))[-MAX_SEEN:],
            ignored=strings(data.get("ignored")),
            ai_calls=strings(data.get("ai_calls"))[-AI_DAILY_LIMIT:],
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "reloads": self.reloads,
            "given_up": self.given_up,
            "seen_log": self.seen_log[-MAX_SEEN:],
            "seen_repairs": self.seen_repairs[-MAX_SEEN:],
            "ignored": self.ignored,
            "ai_calls": self.ai_calls[-AI_DAILY_LIMIT:],
        }


def _parse(value: str) -> datetime | None:
    try:
        return datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def recent_reloads(memory: Memory, entry_id: str, now: datetime) -> list[datetime]:
    times = [moment for moment in (_parse(value) for value in memory.reloads.get(entry_id, [])) if moment]
    return [moment for moment in times if now - moment < RELOAD_WINDOW]


def forget_old(memory: Memory, now: datetime) -> None:
    """Drop reloads and give-ups older than the window."""
    memory.reloads = {
        entry_id: [moment.isoformat() for moment in recent_reloads(memory, entry_id, now)]
        for entry_id in list(memory.reloads)
    }
    memory.reloads = {key: value for key, value in memory.reloads.items() if value}
    memory.ai_calls = [
        value for value in memory.ai_calls if (moment := _parse(value)) is not None and now - moment < RELOAD_WINDOW
    ]
    memory.given_up = {
        key: value
        for key, value in memory.given_up.items()
        if (moment := _parse(value)) is not None and now - moment < RELOAD_WINDOW
    }


def is_dark(entry: EntryView, now: datetime) -> bool:
    """Loaded, but every entity unavailable for DARK_GRACE or longer."""
    if entry.state != "loaded" or not entry.entities:
        return False
    return all(state == "unavailable" and now - changed >= DARK_GRACE for state, changed in entry.entities)


@dataclass(frozen=True)
class Plan:
    """What to do with one entry this time."""

    entry: EntryView
    # "reload": try it; "give_up": report once that reloading did not help.
    action: str
    # "failed": its setup failed; "dark": loaded but every entity unavailable.
    reason: str


def plan_entries(
    entries: Iterable[EntryView],
    memory: Memory,
    now: datetime,
    first_failed: Mapping[str, datetime],
) -> list[Plan]:
    """The entries to reload, and those to give up on, this time.

    first_failed: when the supervisor first saw each entry failed (kept in
    memory only: after a restart Home Assistant gets its own grace again).
    """
    plans: list[Plan] = []
    for entry in entries:
        if entry.disabled or entry.domain in NEVER_RELOAD or entry.entry_id in memory.ignored:
            continue
        if entry.state in FAILED_STATES:
            since = first_failed.get(entry.entry_id)
            if since is None or now - since < FAILED_GRACE:
                continue
            reason = "failed"
        elif entry.domain not in OFF_IS_NORMAL and is_dark(entry, now):
            reason = "dark"
        else:
            continue
        if entry.entry_id in memory.given_up:
            continue
        if len(recent_reloads(memory, entry.entry_id, now)) >= RELOAD_LIMIT:
            plans.append(Plan(entry, "give_up", reason))
        else:
            plans.append(Plan(entry, "reload", reason))
    return plans


def log_key(row: Mapping[str, Any]) -> str:
    """The same error, however many times it repeats, has one key."""
    first_line = str(row.get("message") or "").split("\n", 1)[0][:300]
    raw = f"{row.get('name')}|{row.get('source')}|{first_line}"
    return hashlib.sha1(raw.encode("utf-8"), usedforsecurity=False).hexdigest()[:16]


def new_log_errors(rows: Iterable[Mapping[str, Any]], memory: Memory) -> list[Mapping[str, Any]]:
    """The errors in Home Assistant's log not reported before; remembers them."""
    seen = set(memory.seen_log)
    fresh = []
    for row in rows:
        if str(row.get("level") or "").upper() not in LOG_LEVELS:
            continue
        # The supervisor's own messages would report themselves.
        if str(row.get("name") or "").startswith("custom_components.casaui.supervisor"):
            continue
        key = log_key(row)
        if key in seen:
            continue
        seen.add(key)
        memory.seen_log.append(key)
        fresh.append(row)
    memory.seen_log = memory.seen_log[-MAX_SEEN:]
    return fresh


def new_repairs(rows: Iterable[Mapping[str, Any]], memory: Memory) -> list[Mapping[str, Any]]:
    """The open repairs not reported before; remembers them."""
    seen = set(memory.seen_repairs)
    fresh = []
    for row in rows:
        if row.get("ignored"):
            continue
        key = f"{row.get('domain')}.{row.get('issue_id')}"
        if key in seen:
            continue
        seen.add(key)
        memory.seen_repairs.append(key)
        fresh.append(row)
    memory.seen_repairs = memory.seen_repairs[-MAX_SEEN:]
    return fresh


def journal_row(
    *,
    row_id: str,
    at: datetime,
    kind: str,
    outcome: str,
    subject: str,
    source: str = "casaui",
    detail: str | None = None,
    entry_id: str | None = None,
    title: str | None = None,
    message: str | None = None,
) -> dict[str, Any]:
    """One line of the journal Settings shows. kind names what happened:

    reloaded / reload_failed / gave_up: an integration entry (reason in detail)
    log_error: a new error in the log;  repair: a new Home Assistant repair
    ai: what the assistant did, in its own words (title, message)
    """
    row: dict[str, Any] = {
        "id": row_id,
        "at": at.isoformat(),
        "source": source if source in SOURCES else "casaui",
        "kind": kind,
        "outcome": outcome if outcome in OUTCOMES else "reported",
        "subject": subject[:200],
    }
    if detail:
        row["detail"] = detail[:2000]
    if entry_id:
        row["entry_id"] = entry_id
    if title:
        row["title"] = title[:120]
    if message:
        row["message"] = message[:1000]
    return row


def add_rows(journal: list[dict[str, Any]], rows: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Newest first, at most MAX_JOURNAL."""
    return (list(reversed(list(rows))) + journal)[:MAX_JOURNAL]


# ------------------------------------------------------------------- the push

TEXTS: dict[str, dict[str, str]] = {
    "ro": {
        "title.fixed": "Casa UI a reparat ceva",
        "ai.title.acted": "Asistentul AI a intervenit",
        "ai.title.advice": "Asistentul AI a analizat",
        "title.problems": "Casa UI a găsit probleme",
        "fixed.failed": "{name} nu pornea; l-am reîncărcat și merge.",
        "fixed.dark": "{name} nu mai răspundea; l-am reîncărcat și merge.",
        "failed.failed": "{name} nu pornește nici după reîncărcare.",
        "failed.dark": "{name} tot nu răspunde după reîncărcare.",
        "gave_up": "{name}: am încercat de {count} ori azi, nu ajută. Îl las și ți-l semnalez.",
        "log_error": "Eroare nouă în jurnal ({name}): {text}",
        "repair": "Reparație nouă în Home Assistant: {text}",
        "more": "Și încă {count}.",
    },
    "en": {
        "title.fixed": "Casa UI fixed something",
        "ai.title.acted": "The AI assistant stepped in",
        "ai.title.advice": "The AI assistant looked into it",
        "title.problems": "Casa UI found problems",
        "fixed.failed": "{name} would not start; I reloaded it and it works.",
        "fixed.dark": "{name} stopped responding; I reloaded it and it works.",
        "failed.failed": "{name} still does not start after a reload.",
        "failed.dark": "{name} still does not respond after a reload.",
        "gave_up": "{name}: tried {count} times today, it does not help. Leaving it to you.",
        "log_error": "New error in the log ({name}): {text}",
        "repair": "New Home Assistant repair: {text}",
        "more": "And {count} more.",
    },
    "it": {
        "title.fixed": "Casa UI ha riparato qualcosa",
        "ai.title.acted": "L'assistente AI è intervenuto",
        "ai.title.advice": "L'assistente AI ha analizzato",
        "title.problems": "Casa UI ha trovato problemi",
        "fixed.failed": "{name} non partiva; l'ho ricaricato e funziona.",
        "fixed.dark": "{name} non rispondeva più; l'ho ricaricato e funziona.",
        "failed.failed": "{name} non parte nemmeno dopo il ricaricamento.",
        "failed.dark": "{name} continua a non rispondere dopo il ricaricamento.",
        "gave_up": "{name}: provato {count} volte oggi, non serve. Lo lascio a te.",
        "log_error": "Nuovo errore nel registro ({name}): {text}",
        "repair": "Nuova riparazione di Home Assistant: {text}",
        "more": "E altri {count}.",
    },
    "fr": {
        "title.fixed": "Casa UI a réparé quelque chose",
        "ai.title.acted": "L'assistant IA est intervenu",
        "ai.title.advice": "L'assistant IA a analysé",
        "title.problems": "Casa UI a trouvé des problèmes",
        "fixed.failed": "{name} ne démarrait pas ; je l'ai rechargé et il fonctionne.",
        "fixed.dark": "{name} ne répondait plus ; je l'ai rechargé et il fonctionne.",
        "failed.failed": "{name} ne démarre toujours pas après un rechargement.",
        "failed.dark": "{name} ne répond toujours pas après un rechargement.",
        "gave_up": "{name} : essayé {count} fois aujourd'hui, sans effet. Je te le laisse.",
        "log_error": "Nouvelle erreur dans le journal ({name}) : {text}",
        "repair": "Nouvelle réparation Home Assistant : {text}",
        "more": "Et {count} de plus.",
    },
}


def _language(language: str | None) -> str:
    base = (language or "").split("-", 1)[0].split("_", 1)[0].lower()
    return base if base in TEXTS else "en"


def say(language: str | None, key: str, **values: Any) -> str:
    template = TEXTS[_language(language)].get(key) or TEXTS["en"][key]
    return template.format(**{name: str(value) for name, value in values.items()})


def row_sentence(language: str | None, row: Mapping[str, Any]) -> str | None:
    """What one journal row says in a push; None for the assistant's rows."""
    kind = row.get("kind")
    name = str(row.get("subject") or "")
    detail = str(row.get("detail") or "")
    if kind == "reloaded":
        return say(language, f"fixed.{detail or 'failed'}", name=name)
    if kind == "reload_failed":
        return say(language, f"failed.{detail or 'failed'}", name=name)
    if kind == "gave_up":
        return say(language, "gave_up", name=name, count=RELOAD_LIMIT)
    if kind == "log_error":
        return say(language, "log_error", name=name, text=_short(row.get("message") or ""))
    if kind == "repair":
        return say(language, "repair", text=_short(name))
    if kind == "ai_fix":
        return str(row.get("message") or "") or None
    return None


def _short(text: Any, limit: int = 140) -> str:
    line = str(text).split("\n", 1)[0].strip()
    return line if len(line) <= limit else f"{line[: limit - 1]}…"


def push_for(language: str | None, rows: list[Mapping[str, Any]]) -> tuple[str, str] | None:
    """The title and message of the one push for this look, or None.

    Fixes come first; the title says "fixed" only when everything was fixed.
    """
    sentences = [(row, text) for row in rows if (text := row_sentence(language, row))]
    if not sentences:
        return None
    # The AI's own summary first, then what was fixed, then the rest.
    sentences.sort(key=lambda item: 0 if item[0].get("kind") == "ai_fix" else 1 if item[0].get("outcome") == "fixed" else 2)
    all_fixed = all(row.get("outcome") == "fixed" for row, _ in sentences if row.get("kind") != "ai_fix")
    lines = [text for _, text in sentences[:PUSH_LIST]]
    if len(sentences) > PUSH_LIST:
        lines.append(say(language, "more", count=len(sentences) - PUSH_LIST))
    ai_title = next((str(row.get("title")) for row, _ in sentences if row.get("kind") == "ai_fix" and row.get("title")), None)
    title = ai_title or say(language, "title.fixed" if all_fixed else "title.problems")
    return title, "\n".join(lines)[:1000]


# --------------------------------------------------------------------- the AI


def ai_allowed(memory: Memory, now: datetime) -> bool:
    recent = [moment for moment in (_parse(value) for value in memory.ai_calls) if moment and now - moment < RELOAD_WINDOW]
    if len(recent) >= AI_DAILY_LIMIT:
        return False
    return not any(now - moment < AI_MIN_GAP for moment in recent)


def _network_blip(row: Mapping[str, Any]) -> bool:
    if row.get("kind") != "log_error":
        return False
    return bool(NETWORK_BLIPS.search(f"{row.get('message') or ''}\n{row.get('detail') or ''}"))


def ai_worth_asking(rows: Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """The rows of this look the AI should see: what the rules did not fix,
    without log errors that only report a device or a cloud out of reach."""
    return [
        row
        for row in rows
        if row.get("outcome") != "fixed" and row.get("source") != "ai" and not _network_blip(row)
    ]


def _relevant_entries(rows: list[Mapping[str, Any]], entries: list[EntryView]) -> list[EntryView]:
    """The entries the problems are about (named by id or domain), and those not
    loaded; all of them when none is named, so the AI can still pick one."""
    text = "\n".join(
        f"{row.get('subject') or ''} {row.get('message') or ''} {row.get('entry_id') or ''}" for row in rows
    ).lower()
    named = [
        entry
        for entry in entries
        if entry.entry_id.lower() in text
        or re.search(rf"(?<![a-z0-9_]){re.escape(entry.domain.lower())}(?![a-z0-9_])", text)
        or entry.state != "loaded"
    ]
    return named or entries


def ai_structure() -> dict[str, Any]:
    """The answer ai_task.generate_data must give (its `structure`)."""
    return {
        "summary": {
            "description": "One or two short sentences for a phone notification, in the house's language: what is wrong and what you did.",
            "required": True,
            "selector": {"text": {}},
        },
        "action": {
            "description": "The one safe action to take, or none.",
            "required": True,
            "selector": {"select": {"options": list(AI_ACTIONS)}},
        },
        "target": {
            "description": "For reload_entry the entry_id; for restart_addon the add-on slug; otherwise empty.",
            "required": False,
            "selector": {"text": {}},
        },
        "explanation": {
            "description": "Why, and what a person should do if the action does not help.",
            "required": False,
            "selector": {"text": {}},
        },
    }


LANGUAGE_NAMES = {"ro": "Romanian", "en": "English", "it": "Italian", "fr": "French"}


def ai_instructions(
    language: str | None,
    rows: Iterable[Mapping[str, Any]],
    entries: Iterable[EntryView],
    addons: Iterable[str],
) -> str:
    """What the AI is told: the problems, the house's entries, the rules."""
    rows = list(rows)
    problems = []
    for row in rows:
        text = row.get("message") or ""
        problems.append(
            f"- [{row.get('kind')}] {row.get('subject')}: {_short(text, 400)}"
            + (f"\n  detail: {_short(row.get('detail') or '', 600)}" if row.get("detail") else "")
            + (f"\n  entry_id: {row.get('entry_id')}" if row.get("entry_id") else "")
        )
    eligible = [entry for entry in entries if entry.domain not in NEVER_RELOAD and not entry.disabled]
    entry_lines = [
        f"- {entry.entry_id} {entry.domain} \"{entry.title}\" {entry.state}"
        for entry in _relevant_entries(rows, eligible)
    ][:AI_ENTRY_LINES]
    addon_list = ", ".join(sorted(addons)) or "(none)"
    return (
        "You supervise a Home Assistant installation for Casa UI. Problems were just found "
        "that simple reloads did not fix. Pick at most ONE safe action from the list, only "
        "if it is likely to help; otherwise pick none and explain what a person should do.\n"
        "Actions: none; reload_entry (target: an entry_id below); reload_automations; "
        "reload_scripts; restart_addon (target: an add-on slug below).\n"
        "Never suggest deleting anything. Errors from libraries that only warn (SyntaxWarning, "
        "deprecation) and failed logins from the internet need no action.\n"
        f"Write summary and explanation in {LANGUAGE_NAMES.get(_language(language), 'English')}, "
        "addressing the owner informally, without markdown.\n\n"
        "Problems:\n" + "\n".join(problems) + "\n\nIntegration entries (entry_id domain title state):\n"
        + "\n".join(entry_lines) + f"\n\nAdd-ons: {addon_list}\n"
    )[:12000]


@dataclass(frozen=True)
class AiAnswer:
    summary: str
    action: str
    target: str | None
    explanation: str | None


def parse_ai_answer(
    data: Any, entries: Iterable[EntryView], addons: Iterable[str]
) -> AiAnswer | None:
    """The AI's answer, with any action outside the allow-list turned into none."""
    if not isinstance(data, Mapping):
        return None
    summary = str(data.get("summary") or "").strip()
    if not summary:
        return None
    action = str(data.get("action") or "none").strip()
    target = str(data.get("target") or "").strip() or None
    explanation = str(data.get("explanation") or "").strip() or None
    allowed_entries = {entry.entry_id for entry in entries if entry.domain not in NEVER_RELOAD and not entry.disabled}
    if action not in AI_ACTIONS:
        action = "none"
    if action == "reload_entry" and target not in allowed_entries:
        action = "none"
    if action == "restart_addon" and target not in set(addons):
        action = "none"
    if action in ("none", "reload_automations", "reload_scripts"):
        target = None
    return AiAnswer(summary=summary[:500], action=action, target=target, explanation=explanation[:2000] if explanation else None)
