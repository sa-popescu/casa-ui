"""The house mode as a select entity ("Mod casă", select.casaui_mod_casa).

Its options are the house modes by name and its state is the mode the house
is in. Choosing an option runs that mode's actions (modes.py), so Home
Assistant automations, voice assistants and the companion app can switch the
house the way Casa UI does. The last activation is in the attributes.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .house_modes import (
    ActivationContext,
    InvalidModesError,
    ModesRecord,
    UnknownModeError,
    find_mode,
    find_mode_by_name,
)
from .modes import DATA_MODES, SELECT_ENTITY_ID, SELECT_UNIQUE_ID, HouseModesController
from .const import DOMAIN

# Kept short: the attributes are recorded with every change of mode.
MAX_ATTRIBUTE_FAILURES = 5


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    controller: HouseModesController = hass.data[DOMAIN][DATA_MODES]
    async_add_entities([HouseModeSelect(controller)])


class HouseModeSelect(SelectEntity):
    """The mode the house is in; choosing another one runs it."""

    _attr_has_entity_name = True
    _attr_translation_key = "house_mode"
    _attr_unique_id = SELECT_UNIQUE_ID
    _attr_should_poll = False
    _attr_icon = "mdi:home-switch-outline"
    # The failures are for looking at now, not for the history.
    _unrecorded_attributes = frozenset({"last_failures"})

    def __init__(self, controller: HouseModesController) -> None:
        self._controller = controller
        # Only the id asked for on the first start; the registry keeps it after.
        self.entity_id = SELECT_ENTITY_ID

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._controller.runtime.add_listener(self._handle_update))

    @callback
    def _handle_update(self) -> None:
        self.async_write_ha_state()

    @property
    def _record(self) -> ModesRecord | None:
        return self._controller.store.cached

    @property
    def available(self) -> bool:
        return self._record is not None and self._controller.load_error is None

    @property
    def options(self) -> list[str]:
        record = self._record
        return [mode["name"] for mode in record.value["modes"]] if record else []

    @property
    def current_option(self) -> str | None:
        record = self._record
        if record is None or record.active_mode is None:
            return None
        mode = find_mode(record.value, record.active_mode)
        return mode["name"] if mode else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        record = self._record
        if record is None:
            return {}
        last = record.last_activation or {}
        return {
            "mode_id": record.active_mode,
            "last_result": last.get("status"),
            "last_activated_at": last.get("started_at"),
            "last_activated_by": last.get("user_name") or last.get("user_id"),
            "last_source": last.get("source"),
            "last_trigger": last.get("trigger"),
            "last_failed": last.get("failed", 0),
            "last_failures": [
                f"{failure.get('entity_id')}: {failure.get('error')}"
                for failure in (last.get("failures") or [])[:MAX_ATTRIBUTE_FAILURES]
            ],
        }

    async def async_select_option(self, option: str) -> None:
        user_id = self._context.user_id if self._context is not None else None
        user_name: str | None = None
        if user_id:
            user = await self.hass.auth.async_get_user(user_id)
            user_name = user.name if user is not None else None
        # The option is a name; the mode is found by it before anything runs.
        record = self._record
        mode = find_mode_by_name(record.value, option) if record is not None else None
        if mode is None:
            raise ServiceValidationError(f"There is no house mode named {option!r}.")
        try:
            await self._controller.async_activate(
                mode["id"],
                ActivationContext(source="select", user_id=user_id, user_name=user_name),
            )
        except UnknownModeError as error:
            raise ServiceValidationError(str(error)) from error
        except InvalidModesError as error:
            raise HomeAssistantError(str(error)) from error
