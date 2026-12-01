"""Config flow for Casa UI."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.const import CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .app_host import invalid_hostnames, parse_hostnames
from .const import (
    CONF_BABY_MONITOR_PANEL,
    CONF_APP_HOSTNAMES,
    CONF_BABY_MONITOR_TITLE,
    CONF_EBLOC_APARTMENT_ID,
    CONF_EBLOC_APARTMENT_TITLE,
    CONF_EBLOC_ASSOCIATION_ID,
    DEFAULT_BABY_MONITOR_TITLE,
    DOMAIN,
    SUBENTRY_EBLOC,
)
from .ebloc import new_client
from .ebloc_api import EblocApartment, EblocAuthError, EblocError

CONF_EBLOC_APARTMENT = "apartment"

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

    @classmethod
    @callback
    def async_get_supported_subentry_types(
        cls, config_entry: config_entries.ConfigEntry
    ) -> dict[str, type[config_entries.ConfigSubentryFlow]]:
        """An e-bloc.ro apartment, added from the integration's page."""
        return {SUBENTRY_EBLOC: EblocSubentryFlow}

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
    """Whether the baby monitor gets its own sidebar entry, its title, and Casa UI's own addresses."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Show and save the options; the entry reloads to apply them."""
        errors: dict[str, str] = {}
        if user_input is not None:
            title = str(user_input.get(CONF_BABY_MONITOR_TITLE, "")).strip()
            hostnames = str(user_input.get(CONF_APP_HOSTNAMES) or "")
            if not title or len(title) > MAX_PANEL_TITLE_CHARS:
                errors[CONF_BABY_MONITOR_TITLE] = "invalid_title"
            elif invalid_hostnames(hostnames):
                errors[CONF_APP_HOSTNAMES] = "invalid_hostname"
            else:
                return self.async_create_entry(
                    data={
                        CONF_BABY_MONITOR_PANEL: bool(user_input.get(CONF_BABY_MONITOR_PANEL)),
                        CONF_BABY_MONITOR_TITLE: title,
                        CONF_APP_HOSTNAMES: ", ".join(parse_hostnames(hostnames)),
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
                vol.Optional(
                    CONF_APP_HOSTNAMES,
                    default=str(options.get(CONF_APP_HOSTNAMES) or ""),
                ): str,
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)


def _credentials_schema(username: str = "") -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_USERNAME, default=username): TextSelector(
                TextSelectorConfig(type=TextSelectorType.EMAIL, autocomplete="username")
            ),
            vol.Required(CONF_PASSWORD): TextSelector(
                TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="current-password")
            ),
        }
    )


class EblocSubentryFlow(config_entries.ConfigSubentryFlow):
    """Signs in to e-bloc.ro and picks the apartment, one subentry per apartment."""

    def __init__(self) -> None:
        self._credentials: dict[str, str] = {}
        self._apartments: list[EblocApartment] = []

    async def _sign_in(self, user_input: dict[str, Any]) -> tuple[list[EblocApartment], str | None]:
        """The apartments the account sees, or the reason it could not say."""
        client = new_client(self.hass, user_input[CONF_USERNAME].strip(), user_input[CONF_PASSWORD])
        try:
            apartments = await client.apartments()
        except EblocAuthError:
            return [], "invalid_auth"
        except EblocError:
            return [], "cannot_connect"
        finally:
            await client.close()
        if not apartments:
            return [], "no_apartments"
        return apartments, None

    def _taken(self) -> set[str]:
        return {
            subentry.unique_id
            for subentry in self._get_entry().subentries.values()
            if subentry.subentry_type == SUBENTRY_EBLOC and subentry.unique_id
        }

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.SubentryFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            apartments, error = await self._sign_in(user_input)
            if error:
                errors["base"] = error
            else:
                self._credentials = {
                    CONF_USERNAME: user_input[CONF_USERNAME].strip(),
                    CONF_PASSWORD: user_input[CONF_PASSWORD],
                }
                taken = self._taken()
                self._apartments = [apartment for apartment in apartments if apartment.key not in taken]
                if not self._apartments:
                    return self.async_abort(reason="already_configured")
                if len(self._apartments) == 1:
                    return self._create(self._apartments[0])
                return await self.async_step_apartment()
        return self.async_show_form(
            step_id="user",
            data_schema=_credentials_schema(user_input.get(CONF_USERNAME, "") if user_input else ""),
            errors=errors,
        )

    async def async_step_apartment(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.SubentryFlowResult:
        if user_input is not None:
            chosen = next(
                (apartment for apartment in self._apartments if apartment.key == user_input[CONF_EBLOC_APARTMENT]),
                None,
            )
            if chosen is not None:
                return self._create(chosen)
        options = [SelectOptionDict(value=apartment.key, label=apartment.title) for apartment in self._apartments]
        return self.async_show_form(
            step_id="apartment",
            data_schema=vol.Schema(
                {vol.Required(CONF_EBLOC_APARTMENT): SelectSelector(SelectSelectorConfig(options=options))}
            ),
        )

    def _create(self, apartment: EblocApartment) -> config_entries.SubentryFlowResult:
        return self.async_create_entry(
            title=apartment.title,
            data={
                **self._credentials,
                CONF_EBLOC_ASSOCIATION_ID: apartment.association_id,
                CONF_EBLOC_APARTMENT_ID: apartment.apartment_id,
                CONF_EBLOC_APARTMENT_TITLE: apartment.title,
            },
            unique_id=apartment.key,
        )

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.SubentryFlowResult:
        """A new password (or address) for the same apartment."""
        subentry = self._get_reconfigure_subentry()
        errors: dict[str, str] = {}
        if user_input is not None:
            apartments, error = await self._sign_in(user_input)
            if error:
                errors["base"] = error
            elif subentry.unique_id not in {apartment.key for apartment in apartments}:
                errors["base"] = "apartment_missing"
            else:
                return self.async_update_and_abort(
                    self._get_entry(),
                    subentry,
                    data_updates={
                        CONF_USERNAME: user_input[CONF_USERNAME].strip(),
                        CONF_PASSWORD: user_input[CONF_PASSWORD],
                    },
                )
        return self.async_show_form(
            step_id="reconfigure",
            data_schema=_credentials_schema(subentry.data.get(CONF_USERNAME, "")),
            errors=errors,
        )
