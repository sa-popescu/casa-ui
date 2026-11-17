"""A Casa UI device (a browser that opted in, devices.py) as a media player.

Whatever Home Assistant plays on it plays in that browser: a Music Assistant
queue once the entity is added there as a Home Assistant player, text to
speech, an automation's sound. The entity is available while the page is
open and asking for commands.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from yarl import URL

from homeassistant.components import media_source
from homeassistant.components.media_player import (
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
    async_process_play_media_url,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .devices import (
    DATA_DEVICES,
    MAX_TITLE_LENGTH,
    DevicesController,
    _short,
    device_name,
    is_own_url,
    registry_identifier,
    unique_id,
)

PLAYBACK_STATE = {
    "playing": MediaPlayerState.PLAYING,
    "paused": MediaPlayerState.PAUSED,
    "idle": MediaPlayerState.IDLE,
}


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    controller: DevicesController = hass.data[DOMAIN][DATA_DEVICES]
    async_add_entities([CasaUiDevicePlayer(controller, device_id) for device_id in controller.devices])

    @callback
    def add(device_id: str) -> None:
        async_add_entities([CasaUiDevicePlayer(controller, device_id)])

    entry.async_on_unload(controller.add_added_callback(add))


class CasaUiDevicePlayer(MediaPlayerEntity):
    """One browser with Casa UI open, played on like any media player."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False
    _attr_icon = "mdi:tablet-dashboard"
    _attr_media_content_type = MediaType.MUSIC
    _attr_supported_features = (
        MediaPlayerEntityFeature.PLAY_MEDIA
        | MediaPlayerEntityFeature.PLAY
        | MediaPlayerEntityFeature.PAUSE
        | MediaPlayerEntityFeature.STOP
        | MediaPlayerEntityFeature.VOLUME_SET
        | MediaPlayerEntityFeature.VOLUME_MUTE
    )

    def __init__(self, controller: DevicesController, device_id: str) -> None:
        self._controller = controller
        self._device_id = device_id
        self._attr_unique_id = unique_id(device_id)
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, registry_identifier(device_id))},
            name=device_name(controller.devices[device_id]["name"]),
            manufacturer="Casa UI",
            model="Browser",
        )

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._controller.add_listener(self._device_id, self._handle_update))

    @callback
    def _handle_update(self) -> None:
        if self._device_id in self._controller.devices:
            self.async_write_ha_state()

    @property
    def _runtime(self) -> Any:
        return self._controller.runtime(self._device_id)

    @property
    def available(self) -> bool:
        return self._device_id in self._controller.devices and self._controller.is_online(self._device_id)

    @property
    def state(self) -> MediaPlayerState:
        return PLAYBACK_STATE.get(self._runtime.state["playback"], MediaPlayerState.IDLE)

    @property
    def volume_level(self) -> float | None:
        return self._runtime.state["volume"]

    @property
    def is_volume_muted(self) -> bool:
        return self._runtime.state["muted"]

    @property
    def media_title(self) -> str | None:
        return self._runtime.media.get("title") if self._playing_something else None

    @property
    def media_artist(self) -> str | None:
        return self._runtime.media.get("artist") if self._playing_something else None

    @property
    def media_content_id(self) -> str | None:
        return self._runtime.media.get("content_id") if self._playing_something else None

    @property
    def media_duration(self) -> float | None:
        return self._runtime.state["duration"] if self._playing_something else None

    @property
    def media_position(self) -> float | None:
        return self._runtime.state["position"] if self._playing_something else None

    @property
    def media_position_updated_at(self) -> datetime | None:
        if not self._playing_something or self._runtime.state["position"] is None:
            return None
        return datetime.fromtimestamp(self._runtime.state_at, timezone.utc)

    @property
    def _playing_something(self) -> bool:
        return self._runtime.state["playback"] != "idle"

    def _send(self, command: dict[str, Any]) -> None:
        if not self.available:
            raise HomeAssistantError("Casa UI is not open on this device.")
        self._controller.send(self._device_id, command)

    async def async_play_media(self, media_type: MediaType | str, media_id: str, **kwargs: Any) -> None:
        content_id = media_id
        if media_source.is_media_source_id(media_id):
            resolved = await media_source.async_resolve_media(self.hass, media_id, self.entity_id)
            media_id = resolved.url
        metadata = (kwargs.get("extra") or {}).get("metadata") or {}
        media = {
            "content_id": content_id,
            "title": _short(metadata.get("title"), MAX_TITLE_LENGTH) if isinstance(metadata, dict) else None,
            "artist": _short(metadata.get("artist"), MAX_TITLE_LENGTH) if isinstance(metadata, dict) else None,
        }
        self._send({"command": "play", "url": self._browser_path(media_id), "title": media["title"], "artist": media["artist"]})
        self._runtime.media = media

    def _browser_path(self, media_id: str) -> str:
        """A path on Home Assistant's own origin the browser can fetch: a signed
        path for Home Assistant's media, the relay for anything else."""
        try:
            url = URL(media_id)
        except ValueError as error:
            raise HomeAssistantError("This cannot be played: not an address.") from error
        if not url.is_absolute():
            # No host: only a path on Home Assistant can be played. Another
            # player's own id (spotify:track:1), a bare file name or nothing
            # at all is refused here, in words, before any signing.
            if url.scheme:
                raise HomeAssistantError("This cannot be played: only http and https addresses.")
            if not media_id.startswith("/"):
                raise HomeAssistantError("This cannot be played: not an address.")
            # Signed and left a path: the browser only needs the path, so
            # Home Assistant does not have to know its own address for it.
            # Through URL once more, so the path is written the way the full
            # address used to be when it was cut back to one.
            return str(URL(async_process_play_media_url(self.hass, media_id, allow_relative_url=True)))
        if is_own_url(self.hass, url):
            signed = URL(async_process_play_media_url(self.hass, media_id))
            return str(signed.relative())
        if url.scheme not in ("http", "https"):
            raise HomeAssistantError("This cannot be played: only http and https addresses.")
        return self._controller.relay_path(self._device_id, media_id)

    async def async_media_play(self) -> None:
        self._send({"command": "resume"})

    async def async_media_pause(self) -> None:
        self._send({"command": "pause"})

    async def async_media_stop(self) -> None:
        self._send({"command": "stop"})
        self._runtime.media = {}

    async def async_set_volume_level(self, volume: float) -> None:
        self._send({"command": "volume", "level": max(0.0, min(1.0, float(volume)))})

    async def async_mute_volume(self, mute: bool) -> None:
        self._send({"command": "mute", "muted": bool(mute)})
