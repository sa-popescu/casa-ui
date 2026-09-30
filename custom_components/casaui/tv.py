"""TV for Casa UI: sessions for the DigiTV relay, through Home Assistant.

The relay itself lives in tv_relay.py. This module wires it into Home
Assistant:

* ``casaui/tv/session`` (websocket, any signed-in user) says whether the
  DigiTV add-on can be watched and, if so, hands out a relay session:
  ``{available: true, prefix: "/api/casaui/tv/<session>", media_prefix, expires_at}``
  or ``{available: false, reason: "not_installed" | "stopped" | "unreachable"}``.
  ``media_prefix`` (``/api/casaui/tv/<media id>``) carries the clear HLS paths
  only, for a browser that plays them in its own <video src>.
  Passing the current ``session`` back renews it for another 12 hours.
* ``/api/casaui/tv/<session>/...`` relays the add-on's API for that session.

The add-on is found through the Supervisor, which also holds its access
token (the add-on's ``access_token`` option). Without a Supervisor there are
no add-ons, and the TV is simply unavailable.
"""

from __future__ import annotations

from typing import Any

from aiohttp import web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.hassio import is_hassio

from .const import DOMAIN
from .tv_relay import (
    AddonFacts,
    AddonLocator,
    SupervisorMissingError,
    TvRelay,
    TvSessionStore,
    async_probe,
    facts_from_addon_info,
    is_digitv_slug,
)

RELAY_URL_PREFIX = "/api/casaui/tv"


async def _async_addon_facts(hass: HomeAssistant) -> AddonFacts | None:
    """The installed DigiTV add-on as the Supervisor describes it, or None."""
    if not is_hassio(hass):
        raise SupervisorMissingError
    # Imported here: the hassio integration only runs on Supervisor installs.
    from homeassistant.components.hassio import get_supervisor_client  # noqa: PLC0415

    client = get_supervisor_client(hass)
    addons = await client.addons.list()
    slug = next((addon.slug for addon in addons if is_digitv_slug(addon.slug)), None)
    if slug is None:
        return None
    return facts_from_addon_info(await client.addons.addon_info(slug))


async def _async_user_active(hass: HomeAssistant, user_id: str) -> bool:
    """A session dies with its user: deleted or deactivated users lose the TV."""
    user = await hass.auth.async_get_user(user_id)
    return bool(user and user.is_active)


class TvRelayView(HomeAssistantView):
    """The add-on's API, one session at a time."""

    url = RELAY_URL_PREFIX + "/{session}/{path:.*}"
    name = "api:casaui:tv"
    # The session id in the path is the credential: a <video> element and
    # Shaka cannot send Home Assistant's bearer token.
    requires_auth = False

    def __init__(self, relay: TvRelay) -> None:
        self._relay = relay

    async def get(self, request: web.Request, session: str, path: str) -> web.StreamResponse:
        return await self._relay.async_handle(request, session)

    async def post(self, request: web.Request, session: str, path: str) -> web.StreamResponse:
        return await self._relay.async_handle(request, session)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/tv/session",
        vol.Optional("session"): vol.All(str, vol.Length(max=64)),
    }
)
@websocket_api.async_response
async def _ws_tv_session(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    relay: TvRelay = hass.data[DOMAIN]["tv_relay"]
    answer = await relay.async_session_answer(connection.user.id, msg.get("session"))
    connection.send_result(msg["id"], answer)


def async_register_tv(hass: HomeAssistant) -> None:
    """Register the session command and the relay view, once per start."""
    locator = AddonLocator(
        lambda: _async_addon_facts(hass),
        lambda base_url, token: async_probe(async_get_clientsession(hass), base_url, token),
    )
    relay = TvRelay(
        TvSessionStore(),
        locator,
        lambda: async_get_clientsession(hass),
        url_prefix=RELAY_URL_PREFIX,
        is_user_active=lambda user_id: _async_user_active(hass, user_id),
    )
    hass.data.setdefault(DOMAIN, {})["tv_relay"] = relay
    hass.http.register_view(TvRelayView(relay))
    websocket_api.async_register_command(hass, _ws_tv_session)
