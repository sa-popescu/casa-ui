"""Push notifications of Casa UI's own installed app (Web Push).

The installed app (/casaui_app/) subscribes with the browser's push service
and hands the subscription to Home Assistant; from then on Casa UI's
notifications for that person reach the app itself, with Casa UI's icon and
name, instead of Home Assistant's companion app. A tap opens the app on the
notification's page (public/sw.js).

The integration's VAPID key and the subscriptions are kept in
.storage/casaui_webpush. The encryption and the signature are in
webpush_crypto.py.

Websocket commands, for every signed-in user, each about their own
subscriptions only:

* ``casaui/push/key`` answers ``{public_key, subscribed}``: the key to
  subscribe with, and whether ``endpoint`` (optional) is already known.
* ``casaui/push/subscribe`` ``{endpoint, p256dh, auth, label}`` keeps a
  subscription for the signed-in user (an endpoint of a known push service
  only) and answers ``{subscribed: true}``.
* ``casaui/push/unsubscribe`` ``{endpoint}`` forgets it.
* ``casaui/push/test`` ``{endpoint}`` sends one notification to it.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import logging
import time
from typing import Any
from urllib.parse import urlsplit

import aiohttp
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .webpush_crypto import (
    WebPushError,
    encrypt,
    generate_vapid_key,
    push_message,
    vapid_authorization,
    vapid_public_key,
)

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = "casaui_webpush"
STORAGE_VERSION = 1
DATA_WEBPUSH = "webpush"
SERVICE_PREFIX = "casaui_push_"
MAX_PER_USER = 10
MAX_TOTAL = 60
SEND_TIMEOUT = aiohttp.ClientTimeout(total=15)
FALLBACK_SUBJECT = "https://github.com/sa-popescu/casa-ui"
# The push services a browser subscribes with: Apple's (iPhone, iPad, Mac),
# Google's (Chrome, Edge on Android), Mozilla's and Microsoft's. No other
# address is ever called, so a subscription cannot point Home Assistant at
# the local network.
PUSH_HOST_SUFFIXES = ("push.apple.com", "googleapis.com", "push.services.mozilla.com", "notify.windows.com")
KEY_REGEX = r"^[A-Za-z0-9_-]{16,128}\Z"


@dataclass(frozen=True)
class Subscription:
    endpoint: str
    p256dh: str
    auth: str
    user_id: str
    label: str

    @property
    def service(self) -> str:
        """The name the notification engine knows it by, as it knows notify services."""
        return SERVICE_PREFIX + hashlib.sha256(self.endpoint.encode()).hexdigest()[:16]


def is_push_endpoint(endpoint: str) -> bool:
    parts = urlsplit(endpoint)
    host = (parts.hostname or "").lower()
    return (
        parts.scheme == "https"
        and parts.port in (None, 443)
        and not parts.username
        and any(host == suffix or host.endswith(f".{suffix}") for suffix in PUSH_HOST_SUFFIXES)
    )


class WebPushManager:
    """The VAPID key and the subscriptions, and sending to them."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True)
        self._private_key: str | None = None
        self._subscriptions: dict[str, Subscription] = {}
        self._loaded = False

    async def async_load(self) -> None:
        if self._loaded:
            return
        data = await self._store.async_load() or {}
        key = data.get("private_key")
        self._private_key = key if isinstance(key, str) else None
        for raw in data.get("subscriptions", []) if isinstance(data.get("subscriptions"), list) else []:
            try:
                subscription = Subscription(
                    endpoint=raw["endpoint"], p256dh=raw["p256dh"], auth=raw["auth"],
                    user_id=raw["user_id"], label=raw.get("label") or "Casa UI",
                )
            except (KeyError, TypeError):
                continue
            if is_push_endpoint(subscription.endpoint):
                self._subscriptions[subscription.endpoint] = subscription
        if self._private_key is None:
            self._private_key = generate_vapid_key()
            await self._async_save()
        self._loaded = True

    async def _async_save(self) -> None:
        await self._store.async_save(
            {
                "private_key": self._private_key,
                "subscriptions": [
                    {
                        "endpoint": item.endpoint, "p256dh": item.p256dh, "auth": item.auth,
                        "user_id": item.user_id, "label": item.label,
                    }
                    for item in self._subscriptions.values()
                ],
            }
        )

    @property
    def public_key(self) -> str:
        assert self._private_key is not None
        return vapid_public_key(self._private_key)

    def subscriptions_of(self, user_id: str) -> list[Subscription]:
        return [item for item in self._subscriptions.values() if item.user_id == user_id]

    def by_service(self, service: str) -> Subscription | None:
        return next((item for item in self._subscriptions.values() if item.service == service), None)

    def owns(self, endpoint: str, user_id: str) -> bool:
        item = self._subscriptions.get(endpoint)
        return item is not None and item.user_id == user_id

    async def async_subscribe(self, subscription: Subscription) -> None:
        self._subscriptions.pop(subscription.endpoint, None)
        mine = self.subscriptions_of(subscription.user_id)
        # The oldest of this person's go first: an app reinstalled often leaves stale ones.
        for stale in mine[: max(0, len(mine) - MAX_PER_USER + 1)]:
            self._subscriptions.pop(stale.endpoint, None)
        while len(self._subscriptions) >= MAX_TOTAL:
            self._subscriptions.pop(next(iter(self._subscriptions)))
        self._subscriptions[subscription.endpoint] = subscription
        await self._async_save()

    async def async_unsubscribe(self, endpoint: str) -> None:
        if self._subscriptions.pop(endpoint, None) is not None:
            await self._async_save()

    def _subject(self) -> str:
        try:
            url = get_url(self.hass, allow_internal=False, require_ssl=True)
        except NoURLAvailableError:
            return FALLBACK_SUBJECT
        return url if url.startswith("https://") else FALLBACK_SUBJECT

    async def async_send_notify(self, service: str, payload: dict[str, Any]) -> None:
        """Sends what the engine would give notify.<service>; raises if it cannot."""
        subscription = self.by_service(service)
        if subscription is None:
            raise HomeAssistantPushError(f"no Casa UI app subscription {service}")
        message, urgency, ttl = push_message(payload)
        await self.async_send(subscription, message, urgency=urgency, ttl=ttl)

    async def async_send(self, subscription: Subscription, message: dict[str, Any], *, urgency: str, ttl: int) -> None:
        assert self._private_key is not None
        body = encrypt(json.dumps(message, ensure_ascii=False).encode(), subscription.p256dh, subscription.auth)
        headers = {
            "Authorization": vapid_authorization(
                subscription.endpoint, self._private_key, self._subject(), int(time.time())
            ),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(ttl),
            "Urgency": urgency,
        }
        tag = message.get("tag")
        if isinstance(tag, str) and tag:
            # One notification per tag waits at the push service, the newest.
            headers["Topic"] = hashlib.sha256(tag.encode()).hexdigest()[:32]
        session = async_get_clientsession(self.hass)
        async with session.post(
            subscription.endpoint, data=body, headers=headers, timeout=SEND_TIMEOUT, allow_redirects=False
        ) as response:
            if response.status in (404, 410):
                # The app was removed or the person turned notifications off.
                _LOGGER.info("A Casa UI app subscription (%s) is gone; forgetting it", subscription.label)
                await self.async_unsubscribe(subscription.endpoint)
                raise HomeAssistantPushError("the subscription is gone")
            if response.status >= 300:
                text = (await response.text())[:200]
                raise HomeAssistantPushError(f"the push service answered {response.status}: {text}")


class HomeAssistantPushError(Exception):
    """A push message that did not reach the push service."""


def manager_of(hass: HomeAssistant) -> WebPushManager | None:
    return hass.data.get(DOMAIN, {}).get(DATA_WEBPUSH)


def _label(value: str) -> str:
    text = " ".join(value.split())[:60]
    return text or "Casa UI"


@websocket_api.websocket_command(
    {vol.Required("type"): "casaui/push/key", vol.Optional("endpoint"): vol.All(str, vol.Length(max=1024))}
)
@websocket_api.async_response
async def _ws_key(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    manager = manager_of(hass)
    if manager is None:
        connection.send_error(msg["id"], "not_ready", "Casa UI notifications are not running yet.")
        return
    endpoint = msg.get("endpoint")
    connection.send_result(
        msg["id"],
        {
            "public_key": manager.public_key,
            "subscribed": bool(endpoint) and manager.owns(endpoint, connection.user.id),
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/push/subscribe",
        vol.Required("endpoint"): vol.All(str, vol.Length(max=1024)),
        vol.Required("p256dh"): vol.All(str, vol.Match(KEY_REGEX)),
        vol.Required("auth"): vol.All(str, vol.Match(KEY_REGEX)),
        vol.Optional("label", default=""): vol.All(str, vol.Length(max=200)),
    }
)
@websocket_api.async_response
async def _ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    manager = manager_of(hass)
    if manager is None:
        connection.send_error(msg["id"], "not_ready", "Casa UI notifications are not running yet.")
        return
    if not is_push_endpoint(msg["endpoint"]):
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Not the address of a push service.")
        return
    subscription = Subscription(
        endpoint=msg["endpoint"], p256dh=msg["p256dh"], auth=msg["auth"],
        user_id=connection.user.id, label=_label(msg["label"]),
    )
    try:
        # The keys are checked by encrypting once; nothing is sent.
        encrypt(b"{}", subscription.p256dh, subscription.auth)
    except WebPushError:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "The subscription's keys are not valid.")
        return
    await manager.async_subscribe(subscription)
    connection.send_result(msg["id"], {"subscribed": True})


@websocket_api.websocket_command(
    {vol.Required("type"): "casaui/push/unsubscribe", vol.Required("endpoint"): vol.All(str, vol.Length(max=1024))}
)
@websocket_api.async_response
async def _ws_unsubscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    manager = manager_of(hass)
    if manager is not None and manager.owns(msg["endpoint"], connection.user.id):
        await manager.async_unsubscribe(msg["endpoint"])
    connection.send_result(msg["id"], {"subscribed": False})


@websocket_api.websocket_command(
    {vol.Required("type"): "casaui/push/test", vol.Required("endpoint"): vol.All(str, vol.Length(max=1024))}
)
@websocket_api.async_response
async def _ws_test(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    manager = manager_of(hass)
    subscription = manager._subscriptions.get(msg["endpoint"]) if manager is not None else None
    if manager is None or subscription is None or subscription.user_id != connection.user.id:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "This app is not subscribed.")
        return
    language = (hass.config.language or "en").split("-")[0]
    title, body = TEST_TEXTS.get(language, TEST_TEXTS["en"])
    try:
        await manager.async_send(
            subscription,
            {"type": "show", "title": title, "body": body, "tag": "casaui_push_test", "url": "/casaui_app/?deschide=notificari"},
            urgency="high",
            ttl=600,
        )
    except (HomeAssistantPushError, WebPushError, aiohttp.ClientError, TimeoutError) as error:
        _LOGGER.warning("The Casa UI test push did not go out: %s", error)
        connection.send_result(msg["id"], {"status": "failed"})
        return
    connection.send_result(msg["id"], {"status": "sent", "at": dt_util.utcnow().isoformat()})


TEST_TEXTS = {
    "ro": ("Casa UI", "Notificările vin acum în aplicația Casa UI."),
    "en": ("Casa UI", "Notifications now arrive in the Casa UI app."),
    "it": ("Casa UI", "Le notifiche ora arrivano nell'app Casa UI."),
    "fr": ("Casa UI", "Les notifications arrivent maintenant dans l'app Casa UI."),
}


async def async_setup_webpush(hass: HomeAssistant) -> None:
    """Load the key and the subscriptions and register the commands, once per start."""
    manager = WebPushManager(hass)
    await manager.async_load()
    hass.data.setdefault(DOMAIN, {})[DATA_WEBPUSH] = manager
    for handler in (_ws_key, _ws_subscribe, _ws_unsubscribe, _ws_test):
        websocket_api.async_register_command(hass, handler)
