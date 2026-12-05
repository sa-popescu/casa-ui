"""The supervisor's decisions, without Home Assistant.

supervisor.py looks at the house every few minutes and hands what it sees to
these functions: which integrations to reload, which errors are new, what goes
in the journal and what the push says. Kept apart so every rule can be tested
on any machine (tests/python/plain/test_supervisor_rules.py).

The rules themselves only ever reload an integration entry. What they cannot
fix goes, one problem at a time, to the AI fixer (supervisor_fixer.py), which
may also change configuration, always with a way back.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
import hashlib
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
CORE_DOMAINS = frozenset({"casaui", "hassio", "backup", "cloud", "homeassistant", "mcp_server"})
# Integrations a reload harms. gree_custom deletes every entity of a device
# it cannot reach when it is reloaded, and never binds to it again (the A/C's
# Wi-Fi was down on Dec 5, 2026 and two reloads emptied it).
RELOAD_HARMS = frozenset({"gree_custom"})
NEVER_RELOAD = CORE_DOMAINS | RELOAD_HARMS
# Helpers built from other entities: all unavailable means their sources are,
# and reloading the helper never helps (a light group kept being reloaded).
DERIVED = frozenset(
    {
        "group", "template", "min_max", "derivative", "utility_meter", "threshold", "statistics", "filter",
        "trend", "switch_as_x", "integration", "history_stats", "combine", "bayesian", "mold_indicator",
    }
)

FAILED_STATES = frozenset({"setup_error", "setup_retry"})
LOG_LEVELS = frozenset({"ERROR", "CRITICAL"})

MAX_JOURNAL = 200
MAX_SEEN = 600
# The push lists this many problems; the rest are "and N more".
PUSH_LIST = 3

# The AI (an ai_task entity: Google Gemini, on a free key) is asked about one
# problem per look, at most this many times a day and never twice within
# AI_MIN_GAP (supervisor_fixer.py chooses the problem).
AI_DAILY_LIMIT = 30
AI_MIN_GAP = timedelta(minutes=10)
# Questions the owner asks from Settings (supervisor_ask) may use this many
# more calls a day, without the gap; they count for the looks' limit too.
ASK_DAILY_LIMIT = 30
AI_CALLS_KEPT = AI_DAILY_LIMIT + ASK_DAILY_LIMIT
# What the owner and the AI said to each other, newest last.
MAX_CHAT = 40
WARNING_LEVELS = frozenset({"WARNING"})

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
    # key -> the fixer's issue (supervisor_fixer.py).
    issues: dict[str, dict[str, Any]] = field(default_factory=dict)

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
            ai_calls=strings(data.get("ai_calls"))[-AI_CALLS_KEPT:],
            issues={
                str(key): value
                for key, value in (data.get("issues") or {}).items()
                if isinstance(value, dict) and value.get("key") == key
            }
            if isinstance(data.get("issues"), dict)
            else {},
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "reloads": self.reloads,
            "given_up": self.given_up,
            "seen_log": self.seen_log[-MAX_SEEN:],
            "seen_repairs": self.seen_repairs[-MAX_SEEN:],
            "ignored": self.ignored,
            "ai_calls": self.ai_calls[-AI_CALLS_KEPT:],
            "issues": self.issues,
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
        elif entry.domain not in OFF_IS_NORMAL and entry.domain not in DERIVED and is_dark(entry, now):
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
    issue: str | None = None,
    undo: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """One line of the journal Settings shows. kind names what happened:

    reloaded / reload_failed / gave_up: an integration entry (reason in detail)
    log_error: a new error in the log;  repair: a new Home Assistant repair
    ai: what the assistant did, in its own words (title, message)
    ai_fix: what the AI fixer chose and did; ai_verified / ai_retry /
    ai_gave_up: its check a quarter of an hour later; undone: a fix taken back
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
    if issue:
        row["issue"] = issue
    if undo:
        # How to take the fix back (kept here, never sent to the app as is).
        row["undo"] = undo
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
        "ai.title.fixed": "Problemă rezolvată",
        "ai.title.failed": "Nu am reușit să repar",
        "ai.verified": "{name}: nu a mai apărut de când am intervenit. Rezolvat.",
        "ai.retry": "{name}: tot apare după intervenția mea. Încerc altceva.",
        "ai.gave_up": "{name}: am încercat de {count} ori și tot apare. Trebuie să te uiți tu.",
        "ai.undone": "Am anulat: {name}.",
        "title.problems": "Casa UI a găsit probleme",
        "fixed.failed": "{name} nu pornea; l-am reîncărcat și merge.",
        "fixed.dark": "{name} nu mai răspundea; l-am reîncărcat și merge.",
        "failed.failed": "{name} nu pornește nici după reîncărcare.",
        "failed.dark": "{name} tot nu răspunde după reîncărcare.",
        "gave_up": "{name}: am încercat de {count} ori azi, nu ajută. Îl las și ți-l semnalez.",
        "log_error": "Eroare nouă în jurnal ({name}): {text}",
        "repair": "Reparație nouă în Home Assistant: {text}",
        "more": "Și încă {count}.",
        "ask.nothing": "Nu văd nicio eroare sau avertisment în jurnal acum și toate integrările merg.",
        "ask.fixing": "{name}: am intervenit deja; verific în câteva minute dacă a trecut.",
        "ask.fixed": "{name}: rezolvat, nu a mai apărut.",
        "ask.muted": "Am lăsat deoparte {count} mesaje pe care le-am găsit inofensive.",
        "ask.more": "Mai sunt {count}; scrie-mi din nou și mă uit și la ele.",
        "ask.limit": "Am atins limita de întrebări către AI pentru azi; mâine pot din nou.",
        "ask.no_answer": "{name}: AI-ul nu a răspuns acum (rețeaua sau limita Gemini). Încearcă din nou peste un minut.",
        "ask.failed": "Nu a mers: {error}",
        "ask.silent": "AI-ul nu a răspuns acum (rețeaua sau limita Gemini). Încearcă din nou peste un minut.",
        "ask.busy": "Asistentul AI încă răspunde la întrebarea anterioară.",
        "ask.ai_off": "Asistentul AI este oprit.",
        "ask.no_ai": "Nu există un asistent AI: adăugați întâi integrarea Google Gemini.",
    },
    "en": {
        "title.fixed": "Casa UI fixed something",
        "ai.title.acted": "The AI assistant stepped in",
        "ai.title.advice": "The AI assistant looked into it",
        "ai.title.fixed": "Problem solved",
        "ai.title.failed": "I could not fix it",
        "ai.verified": "{name}: gone since I stepped in. Fixed.",
        "ai.retry": "{name}: still happens after my fix. Trying something else.",
        "ai.gave_up": "{name}: tried {count} times and it still happens. Please take a look.",
        "ai.undone": "Undone: {name}.",
        "title.problems": "Casa UI found problems",
        "fixed.failed": "{name} would not start; I reloaded it and it works.",
        "fixed.dark": "{name} stopped responding; I reloaded it and it works.",
        "failed.failed": "{name} still does not start after a reload.",
        "failed.dark": "{name} still does not respond after a reload.",
        "gave_up": "{name}: tried {count} times today, it does not help. Leaving it to you.",
        "log_error": "New error in the log ({name}): {text}",
        "repair": "New Home Assistant repair: {text}",
        "more": "And {count} more.",
        "ask.nothing": "I see no error or warning in the log right now, and every integration works.",
        "ask.fixing": "{name}: I already stepped in; checking in a few minutes whether it stopped.",
        "ask.fixed": "{name}: fixed, it has not come back.",
        "ask.muted": "I left aside {count} messages I found harmless.",
        "ask.more": "{count} more; write to me again and I will look at them too.",
        "ask.limit": "The AI's questions for today are used up; tomorrow I can again.",
        "ask.no_answer": "{name}: the AI did not answer now (network or Gemini's limit). Try again in a minute.",
        "ask.failed": "It did not work: {error}",
        "ask.silent": "The AI did not answer now (network or Gemini's limit). Try again in a minute.",
        "ask.busy": "The AI assistant is still answering the last question.",
        "ask.ai_off": "The AI assistant is turned off.",
        "ask.no_ai": "There is no AI assistant: add the Google Gemini integration first.",
    },
    "it": {
        "title.fixed": "Casa UI ha riparato qualcosa",
        "ai.title.acted": "L'assistente AI è intervenuto",
        "ai.title.advice": "L'assistente AI ha analizzato",
        "ai.title.fixed": "Problema risolta",
        "ai.title.failed": "Non sono riuscito a ripararlo",
        "ai.verified": "{name}: sparito dopo il mio intervento. Risolto.",
        "ai.retry": "{name}: succede ancora dopo il mio intervento. Provo altro.",
        "ai.gave_up": "{name}: provato {count} volte e succede ancora. Dagli un'occhiata.",
        "ai.undone": "Annullato: {name}.",
        "title.problems": "Casa UI ha trovato problemi",
        "fixed.failed": "{name} non partiva; l'ho ricaricato e funziona.",
        "fixed.dark": "{name} non rispondeva più; l'ho ricaricato e funziona.",
        "failed.failed": "{name} non parte nemmeno dopo il ricaricamento.",
        "failed.dark": "{name} continua a non rispondere dopo il ricaricamento.",
        "gave_up": "{name}: provato {count} volte oggi, non serve. Lo lascio a te.",
        "log_error": "Nuovo errore nel registro ({name}): {text}",
        "repair": "Nuova riparazione di Home Assistant: {text}",
        "more": "E altri {count}.",
        "ask.nothing": "Non vedo errori o avvisi nel registro ora, e tutte le integrazioni funzionano.",
        "ask.fixing": "{name}: sono già intervenuto; tra qualche minuto controllo se è passato.",
        "ask.fixed": "{name}: risolto, non è più comparso.",
        "ask.muted": "Ho lasciato da parte {count} messaggi che ho trovato innocui.",
        "ask.more": "Ce ne sono altri {count}; scrivimi di nuovo e guardo anche quelli.",
        "ask.limit": "Le domande all'AI per oggi sono finite; domani posso di nuovo.",
        "ask.no_answer": "{name}: l'AI non ha risposto ora (rete o limite di Gemini). Riprova tra un minuto.",
        "ask.failed": "Non ha funzionato: {error}",
        "ask.silent": "L'AI non ha risposto ora (rete o limite di Gemini). Riprova tra un minuto.",
        "ask.busy": "L'assistente AI sta ancora rispondendo alla domanda precedente.",
        "ask.ai_off": "L'assistente AI è spento.",
        "ask.no_ai": "Non c'è un assistente AI: aggiungi prima l'integrazione Google Gemini.",
    },
    "fr": {
        "title.fixed": "Casa UI a réparé quelque chose",
        "ai.title.acted": "L'assistant IA est intervenu",
        "ai.title.advice": "L'assistant IA a analysé",
        "ai.title.fixed": "Problème résolu",
        "ai.title.failed": "Je n'ai pas pu réparer",
        "ai.verified": "{name} : disparu depuis mon intervention. Réparé.",
        "ai.retry": "{name} : toujours là après mon intervention. J'essaie autre chose.",
        "ai.gave_up": "{name} : essayé {count} fois, toujours là. Regarde-le, s'il te plaît.",
        "ai.undone": "Annulé : {name}.",
        "title.problems": "Casa UI a trouvé des problèmes",
        "fixed.failed": "{name} ne démarrait pas ; je l'ai rechargé et il fonctionne.",
        "fixed.dark": "{name} ne répondait plus ; je l'ai rechargé et il fonctionne.",
        "failed.failed": "{name} ne démarre toujours pas après un rechargement.",
        "failed.dark": "{name} ne répond toujours pas après un rechargement.",
        "gave_up": "{name} : essayé {count} fois aujourd'hui, sans effet. Je te le laisse.",
        "log_error": "Nouvelle erreur dans le journal ({name}) : {text}",
        "repair": "Nouvelle réparation Home Assistant : {text}",
        "more": "Et {count} de plus.",
        "ask.nothing": "Je ne vois aucune erreur ni aucun avertissement dans le journal, et toutes les intégrations fonctionnent.",
        "ask.fixing": "{name} : je suis déjà intervenu ; je vérifie dans quelques minutes si c'est passé.",
        "ask.fixed": "{name} : réparé, ce n'est pas revenu.",
        "ask.muted": "J'ai laissé de côté {count} messages que j'ai jugés inoffensifs.",
        "ask.more": "Il en reste {count} ; écris-moi à nouveau et je les regarde aussi.",
        "ask.limit": "Les questions à l'IA pour aujourd'hui sont épuisées ; demain je pourrai à nouveau.",
        "ask.no_answer": "{name} : l'IA n'a pas répondu (réseau ou limite de Gemini). Réessaie dans une minute.",
        "ask.failed": "Ça n'a pas marché : {error}",
        "ask.silent": "L'IA n'a pas répondu (réseau ou limite de Gemini). Réessaie dans une minute.",
        "ask.busy": "L'assistant IA répond encore à la question précédente.",
        "ask.ai_off": "L'assistant IA est désactivé.",
        "ask.no_ai": "Il n'y a pas d'assistant IA : ajoutez d'abord l'intégration Google Gemini.",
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
    if row.get("quiet"):
        return None
    if kind in ("ai_fix", "ai_verified", "ai_gave_up", "undone"):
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
    sentences.sort(key=lambda item: 0 if str(item[0].get("kind")).startswith("ai_") else 1 if item[0].get("outcome") == "fixed" else 2)
    all_fixed = all(row.get("outcome") == "fixed" for row, _ in sentences if not str(row.get("kind")).startswith("ai_"))
    lines = [text for _, text in sentences[:PUSH_LIST]]
    if len(sentences) > PUSH_LIST:
        lines.append(say(language, "more", count=len(sentences) - PUSH_LIST))
    ai_title = next((str(row.get("title")) for row, _ in sentences if str(row.get("kind")).startswith("ai_") and row.get("title")), None)
    title = ai_title or say(language, "title.fixed" if all_fixed else "title.problems")
    return title, "\n".join(lines)[:1000]


# --------------------------------------------------------------------- the AI


def _recent_calls(memory: Memory, now: datetime) -> list[datetime]:
    return [moment for moment in (_parse(value) for value in memory.ai_calls) if moment and now - moment < RELOAD_WINDOW]


def ai_allowed(memory: Memory, now: datetime) -> bool:
    recent = _recent_calls(memory, now)
    if len(recent) >= AI_DAILY_LIMIT:
        return False
    return not any(now - moment < AI_MIN_GAP for moment in recent)


def ask_allowed(memory: Memory, now: datetime) -> bool:
    """One more AI call for the owner's question: no gap, a larger daily limit."""
    return len(_recent_calls(memory, now)) < AI_CALLS_KEPT


def chat_message(*, message_id: str, at: datetime, role: str, text: str, rows: Iterable[str] = ()) -> dict[str, Any]:
    """One message of the conversation with the AI: the owner's, or the AI's
    answer with the journal rows of what it did."""
    message: dict[str, Any] = {
        "id": message_id,
        "at": at.isoformat(),
        "role": "ai" if role == "ai" else "person",
        "text": text.strip()[:4000],
    }
    rows = [row for row in rows if isinstance(row, str)]
    if rows:
        message["rows"] = rows[:12]
    return message


def add_chat(chat: list[dict[str, Any]], messages: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Oldest first, at most MAX_CHAT."""
    return (chat + list(messages))[-MAX_CHAT:]


