"""Casa UI's supervisor: it watches the house, fixes what is safe, and says so.

Every five minutes, from three minutes after Home Assistant started, it looks
at:

* integration entries whose setup failed, for more than ten minutes, and
  entries that loaded but whose entities are all unavailable for twenty
  minutes: it reloads them, at most three times a day each, and checks they
  came back;
* errors newly written to Home Assistant's log, and new repairs: it reports
  them (it cannot fix those by itself; the scheduled assistant can).

Reloading an entry is the only thing it ever does to the house: nothing is
deleted, disabled or edited. What it did goes in a journal (Settings > System
> Supervisor) and in one push to the administrators, through casaui.notify,
whose tap opens the journal. The rules are in supervisor_rules.py.

An assistant that fixes something itself (the scheduled Claude session, with
the "Casa UI diagnostics" tools) reports it through the
``casaui.supervisor_report`` action: the same journal, the same push.

Commands, administrators only:

* ``casaui/ha/supervisor`` answers ``{enabled, last_run, journal, ignored}``.
* ``casaui/ha/supervisor_set`` ``{enabled?, ignore?, unignore?}`` turns it on or
  off, or leaves one integration entry alone (or no longer).
* ``casaui/ha/supervisor_run`` looks now and answers ``{rows}``, what it added.
* ``casaui/ha/supervisor_clear`` empties the journal.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
import logging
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
    AI_DAILY_LIMIT,
    INTERVAL,
    OUTCOMES,
    RELOAD_LIMIT,
    START_DELAY,
    EntryView,
    Memory,
    add_rows,
    ai_allowed,
    ai_instructions,
    ai_structure,
    ai_worth_asking,
    forget_old,
    journal_row,
    new_log_errors,
    new_repairs,
    parse_ai_answer,
    plan_entries,
    push_for,
    say,
)

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.supervisor"
STORAGE_VERSION = 1
DATA_SUPERVISOR = "supervisor"

GET_TYPE = "casaui/ha/supervisor"
SET_TYPE = "casaui/ha/supervisor_set"
RUN_TYPE = "casaui/ha/supervisor_run"
CLEAR_TYPE = "casaui/ha/supervisor_clear"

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

        if self.ai_enabled and (worth := ai_worth_asking(rows)) and ai_allowed(self.memory, now):
            ai_row = await self._ask_ai(worth, views)
            if ai_row is not None:
                rows.append(ai_row)
        return rows

    # -------------------------------------------------------------- the AI

    def ai_entities(self) -> list[str]:
        return sorted(state.entity_id for state in self.hass.states.async_all("ai_task") if state.state != "unavailable")

    def _chosen_ai(self) -> str | None:
        available = self.ai_entities()
        if self.ai_entity:
            return self.ai_entity if self.ai_entity in available else None
        return available[0] if available else None

    async def _addons(self) -> list[str]:
        try:
            client = _supervisor_client(self.hass)
            return sorted(addon.slug for addon in await client.addons.list())
        except Exception:  # noqa: BLE001 - no Supervisor, or it did not answer
            return []

    async def _ask_ai(self, worth: list[dict[str, Any]], views: list[EntryView]) -> dict[str, Any] | None:
        entity_id = self._chosen_ai()
        if entity_id is None or not self.hass.services.has_service("ai_task", "generate_data"):
            return None
        addons = await self._addons()
        language = self.hass.config.language
        self.memory.ai_calls.append(_now().isoformat())
        try:
            async with asyncio.timeout(AI_TIMEOUT):
                answer = await self.hass.services.async_call(
                    "ai_task",
                    "generate_data",
                    {
                        "task_name": "Casa UI supervisor",
                        "entity_id": entity_id,
                        "instructions": ai_instructions(language, worth, views, addons),
                        "structure": ai_structure(),
                    },
                    blocking=True,
                    return_response=True,
                )
        except Exception as err:  # noqa: BLE001 - a quota or a network error: the rules' push still goes
            _LOGGER.info("The supervisor's AI (%s) did not answer: %s", entity_id, err)
            return None
        parsed = parse_ai_answer((answer or {}).get("data"), views, addons)
        if parsed is None:
            return None
        outcome = "reported"
        if parsed.action != "none":
            done = await self._ai_act(parsed.action, parsed.target)
            outcome = "fixed" if done else "failed"
        _LOGGER.info("The supervisor's AI chose %s %s: %s", parsed.action, parsed.target or "", parsed.summary)
        names = {view.entry_id: view.title for view in views}
        return journal_row(
            row_id=_new_id(), at=_now(), kind="ai_fix", source="ai", outcome=outcome,
            subject=names.get(parsed.target or "", parsed.target or entity_id),
            title=say(language, "ai.title.acted" if parsed.action != "none" else "ai.title.advice"),
            message=parsed.summary,
            detail="\n".join(filter(None, [f"{parsed.action} {parsed.target or ''}".strip(), parsed.explanation])),
            entry_id=parsed.target if parsed.action == "reload_entry" else None,
        )

    async def _ai_act(self, action: str, target: str | None) -> bool:
        """The one action the AI picked, from the allow-list only."""
        try:
            if action == "reload_entry" and target:
                if len(self.memory.reloads.get(target, [])) >= RELOAD_LIMIT:
                    return False
                self.memory.reloads.setdefault(target, []).append(_now().isoformat())
                await self._reload(target)
                await asyncio.sleep(SETTLE_SECONDS)
                return self._entry_back(target, "failed")
            if action == "reload_automations":
                await self.hass.services.async_call("automation", "reload", {}, blocking=True)
                return True
            if action == "reload_scripts":
                await self.hass.services.async_call("script", "reload", {}, blocking=True)
                return True
            if action == "restart_addon" and target:
                await _supervisor_client(self.hass).addons.restart_addon(target)
                return True
        except Exception as err:  # noqa: BLE001
            _LOGGER.info("The supervisor's AI action %s %s failed: %s", action, target, err)
        return False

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
            "journal": self.journal,
            "ignored": ignored,
            "ai": {
                "enabled": self.ai_enabled,
                "entity": self.ai_entity,
                "entities": self.ai_entities(),
                "active": self._chosen_ai(),
                "calls_today": len(self.memory.ai_calls),
                "daily_limit": AI_DAILY_LIMIT,
            },
        }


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
    for handler in (_ws_get, _ws_set, _ws_run, _ws_clear):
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

