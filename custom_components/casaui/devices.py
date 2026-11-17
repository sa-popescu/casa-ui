"""Casa UI devices: browsers that opted in to be played on and controlled.

A laptop, a tablet or a phone with Casa UI open can register itself as a
device. Each one becomes a media player in Home Assistant (media_player.py),
so anything that plays on a media player plays in that browser: Music
Assistant (once the entity is added there as a Home Assistant player), text
to speech, an automation. The page also takes a few commands of Casa UI's
own: reload, open a page, show a message.

A browser cannot be called, so the page asks: it keeps one request waiting
(``casaui/device/poll``, answered as soon as there is a command, or empty
after POLL_WAIT_SECONDS) and says how it is doing with every request. A device
that stopped asking is offline and its media player unavailable.

Websocket commands, for any signed-in user unless noted:

* ``casaui/device/register`` ``{device_id, name}`` registers this browser or
  renames it; the id is made by the browser and kept there;
* ``casaui/device/poll`` ``{device_id, state}`` waits for commands;
* ``casaui/device/state`` ``{device_id, state}`` reports a change at once
  (playback started, the volume moved);
* ``casaui/device/list`` answers every device with whether it is online;
* ``casaui/device/command`` ``{device_id, command, ...}`` sends ``reload``,
  ``navigate`` (``route``), ``message`` (``text``, kept on screen with
  ``keep``, announced with a short sound with ``chime``), what the screen
  shows (``sleep``, ``wake``, ``black``, ``dim`` with ``level``), ``lock``
  (``seconds``) and ``unlock`` for its touches, ``rename`` (``name``), or
  ``recovery`` (``enabled``: whether the page reloads itself once Home
  Assistant answers again after it lost touch);
* ``casaui/device/seen`` ``{device_id, message_id}``: the device says someone
  tapped "Seen" on that message; the list then tells the sender when;
* ``casaui/device/note`` ``{device_id, event, offline_seconds}``: the device
  says it came back by reloading itself (``event`` is ``recovered``) after
  that long without Home Assistant;
* ``casaui/device/log`` ``{device_id}`` answers the device's connection log:
  when it went quiet and why, as far as Home Assistant can tell (Home
  Assistant restarted, several screens dropped at once, its page was hidden
  or its screen off, it was reloaded from afar), and when it came back;
* ``casaui/device/link_music`` ``{device_id}`` adds the device's media player
  to Music Assistant's Home Assistant players, so the library and the
  streaming providers can play on it;
* ``casaui/device/forget`` ``{device_id}`` removes a device and its media
  player (administrators).

What the browser plays is fetched from this origin: Home Assistant's own
paths are signed, and anything else (Music Assistant's stream server on the
local network) goes through ``/api/casaui/device/stream/<token>``, a relay
that only serves the address the media player was last asked to play. The
token is random, single-purpose and replaced with the next thing played.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import timedelta
import logging
import re
import secrets
import time
from typing import Any

import aiohttp
from aiohttp import web
import voluptuous as vol
from yarl import URL

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

DATA_DEVICES = "devices"
STORAGE_KEY = "casaui_devices"
STORAGE_VERSION = 1
# The connection log changes far more often than the devices, so it has a
# file of its own and is written a few seconds after a change.
LOG_STORAGE_KEY = "casaui_device_log"
LOG_STORAGE_VERSION = 1
LOG_SAVE_DELAY_SECONDS = 5

REGISTER_TYPE = "casaui/device/register"
POLL_TYPE = "casaui/device/poll"
STATE_TYPE = "casaui/device/state"
LIST_TYPE = "casaui/device/list"
COMMAND_TYPE = "casaui/device/command"
FORGET_TYPE = "casaui/device/forget"
LINK_MUSIC_TYPE = "casaui/device/link_music"
CAMERA_STREAMS_TYPE = "casaui/device/camera_streams"
CAMERA_SET_TYPE = "casaui/device/camera_set"
CAMERA_OFFER_TYPE = "casaui/device/camera_offer"
SEEN_TYPE = "casaui/device/seen"
NOTE_TYPE = "casaui/device/note"
LOG_TYPE = "casaui/device/log"
# Music Assistant's provider for Home Assistant media players and the setting
# that lists the entities it plays on (its player id is the entity id).
MA_DOMAIN = "music_assistant"
MA_HASS_PLAYERS = "hass_players"
MA_CONF_PLAYERS = "players"
ENTITY_WAIT_SECONDS = 0.25
ENTITY_WAIT_CHECKS = 20

# Shorter than the panel bridge's 15 s request timeout.
POLL_WAIT_SECONDS = 10
# Two missed polls and a little: after this a device is offline.
ONLINE_SECONDS = 30
PRESENCE_CHECK = timedelta(seconds=15)
MAX_DEVICES = 32
MAX_QUEUED_COMMANDS = 20
MAX_NAME_LENGTH = 60
MAX_TEXT_LENGTH = 300
MAX_TITLE_LENGTH = 200
MAX_SECONDS = 1_000_000
STREAM_URL_PREFIX = "/api/casaui/device/stream"
STREAM_LIFETIME_SECONDS = 12 * 60 * 60
CHUNK_BYTES = 64 * 1024
UPSTREAM_TIMEOUT = aiohttp.ClientTimeout(total=None, connect=10, sock_connect=10, sock_read=60)

DEVICE_ID = re.compile(r"^[a-f0-9]{32}$")
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")
ROUTE = re.compile(r"^/(?!/)[A-Za-z0-9/_?=&.-]{0,200}$")
PLAYBACK_STATES = ("idle", "playing", "paused")
# What the device shows: the app, its screensaver, a black page, or another
# tab or app.
SCREEN_STATES = ("on", "screensaver", "black", "hidden")
# The dark layer a device can lay over its page, in percent. A page cannot
# reach the backlight, and it never goes fully dark this way.
MAX_DIM = 90
# How long a device may ignore touches; it always unlocks by itself.
MIN_LOCK_SECONDS = 5
MAX_LOCK_SECONDS = 600
# How Casa UI runs there: in a browser tab, or installed as an app.
APP_KINDS = ("browser", "installed")
# The device's own camera: not sending, sending, or refused by its browser.
CAMERA_STATES = ("off", "live", "blocked")
# A go2rtc stream a device publishes its camera into (go2rtc.yaml lists it
# with no source, which makes it a push-only stream).
CAMERA_STREAM = re.compile(r"^[a-z0-9_]{1,40}$")
MAX_SDP_LENGTH = 30_000
# go2rtc as the WebRTC Camera integration runs it; hass.data holds its address
# when another one is configured.
WEBRTC_DOMAIN = "webrtc"
GO2RTC_DEFAULT_URL = "http://localhost:1984/"
GO2RTC_TIMEOUT = aiohttp.ClientTimeout(total=10)
MAX_VERSION_LENGTH = 40
# A message the integration handed to a device, by the id it gave it.
MESSAGE_ID = re.compile(r"^[a-f0-9]{16}$")
# The connection log: what is kept per device, and for how long.
MAX_LOG_EVENTS = 100
LOG_SECONDS = 14 * 24 * 60 * 60
# Screens that went quiet this close together lost the network (or Home
# Assistant's address) together; one screen alone is something of its own.
SHARED_OUTAGE_SECONDS = 90
# A screen that goes quiet this soon after it was asked to reload is reloading.
RELOAD_WINDOW_SECONDS = 60
# A note of a recovery is put on the return logged this long before it.
NOTE_WINDOW_SECONDS = 120
MAX_OFFLINE_SECONDS = 30 * 24 * 60 * 60
# Why a screen went quiet: Home Assistant stopped, the network went (several
# screens at once), its page was hidden or its screen turned off, it was
# reloaded from afar, or nothing Home Assistant can tell.
OFFLINE_CAUSES = ("restart", "network", "hidden", "reload", "unknown")
# How a screen came back: by itself, or by reloading itself (recovery).
ONLINE_CAUSES = ("recovered",)
NOTE_EVENTS = ("recovered",)
# What another user may ask of a device; playing goes through its media player.
REMOTE_COMMANDS = (
    "reload",
    "navigate",
    "message",
    "sleep",
    "wake",
    "black",
    "dim",
    "lock",
    "unlock",
    "rename",
    "camera_on",
    "camera_off",
    "recovery",
)
# The one field each of these commands carries.
COMMAND_FIELDS = {"dim": "level", "lock": "seconds", "rename": "name", "recovery": "enabled"}
# Asking for a device's camera is for administrators.
ADMIN_COMMANDS = ("camera_on",)
# Headers of the upstream answer the browser needs to play and to seek.
RELAYED_HEADERS = ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges")
# What the relay hands on: sound and video. It answers from Home Assistant's
# own address without a sign-in, so a web page, an SVG or a script from a
# source would otherwise be one of Home Assistant's own for a browser.
RELAYED_TYPE_PREFIXES = ("audio/", "video/")
RELAYED_TYPES = ("application/ogg", "application/octet-stream", "binary/octet-stream")
# And what passes is never run or drawn as a document, whatever it claims.
PROTECTIVE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
}


class DeviceError(Exception):
    code = "device_failed"


class UnknownDeviceError(DeviceError):
    code = "unknown_device"


class DeviceLimitError(DeviceError):
    code = "too_many_devices"


class UnknownMessageError(DeviceError):
    code = "unknown_message"


# ── Validation ──────────────────────────────────────────────────────────────


def _device_id(value: Any) -> str:
    if not isinstance(value, str) or not DEVICE_ID.fullmatch(value):
        raise vol.Invalid("expected a device id of 32 hexadecimal characters")
    return value


def _line(maximum: int) -> Callable[[Any], str]:
    """One line of text, trimmed, 1 to `maximum` characters."""

    def validate(value: Any) -> str:
        text = value.strip() if isinstance(value, str) else ""
        if not text or len(text) > maximum or CONTROL_CHARACTERS.search(text):
            raise vol.Invalid(f"expected 1 to {maximum} characters on one line")
        return text

    return validate


def _message_id(value: Any) -> str:
    if not isinstance(value, str) or not MESSAGE_ID.fullmatch(value):
        raise vol.Invalid("expected a message id of 16 hexadecimal characters")
    return value


def _route(value: Any) -> str:
    if not isinstance(value, str) or not ROUTE.fullmatch(value) or ".." in value:
        raise vol.Invalid("expected a Casa UI route")
    return value


def _whole(minimum: int, maximum: int) -> Callable[[Any], int]:
    """A whole number from `minimum` to `maximum`."""

    def validate(value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
            raise vol.Invalid(f"expected a whole number from {minimum} to {maximum}")
        return value

    return validate


def _number(value: Any, minimum: float, maximum: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if minimum <= value <= maximum else None


def _short(value: Any, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    text = CONTROL_CHARACTERS.sub(" ", value).strip()
    return text[:limit] if text else None


def clean_state(value: Any) -> dict[str, Any]:
    """What a device says about itself, with anything unexpected dropped."""
    source = value if isinstance(value, dict) else {}
    playback = source.get("playback")
    return {
        "playback": playback if playback in PLAYBACK_STATES else "idle",
        "volume": _number(source.get("volume"), 0, 1),
        "muted": source.get("muted") is True,
        "position": _number(source.get("position"), 0, MAX_SECONDS),
        "duration": _number(source.get("duration"), 0, MAX_SECONDS),
        # Whether the browser lets the page play sound yet (it wants a tap first).
        "audio": source.get("audio") is True,
        "visible": source.get("visible") is not False,
        "page": _short(source.get("page"), MAX_TITLE_LENGTH),
        # None where the browser cannot read its battery.
        "battery": _number(source.get("battery"), 0, 100),
        "charging": source.get("charging") if isinstance(source.get("charging"), bool) else None,
        "screen": source.get("screen") if source.get("screen") in SCREEN_STATES else "on",
        "app": source.get("app") if source.get("app") in APP_KINDS else "browser",
        "camera": source.get("camera") if source.get("camera") in CAMERA_STATES else "off",
        "dim": _number(source.get("dim"), 0, MAX_DIM) or 0,
        "locked": source.get("locked") is True,
        # Whether it reloads itself after losing Home Assistant; None from a
        # page that does not say (an older one, or behind an older parent).
        "recovery": source.get("recovery") if isinstance(source.get("recovery"), bool) else None,
        "version": _short(source.get("version"), MAX_VERSION_LENGTH),
    }


def clean_log(value: Any) -> list[dict[str, Any]]:
    """A stored connection log, with anything that is not an event of it dropped."""
    events: list[dict[str, Any]] = []
    for entry in value if isinstance(value, list) else []:
        if not isinstance(entry, dict):
            continue
        at, kind, cause, seconds = entry.get("at"), entry.get("kind"), entry.get("cause"), entry.get("seconds")
        if isinstance(at, bool) or not isinstance(at, (int, float)) or kind not in ("offline", "online"):
            continue
        causes = OFFLINE_CAUSES if kind == "offline" else ONLINE_CAUSES
        events.append(
            {
                "at": float(at),
                "kind": kind,
                "cause": cause if cause in causes else None,
                "seconds": seconds if isinstance(seconds, int) and not isinstance(seconds, bool) and seconds >= 0 else None,
            }
        )
    return events[-MAX_LOG_EVENTS:]


# ── The devices ─────────────────────────────────────────────────────────────


class DeviceRuntime:
    """One device while Home Assistant runs: what waits for it and how it is."""

    def __init__(self) -> None:
        self.queue: list[dict[str, Any]] = []
        self.waiter: asyncio.Future[None] | None = None
        self.last_seen: float | None = None
        self.state: dict[str, Any] = clean_state(None)
        self.state_at: float = 0.0
        # What the media player was last asked to play.
        self.media: dict[str, Any] = {}
        self.stream_token: str | None = None
        self.online = False
        # The last message handed to it, and whether someone tapped "Seen" on it.
        self.last_message: dict[str, Any] | None = None
        # When it was last asked to reload (seconds since 1970).
        self.reload_sent_at: float | None = None


class DevicesController:
    """The registered devices, their commands and their relayed streams."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._log_store: Store[dict[str, Any]] = Store(hass, LOG_STORAGE_VERSION, LOG_STORAGE_KEY)
        self.devices: dict[str, dict[str, Any]] = {}
        self._runtime: dict[str, DeviceRuntime] = {}
        self._streams: dict[str, tuple[str, str, float]] = {}
        self._listeners: dict[str, set[Callable[[], None]]] = {}
        self._on_added: list[Callable[[str], None]] = []
        # Each device's connection log, oldest first (see clean_log).
        self.log: dict[str, list[dict[str, Any]]] = {}
        self._stopping = False
        self._loaded = False

    async def async_load(self) -> None:
        if self._loaded:
            return
        data = await self._store.async_load()
        devices = data.get("devices") if isinstance(data, dict) else None
        if isinstance(devices, dict):
            for device_id, record in devices.items():
                name = _short(record.get("name") if isinstance(record, dict) else None, MAX_NAME_LENGTH)
                if isinstance(device_id, str) and DEVICE_ID.fullmatch(device_id) and name:
                    self.devices[device_id] = {"name": name}
                    stream = record.get("camera_stream")
                    if isinstance(stream, str) and CAMERA_STREAM.fullmatch(stream):
                        self.devices[device_id]["camera_stream"] = stream
        log_data = await self._log_store.async_load()
        log = log_data.get("log") if isinstance(log_data, dict) else None
        if isinstance(log, dict):
            for device_id, events in log.items():
                if device_id in self.devices:
                    self.log[device_id] = clean_log(events)
        self._loaded = True

    def _save(self) -> None:
        self._store.async_delay_save(lambda: {"devices": self.devices}, 1)

    def _save_log(self) -> None:
        self._log_store.async_delay_save(lambda: {"log": self.log}, LOG_SAVE_DELAY_SECONDS)

    def runtime(self, device_id: str) -> DeviceRuntime:
        return self._runtime.setdefault(device_id, DeviceRuntime())

    def is_online(self, device_id: str) -> bool:
        seen = self.runtime(device_id).last_seen
        return seen is not None and time.monotonic() - seen < ONLINE_SECONDS

    # The entity platforms ask to be told about new devices.
    def add_added_callback(self, on_added: Callable[[str], None]) -> Callable[[], None]:
        self._on_added.append(on_added)
        return lambda: self._on_added.remove(on_added) if on_added in self._on_added else None

    def add_listener(self, device_id: str, listener: Callable[[], None]) -> Callable[[], None]:
        listeners = self._listeners.setdefault(device_id, set())
        listeners.add(listener)
        return lambda: listeners.discard(listener)

    @callback
    def _notify(self, device_id: str) -> None:
        for listener in list(self._listeners.get(device_id, ())):
            listener()

    def require(self, device_id: str) -> dict[str, Any]:
        record = self.devices.get(device_id)
        if record is None:
            raise UnknownDeviceError("This device is not registered.")
        return record

    @callback
    def async_register(self, device_id: str, name: str) -> dict[str, Any]:
        record = self.devices.get(device_id)
        if record is None:
            if len(self.devices) >= MAX_DEVICES:
                raise DeviceLimitError(f"At most {MAX_DEVICES} devices can be registered.")
            self.devices[device_id] = {"name": name}
            self._save()
            for on_added in list(self._on_added):
                on_added(device_id)
        elif record["name"] != name:
            record["name"] = name
            self._save()
            self._rename_in_registry(device_id, name)
            self._notify(device_id)
        return self.describe(device_id)

    def _rename_in_registry(self, device_id: str, name: str) -> None:
        registry = dr.async_get(self.hass)
        device = registry_device(registry, device_id)
        if device is not None and device.name_by_user is None:
            registry.async_update_device(device.id, name=device_name(name))

    @callback
    def async_forget(self, device_id: str) -> None:
        self.require(device_id)
        runtime = self.runtime(device_id)
        self._drop_stream(runtime)
        if runtime.waiter and not runtime.waiter.done():
            runtime.waiter.set_result(None)
        del self.devices[device_id]
        self._runtime.pop(device_id, None)
        if self.log.pop(device_id, None) is not None:
            self._save_log()
        self._save()
        entities = er.async_get(self.hass)
        entity_id = entities.async_get_entity_id("media_player", DOMAIN, unique_id(device_id))
        if entity_id:
            entities.async_remove(entity_id)
        registry = dr.async_get(self.hass)
        device = registry_device(registry, device_id)
        if device is not None:
            registry.async_remove_device(device.id)

    def describe(self, device_id: str) -> dict[str, Any]:
        record = self.require(device_id)
        runtime = self.runtime(device_id)
        entities = er.async_get(self.hass)
        entity_id = entities.async_get_entity_id("media_player", DOMAIN, unique_id(device_id))
        online = self.is_online(device_id)
        return {
            "device_id": device_id,
            "name": record["name"],
            "entity_id": entity_id,
            # The Music Assistant player that plays on this device, once linked.
            "music_player": entities.async_get_entity_id("media_player", MA_DOMAIN, entity_id) if entity_id else None,
            "online": online,
            # The go2rtc stream its camera is published into, once one is chosen.
            "camera_stream": record.get("camera_stream"),
            # When it last reported, in seconds since 1970; None since the last start.
            "seen_at": round(runtime.state_at) if runtime.state_at else None,
            "state": runtime.state if online else None,
            "title": runtime.media.get("title") if online else None,
            # The last message sent to it since Home Assistant started:
            # { id, text, from, sent_at, seen_at }, the times in seconds since 1970.
            "last_message": dict(runtime.last_message) if runtime.last_message else None,
        }

    def describe_all(self) -> list[dict[str, Any]]:
        return sorted((self.describe(device_id) for device_id in self.devices), key=lambda entry: entry["name"].lower())

    @callback
    def async_set_camera_stream(self, device_id: str, stream: str | None) -> dict[str, Any]:
        record = self.require(device_id)
        if stream is None:
            record.pop("camera_stream", None)
        else:
            record["camera_stream"] = stream
        self._save()
        self._notify(device_id)
        return self.describe(device_id)

    # ── Commands ────────────────────────────────────────────────────────────

    @callback
    def send(self, device_id: str, command: dict[str, Any]) -> None:
        """Queues a command for the device and wakes its waiting request."""
        self.require(device_id)
        runtime = self.runtime(device_id)
        if command["command"] == "reload":
            runtime.reload_sent_at = time.time()
        runtime.queue.append(command)
        del runtime.queue[:-MAX_QUEUED_COMMANDS]
        if runtime.waiter and not runtime.waiter.done():
            runtime.waiter.set_result(None)

    @callback
    def async_send_message(self, device_id: str, text: str, sender: str | None, keep: bool, chime: bool) -> str:
        """Queues a message with an id of its own, kept as the device's last one; answers the id."""
        self.require(device_id)
        message_id = secrets.token_hex(8)
        self.runtime(device_id).last_message = {
            "id": message_id,
            "text": text,
            "from": sender,
            "sent_at": round(time.time()),
            "seen_at": None,
        }
        self.send(
            device_id,
            {"command": "message", "text": text, "from": sender, "keep": keep, "chime": chime, "id": message_id},
        )
        return message_id

    @callback
    def async_seen(self, device_id: str, message_id: str) -> dict[str, Any]:
        """Someone tapped "Seen" on the device's last message."""
        self.require(device_id)
        message = self.runtime(device_id).last_message
        if message is None or message["id"] != message_id:
            raise UnknownMessageError("This is not the last message sent to this device.")
        if message["seen_at"] is None:
            message["seen_at"] = round(time.time())
            self._notify(device_id)
        return {"device_id": device_id, "message_id": message_id, "seen_at": message["seen_at"]}

    # ── The connection log ──────────────────────────────────────────────────

    def _log_event(self, device_id: str, kind: str, at: float, cause: str | None = None) -> dict[str, Any]:
        events = self.log.setdefault(device_id, [])
        event = {"at": round(at, 1), "kind": kind, "cause": cause, "seconds": None}
        events.append(event)
        cutoff = time.time() - LOG_SECONDS
        events[:] = [entry for entry in events if entry["at"] >= cutoff][-MAX_LOG_EVENTS:]
        self._save_log()
        return event

    def _offline_cause(self, device_id: str, runtime: DeviceRuntime, at: float) -> str:
        """Why the device went quiet at `at`, as far as Home Assistant can tell."""
        if runtime.reload_sent_at is not None and abs(at - runtime.reload_sent_at) <= RELOAD_WINDOW_SECONDS:
            return "reload"
        if runtime.state.get("visible") is False or runtime.state.get("screen") == "hidden":
            return "hidden"
        shared = False
        for other_id, events in self.log.items():
            last = events[-1] if other_id != device_id and events else None
            if (
                last is not None
                and last["kind"] == "offline"
                and last["cause"] in ("unknown", "network")
                and abs(last["at"] - at) <= SHARED_OUTAGE_SECONDS
            ):
                # The other screen went quiet with this one: the network, not that screen.
                last["cause"] = "network"
                shared = True
        return "network" if shared else "unknown"

    @callback
    def async_note(self, device_id: str, event: str, offline_seconds: int) -> dict[str, Any]:
        """The device came back by reloading itself after `offline_seconds` without Home Assistant."""
        self.require(device_id)
        events = self.log.setdefault(device_id, [])
        now = time.time()
        back = next(
            (entry for entry in reversed(events) if entry["kind"] == "online" and now - entry["at"] <= NOTE_WINDOW_SECONDS),
            None,
        )
        if back is None:
            back = self._log_event(device_id, "online", now)
        back["cause"] = event
        back["seconds"] = offline_seconds
        self._save_log()
        return {"device_id": device_id}

    def connection_log(self, device_id: str) -> list[dict[str, Any]]:
        self.require(device_id)
        return [dict(event) for event in self.log.get(device_id, [])]

    @callback
    def async_on_stop(self, _event: Any = None) -> None:
        """Home Assistant is stopping: every screen still connected loses it now, for that reason."""
        self._stopping = True
        now = time.time()
        for device_id in list(self.devices):
            runtime = self.runtime(device_id)
            if runtime.online:
                runtime.online = False
                self._log_event(device_id, "offline", now, "restart")

    @callback
    def async_report(self, device_id: str, state: dict[str, Any]) -> None:
        self.require(device_id)
        runtime = self.runtime(device_id)
        if not runtime.online and not self._stopping:
            self._log_event(device_id, "online", time.time())
        runtime.last_seen = time.monotonic()
        runtime.online = True
        runtime.state = state
        runtime.state_at = time.time()
        self._notify(device_id)

    async def async_poll(self, device_id: str, state: dict[str, Any]) -> list[dict[str, Any]]:
        """The commands waiting for a device; waits a while when there are none."""
        self.async_report(device_id, state)
        runtime = self.runtime(device_id)
        if not runtime.queue:
            # A second tab on the same device takes over: the older request ends.
            if runtime.waiter and not runtime.waiter.done():
                runtime.waiter.set_result(None)
            waiter: asyncio.Future[None] = self.hass.loop.create_future()
            runtime.waiter = waiter
            try:
                async with asyncio.timeout(POLL_WAIT_SECONDS):
                    await waiter
            except TimeoutError:
                pass
            finally:
                # Another request took this one's place while it waited: a
                # second tab, or the page that came after a reload.
                taken_over = runtime.waiter is not waiter
                if not taken_over:
                    runtime.waiter = None
            if taken_over or device_id not in self.devices:
                # Ends empty. What is queued by now is for the request that
                # took over: this one may belong to a page that is gone, and
                # a command answered to it would be lost.
                return []
            runtime.last_seen = time.monotonic()
        commands, runtime.queue = runtime.queue, []
        return commands

    @callback
    def async_check_presence(self, _now: Any = None) -> None:
        """Tells the media players of devices that went quiet."""
        if self._stopping:
            return
        for device_id in list(self.devices):
            runtime = self.runtime(device_id)
            online = self.is_online(device_id)
            if runtime.online and not online:
                runtime.online = False
                # It went quiet when it was last heard from, not at this check.
                quiet_for = time.monotonic() - runtime.last_seen if runtime.last_seen is not None else 0.0
                at = time.time() - quiet_for
                self._log_event(device_id, "offline", at, self._offline_cause(device_id, runtime, at))
                runtime.state = clean_state(None)
                runtime.media = {}
                self._drop_stream(runtime)
                self._notify(device_id)

    # ── What a device plays ─────────────────────────────────────────────────

    def _drop_stream(self, runtime: DeviceRuntime) -> None:
        if runtime.stream_token:
            self._streams.pop(runtime.stream_token, None)
            runtime.stream_token = None

    def stream_url(self, token: str) -> str | None:
        entry = self._streams.get(token)
        if entry is None:
            return None
        url, _device_id, expires = entry
        if time.monotonic() > expires:
            self._streams.pop(token, None)
            return None
        return url

    @callback
    def relay_path(self, device_id: str, url: str) -> str:
        """A path on this origin that serves `url` to the device, replacing the
        one it had."""
        runtime = self.runtime(device_id)
        self._drop_stream(runtime)
        token = secrets.token_urlsafe(32)
        self._streams[token] = (url, device_id, time.monotonic() + STREAM_LIFETIME_SECONDS)
        runtime.stream_token = token
        return f"{STREAM_URL_PREFIX}/{token}"


def unique_id(device_id: str) -> str:
    return f"casaui_device_{device_id}"


def registry_identifier(device_id: str) -> str:
    return f"browser_{device_id}"


def registry_device(registry: dr.DeviceRegistry, device_id: str) -> dr.DeviceEntry | None:
    """The device's entry in Home Assistant's device registry, or None."""
    identifier = (DOMAIN, registry_identifier(device_id))
    lookup = getattr(registry, "async_get_devices", None)
    if lookup is None:
        # Home Assistant before the lookup by config entry: the only way there.
        return registry.async_get_device(identifiers={identifier})
    return next(iter(lookup(identifiers={identifier})), None)


def device_name(name: str) -> str:
    return f"Casa UI {name}"


def controller_of(hass: HomeAssistant) -> DevicesController:
    return hass.data[DOMAIN][DATA_DEVICES]


# ── The relay ───────────────────────────────────────────────────────────────


def is_relayed_type(content_type: str | None) -> bool:
    """Whether a source's answer is something a player plays."""
    if not content_type:
        # Old radio servers name no type; the protective headers still hold.
        return True
    kind = content_type.split(";", 1)[0].strip().lower()
    return kind.startswith(RELAYED_TYPE_PREFIXES) or kind in RELAYED_TYPES


class DeviceStreamView(HomeAssistantView):
    """/api/casaui/device/stream/<token>: what a device's media player plays,
    fetched for the browser, which cannot reach a local address from https."""

    url = STREAM_URL_PREFIX + "/{token}"
    name = "api:casaui:device:stream"
    # An <audio> element cannot send Home Assistant's token; the random token
    # in the path stands for the one thing this device was asked to play.
    requires_auth = False

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass

    async def get(self, request: web.Request, token: str) -> web.StreamResponse:
        url = controller_of(self._hass).stream_url(token)
        if url is None:
            return web.Response(status=404)
        # Asked for as it is: an answer the session unpacks is longer than the
        # Content-Length the source named, and the listener would get its start only.
        headers = {"Accept-Encoding": "identity"}
        if "Range" in request.headers:
            headers["Range"] = request.headers["Range"]
        session = async_get_clientsession(self._hass)
        try:
            upstream = await session.get(url, headers=headers, timeout=UPSTREAM_TIMEOUT)
        except (aiohttp.ClientError, TimeoutError) as error:
            _LOGGER.debug("The stream for a Casa UI device could not be opened: %s", error)
            return web.Response(status=502)
        try:
            if upstream.status not in (200, 206):
                return web.Response(status=502)
            if not is_relayed_type(upstream.headers.get("Content-Type")):
                _LOGGER.debug(
                    "The stream for a Casa UI device is neither sound nor video (%s): not relayed",
                    upstream.headers.get("Content-Type"),
                )
                return web.Response(status=502)
            # A source that packs its answer although asked not to: its length
            # is that of the packed bytes, which the session has unpacked.
            packed = "Content-Encoding" in upstream.headers
            response = web.StreamResponse(status=upstream.status)
            for header in RELAYED_HEADERS:
                if header in upstream.headers and not (packed and header == "Content-Length"):
                    response.headers[header] = upstream.headers[header]
            response.headers["Cache-Control"] = "no-store"
            response.headers.update(PROTECTIVE_HEADERS)
            await response.prepare(request)
            source = upstream.content.iter_chunked(CHUNK_BYTES)
            while True:
                # Only reading the source is guarded: an error while writing
                # is the listener leaving, which aiohttp handles by itself.
                try:
                    chunk = await anext(source, None)
                except (aiohttp.ClientError, TimeoutError) as error:
                    # The source went away after its first bytes: a radio that
                    # dropped, not an error of Home Assistant's. The answer is
                    # cut short, its connection closed without the end mark,
                    # so the player sees a break and not a stream that ended.
                    _LOGGER.debug("The stream for a Casa UI device broke off: %s", error)
                    if request.transport is not None:
                        request.transport.close()
                    return response
                if chunk is None:
                    return response
                await response.write(chunk)
        finally:
            # Also when the listener leaves or the source ends mid-stream.
            upstream.release()


def is_own_url(hass: HomeAssistant, url: URL) -> bool:
    """Whether an absolute address is Home Assistant itself."""
    for own in (hass.config.internal_url, hass.config.external_url):
        if not own:
            continue
        try:
            candidate = URL(own)
        except ValueError:
            continue
        if candidate.host == url.host and candidate.port == url.port:
            return True
    return False


# ── Websocket commands ──────────────────────────────────────────────────────


def _answer(
    connection: websocket_api.ActiveConnection, msg: dict[str, Any], work: Callable[[], Any]
) -> None:
    try:
        connection.send_result(msg["id"], work())
    except DeviceError as error:
        connection.send_error(msg["id"], error.code, str(error))


@websocket_api.websocket_command(
    {
        vol.Required("type"): REGISTER_TYPE,
        vol.Required("device_id"): _device_id,
        vol.Required("name"): _line(MAX_NAME_LENGTH),
    }
)
@callback
def _ws_register(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    _answer(connection, msg, lambda: controller_of(hass).async_register(msg["device_id"], msg["name"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): POLL_TYPE,
        vol.Required("device_id"): _device_id,
        vol.Required("state"): dict,
    }
)
@websocket_api.async_response
async def _ws_poll(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    # A poll waits for up to POLL_WAIT_SECONDS. It ends with its connection:
    # left waiting for a page that closed, reloaded or lost the network, it
    # would take the next command out of the queue and answer it to nobody.
    task = asyncio.current_task()
    if task is not None:
        connection.subscriptions[msg["id"]] = task.cancel
    try:
        commands = await controller_of(hass).async_poll(msg["device_id"], clean_state(msg["state"]))
    except DeviceError as error:
        connection.send_error(msg["id"], error.code, str(error))
        return
    finally:
        connection.subscriptions.pop(msg["id"], None)
    connection.send_result(msg["id"], {"commands": commands})


@websocket_api.websocket_command(
    {
        vol.Required("type"): STATE_TYPE,
        vol.Required("device_id"): _device_id,
        vol.Required("state"): dict,
    }
)
@callback
def _ws_state(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    def work() -> dict[str, Any]:
        controller_of(hass).async_report(msg["device_id"], clean_state(msg["state"]))
        return {"device_id": msg["device_id"]}

    _answer(connection, msg, work)


@websocket_api.websocket_command({vol.Required("type"): LIST_TYPE})
@callback
def _ws_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_result(msg["id"], {"devices": controller_of(hass).describe_all()})


@websocket_api.websocket_command(
    {
        vol.Required("type"): COMMAND_TYPE,
        vol.Required("device_id"): _device_id,
        vol.Required("command"): vol.In(REMOTE_COMMANDS),
        vol.Optional("route"): _route,
        vol.Optional("text"): _line(MAX_TEXT_LENGTH),
        vol.Optional("keep"): bool,
        vol.Optional("level"): _whole(0, MAX_DIM),
        vol.Optional("seconds"): _whole(MIN_LOCK_SECONDS, MAX_LOCK_SECONDS),
        vol.Optional("name"): _line(MAX_NAME_LENGTH),
        vol.Optional("chime"): bool,
        vol.Optional("enabled"): bool,
    }
)
@callback
def _ws_command(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    def work() -> dict[str, Any]:
        if msg["command"] in ADMIN_COMMANDS and not connection.user.is_admin:
            raise DeviceError("Only an administrator may ask for a device's camera.")
        controller = controller_of(hass)
        if msg["command"] == "message":
            if "text" not in msg:
                raise DeviceError("A text is needed.")
            message_id = controller.async_send_message(
                msg["device_id"],
                msg["text"],
                _short(getattr(connection.user, "name", None), MAX_NAME_LENGTH),
                keep=msg.get("keep") is True,
                chime=msg.get("chime") is True,
            )
            return {
                "device_id": msg["device_id"],
                "online": controller.is_online(msg["device_id"]),
                "message_id": message_id,
            }
        command: dict[str, Any] = {"command": msg["command"]}
        if msg["command"] == "navigate":
            if "route" not in msg:
                raise DeviceError("A route is needed.")
            command["route"] = msg["route"]
        elif msg["command"] in COMMAND_FIELDS:
            # The device keeps its own name, so a new one is handed to it and
            # comes back with its next registration.
            field = COMMAND_FIELDS[msg["command"]]
            if field not in msg:
                raise DeviceError(f"A {field} is needed.")
            command[field] = msg[field]
        controller.send(msg["device_id"], command)
        return {"device_id": msg["device_id"], "online": controller.is_online(msg["device_id"])}

    _answer(connection, msg, work)


@websocket_api.websocket_command(
    {vol.Required("type"): SEEN_TYPE, vol.Required("device_id"): _device_id, vol.Required("message_id"): _message_id}
)
@callback
def _ws_seen(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    _answer(connection, msg, lambda: controller_of(hass).async_seen(msg["device_id"], msg["message_id"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): NOTE_TYPE,
        vol.Required("device_id"): _device_id,
        vol.Required("event"): vol.In(NOTE_EVENTS),
        vol.Required("offline_seconds"): _whole(0, MAX_OFFLINE_SECONDS),
    }
)
@callback
def _ws_note(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    _answer(
        connection, msg, lambda: controller_of(hass).async_note(msg["device_id"], msg["event"], msg["offline_seconds"])
    )


@websocket_api.websocket_command({vol.Required("type"): LOG_TYPE, vol.Required("device_id"): _device_id})
@callback
def _ws_log(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    _answer(
        connection,
        msg,
        lambda: {"device_id": msg["device_id"], "events": controller_of(hass).connection_log(msg["device_id"])},
    )


@websocket_api.websocket_command({vol.Required("type"): FORGET_TYPE, vol.Required("device_id"): _device_id})
@websocket_api.require_admin
@callback
def _ws_forget(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    def work() -> dict[str, Any]:
        controller_of(hass).async_forget(msg["device_id"])
        return {"device_id": msg["device_id"]}

    _answer(connection, msg, work)


async def async_link_music(hass: HomeAssistant, device_id: str) -> dict[str, Any]:
    """Adds the device's media player to the entities Music Assistant plays on
    through Home Assistant, setting that provider up when it is not there."""
    # Imported here: music.py is the larger module and loads after this one.
    from .music import MusicError, music_assistant_client

    controller = controller_of(hass)
    entity_id = controller.describe(device_id)["entity_id"]
    # A device registered a moment ago: its media player is being added.
    for _attempt in range(ENTITY_WAIT_CHECKS):
        if entity_id is not None:
            break
        await asyncio.sleep(ENTITY_WAIT_SECONDS)
        entity_id = controller.describe(device_id)["entity_id"]
    if entity_id is None:
        raise DeviceError("This device has no media player yet.")
    try:
        mass = music_assistant_client(hass)
    except MusicError as error:
        raise DeviceError(str(error)) from error
    if mass.players.get(entity_id) is None:
        configs = await mass.config.get_provider_configs(provider_domain=MA_HASS_PLAYERS, include_values=True)
        if configs:
            config = configs[0]
            value = (getattr(config, "values", None) or {}).get(MA_CONF_PLAYERS)
            current = getattr(value, "value", None)
            players = [player for player in current if isinstance(player, str)] if isinstance(current, list) else []
            if entity_id not in players:
                await mass.config.save_provider_config(
                    MA_HASS_PLAYERS, {MA_CONF_PLAYERS: [*players, entity_id]}, config.instance_id
                )
        else:
            await mass.config.save_provider_config(MA_HASS_PLAYERS, {MA_CONF_PLAYERS: [entity_id]})
    return controller.describe(device_id)


@websocket_api.websocket_command({vol.Required("type"): LINK_MUSIC_TYPE, vol.Required("device_id"): _device_id})
@websocket_api.async_response
async def _ws_link_music(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        async with asyncio.timeout(30):
            result = await async_link_music(hass, msg["device_id"])
    except DeviceError as error:
        connection.send_error(msg["id"], error.code, str(error))
        return
    except TimeoutError:
        connection.send_error(msg["id"], "device_failed", "Music Assistant did not answer in time.")
        return
    except Exception as error:  # noqa: BLE001 - Music Assistant's refusal is reported, not raised
        _LOGGER.debug("Linking a Casa UI device to Music Assistant failed: %s", error)
        connection.send_error(msg["id"], "link_failed", f"Music Assistant could not add this device: {error}")
        return
    connection.send_result(msg["id"], result)


# ── A device's camera ───────────────────────────────────────────────────────


def _camera_stream(value: Any) -> str:
    if not isinstance(value, str) or not CAMERA_STREAM.fullmatch(value):
        raise vol.Invalid("A stream is a short lower-case name.")
    return value


def _sdp(value: Any) -> str:
    if not isinstance(value, str) or not value.startswith("v=0") or len(value) > MAX_SDP_LENGTH:
        raise vol.Invalid("An offer is a session description.")
    return value


def _go2rtc(hass: HomeAssistant, *path: str) -> URL:
    server = hass.data.get(WEBRTC_DOMAIN)
    base = URL(server if isinstance(server, str) and server else GO2RTC_DEFAULT_URL)
    return base.with_path("/" + "/".join(("api", *path)))


async def async_camera_streams(hass: HomeAssistant) -> list[str]:
    """The go2rtc streams a device may publish into: those with no source."""
    try:
        async with async_get_clientsession(hass).get(_go2rtc(hass, "streams"), timeout=GO2RTC_TIMEOUT) as response:
            response.raise_for_status()
            streams = await response.json(content_type=None)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
        raise DeviceError("go2rtc does not answer.") from error
    if not isinstance(streams, dict):
        return []

    def is_push_only(stream: Any) -> bool:
        producers = stream.get("producers") if isinstance(stream, dict) else None
        # A camera's stream names its address; what a browser publishes does not.
        return not any(isinstance(producer, dict) and producer.get("url") for producer in producers or [])

    return sorted(name for name, stream in streams.items() if CAMERA_STREAM.fullmatch(str(name)) and is_push_only(stream))


async def async_camera_answer(hass: HomeAssistant, device_id: str, offer: str) -> str:
    """Hands a device's WebRTC offer to go2rtc and answers with go2rtc's."""
    stream = controller_of(hass).require(device_id).get("camera_stream")
    if not stream:
        raise DeviceError("This device has no camera stream.")
    url = _go2rtc(hass, "webrtc").with_query(dst=stream)
    try:
        async with async_get_clientsession(hass).post(
            url, data=offer, headers={"Content-Type": "application/sdp"}, timeout=GO2RTC_TIMEOUT
        ) as response:
            answer = await response.text()
            status = response.status
    except (aiohttp.ClientError, asyncio.TimeoutError) as error:
        raise DeviceError("go2rtc does not answer.") from error
    if status not in (200, 201) or not answer.startswith("v=0") or len(answer) > MAX_SDP_LENGTH:
        raise DeviceError("go2rtc refused the camera.")
    return answer


@websocket_api.websocket_command({vol.Required("type"): CAMERA_STREAMS_TYPE})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_camera_streams(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        connection.send_result(msg["id"], {"streams": await async_camera_streams(hass)})
    except DeviceError as error:
        connection.send_error(msg["id"], error.code, str(error))


@websocket_api.websocket_command(
    {
        vol.Required("type"): CAMERA_SET_TYPE,
        vol.Required("device_id"): _device_id,
        vol.Required("stream"): vol.Any(None, _camera_stream),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_camera_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        stream = msg["stream"]
        if stream is not None and stream not in await async_camera_streams(hass):
            raise DeviceError("go2rtc has no such push stream.")
        connection.send_result(msg["id"], controller_of(hass).async_set_camera_stream(msg["device_id"], stream))
    except DeviceError as error:
        connection.send_error(msg["id"], error.code, str(error))


@websocket_api.websocket_command(
    {vol.Required("type"): CAMERA_OFFER_TYPE, vol.Required("device_id"): _device_id, vol.Required("sdp"): _sdp}
)
@websocket_api.async_response
async def _ws_camera_offer(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        connection.send_result(msg["id"], {"sdp": await async_camera_answer(hass, msg["device_id"], msg["sdp"])})
    except DeviceError as error:
        connection.send_error(msg["id"], error.code, str(error))


COMMANDS = (
    _ws_register,
    _ws_poll,
    _ws_state,
    _ws_list,
    _ws_command,
    _ws_forget,
    _ws_link_music,
    _ws_camera_streams,
    _ws_camera_set,
    _ws_camera_offer,
    _ws_seen,
    _ws_note,
    _ws_log,
)


async def async_register_devices(hass: HomeAssistant) -> None:
    """The devices' store, commands and relay, once per start."""
    controller = DevicesController(hass)
    await controller.async_load()
    hass.data.setdefault(DOMAIN, {})[DATA_DEVICES] = controller
    hass.http.register_view(DeviceStreamView(hass))
    for command in COMMANDS:
        websocket_api.async_register_command(hass, command)
    async_track_time_interval(hass, controller.async_check_presence, PRESENCE_CHECK, cancel_on_shutdown=True)
    # The screens still connected when Home Assistant stops lose it for that reason.
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, controller.async_on_stop)
