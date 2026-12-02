"""Real places for an event's location, as the person types: ``casaui/places/search``.

``{query, language?}`` answers ``{places: [{name, address, label, latitude,
longitude}]}``, at most six, nearest to the house first: the place search of
OpenStreetMap's data by Photon (photon.komoot.io), which is made for
search-as-you-type, asked with the house's own location as the bias. Only the
typed text and the house's rounded coordinates leave Home Assistant. Answers
are kept for ten minutes, so the same text is not asked for twice.

Anyone signed in may search; a refusal's message is ``cannot_connect`` or
``invalid``.
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
import logging
import time
from typing import Any

import aiohttp
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import VERSION

_LOGGER = logging.getLogger(__name__)

SEARCH_TYPE = "casaui/places/search"
PHOTON_URL = "https://photon.komoot.io/api/"
LIMIT = 6
TIMEOUT = aiohttp.ClientTimeout(total=6)
CACHE_SECONDS = 600
CACHE_SIZE = 200
LANGUAGES = {"de", "en", "fr", "it"}  # Photon's own; other languages get the local names.

_cache: OrderedDict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = OrderedDict()


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def place_from_feature(feature: dict[str, Any]) -> dict[str, Any] | None:
    """One Photon result as the app shows it: a name, the address under it, and the line kept in the event."""
    properties = feature.get("properties") if isinstance(feature, dict) else None
    geometry = feature.get("geometry") if isinstance(feature, dict) else None
    if not isinstance(properties, dict):
        return None
    street = " ".join(part for part in (_text(properties.get("street")), _text(properties.get("housenumber"))) if part)
    city = _text(properties.get("city")) or _text(properties.get("town")) or _text(properties.get("village"))
    district = _text(properties.get("district")) or _text(properties.get("locality"))
    name = _text(properties.get("name"))
    if not name and street:
        name = street
        street = ""
    if not name:
        name = city or _text(properties.get("county")) or _text(properties.get("state"))
    if not name:
        return None
    parts: list[str] = []
    for part in (street, district, city, _text(properties.get("county")), _text(properties.get("country"))):
        if part and part != name and part not in parts:
            parts.append(part)
    address = ", ".join(parts[:3])
    coordinates = geometry.get("coordinates") if isinstance(geometry, dict) else None
    longitude, latitude = (coordinates + [None, None])[:2] if isinstance(coordinates, list) else (None, None)
    return {
        "name": name,
        "address": address,
        "label": f"{name}, {address}" if address else name,
        "latitude": latitude if isinstance(latitude, (int, float)) else None,
        "longitude": longitude if isinstance(longitude, (int, float)) else None,
    }


def places_from_answer(answer: Any) -> list[dict[str, Any]]:
    features = answer.get("features") if isinstance(answer, dict) else None
    places: list[dict[str, Any]] = []
    for feature in features if isinstance(features, list) else []:
        place = place_from_feature(feature)
        if place and place["label"] not in {known["label"] for known in places}:
            places.append(place)
    return places[:LIMIT]


async def async_search_places(hass: HomeAssistant, query: str, language: str) -> list[dict[str, Any]]:
    key = (query.casefold(), language)
    cached = _cache.get(key)
    if cached and time.monotonic() - cached[0] < CACHE_SECONDS:
        _cache.move_to_end(key)
        return cached[1]
    params: dict[str, str] = {"q": query, "limit": str(LIMIT * 2)}
    if language in LANGUAGES:
        params["lang"] = language
    if hass.config.latitude or hass.config.longitude:
        # Rounded: a place near the house first, never the house's exact spot.
        params["lat"] = f"{hass.config.latitude:.2f}"
        params["lon"] = f"{hass.config.longitude:.2f}"
        params["zoom"] = "12"
        params["location_bias_scale"] = "0.5"
    headers = {"User-Agent": f"CasaUI/{VERSION} (Home Assistant integration)"}
    async with async_get_clientsession(hass).get(PHOTON_URL, params=params, headers=headers, timeout=TIMEOUT) as response:
        response.raise_for_status()
        places = places_from_answer(await response.json(content_type=None))
    _cache[key] = (time.monotonic(), places)
    while len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)
    return places


@websocket_api.websocket_command(
    {
        vol.Required("type"): SEARCH_TYPE,
        vol.Required("query"): vol.All(str, vol.Strip, vol.Length(min=2, max=120)),
        vol.Optional("language", default="en"): vol.All(str, vol.Match(r"^[a-z]{2}$")),
    }
)
@websocket_api.async_response
async def _ws_search(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        places = await async_search_places(hass, msg["query"], msg["language"])
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
        _LOGGER.debug("The place search did not answer: %s", error)
        connection.send_error(msg["id"], websocket_api.ERR_HOME_ASSISTANT_ERROR, "cannot_connect")
        return
    connection.send_result(msg["id"], {"places": places})


@callback
def async_register_places(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, _ws_search)
