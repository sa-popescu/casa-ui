"""Casa UI's own app as a receiver of notifications (webpush.py).

What a message carries and its encryption are tested in the plain layer
(test_webpush_crypto.py); here, the subscriptions and where notifications go.
"""

from __future__ import annotations

from typing import Any

import pytest

from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from custom_components.casaui import webpush
from custom_components.casaui.notifications import discover_directory

# RFC 8291's example subscription keys.
P256DH = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
ENDPOINT = "https://web.push.apple.com/QGuQyavXutnMH"


@pytest.mark.parametrize(
    ("endpoint", "allowed"),
    [
        (ENDPOINT, True),
        ("https://fcm.googleapis.com/fcm/send/abc", True),
        ("https://updates.push.services.mozilla.com/wpush/v2/x", True),
        ("http://web.push.apple.com/x", False),
        ("https://web.push.apple.com:8443/x", False),
        ("https://192.168.0.10/x", False),
        ("https://evilpush.apple.com.example/x", False),
        ("https://user@web.push.apple.com/x", False),
    ],
)
def test_only_a_push_service_is_ever_called(endpoint: str, allowed: bool) -> None:
    assert webpush.is_push_endpoint(endpoint) is allowed


async def test_a_person_s_app_takes_the_place_of_the_companion_app(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    hass_ws_client: WebSocketGenerator,
    hass_admin_user: Any,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    hass.states.async_set("person.andrei", "home", {"user_id": hass_admin_user.id, "friendly_name": "Andrei"})
    client = await hass_ws_client(hass)

    await client.send_json_auto_id({"type": "casaui/push/key"})
    key = await client.receive_json()
    assert key["success"] and len(key["result"]["public_key"]) == 87
    assert key["result"]["subscribed"] is False

    await client.send_json_auto_id(
        {"type": "casaui/push/subscribe", "endpoint": "https://192.168.0.10/x", "p256dh": P256DH, "auth": AUTH}
    )
    assert not (await client.receive_json())["success"]

    await client.send_json_auto_id(
        {"type": "casaui/push/subscribe", "endpoint": ENDPOINT, "p256dh": P256DH, "auth": AUTH, "label": "Casa UI · iPhone"}
    )
    assert (await client.receive_json())["result"] == {"subscribed": True}
    await client.send_json_auto_id({"type": "casaui/push/key", "endpoint": ENDPOINT})
    assert (await client.receive_json())["result"]["subscribed"] is True

    [person] = [item for item in discover_directory(hass).people if item["id"] == "person.andrei"]
    [service] = person["services"]
    assert service.startswith(webpush.SERVICE_PREFIX)

    aioclient_mock.post(ENDPOINT, status=201)
    answer = await hass.services.async_call(
        "casaui", "notify", {"title": "Test", "message": "Salut", "to": "person.andrei", "page": "consum"},
        blocking=True, return_response=True,
    )
    assert answer == {"status": "sent", "targets": ["Casa UI · iPhone"]}
    [(method, url, body, headers)] = aioclient_mock.mock_calls
    assert (method, str(url)) == ("POST", ENDPOINT)
    assert headers["Content-Encoding"] == "aes128gcm" and headers["Authorization"].startswith("vapid t=")
    assert len(body) > 86

    # The app was removed: the push service says so and the subscription goes.
    aioclient_mock.clear_requests()
    aioclient_mock.post(ENDPOINT, status=410)
    answer = await hass.services.async_call(
        "casaui", "notify", {"title": "Test 2", "message": "Salut", "to": "person.andrei"},
        blocking=True, return_response=True,
    )
    assert answer["status"] == "failed"
    [person] = [item for item in discover_directory(hass).people if item["id"] == "person.andrei"]
    assert person["services"] == []


async def test_a_notification_s_page_is_read_by_whom_it_was_sent_to(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    hass_ws_client: WebSocketGenerator,
    hass_admin_user: Any,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    hass.states.async_set("person.andrei", "home", {"user_id": hass_admin_user.id, "friendly_name": "Andrei"})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "casaui/push/subscribe", "endpoint": ENDPOINT, "p256dh": P256DH, "auth": AUTH, "label": "iPhone"}
    )
    await client.receive_json()
    aioclient_mock.post(ENDPOINT, status=201)
    await hass.services.async_call(
        "casaui", "notify",
        {"title": "Umidificator, fără apă", "message": "Rezervorul e gol.", "to": "person.andrei",
         "entity_id": "humidifier.lv600s", "page": "dispozitive"},
        blocking=True,
    )
    await client.send_json_auto_id({"type": "casaui/notifications/history"})
    [entry] = (await client.receive_json())["result"]["entries"]
    assert "detail" not in entry

    await client.send_json_auto_id({"type": "casaui/notifications/item", "notification_id": entry["id"]})
    item = (await client.receive_json())["result"]
    assert (item["title"], item["entity_id"], item["page"]) == (
        "Umidificator, fără apă", "humidifier.lv600s", "dispozitive"
    )

    await client.send_json_auto_id({"type": "casaui/notifications/item", "notification_id": "0" * 16})
    assert (await client.receive_json())["error"]["code"] == "not_found"

    await client.send_json_auto_id({"type": "casaui/notifications/act", "action_id": "CASAUI_x_SNOOZE_0"})
    assert (await client.receive_json())["result"] == {"outcome": "expired"}
