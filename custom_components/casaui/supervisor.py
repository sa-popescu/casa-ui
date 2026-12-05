"""Casa UI's supervisor: it watches the house, fixes what is safe, and says so.

Every five minutes, from three minutes after Home Assistant started, it looks
at:

* integration entries whose setup failed, for more than ten minutes, and
  entries that loaded but whose entities are all unavailable for twenty
  minutes: it reloads them, at most three times a day each, and checks they
  came back;
* errors newly written to Home Assistant's log, and new repairs: it reports
  them.

What keeps happening after that (an error that keeps repeating, an entry the
reloads did not bring back, an open repair) goes to the AI fixer, one problem
per look (supervisor_fixer.py): the AI picks one action from an allow-list
(reload, restart an add-on, disable an unused entity, edit one excerpt of a
YAML file under the configuration check), it is applied with a way back, and a
quarter of an hour later the fixer checks the problem stopped. Nothing is ever
deleted. What it did goes in a journal (Settings > System > Supervisor), with
an undo for every change, and in one push to the administrators, through
casaui.notify, whose tap opens the journal. The rules are in
supervisor_rules.py.

The owner can also write to the AI (Settings > System > Supervisor, or "Fix
with AI" on the log page): it reads the question with every problem in the
log right now, warnings too, answers, and works on the problems the question
is about, with the same actions and the same undo. The answer and the rows of
what it did come back as a conversation.

An assistant that fixes something itself (the scheduled Claude session, with
the "Casa UI diagnostics" tools) reports it through the
``casaui.supervisor_report`` action: the same journal, the same push.

Commands, administrators only:

* ``casaui/ha/supervisor`` answers ``{enabled, last_run, journal, ignored}``.
* ``casaui/ha/supervisor_set`` ``{enabled?, ignore?, unignore?}`` turns it on or
  off, or leaves one integration entry alone (or no longer).
* ``casaui/ha/supervisor_run`` looks now and answers ``{rows}``, what it added.
* ``casaui/ha/supervisor_clear`` empties the journal.
* ``casaui/ha/supervisor_undo`` ``{row_id}`` takes back the AI's change of one
  journal row.
* ``casaui/ha/supervisor_ask`` ``{message, mode?}`` writes to the AI ("chat":
  it answers and picks what to work on; "fix": it works on every problem in
  the log now) and answers at once with ``asking: true``; the AI's answer
  joins ``chat`` when it is done.
* ``casaui/ha/supervisor_chat_clear`` empties the conversation.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
import logging
from pathlib import Path
import re
import secrets
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, ServiceCall, SupportsResponse, callback
from homeassistant.exceptions import Unauthorized
from homeassistant.helpers import config_validation as cv, entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .ha_admin import _log_rows, _repair_rows
from .ha_addons import _client as _supervisor_client
from .supervisor_rules import (
    AI_CALLS_KEPT,
    CORE_DOMAINS,
    INTERVAL,
    OUTCOMES,
    RELOAD_LIMIT,
    START_DELAY,
    EntryView,
    Memory,
    add_rows,
    FAILED_STATES,
    LOG_LEVELS,
    NEVER_RELOAD,
    WARNING_LEVELS,
    add_chat,
    ai_allowed,
    ask_allowed,
    chat_message,
    forget_old,
    is_dark,
    journal_row,
    log_key,
    new_log_errors,
    new_repairs,
    plan_entries,
    push_for,
    say,
)
from . import supervisor_fixer as fixer
from .llm_admin_tools import (
    _WRITE_LOCK,
    BACKUP_DIR,
    AdminToolError,
    audit,
    backup_and_write,
    check_configuration,
    prune_backups,
    read_config_file,
    restore,
)
from .supervisor_fixer import Observation

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.supervisor"
STORAGE_VERSION = 1
DATA_SUPERVISOR = "supervisor"

GET_TYPE = "casaui/ha/supervisor"
SET_TYPE = "casaui/ha/supervisor_set"
RUN_TYPE = "casaui/ha/supervisor_run"
CLEAR_TYPE = "casaui/ha/supervisor_clear"

UNDO_TYPE = "casaui/ha/supervisor_undo"
ASK_TYPE = "casaui/ha/supervisor_ask"
CHAT_CLEAR_TYPE = "casaui/ha/supervisor_chat_clear"
ASK_MODES = ("chat", "fix")
# Casa UI's stores that only record what happened, not what is used.
UNRELATED_STORES = frozenset({STORAGE_KEY, "casaui_device_log", "casaui_notifications_state"})
AUDIT_NAME = "Casa UI supervisor"

SERVICE_REPORT = "supervisor_report"
# The page a push opens: the journal (panelDeepLinks.ts).
PUSH_PAGE = "supraveghetor"
RELOAD_TIMEOUT = 120
AI_TIMEOUT = 90
# How long a reloaded entry's entities get to come back before it is judged.
SETTLE_SECONDS = 45

ENTRY_ID = vol.All(cv.string, vol.Match(r"^[A-Za-z0-9_-]{1,64}\Z"))

REPORT_SCHEMA = vol.Schema(
    {
        vol.Required("title"): vol.All(cv.string, vol.Length(min=1, max=120)),
        vol.Required("message"): vol.All(cv.string, vol.Length(min=1, max=1000)),
        vol.Optional("outcome", default="fixed"): vol.In(OUTCOMES),
        vol.Optional("subject"): vol.All(cv.string, vol.Length(max=200)),
        vol.Optional("details"): vol.All(cv.string, vol.Length(max=2000)),
        vol.Optional("notify", default=True): cv.boolean,
    }
)


def _now() -> datetime:
    return datetime.now(UTC)


def _new_id() -> str:
    return secrets.token_hex(8)


class Supervisor:
    """The store, the timer and one look at the house."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True)
        self.enabled = True
        self.ai_enabled = True
        # None: the first ai_task entity there is (Google Gemini's, once added).
        self.ai_entity: str | None = None
        self.journal: list[dict[str, Any]] = []
        # The owner's questions and the AI's answers, oldest first.
        self.chat: list[dict[str, Any]] = []
        # A question is being answered (not stored: a restart ends it).
        self.asking = False
        self.memory = Memory()
        self.last_run: str | None = None
        self._first_failed: dict[str, datetime] = {}
        self._lock = asyncio.Lock()
        self._unsubscribers: list[CALLBACK_TYPE] = []
        self._loaded = False

    async def async_load(self) -> None:
        if self._loaded:
            return
        data = await self._store.async_load() or {}
        self.enabled = bool(data.get("enabled", True))
        self.ai_enabled = bool(data.get("ai_enabled", True))
        self.ai_entity = data.get("ai_entity") if isinstance(data.get("ai_entity"), str) else None
        journal = data.get("journal")
        self.journal = [row for row in journal if isinstance(row, dict)] if isinstance(journal, list) else []
        chat = data.get("chat")
        self.chat = [item for item in chat if isinstance(item, dict)] if isinstance(chat, list) else []
        self.memory = Memory.from_dict(data.get("memory"))
        self.last_run = data.get("last_run") if isinstance(data.get("last_run"), str) else None
        self._loaded = True

    async def async_save(self) -> None:
        await self._store.async_save(
            {
                "enabled": self.enabled,
                "ai_enabled": self.ai_enabled,
                "ai_entity": self.ai_entity,
                "journal": self.journal,
                "chat": self.chat,
                "memory": self.memory.to_dict(),
                "last_run": self.last_run,
            }
        )

    # ----------------------------------------------------------- the timer

    async def async_start(self) -> None:
        await self.async_load()
        self.async_stop()

        @callback
        def _tick(_now: Any) -> None:
            if self.enabled:
                self.hass.async_create_background_task(self.async_run(), "casaui supervisor")

        @callback
        def _begin(_now: Any) -> None:
            _tick(_now)
            self._unsubscribers.append(async_track_time_interval(self.hass, _tick, INTERVAL))

        self._unsubscribers.append(async_call_later(self.hass, START_DELAY, _begin))

    @callback
    def async_stop(self) -> None:
        while self._unsubscribers:
            self._unsubscribers.pop()()

    # ------------------------------------------------------------ one look

    def _entry_views(self) -> list[EntryView]:
        registry = er.async_get(self.hass)
        now = _now()
        views = []
        seen_failed = set()
        for entry in self.hass.config_entries.async_entries():
            state = entry.state.value
            if state in ("setup_error", "setup_retry"):
                seen_failed.add(entry.entry_id)
                self._first_failed.setdefault(entry.entry_id, now)
            entities = []
            for item in er.async_entries_for_config_entry(registry, entry.entry_id):
                if item.disabled_by is not None:
                    continue
                current = self.hass.states.get(item.entity_id)
                if current is not None:
                    entities.append((current.state, current.last_changed))
            views.append(
                EntryView(
                    entry_id=entry.entry_id,
                    domain=entry.domain,
                    title=entry.title or entry.domain,
                    state=state,
                    disabled=entry.disabled_by is not None,
                    entities=tuple(entities),
                )
            )
        # An entry that recovered by itself starts its grace again next time.
        for entry_id in list(self._first_failed):
            if entry_id not in seen_failed:
                del self._first_failed[entry_id]
        return views

    def _entry_back(self, entry_id: str, reason: str) -> bool:
        entry = self.hass.config_entries.async_get_entry(entry_id)
        if entry is None or entry.state is not ConfigEntryState.LOADED:
            return False
        if reason != "dark":
            return True
        registry = er.async_get(self.hass)
        for item in er.async_entries_for_config_entry(registry, entry_id):
            current = self.hass.states.get(item.entity_id)
            if item.disabled_by is None and current is not None and current.state != "unavailable":
                return True
        return False

    async def _reload(self, entry_id: str) -> None:
        try:
            async with asyncio.timeout(RELOAD_TIMEOUT):
                await self.hass.config_entries.async_reload(entry_id)
        except Exception as err:  # noqa: BLE001 - one entry's failure must not stop the look
            _LOGGER.info("The supervisor could not reload %s: %s", entry_id, err)

    async def async_run(self) -> list[dict[str, Any]]:
        """Look once; answer the journal rows it added."""
        if self._lock.locked():
            return []
        async with self._lock:
            await self.async_load()
            try:
                rows = await self._look()
            except Exception:  # noqa: BLE001 - the supervisor must never break Casa UI
                _LOGGER.exception("The Casa UI supervisor's look failed")
                return []
            self.last_run = _now().isoformat()
            if rows:
                self.journal = add_rows(self.journal, rows)
            await self.async_save()
            if rows:
                await self._push(rows)
            return rows

    async def _look(self) -> list[dict[str, Any]]:
        now = _now()
        forget_old(self.memory, now)
        rows: list[dict[str, Any]] = []
        reloaded: list[tuple[Any, str]] = []

        views = self._entry_views()
        for plan in plan_entries(views, self.memory, now, self._first_failed):
            entry = plan.entry
            if plan.action == "give_up":
                self.memory.given_up[entry.entry_id] = now.isoformat()
                rows.append(
                    journal_row(
                        row_id=_new_id(), at=now, kind="gave_up", outcome="failed",
                        subject=entry.title, detail=plan.reason, entry_id=entry.entry_id,
                    )
                )
                continue
            self.memory.reloads.setdefault(entry.entry_id, []).append(now.isoformat())
            _LOGGER.info("The supervisor reloads %s (%s): %s", entry.title, entry.domain, plan.reason)
            await self._reload(entry.entry_id)
            reloaded.append((entry, plan.reason))

        if reloaded:
            # Entities come back a little after their entry.
            await asyncio.sleep(SETTLE_SECONDS)
        for entry, reason in reloaded:
            back = self._entry_back(entry.entry_id, reason)
            if back:
                self._first_failed.pop(entry.entry_id, None)
            rows.append(
                journal_row(
                    row_id=_new_id(), at=_now(), kind="reloaded" if back else "reload_failed",
                    outcome="fixed" if back else "failed", subject=entry.title, detail=reason,
                    entry_id=entry.entry_id,
                )
            )

        for row in new_log_errors(_log_rows(self.hass) or [], self.memory):
            rows.append(
                journal_row(
                    row_id=_new_id(), at=now, kind="log_error", outcome="reported",
                    subject=str(row.get("name") or ""), message=str(row.get("message") or ""),
                    detail=str(row.get("exception") or "") or None,
                )
            )

        try:
            repairs = await _repair_rows(self.hass, self.hass.config.language or "en")
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("The supervisor could not read the repairs: %s", err)
            repairs = []
        for row in new_repairs(repairs, self.memory):
            rows.append(
                journal_row(
                    row_id=_new_id(), at=now, kind="repair", outcome="reported",
                    subject=str(row.get("title") or row.get("issue_id") or ""),
                    detail=str(row.get("description") or "") or None,
                    message=str(row.get("domain") or ""),
                )
            )

        rows.extend(await self._fix(views, rows, repairs, now))
        return rows

    # ------------------------------------------------------ the AI fixer

    def _observations(
        self,
        views: list[EntryView],
        rows: list[dict[str, Any]],
        log_rows: list[Any],
        repairs: list[Any],
        levels: frozenset[str] = LOG_LEVELS,
    ) -> list[Observation]:
        observations = []
        for row in log_rows:
            level = str(row.get("level") or "").upper()
            if level not in levels:
                continue
            name = str(row.get("name") or "")
            if name.startswith("custom_components.casaui.supervisor"):
                continue
            count = row.get("count")
            observations.append(
                Observation(
                    key=f"log:{log_key(row)}", kind="log", subject=name, message=str(row.get("message") or ""),
                    detail=str(row.get("exception") or "") or None, count=count if isinstance(count, int) else None,
                    logger=name, level=level,
                )
            )
        # An entry the rules could not bring back, while it stays down.
        failing = {row.get("entry_id") for row in rows if row.get("kind") in ("reload_failed", "gave_up")}
        known = {issue.get("entry_id") for issue in self.memory.issues.values() if issue.get("kind") == "entry"}
        for view in views:
            if view.entry_id not in failing and view.entry_id not in known:
                continue
            down = view.state in FAILED_STATES or (view.state == "loaded" and is_dark(view, _now()))
            observations.append(
                Observation(
                    key=f"entry:{view.entry_id}", kind="entry", subject=view.title,
                    message=f"Integration {view.domain} \"{view.title}\" is {view.state}"
                    + ("" if view.state in FAILED_STATES else ", every entity unavailable"),
                    active=down, entry_id=view.entry_id,
                )
            )
        for row in repairs:
            if row.get("ignored"):
                continue
            observations.append(
                Observation(
                    key=f"repair:{row.get('domain')}.{row.get('issue_id')}", kind="repair",
                    subject=str(row.get("title") or row.get("issue_id") or ""),
                    message=str(row.get("title") or ""), detail=str(row.get("description") or "") or None,
                )
            )
        return observations

    async def _fix(
        self, views: list[EntryView], rows: list[dict[str, Any]], repairs: list[Any], now: datetime
    ) -> list[dict[str, Any]]:
        """Watch every issue, judge earlier fixes, and ask the AI about one."""
        issues = self.memory.issues
        fixer.observe(issues, self._observations(views, rows, _log_rows(self.hass) or [], repairs), now)
        added = self._verdict_rows(fixer.verify(issues, now), now)
        if not self.ai_enabled or not ai_allowed(self.memory, now):
            return added
        key = fixer.pick(issues, now, self.memory.ignored)
        if key is None:
            return added
        row = await self._ask_ai(issues[key], views, now)
        if row is not None:
            added.append(row)
        return added

    def _verdict_rows(self, verdicts: list[fixer.Verdict], now: datetime) -> list[dict[str, Any]]:
        """The journal rows of the fixes judged now."""
        language = self.hass.config.language
        added: list[dict[str, Any]] = []
        for verdict in verdicts:
            issue = verdict.issue
            kind = {"fixed": "ai_verified", "retry": "ai_retry", "gave_up": "ai_gave_up"}[verdict.outcome]
            title_key = {"fixed": "ai.title.fixed", "retry": "ai.title.acted", "gave_up": "ai.title.failed"}[verdict.outcome]
            message_key = {"fixed": "ai.verified", "retry": "ai.retry", "gave_up": "ai.gave_up"}[verdict.outcome]
            added.append(
                journal_row(
                    row_id=_new_id(), at=now, kind=kind, source="ai",
                    outcome={"fixed": "fixed", "retry": "reported", "gave_up": "failed"}[verdict.outcome],
                    subject=str(issue.get("subject") or ""), title=say(language, title_key),
                    message=say(language, message_key, name=_short_subject(issue), count=fixer.MAX_ATTEMPTS),
                    detail=str(issue.get("message") or "") or None, issue=verdict.key,
                )
            )
        return added

    def ai_entities(self) -> list[str]:
        return sorted(state.entity_id for state in self.hass.states.async_all("ai_task") if state.state != "unavailable")

    def _chosen_ai(self) -> str | None:
        available = self.ai_entities()
        if self.ai_entity:
            return self.ai_entity if self.ai_entity in available else None
        return available[0] if available else None

    async def _addons(self) -> dict[str, str]:
        """slug -> state of every add-on, or nothing without a Supervisor."""
        try:
            client = _supervisor_client(self.hass)
            return {addon.slug: str(getattr(addon, "state", "") or "") for addon in await client.addons.list()}
        except Exception:  # noqa: BLE001 - no Supervisor, or it did not answer
            return {}

    def _tokens(self, issue: dict[str, Any]) -> list[str]:
        text = f"{issue.get('logger') or ''}\n{issue.get('message') or ''}\n{issue.get('detail') or ''}"
        tokens = fixer.tokens_of(text)
        # An automation's error names its entity; its YAML is found by its id.
        for token in list(tokens):
            if token.startswith(("automation.", "script.")):
                state = self.hass.states.get(token)
                config_id = state.attributes.get("id") if state is not None else None
                if isinstance(config_id, str) and config_id:
                    tokens.append(config_id)
                if token.startswith("script."):
                    tokens.append(f"{token.split('.', 1)[1]}:")
        return tokens

    def _read_config_files(self) -> dict[str, str]:
        """The YAML the AI may be shown and edit: configuration, automations,
        scripts, scenes and packages (never secrets or .storage)."""
        base = Path(self.hass.config.config_dir)
        names = ["configuration.yaml", "automations.yaml", "scripts.yaml", "scenes.yaml"]
        packages = base / "packages"
        if packages.is_dir():
            names += sorted(
                str(path.relative_to(base)) for path in packages.rglob("*") if path.suffix in (".yaml", ".yml")
            )[:40]
        files = {}
        for name in names:
            try:
                files[name] = read_config_file(str(base), name).get("content") or ""
            except (AdminToolError, OSError):
                continue
        return {name: text for name, text in files.items() if text}

    def _used_by_casaui(self, entity_ids: list[str]) -> set[str]:
        """The entity ids Casa UI's stores and its people's preferences name
        (pages, cameras, rooms, modes), and the dashboards'; not the journals,
        which name every entity that ever logged an error."""
        storage = Path(self.hass.config.config_dir) / ".storage"
        used: set[str] = set()
        try:
            paths = [*storage.glob("casaui*"), *storage.glob("frontend.user_data_*"), *storage.glob("lovelace*")]
            texts = [
                path.read_text(encoding="utf-8", errors="replace")
                for path in paths
                if path.is_file() and path.name not in UNRELATED_STORES
            ]
        except OSError:
            return set(entity_ids)
        for entity_id in entity_ids:
            if any(entity_id in text for text in texts):
                used.add(entity_id)
        return used

    async def _disable_candidates(self, tokens: list[str]) -> frozenset[str]:
        """Entities an error names that nothing uses: those may be disabled."""
        from homeassistant.components.automation import automations_with_entity  # noqa: PLC0415
        from homeassistant.components.script import scripts_with_entity  # noqa: PLC0415

        registry = er.async_get(self.hass)
        named = [token for token in tokens if "." in token and registry.async_get(token) is not None]
        if not named:
            return frozenset()
        used = await self.hass.async_add_executor_job(self._used_by_casaui, named)
        free = set()
        for entity_id in named:
            entry = registry.async_get(entity_id)
            if entry is None or entry.disabled_by is not None or entity_id in used:
                continue
            if entity_id.split(".", 1)[0] in fixer.NEVER_DISABLE:
                continue
            if automations_with_entity(self.hass, entity_id) or scripts_with_entity(self.hass, entity_id):
                continue
            free.add(entity_id)
        return frozenset(free)

    def _entry_lines(self, issue: dict[str, Any], views: list[EntryView]) -> list[str]:
        text = f"{issue.get('logger') or ''} {issue.get('subject') or ''} {issue.get('message') or ''} {issue.get('entry_id') or ''}".lower()
        eligible = [view for view in views if view.domain not in NEVER_RELOAD and not view.disabled]
        named = [
            view
            for view in eligible
            if view.entry_id.lower() in text
            or re.search(rf"(?<![a-z0-9_]){re.escape(view.domain.lower())}(?![a-z0-9_])", text)
            or view.state != "loaded"
        ]
        return [f'{view.entry_id} {view.domain} "{view.title}" {view.state}' for view in (named or eligible)][:40]

    async def _ask_ai(
        self, issue: dict[str, Any], views: list[EntryView], now: datetime, request: str | None = None
    ) -> dict[str, Any] | None:
        entity_id = self._chosen_ai()
        if entity_id is None or not self.hass.services.has_service("ai_task", "generate_data"):
            return None
        language = self.hass.config.language
        addons = await self._addons()
        tokens = self._tokens(issue)
        can_change = fixer.changes_today(self.memory.issues, now) < fixer.CHANGES_PER_DAY
        files = await self.hass.async_add_executor_job(self._read_config_files) if can_change else {}
        excerpts = fixer.snippets(files, tokens) if tokens else []
        shown = {path: files[path] for path, _ in excerpts}
        disable = await self._disable_candidates(tokens) if can_change else frozenset()
        allowed = fixer.Allowed(
            # A device out of reach is not brought back by a reload, which can lose its entities.
            entries=frozenset()
            if issue.get("blip")
            else frozenset(view.entry_id for view in views if view.domain not in NEVER_RELOAD and not view.disabled),
            addons=frozenset(addons),
            entities=disable,
            files=shown,
            can_change=can_change,
        )
        addon_lines = [f"{slug} ({state})" if state else slug for slug, state in addons.items()]
        self.memory.ai_calls.append(now.isoformat())
        try:
            async with asyncio.timeout(AI_TIMEOUT):
                answer = await self.hass.services.async_call(
                    "ai_task",
                    "generate_data",
                    {
                        "task_name": "Casa UI supervisor",
                        "entity_id": entity_id,
                        "instructions": fixer.instructions(
                            language, issue, excerpts, self._entry_lines(issue, views), addon_lines, can_change, request
                        ),
                        "structure": fixer.structure(),
                    },
                    blocking=True,
                    return_response=True,
                )
        except Exception as err:  # noqa: BLE001 - a quota or a network error: try again later
            _LOGGER.info("The supervisor's AI (%s) did not answer: %s", entity_id, err)
            return None
        choice = fixer.parse((answer or {}).get("data"), allowed)
        if choice is None:
            return None
        _LOGGER.info("The supervisor's AI chose %s %s for %s", choice.action, choice.target or choice.path or "", issue["key"])
        return await self._carry_out(issue, choice, views, now)

    async def _carry_out(
        self, issue: dict[str, Any], choice: fixer.Choice, views: list[EntryView], now: datetime
    ) -> dict[str, Any]:
        language = self.hass.config.language
        attempts = issue.setdefault("attempts", [])
        target = choice.target or choice.path
        detail_lines = [f"{choice.action} {target or ''}".strip()]
        undo: dict[str, Any] | None = None
        quiet = False
        if choice.action in ("none", "mute"):
            if choice.refused:
                # The AI wanted something it may not do: noted, and asked again later.
                attempts.append({"at": now.isoformat(), "action": "refused", "target": choice.refused, "result": "failed"})
                detail_lines.append(f"(refused: {choice.refused})")
                issue["status"] = "gave_up" if len(attempts) >= fixer.MAX_ATTEMPTS else "watching"
                issue["acted_at"] = now.isoformat()
            elif choice.action == "mute":
                issue["status"] = "muted"
                quiet = True
            else:
                issue["status"] = "advised"
                issue["advised_at"] = now.isoformat()
            outcome = "reported"
        else:
            error: str | None = None
            try:
                undo = await self._act(choice)
            except Exception as err:  # noqa: BLE001 - reported in the journal
                error = str(err) or type(err).__name__
            attempts.append(
                {"at": now.isoformat(), "action": choice.action, "target": target, "result": "failed" if error else "pending"}
            )
            issue["acted_at"] = now.isoformat()
            if error:
                detail_lines.append(f"({error})")
                issue["status"] = "gave_up" if len(attempts) >= fixer.MAX_ATTEMPTS else "watching"
                outcome = "failed"
            else:
                issue["status"] = "fixing"
                issue["settle"] = True
                outcome = "reported"
            if choice.action == "edit_config" and choice.find is not None and choice.replace is not None:
                detail_lines.append(fixer.diff_text(choice.find, choice.replace))
        if choice.explanation:
            detail_lines.append(choice.explanation)
        names = {view.entry_id: view.title for view in views}
        row = journal_row(
            row_id=_new_id(), at=_now(), kind="ai_fix", source="ai", outcome=outcome,
            subject=names.get(choice.target or "", str(issue.get("subject") or "")),
            title=say(language, "ai.title.acted" if choice.action not in ("none", "mute") else "ai.title.advice"),
            message=choice.summary, detail="\n".join(detail_lines),
            entry_id=choice.target if choice.action == "reload_entry" else None, issue=issue["key"], undo=undo,
        )
        if quiet:
            row["quiet"] = True
        if outcome == "failed" and len(detail_lines) > 1:
            row["error"] = detail_lines[1].strip("()")[:300]
        return row

    async def _act(self, choice: fixer.Choice) -> dict[str, Any] | None:
        """Applies the AI's choice; answers how to take it back, if it changed anything.
        Raises when it could not be applied."""
        action, target = choice.action, choice.target
        if action == "reload_entry" and target:
            if len(self.memory.reloads.get(target, [])) >= RELOAD_LIMIT:
                raise RuntimeError("reloaded too often today")
            self.memory.reloads.setdefault(target, []).append(_now().isoformat())
            await self._reload(target)
            await asyncio.sleep(SETTLE_SECONDS)
            if not self._entry_back(target, "failed"):
                raise RuntimeError("the entry did not come back")
            return None
        if action == "reload_yaml" and target:
            await self._reload_yaml(target)
            return None
        if action == "restart_addon" and target:
            client = _supervisor_client(self.hass)
            try:
                await client.addons.restart_addon(target)
            except Exception:  # noqa: BLE001 - a stopped add-on is started instead
                await client.addons.start_addon(target)
            return None
        if action == "disable_entity" and target:
            er.async_get(self.hass).async_update_entity(target, disabled_by=er.RegistryEntryDisabler.USER)
            await audit(self.hass, AUDIT_NAME, "entity_disable", {"entity_id": target})
            return {"type": "entity", "entity_id": target}
        if action == "edit_config" and choice.path and choice.find is not None and choice.replace is not None:
            return await self._edit(choice.path, choice.find, choice.replace)
        raise RuntimeError(f"cannot {action}")

    async def _reload_yaml(self, domain: str) -> None:
        if domain == "all":
            await self.hass.services.async_call("homeassistant", "reload_all", {}, blocking=True)
        elif domain == "homeassistant":
            await self.hass.services.async_call("homeassistant", "reload_core_config", {}, blocking=True)
        elif self.hass.services.has_service(domain, "reload"):
            await self.hass.services.async_call(domain, "reload", {}, blocking=True)
        else:
            raise RuntimeError(f"{domain} has nothing to reload")

    async def _edit(self, path: str, find: str, replace: str) -> dict[str, Any]:
        """One exact replacement in a YAML file, under Home Assistant's
        configuration check, with the old file kept for undo."""
        config_dir = self.hass.config.config_dir
        async with _WRITE_LOCK:
            current = await self.hass.async_add_executor_job(read_config_file, config_dir, path)
            content = fixer.apply_edit(current.get("content") or "", find, replace)
            before = set(await check_configuration(self.hass))
            stamp = _now().strftime("%Y%m%dT%H%M%S%fZ")
            written = await self.hass.async_add_executor_job(backup_and_write, config_dir, path, content, stamp)
            errors = [error for error in await check_configuration(self.hass) if error not in before]
            if errors:
                await self.hass.async_add_executor_job(restore, written)
                await audit(self.hass, AUDIT_NAME, "file_write_reverted", {"path": path, "errors": errors})
                raise RuntimeError("the configuration check failed, file put back: " + "; ".join(errors)[:300])
            await self.hass.async_add_executor_job(prune_backups, config_dir)
        await audit(self.hass, AUDIT_NAME, "file_write", {"path": path, "backup": written["backup_relative"]})
        await self._reload_yaml(fixer.reload_for(path))
        return {"type": "file", "path": path, "backup": written["backup"]}

    async def async_undo(self, row_id: str) -> dict[str, Any]:
        """Takes back the fix of one journal row; answers the new row."""
        await self.async_load()
        row = next((item for item in self.journal if item.get("id") == row_id), None)
        undo = row.get("undo") if row else None
        if not row or not isinstance(undo, dict) or row.get("undone"):
            raise ValueError("Nothing to undo there.")
        async with self._lock:
            if undo.get("type") == "entity":
                registry = er.async_get(self.hass)
                registry.async_update_entity(undo["entity_id"], disabled_by=None)
                await audit(self.hass, AUDIT_NAME, "entity_enable", {"entity_id": undo["entity_id"]})
                # Back at once, not after Home Assistant's own half-minute wait.
                entry = registry.async_get(undo["entity_id"])
                if entry is not None and entry.config_entry_id:
                    await self._reload(entry.config_entry_id)
            elif undo.get("type") == "file":
                config_dir = self.hass.config.config_dir
                backup = Path(str(undo.get("backup") or ""))
                base = (Path(config_dir) / BACKUP_DIR).resolve()
                if not backup.is_file() or base not in backup.resolve().parents:
                    raise ValueError("The backup of that file is gone.")
                async with _WRITE_LOCK:
                    old = await self.hass.async_add_executor_job(backup.read_text, "utf-8")
                    stamp = _now().strftime("%Y%m%dT%H%M%S%fZ")
                    await self.hass.async_add_executor_job(backup_and_write, config_dir, undo["path"], old, stamp)
                await audit(self.hass, AUDIT_NAME, "file_restore", {"path": undo["path"]})
                await self._reload_yaml(fixer.reload_for(undo["path"]))
            else:
                raise ValueError("Nothing to undo there.")
            row["undone"] = True
            issue = self.memory.issues.get(str(row.get("issue") or ""))
            if issue is not None:
                for attempt in issue.get("attempts") or []:
                    if attempt.get("result") in ("pending", "fixed"):
                        attempt["result"] = "undone by the owner"
                # Not tried again on its own today.
                issue["status"] = "advised"
                issue["advised_at"] = _now().isoformat()
            language = self.hass.config.language
            new = journal_row(
                row_id=_new_id(), at=_now(), kind="undone", source="casaui", outcome="reported",
                subject=str(row.get("subject") or ""), title=say(language, "ai.title.advice"),
                message=say(language, "ai.undone", name=str(row.get("message") or row.get("subject") or "")[:200].rstrip(". ")),
            )
            self.journal = add_rows(self.journal, [new])
            await self.async_save()
        return new

    # ------------------------------------------------- the owner's question

    def _ask_observations(
        self, views: list[EntryView], log_rows: list[Any], repairs: list[Any], now: datetime
    ) -> tuple[list[Observation], list[str]]:
        """Every problem there is right now, warnings too, and the keys of
        those present (an entry only while it is down)."""
        observations = self._observations(views, [], log_rows, repairs, LOG_LEVELS | WARNING_LEVELS)
        seen = {item.key for item in observations}
        for view in views:
            key = f"entry:{view.entry_id}"
            if view.disabled or view.domain in CORE_DOMAINS or key in seen:
                continue
            failed = view.state in FAILED_STATES
            if failed or (view.state == "loaded" and is_dark(view, now)):
                observations.append(
                    Observation(
                        key=key, kind="entry", subject=view.title,
                        message=f"Integration {view.domain} \"{view.title}\" is {view.state}"
                        + ("" if failed else ", every entity unavailable"),
                        entry_id=view.entry_id,
                    )
                )
        present = [item.key for item in observations if item.kind != "entry" or item.active]
        return observations, present

    def can_ask(self) -> str | None:
        """Why a question cannot be asked now, or None."""
        if not self.ai_enabled:
            return "ai_off"
        if self._chosen_ai() is None or not self.hass.services.has_service("ai_task", "generate_data"):
            return "no_ai"
        if self.asking:
            return "busy"
        return None

    async def async_ask(self, message: str, mode: str = "chat") -> None:
        """Notes the owner's question and answers it in the background."""
        await self.async_load()
        if reason := self.can_ask():
            raise AskRefused(reason)
        self.asking = True
        self.chat = add_chat(self.chat, [chat_message(message_id=_new_id(), at=_now(), role="person", text=message)])
        await self.async_save()
        self.hass.async_create_background_task(self._answer(message, mode), "casaui supervisor question")

    async def _answer(self, message: str, mode: str) -> None:
        language = self.hass.config.language
        lines: list[str] = []
        row_ids: list[str] = []
        try:
            async with self._lock:
                lines, row_ids = await self._work_on(message, mode)
        except Exception:  # noqa: BLE001 - the owner gets an answer either way
            _LOGGER.exception("The Casa UI supervisor could not answer a question")
            lines = [say(language, "ask.silent")]
        finally:
            text = "\n".join(lines) or say(language, "ask.nothing")
            reply = chat_message(message_id=_new_id(), at=_now(), role="ai", text=text, rows=row_ids)
            self.chat = add_chat(self.chat, [reply])
            self.asking = False
            await self.async_save()

    async def _work_on(self, message: str, mode: str) -> tuple[list[str], list[str]]:
        """The answer's lines and the journal rows of what was done."""
        language = self.hass.config.language
        now = _now()
        forget_old(self.memory, now)
        views = self._entry_views()
        try:
            repairs = await _repair_rows(self.hass, language or "en")
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("The supervisor could not read the repairs: %s", err)
            repairs = []
        observations, present = self._ask_observations(views, _log_rows(self.hass) or [], repairs, now)
        issues = self.memory.issues
        fixer.observe(issues, observations, now)
        rows = self._verdict_rows(fixer.verify(issues, now), now)
        plan = fixer.ask_plan(issues, present, self.memory.ignored)
        lines: list[str] = []
        if mode == "fix":
            selected = plan.order
        elif not ask_allowed(self.memory, now):
            lines.append(say(language, "ask.limit"))
            selected = []
        else:
            routed = await self._route(message, plan.order, views, now)
            if routed is None:
                lines.append(say(language, "ask.silent"))
                selected = []
            else:
                reply, chosen = routed
                if reply:
                    lines.append(reply)
                selected = [plan.order[index] for index in chosen]
        working = mode == "fix" or bool(selected)
        split = fixer.split_selected(issues, selected)
        row_ids: list[str] = []
        for key in split.ask:
            issue = issues[key]
            if not ask_allowed(self.memory, _now()):
                lines.append(say(language, "ask.limit"))
                break
            row = await self._ask_ai(issue, views, _now(), request=message)
            if row is None:
                lines.append("• " + say(language, "ask.no_answer", name=_short_subject(issue)))
                continue
            rows.append(row)
            row_ids.append(row["id"])
            text = str(row.get("message") or _short_subject(issue))
            if row.get("error"):
                text += " " + say(language, "ask.failed", error=row["error"])
            lines.append(f"• {text}")
        for key in split.fixing:
            lines.append("• " + say(language, "ask.fixing", name=_short_subject(issues[key])))
        for key in split.fixed:
            lines.append("• " + say(language, "ask.fixed", name=_short_subject(issues[key])))
        if working and split.more:
            lines.append(say(language, "ask.more", count=split.more))
        if working and plan.muted:
            lines.append(say(language, "ask.muted", count=plan.muted))
        if mode == "fix" and not plan.order:
            lines.append(say(language, "ask.nothing"))
        if rows:
            self.journal = add_rows(self.journal, rows)
        return lines, row_ids

    async def _route(
        self, message: str, order: list[str], views: list[EntryView], now: datetime
    ) -> tuple[str, list[int]] | None:
        """The AI reads the question with the problems: its reply, and what to work on."""
        entity_id = self._chosen_ai()
        if entity_id is None:
            return None
        issues = self.memory.issues
        addons = await self._addons()
        down = [
            f'{view.entry_id} {view.domain} "{view.title}" {view.state}'
            for view in views
            if not view.disabled and (view.state != "loaded" or is_dark(view, now))
        ]
        recent = [_recent_line(row) for row in self.journal[:8]]
        self.memory.ai_calls.append(now.isoformat())
        try:
            async with asyncio.timeout(AI_TIMEOUT):
                answer = await self.hass.services.async_call(
                    "ai_task",
                    "generate_data",
                    {
                        "task_name": "Casa UI supervisor question",
                        "entity_id": entity_id,
                        "instructions": fixer.ask_instructions(
                            self.hass.config.language,
                            message,
                            [fixer.issue_line(issues[key]) for key in order],
                            down,
                            [f"{slug} ({state})" if state else slug for slug, state in addons.items()],
                            recent,
                        ),
                        "structure": fixer.ask_structure(),
                    },
                    blocking=True,
                    return_response=True,
                )
        except Exception as err:  # noqa: BLE001 - said in the answer
            _LOGGER.info("The supervisor's AI (%s) did not answer a question: %s", entity_id, err)
            return None
        return fixer.parse_ask((answer or {}).get("data"), len(order))

    # ------------------------------------------------------------ the push

    async def _admin_people(self) -> list[str]:
        people = []
        for state in self.hass.states.async_all("person"):
            user_id = state.attributes.get("user_id")
            user = await self.hass.auth.async_get_user(user_id) if isinstance(user_id, str) else None
            if user is not None and user.is_active and user.is_admin:
                people.append(state.entity_id)
        return sorted(people)

    async def _send(self, title: str, message: str) -> None:
        if not self.hass.services.has_service(DOMAIN, "notify"):
            return
        data: dict[str, Any] = {"title": title, "message": message, "page": PUSH_PAGE}
        people = await self._admin_people()
        if people:
            data["to"] = people
        try:
            await self.hass.services.async_call(DOMAIN, "notify", data, blocking=True)
        except Exception as err:  # noqa: BLE001 - the journal has it anyway
            _LOGGER.info("The supervisor's push was not sent: %s", err)

    async def _push(self, rows: list[dict[str, Any]]) -> None:
        push = push_for(self.hass.config.language, rows)
        if push is not None:
            await self._send(*push)

    async def async_report(self, call: ServiceCall) -> dict[str, Any]:
        """An assistant's own report: in the journal, and pushed unless told not to."""
        await self.async_load()
        data = call.data
        row = journal_row(
            row_id=_new_id(), at=_now(), kind="ai", source="ai", outcome=data["outcome"],
            subject=data.get("subject") or data["title"], title=data["title"],
            message=data["message"], detail=data.get("details"),
        )
        self.journal = add_rows(self.journal, [row])
        await self.async_save()
        if data["notify"]:
            await self._send(data["title"], data["message"])
        return {"id": row["id"]}

    # ------------------------------------------------------------ settings

    def answer(self) -> dict[str, Any]:
        ignored = []
        for entry_id in self.memory.ignored:
            entry = self.hass.config_entries.async_get_entry(entry_id)
            ignored.append({"entry_id": entry_id, "title": entry.title if entry else entry_id})
        return {
            "enabled": self.enabled,
            "last_run": self.last_run,
            "interval_minutes": int(INTERVAL.total_seconds() // 60),
            "journal": [_public(row) for row in self.journal],
            "chat": self.chat,
            "asking": self.asking,
            "ignored": ignored,
            "ai": {
                "enabled": self.ai_enabled,
                "entity": self.ai_entity,
                "entities": self.ai_entities(),
                "active": self._chosen_ai(),
                "calls_today": len(self.memory.ai_calls),
                "daily_limit": AI_CALLS_KEPT,
            },
        }


def _public(row: dict[str, Any]) -> dict[str, Any]:
    """A journal row as the app gets it: whether it can be undone, not how."""
    public = {key: value for key, value in row.items() if key not in ("undo", "quiet")}
    if row.get("undo") and not row.get("undone"):
        public["undoable"] = True
    return public


def _short_subject(issue: dict[str, Any]) -> str:
    """What a push calls an issue: its entry's title, or its error's first line."""
    if issue.get("kind") != "log":
        return str(issue.get("subject") or "")[:120]
    line = str(issue.get("message") or issue.get("subject") or "").split("\n", 1)[0].strip()
    return line if len(line) <= 120 else f"{line[:119]}…"


def _recent_line(row: dict[str, Any]) -> str:
    """One journal row as the AI reads it with a question."""
    what = row.get("message") or row.get("subject") or ""
    head = row.get("title") or row.get("kind") or ""
    line = " ".join(f"{row.get('at', '')[:16]} {head}: {what} ({row.get('outcome')})".split())
    return line[:300]


class AskRefused(Exception):
    """A question that cannot be asked now; the code says why."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def supervisor_of(hass: HomeAssistant) -> Supervisor:
    return hass.data[DOMAIN][DATA_SUPERVISOR]


def _refuse(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can see the supervisor.")
    return True


@websocket_api.websocket_command({vol.Required("type"): GET_TYPE})
@websocket_api.async_response
async def _ws_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    supervisor = supervisor_of(hass)
    await supervisor.async_load()
    connection.send_result(msg["id"], supervisor.answer())


@websocket_api.websocket_command(
    {
        vol.Required("type"): SET_TYPE,
        vol.Optional("enabled"): bool,
        vol.Optional("ignore"): ENTRY_ID,
        vol.Optional("unignore"): ENTRY_ID,
        vol.Optional("ai_enabled"): bool,
        vol.Optional("ai_entity"): vol.Any(None, vol.Match(r"^ai_task\.[a-z0-9_]{1,250}\Z")),
    }
)
@websocket_api.async_response
async def _ws_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    supervisor = supervisor_of(hass)
    await supervisor.async_load()
    if "enabled" in msg:
        supervisor.enabled = msg["enabled"]
    if "ai_enabled" in msg:
        supervisor.ai_enabled = msg["ai_enabled"]
    if "ai_entity" in msg:
        supervisor.ai_entity = msg["ai_entity"]
    if (entry_id := msg.get("ignore")) and entry_id not in supervisor.memory.ignored:
        supervisor.memory.ignored.append(entry_id)
    if entry_id := msg.get("unignore"):
        supervisor.memory.ignored = [item for item in supervisor.memory.ignored if item != entry_id]
        supervisor.memory.given_up.pop(entry_id, None)
    await supervisor.async_save()
    connection.send_result(msg["id"], supervisor.answer())


@websocket_api.websocket_command({vol.Required("type"): RUN_TYPE})
@websocket_api.async_response
async def _ws_run(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    rows = await supervisor_of(hass).async_run()
    connection.send_result(msg["id"], {"rows": len(rows)})


@websocket_api.websocket_command({vol.Required("type"): CLEAR_TYPE})
@websocket_api.async_response
async def _ws_clear(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    supervisor = supervisor_of(hass)
    await supervisor.async_load()
    supervisor.journal = []
    await supervisor.async_save()
    connection.send_result(msg["id"], supervisor.answer())


@websocket_api.websocket_command({vol.Required("type"): UNDO_TYPE, vol.Required("row_id"): vol.Match(r"^[0-9a-f]{16}\Z")})
@websocket_api.async_response
async def _ws_undo(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    supervisor = supervisor_of(hass)
    try:
        await supervisor.async_undo(msg["row_id"])
    except ValueError as err:
        connection.send_error(msg["id"], "not_undoable", str(err))
        return
    except Exception as err:  # noqa: BLE001 - said to the person, not swallowed
        _LOGGER.warning("The supervisor could not undo %s: %s", msg["row_id"], err)
        connection.send_error(msg["id"], "undo_failed", str(err))
        return
    connection.send_result(msg["id"], supervisor.answer())


@websocket_api.websocket_command(
    {
        vol.Required("type"): ASK_TYPE,
        vol.Required("message"): vol.All(cv.string, vol.Strip, vol.Length(min=1, max=1000)),
        vol.Optional("mode", default="chat"): vol.In(ASK_MODES),
    }
)
@websocket_api.async_response
async def _ws_ask(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    supervisor = supervisor_of(hass)
    try:
        await supervisor.async_ask(msg["message"], msg["mode"])
    except AskRefused as err:
        connection.send_error(msg["id"], err.code, say(hass.config.language, f"ask.{err.code}"))
        return
    connection.send_result(msg["id"], supervisor.answer())


@websocket_api.websocket_command({vol.Required("type"): CHAT_CLEAR_TYPE})
@websocket_api.async_response
async def _ws_chat_clear(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse(connection, msg):
        return
    supervisor = supervisor_of(hass)
    await supervisor.async_load()
    if not supervisor.asking:
        supervisor.chat = []
        await supervisor.async_save()
    connection.send_result(msg["id"], supervisor.answer())


def async_register_supervisor(hass: HomeAssistant) -> None:
    """The store, the commands and the report action, once per start."""
    supervisor = Supervisor(hass)
    hass.data.setdefault(DOMAIN, {})[DATA_SUPERVISOR] = supervisor

    async def report(call: ServiceCall) -> dict[str, Any] | None:
        if call.context.user_id:
            user = await hass.auth.async_get_user(call.context.user_id)
            if user is None or not user.is_admin:
                raise Unauthorized(context=call.context)
        answer = await supervisor.async_report(call)
        return answer if call.return_response else None

    hass.services.async_register(
        DOMAIN, SERVICE_REPORT, report, schema=REPORT_SCHEMA, supports_response=SupportsResponse.OPTIONAL
    )
    for handler in (_ws_get, _ws_set, _ws_run, _ws_clear, _ws_undo, _ws_ask, _ws_chat_clear):
        websocket_api.async_register_command(hass, handler)


async def async_start_supervisor(hass: HomeAssistant) -> None:
    supervisor = hass.data.get(DOMAIN, {}).get(DATA_SUPERVISOR)
    if supervisor is None:
        return
    try:
        await supervisor.async_start()
    except Exception:  # noqa: BLE001 - the supervisor must not take the panel down
        _LOGGER.exception("The Casa UI supervisor could not start")


def async_stop_supervisor(hass: HomeAssistant) -> None:
    supervisor = hass.data.get(DOMAIN, {}).get(DATA_SUPERVISOR)
    if supervisor is not None:
        supervisor.async_stop()

