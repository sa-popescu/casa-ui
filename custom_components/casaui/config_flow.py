"""Config flow for Casa UI."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback

from .const import (
    CONF_BABY_MONITOR_PANEL,
    CONF_BABY_MONITOR_TITLE,
    DEFAULT_BABY_MONITOR_TITLE,
    DOMAIN,
)

# Room for a word or two in the sidebar; Home Assistant cuts longer titles.
MAX_PANEL_TITLE_CHARS = 40


class CasaUIConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Create the single Casa UI configuration entry."""

    # 2: the baby monitor's sidebar entry became an option (see
    # async_migrate_entry in __init__.py).
    VERSION = 2

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> CasaUIOptionsFlow:
        """The integration's options: the optional sidebar entries."""
        return CasaUIOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Handle the user setup step."""
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")

        if user_input is not None:
            return self.async_create_entry(title="Casa UI", data={})

        return self.async_show_form(step_id="user")


class CasaUIOptionsFlow(config_entries.OptionsFlow):
    """Whether the baby monitor gets its own sidebar entry, and its title."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Show and save the options; the entry reloads to apply them."""
        errors: dict[str, str] = {}
        if user_input is not None:
            title = str(user_input.get(CONF_BABY_MONITOR_TITLE, "")).strip()
            if not title or len(title) > MAX_PANEL_TITLE_CHARS:
                errors[CONF_BABY_MONITOR_TITLE] = "invalid_title"
            else:
                return self.async_create_entry(
                    data={
                        CONF_BABY_MONITOR_PANEL: bool(user_input.get(CONF_BABY_MONITOR_PANEL)),
                        CONF_BABY_MONITOR_TITLE: title,
                    }
                )

        options = self.config_entry.options
        schema = vol.Schema(
            {
                vol.Required(
                    CONF_BABY_MONITOR_PANEL,
                    default=bool(options.get(CONF_BABY_MONITOR_PANEL, False)),
                ): bool,
                vol.Required(
                    CONF_BABY_MONITOR_TITLE,
                    default=str(options.get(CONF_BABY_MONITOR_TITLE) or DEFAULT_BABY_MONITOR_TITLE),
                ): str,
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)
