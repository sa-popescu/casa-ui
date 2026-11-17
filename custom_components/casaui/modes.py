"""Casa UI house modes in Home Assistant: storage, commands, action and triggers.

* ``casaui/modes/get`` (any signed-in user) answers the modes as stored:
  ``{modes, fingerprint, revision, updated_at, active_mode, last_activation,
  entity_id}``.
* ``casaui/modes/set`` ``{modes, expected_fingerprint}`` (an administrator)
  stores ``modes`` only if the document still has ``expected_fingerprint``, and
  answers ``{status: "saved" | "conflict", ...}`` with the new modes or the
  stored ones that were not replaced.
* ``casaui/modes/activate`` ``{mode_id}`` (any signed-in user) runs the mode
  and answers its result (house_modes.HouseModesRuntime._result). A mode still
  running after ACTIVATE_ANSWER_SECONDS is answered with status "running"; it
  goes on and its outcome lands on the select entity.
* The action ``casaui.activate_mode`` ``{mode_id}`` does the same for
  automations, scripts and voice, and returns the result as response data.
* select.py adds ``select.casaui_mod_casa`` ("Mod casă"), whose options are the
  modes and whose change runs one.
* The automatic triggers each mode enables (everyone left, the first person
  arrived, a time, sunset or sunrise) switch the house here, never to the mode
  it is already in.

The logic is in house_modes.py; this module gives it a Store under
.storage/casaui_modes, the house as Home Assistant knows it, and the event
helpers.
"""

from __future__ import annotations

import asyncio
from datetime import timedelta
import logging
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import (
    CALLBACK_TYPE,
    Context,
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
    callback,
)
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_added_domain,
    async_track_state_change_event,
    async_track_sunrise,
    async_track_sunset,
    async_track_time_change,
)
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .house_modes import (
    ACTION_DOMAINS,
    is_room_climate,
    RUN_DOMAINS,
    ActivationContext,
    EntityView,
    HouseModesError,
    HouseModesRuntime,
    HouseModesStore,
    InvalidModesError,
    ModesPermissionError,
    ModesRecord,
    UnknownModeError,
    presence_summary,
    presence_transition,
    should_auto_activate,
)

_LOGGER = logging.getLogger(__name__)

STORAGE_VERSION = 1
STORAGE_KEY = "casaui_modes"
DATA_MODES = "house_modes"
GET_TYPE = "casaui/modes/get"
SET_TYPE = "casaui/modes/set"
ACTIVATE_TYPE = "casaui/modes/activate"
SERVICE_ACTIVATE_MODE = "activate_mode"
ATTR_MODE_ID = "mode_id"
# \Z, not $: in Python $ also matches just before a final line break.
FINGERPRINT_REGEX = r"^[0-9a-f]{64}\Z"
MODE_ID_REGEX = r"^[a-z0-9_]{1,32}\Z"
# The select entity. Its id is asked for on the first start only; Home
# Assistant keeps it, and a rename by the user, in the entity registry.
SELECT_UNIQUE_ID = "casaui_house_mode"
SELECT_ENTITY_ID = "select.casaui_mod_casa"
# Below the panel bridge's 15 s request timeout, so the dashboard gets an
# answer ("still running") instead of a timeout.
ACTIVATE_ANSWER_SECONDS = 12.0
# The domains planning reads; everything else in the house is left out.
PLANNED_DOMAINS = (*ACTION_DOMAINS.values(), *RUN_DOMAINS)
PERSON_DOMAIN = "person"


class _HomeAssistantBackend:
    def __init__(self, hass: HomeAssistant) -> None:
        # Written through a temporary file: a crash mid-write leaves the
        # previous document, never half of one.
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True)

    async def async_load(self) -> Any:
        return await self._store.async_load()

    async def async_save(self, data: dict[str, Any]) -> None:
        await self._store.async_save(data)


class ModeTriggers:
    """The automatic switches the modes enable, attached while the entry is loaded."""

    def __init__(self, hass: HomeAssistant, controller: HouseModesController) -> None:
        self._hass = hass
        self._controller = controller
        self._unsubscribes: list[CALLBACK_TYPE] = []
        self._person_unsubscribe: CALLBACK_TYPE | None = None
        self._persons: tuple[str, ...] = ()
        self._away_modes: list[tuple[str, int]] = []
        self._arrive_modes: list[str] = []
        self._away_timers: dict[str, CALLBACK_TYPE] = {}

    @property
    def attached(self) -> bool:
        return bool(self._unsubscribes or self._person_unsubscribe)

    @callback
    def async_attach(self, record: ModesRecord) -> None:
        """Listens for exactly what the stored modes enable, and nothing else."""
        self.async_detach()
        self._away_modes = []
        self._arrive_modes = []
        for mode in record.value["modes"]:
            mode_id = mode["id"]
            triggers = mode["triggers"]
            if triggers["time"]:
                hour, minute = (int(part) for part in triggers["time"].split(":"))
                self._unsubscribes.append(
                    async_track_time_change(
                        self._hass, self._time_listener(mode_id), hour=hour, minute=minute, second=0
                    )
                )
            if triggers["sun"]:
                track = async_track_sunset if triggers["sun"]["event"] == "sunset" else async_track_sunrise
                self._unsubscribes.append(
                    track(self._hass, self._sun_listener(mode_id), timedelta(minutes=triggers["sun"]["offset"]))
                )
            if triggers["away"] is not None:
                self._away_modes.append((mode_id, triggers["away"]["minutes"]))
            if triggers["arrive"]:
                self._arrive_modes.append(mode_id)
        if self._away_modes or self._arrive_modes:
            self._track_persons()
            # A person added later (a new member) is followed from then on.
            self._unsubscribes.append(
                async_track_state_added_domain(self._hass, PERSON_DOMAIN, self._person_added)
            )

    @callback
    def async_detach(self) -> None:
        for unsubscribe in self._unsubscribes:
            unsubscribe()
        self._unsubscribes = []
        if self._person_unsubscribe is not None:
            self._person_unsubscribe()
            self._person_unsubscribe = None
        self._cancel_away_timers()

    def _time_listener(self, mode_id: str) -> Any:
        @callback
        def fire(_now: Any = None) -> None:
            self._fire(mode_id, "time")

        return fire

    def _sun_listener(self, mode_id: str) -> Any:
        @callback
        def fire() -> None:
            self._fire(mode_id, "sun")

        return fire

    @callback
    def _fire(self, mode_id: str, trigger: str) -> None:
        record = self._controller.store.cached
        if record is not None and not should_auto_activate(record, mode_id):
            return
        self._hass.async_create_background_task(
            self._async_fire(mode_id, trigger), f"casaui house mode {mode_id} ({trigger})"
        )

    async def _async_fire(self, mode_id: str, trigger: str) -> None:
        try:
            await self._controller.async_activate(
                mode_id,
                ActivationContext(source="trigger", trigger=trigger),
                only_if=should_auto_activate,
            )
        except HouseModesError as error:
            _LOGGER.warning("The %s trigger could not switch the house to %s: %s", trigger, mode_id, error)

    # ── Presence ──────────────────────────────────────────────────────────────

    @callback
    def _track_persons(self) -> None:
        persons = tuple(sorted(self._hass.states.async_entity_ids(PERSON_DOMAIN)))
        if persons == self._persons and self._person_unsubscribe is not None:
            return
        if self._person_unsubscribe is not None:
            self._person_unsubscribe()
            self._person_unsubscribe = None
        self._persons = persons
        if persons:
            self._person_unsubscribe = async_track_state_change_event(self._hass, persons, self._person_changed)

    @callback
    def _person_added(self, _event: Any) -> None:
        self._track_persons()

    def _current_presence(self) -> dict[str, str | None]:
        states: dict[str, str | None] = {}
        for person in self._persons:
            state = self._hass.states.get(person)
            states[person] = state.state if state is not None else None
        return states

    @callback
    def _person_changed(self, event: Any) -> None:
        person = event.data["entity_id"]
        old_state = event.data.get("old_state")
        new_state = event.data.get("new_state")
        after = self._current_presence()
        after[person] = new_state.state if new_state is not None else None
        before = {**after, person: old_state.state if old_state is not None else None}
        transition = presence_transition(before, after, person)
        if presence_summary(after) != "away":
            # Someone is back (or nobody is known any more): whatever was
            # waiting for an empty house is off.
            self._cancel_away_timers()
        if transition == "away":
            for mode_id, minutes in self._away_modes:
                self._start_away_timer(mode_id, minutes)
        elif transition == "arrive":
            for mode_id in self._arrive_modes:
                self._fire(mode_id, "arrive")

    @callback
    def _start_away_timer(self, mode_id: str, minutes: int) -> None:
        previous = self._away_timers.pop(mode_id, None)
        if previous is not None:
            previous()
        if minutes == 0:
            self._fire(mode_id, "away")
            return

        @callback
        def elapsed(_now: Any = None) -> None:
            self._away_timers.pop(mode_id, None)
            # Checked again: the timer is cancelled on every return, but a
            # tracker that went unknown meanwhile must not leave it running.
            if presence_summary(self._current_presence()) == "away":
                self._fire(mode_id, "away")

        self._away_timers[mode_id] = async_call_later(self._hass, minutes * 60, elapsed)

    @callback
    def _cancel_away_timers(self) -> None:
        for cancel in self._away_timers.values():
            cancel()
        self._away_timers = {}


class HouseModesController:
    """The store, the runtime and the triggers of one Home Assistant start."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store = HouseModesStore(_HomeAssistantBackend(hass), language=lambda: hass.config.language)
        self.runtime = HouseModesRuntime(
            self.store,
            house_view=self._house_view,
            call_service=self._async_call_service,
        )
        self.triggers = ModeTriggers(hass, self)
        # Set while the stored file cannot be read; the entity is unavailable then.
        self.load_error: str | None = None

    async def async_start(self) -> None:
        """Loads the modes and attaches their triggers (entry setup)."""
        try:
            record = await self.store.async_read()
        except InvalidModesError as error:
            self.load_error = str(error)
            _LOGGER.error("The Casa UI house modes cannot be used: %s", error)
            return
        self.load_error = None
        self.triggers.async_attach(record)

    @callback
    def async_stop(self) -> None:
        """Detaches the triggers (entry unload); the store stays for the next setup."""
        self.triggers.async_detach()

    @callback
    def entity_id(self) -> str | None:
        return er.async_get(self.hass).async_get_entity_id("select", DOMAIN, SELECT_UNIQUE_ID)

    @callback
    def async_modes_changed(self, record: ModesRecord) -> None:
        self.load_error = None
        self.triggers.async_attach(record)
        self.runtime.notify()

    async def async_activate(self, mode_ref: str, context: ActivationContext, **options: Any) -> dict[str, Any] | None:
        return await self.runtime.async_activate(mode_ref, context, **options)

    @callback
    def _house_view(self) -> dict[str, EntityView]:
        entities = er.async_get(self.hass)
        devices = dr.async_get(self.hass)
        units = getattr(self.hass.config, "units", None)
        temperature_unit = getattr(units, "temperature_unit", None)
        view: dict[str, EntityView] = {}
        for state in self.hass.states.async_all(PLANNED_DOMAINS):
            entry = entities.async_get(state.entity_id)
            area_id: str | None = None
            indirect = True
            if entry is not None:
                area_id = entry.area_id
                if area_id is None and entry.device_id:
                    device = devices.async_get(entry.device_id)
                    area_id = device.area_id if device is not None else None
                indirect = entry.hidden_by is None and entry.entity_category is None
            room_climate = True
            if state.domain == "climate":
                room_climate = is_room_climate(
                    state.attributes.get("hvac_modes"), state.attributes.get("min_temp"), temperature_unit
                )
            view[state.entity_id] = EntityView(
                state=state.state, area_id=area_id, indirect=indirect, room_climate=room_climate
            )
        return view

    async def _async_call_service(
        self, domain: str, service: str, data: dict[str, Any], context: ActivationContext
    ) -> None:
        # The user's context, so the logbook says who switched each device.
        await self.hass.services.async_call(
            domain, service, data, blocking=True, context=Context(user_id=context.user_id)
        )


def _controller(hass: HomeAssistant) -> HouseModesController:
    return hass.data[DOMAIN][DATA_MODES]


def _running_answer(controller: HouseModesController, mode_id: str) -> dict[str, Any]:
    """The answer for an activation that has not finished yet."""
    progress = controller.runtime.progress_result()
    if progress is not None and progress["mode_id"] == mode_id:
        return progress
    # Still waiting behind another activation.
    return {
        "mode_id": mode_id,
        "mode_name": None,
        "status": "running",
        "actions": 0,
        "calls": 0,
        "succeeded": 0,
        "failed": 0,
        "failures": [],
        "skipped": 0,
        "pending": 0,
        "started_at": None,
        "finished_at": None,
        "source": "user",
        "trigger": None,
        "user_id": None,
        "user_name": None,
    }


@websocket_api.websocket_command({vol.Required("type"): GET_TYPE})
@websocket_api.async_response
async def _ws_modes_get(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    controller = _controller(hass)
    try:
        record = await controller.store.async_read()
    except InvalidModesError as error:
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(error))
        return
    connection.send_result(msg["id"], record.snapshot(controller.entity_id()))


@websocket_api.websocket_command(
    {
        vol.Required("type"): SET_TYPE,
        vol.Required("modes"): list,
        vol.Required("expected_fingerprint"): vol.All(str, vol.Match(FINGERPRINT_REGEX)),
    }
)
@websocket_api.async_response
async def _ws_modes_set(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    controller = _controller(hass)
    try:
        # The administrator check comes first, before anything is read.
        outcome = await controller.store.async_write(msg["modes"], msg["expected_fingerprint"], connection.user)
    except ModesPermissionError as error:
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, str(error))
        return
    except InvalidModesError as error:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, f"The house modes were refused: {error}")
        return
    if outcome.status == "saved":
        controller.async_modes_changed(outcome.record)
        _LOGGER.info(
            "House modes changed by %s (revision %d)",
            getattr(connection.user, "name", None) or connection.user.id,
            outcome.record.revision,
        )
    connection.send_result(
        msg["id"], {"status": outcome.status, **outcome.record.snapshot(controller.entity_id())}
    )


def _log_late_failure(task: asyncio.Task[Any]) -> None:
    """Retrieves the outcome of an activation nobody waits for any more."""
    if task.cancelled():
        return
    error = task.exception()
    if error is not None:
        _LOGGER.warning("A house mode activation failed after its answer was sent: %s", error)


@websocket_api.websocket_command(
    {
        vol.Required("type"): ACTIVATE_TYPE,
        vol.Required("mode_id"): vol.All(str, vol.Match(MODE_ID_REGEX)),
    }
)
@websocket_api.async_response
async def _ws_modes_activate(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    controller = _controller(hass)
    user = connection.user
    mode_id = msg["mode_id"]
    context = ActivationContext(source="user", user_id=user.id, user_name=getattr(user, "name", None))
    # A task of its own: the mode finishes even if the dashboard goes away.
    task = hass.async_create_background_task(
        controller.async_activate(mode_id, context), f"casaui house mode {mode_id}"
    )
    done, _pending = await asyncio.wait({task}, timeout=ACTIVATE_ANSWER_SECONDS)
    if not done:
        task.add_done_callback(_log_late_failure)
        connection.send_result(msg["id"], _running_answer(controller, mode_id))
        return
    try:
        result = task.result()
    except UnknownModeError as error:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, str(error))
        return
    except InvalidModesError as error:
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, str(error))
        return
    connection.send_result(msg["id"], result)


ACTIVATE_SERVICE_SCHEMA = vol.Schema({vol.Required(ATTR_MODE_ID): cv.string})


def _service_handler(hass: HomeAssistant) -> Any:
    async def async_activate_mode(call: ServiceCall) -> ServiceResponse:
        controller = _controller(hass)
        user_id = call.context.user_id
        user_name: str | None = None
        if user_id:
            user = await hass.auth.async_get_user(user_id)
            user_name = user.name if user is not None else None
        try:
            # The id, or the name as the select entity shows it.
            result = await controller.async_activate(
                call.data[ATTR_MODE_ID],
                ActivationContext(source="service", user_id=user_id, user_name=user_name),
                match_name=True,
            )
        except UnknownModeError as error:
            raise ServiceValidationError(str(error)) from error
        except InvalidModesError as error:
            raise HomeAssistantError(str(error)) from error
        return result if call.return_response else None

    return async_activate_mode


def async_register_modes(hass: HomeAssistant) -> None:
    """Create the controller and register the commands and the action, once per start."""
    hass.data.setdefault(DOMAIN, {})[DATA_MODES] = HouseModesController(hass)
    websocket_api.async_register_command(hass, _ws_modes_get)
    websocket_api.async_register_command(hass, _ws_modes_set)
    websocket_api.async_register_command(hass, _ws_modes_activate)
    hass.services.async_register(
        DOMAIN,
        SERVICE_ACTIVATE_MODE,
        _service_handler(hass),
        schema=ACTIVATE_SERVICE_SCHEMA,
        supports_response=SupportsResponse.OPTIONAL,
    )


async def async_start_modes(hass: HomeAssistant) -> None:
    await _controller(hass).async_start()


@callback
def async_stop_modes(hass: HomeAssistant) -> None:
    controller = hass.data.get(DOMAIN, {}).get(DATA_MODES)
    if controller is not None:
        controller.async_stop()
