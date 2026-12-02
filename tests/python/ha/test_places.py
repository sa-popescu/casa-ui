"""Real places for an event's location: casaui/places/search over Photon."""

from __future__ import annotations

from typing import Any

import pytest
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from homeassistant.core import HomeAssistant

from custom_components.casaui import places
from custom_components.casaui.places import PHOTON_URL, async_register_places, place_from_feature, places_from_answer


def feature(**properties: Any) -> dict[str, Any]:
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [26.12, 44.48]}, "properties": properties}


ANSWER = {
    "features": [
        feature(name="Kaufland", street="Strada Pipera", housenumber="1", city="Voluntari", county="Ilfov", country="România"),
        feature(street="Strada Lizeanu", housenumber="12", city="București", country="România"),
        feature(name="Kaufland", street="Strada Pipera", housenumber="1", city="Voluntari", county="Ilfov", country="România"),
        feature(city="Cluj-Napoca", country="România"),
        feature(),
        "not a feature",
    ]
}


@pytest.fixture(autouse=True)
def empty_cache() -> None:
    places._cache.clear()


def test_a_place_has_its_name_its_address_and_the_line_kept_in_the_event() -> None:
    assert places_from_answer(ANSWER) == [
        {
            "name": "Kaufland",
            "address": "Strada Pipera 1, Voluntari, Ilfov",
            "label": "Kaufland, Strada Pipera 1, Voluntari, Ilfov",
            "latitude": 44.48,
            "longitude": 26.12,
        },
        {
            "name": "Strada Lizeanu 12",
            "address": "București, România",
            "label": "Strada Lizeanu 12, București, România",
            "latitude": 44.48,
            "longitude": 26.12,
        },
        {"name": "Cluj-Napoca", "address": "România", "label": "Cluj-Napoca, România", "latitude": 44.48, "longitude": 26.12},
    ]
    assert place_from_feature({"properties": {"name": "Acasă"}}) == {
        "name": "Acasă",
        "address": "",
        "label": "Acasă",
        "latitude": None,
        "longitude": None,
    }
    assert places_from_answer(None) == []


async def test_searches_near_the_house_and_keeps_the_answer(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, aioclient_mock: AiohttpClientMocker
) -> None:
    hass.config.latitude = 44.4567
    hass.config.longitude = 26.0987
    aioclient_mock.get(PHOTON_URL, json=ANSWER)
    async_register_places(hass)
    client = await hass_ws_client(hass)

    await client.send_json_auto_id({"type": "casaui/places/search", "query": "  Kaufland Pipera ", "language": "ro"})
    answer = await client.receive_json()
    assert answer["success"] is True
    assert [place["label"] for place in answer["result"]["places"]][0] == "Kaufland, Strada Pipera 1, Voluntari, Ilfov"
    url = aioclient_mock.mock_calls[0][1]
    # Only the text and the house's rounded place leave Home Assistant; Photon has no Romanian, so no lang.
    assert dict(url.query) == {
        "q": "Kaufland Pipera",
        "limit": "12",
        "lat": "44.46",
        "lon": "26.10",
        "zoom": "12",
        "location_bias_scale": "0.5",
    }

    await client.send_json_auto_id({"type": "casaui/places/search", "query": "kaufland pipera", "language": "ro"})
    assert (await client.receive_json())["success"] is True
    assert aioclient_mock.call_count == 1


async def test_says_cannot_connect_when_the_search_does_not_answer(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(PHOTON_URL, status=503)
    async_register_places(hass)
    client = await hass_ws_client(hass)

    await client.send_json_auto_id({"type": "casaui/places/search", "query": "Herăstrău", "language": "en"})
    answer = await client.receive_json()
    assert answer["success"] is False
    assert answer["error"]["message"] == "cannot_connect"
    assert "lang=en" in str(aioclient_mock.mock_calls[0][1])

    await client.send_json_auto_id({"type": "casaui/places/search", "query": "x"})
    assert (await client.receive_json())["success"] is False
