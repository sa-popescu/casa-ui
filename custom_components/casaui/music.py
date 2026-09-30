"""Music library for Casa UI: the owner's Music Assistant library in the dashboard.

Websocket commands, for any signed-in user (nothing here is administrative):

* ``casaui/music/browse`` ``{kind, page, limit?, favorite?}`` pages through the
  library's artists, albums, tracks, playlists or radios, ``limit`` (at most
  50) at a time, in name order, optionally favourites only;
* ``casaui/music/search`` ``{query, limit?}`` searches the library;
* ``casaui/music/item`` ``{uri, page?, limit?}`` answers one item with its
  tracks, a page at a time (an album's, a playlist's or an artist's, plus an
  artist's albums);
* ``casaui/music/play`` ``{uris, player, mode}`` plays up to 50 items now,
  next or at the end of the queue of one Music Assistant player;
* ``casaui/music/queue`` ``{player, page?, limit?}`` answers what the player
  plays and what comes next;
* ``casaui/music/queue_command`` ``{player, command}`` skips forward or back,
  or clears the player's queue;
* ``casaui/music/favorite`` ``{uri, favorite}`` marks a library item as a
  favourite in Music Assistant or takes the mark off.

Everything goes through the Music Assistant client of Home Assistant's own
Music Assistant integration (``entry.runtime_data.mass``), which radio.py
uses as well. Playing and the queue commands go through Home Assistant's
actions (``music_assistant.play_media``, ``media_player.media_next_track``,
``media_player.clear_playlist``) with the caller's context, so Home
Assistant checks the user's permission on the player, Music Assistant plays
as the linked Music Assistant user, and the logbook names who did it.

Items are named by Music Assistant URIs: ``library://<kind>/<id>`` for the
library, ``<provider instance>://<kind>/<id>`` for a track of a playlist or
an album that is not in the library. Only the five kinds the page shows are
accepted, only providers Music Assistant has loaded, and a player only when it
is a media player of the Music Assistant integration that exists in Music
Assistant. Covers are paths on Home Assistant (music_images.py).
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import logging
import re
from typing import Any

from aiohttp import web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import DOMAIN
from .music_images import (
    IMAGE_URL_PREFIX,
    MusicImageCache,
    MusicImageSessions,
    MusicImageView,
    async_fetch_from_imageproxy,
    image_id_of,
    image_path,
    imageproxy_base,
)

_LOGGER = logging.getLogger(__name__)

MUSIC_ASSISTANT_DOMAIN = "music_assistant"
BROWSE_TYPE = "casaui/music/browse"
SEARCH_TYPE = "casaui/music/search"
ITEM_TYPE = "casaui/music/item"
PLAY_TYPE = "casaui/music/play"
QUEUE_TYPE = "casaui/music/queue"
QUEUE_COMMAND_TYPE = "casaui/music/queue_command"
FAVORITE_TYPE = "casaui/music/favorite"

MEDIA_KINDS = ("artist", "album", "track", "playlist", "radio")
# The browse kinds and the Music Assistant client method that lists each.
BROWSE_KINDS: dict[str, tuple[str, str]] = {
    "artists": ("artist", "get_library_artists"),
    "albums": ("album", "get_library_albums"),
    "tracks": ("track", "get_library_tracks"),
    "playlists": ("playlist", "get_library_playlists"),
    "radios": ("radio", "get_library_radios"),
}
SEARCH_GROUPS = (("artists", "artists"), ("albums", "albums"), ("tracks", "tracks"), ("playlists", "playlists"), ("radios", "radio"))
PLAY_MODES = ("play", "next", "add")
# What each queue command asks the player for, as Home Assistant actions.
QUEUE_COMMANDS: dict[str, str] = {
    "next": "media_next_track",
    "previous": "media_previous_track",
    "clear": "clear_playlist",
}

LIBRARY_URI = re.compile(r"library://(artist|album|track|playlist|radio)/(\d{1,12})")
# A provider instance ("spotify--Ab12cD34", "filesystem_local--x1", "builtin")
# and its own item id, which may be a path or an address (a builtin radio).
PROVIDER_URI = re.compile(
    r"([a-z0-9_]{1,40}(?:--[A-Za-z0-9]{1,40})?)://(artist|album|track|playlist|radio)/([^\x00-\x1f\x7f]{1,512})"
)
PARENT_SEGMENT = re.compile(r"(?:^|/)\.\.(?:/|$)")
MAX_URI_LENGTH = 600
PLAYER_ENTITY = re.compile(r"media_player\.[a-z0-9_]{1,200}")
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")

DEFAULT_PAGE_SIZE = 40
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
DEFAULT_SEARCH_LIMIT = 12
MAX_SEARCH_LIMIT = 25
MAX_QUERY_LENGTH = 100
MAX_PLAY_URIS = 50
# A playlist longer than this lists its first tracks only; playing it still
# plays all of them.
MAX_LISTED_TRACKS = 1000
MAX_ARTIST_ALBUMS = 50
MAX_ARTISTS_PER_ITEM = 5
MAX_NAME_LENGTH = 300
MA_TIMEOUT_SECONDS = 20
PLAY_TIMEOUT_SECONDS = 30
POLICY_READ = "read"
POLICY_CONTROL = "control"

UNAVAILABLE_MESSAGE = "Music Assistant is not set up or not running."


class MusicError(Exception):
    """A library request that cannot be answered; `code` goes to the client."""

    code = "music_failed"


class MusicUnavailableError(MusicError):
    code = "music_unavailable"


class UnknownItemError(MusicError):
    code = "unknown_item"


class UnknownPlayerError(MusicError):
    code = "unknown_player"


class MusicUnauthorizedError(MusicError):
    code = "unauthorized"


# ── Validation ──────────────────────────────────────────────────────────────


def parse_uri(value: Any) -> tuple[str, str, str] | None:
    """(provider, kind, item id) of a URI the library may name, else None."""
    if not isinstance(value, str) or len(value) > MAX_URI_LENGTH:
        return None
    library = LIBRARY_URI.fullmatch(value)
    if library:
        return "library", library.group(1), library.group(2)
    match = PROVIDER_URI.fullmatch(value)
    if not match or match.group(1) == "library" or PARENT_SEGMENT.search(match.group(3)):
        return None
    return match.group(1), match.group(2), match.group(3)


def parse_library_uri(value: Any) -> tuple[str, str] | None:
    """(kind, id) of a library item, the only thing a favourite may name."""
    if not isinstance(value, str):
        return None
    match = LIBRARY_URI.fullmatch(value)
    return (match.group(1), match.group(2)) if match else None


def clean_query(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    query = value.strip()
    if not query or len(query) > MAX_QUERY_LENGTH or CONTROL_CHARACTERS.search(query):
        return None
    return query


def _whole(minimum: int, maximum: int) -> Callable[[Any], int]:
    """A voluptuous validator for a whole number in range, booleans refused."""

    def validate(value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
            raise vol.Invalid(f"expected a whole number from {minimum} to {maximum}")
        return value

    return validate


def _boolean(value: Any) -> bool:
    if not isinstance(value, bool):
        raise vol.Invalid("expected true or false")
    return value


def _uri(value: Any) -> str:
    if parse_uri(value) is None:
        raise vol.Invalid("expected a Music Assistant artist, album, track, playlist or radio URI")
    return value


def _library_uri(value: Any) -> str:
    if parse_library_uri(value) is None:
        raise vol.Invalid("expected library://<kind>/<id>")
    return value


def _uris(value: Any) -> list[str]:
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_PLAY_URIS:
        raise vol.Invalid(f"expected 1 to {MAX_PLAY_URIS} URIs")
    if not all(isinstance(uri, str) for uri in value) or len(set(value)) != len(value):
        raise vol.Invalid("expected distinct URIs")
    return [_uri(uri) for uri in value]


def _query(value: Any) -> str:
    query = clean_query(value)
    if query is None:
        raise vol.Invalid(f"expected 1 to {MAX_QUERY_LENGTH} characters")
    return query


def _player(value: Any) -> str:
    if not isinstance(value, str) or not PLAYER_ENTITY.fullmatch(value):
        raise vol.Invalid("expected a media_player entity id")
    return value


def _one_of(options: tuple[str, ...] | dict[str, Any]) -> Callable[[Any], str]:
    def validate(value: Any) -> str:
        if not isinstance(value, str) or value not in options:
            raise vol.Invalid(f"expected one of {', '.join(options)}")
        return value

    return validate


# ── Music Assistant ─────────────────────────────────────────────────────────


def music_assistant_client(hass: HomeAssistant) -> Any:
    """The connected client of Home Assistant's Music Assistant integration."""
    for entry in hass.config_entries.async_entries(MUSIC_ASSISTANT_DOMAIN):
        if entry.state is not ConfigEntryState.LOADED:
            continue
        mass = getattr(getattr(entry, "runtime_data", None), "mass", None)
        if mass is None:
            continue
        connection = getattr(mass, "connection", None)
        if connection is not None and getattr(connection, "connected", True) is False:
            continue
        return mass
    raise MusicUnavailableError(UNAVAILABLE_MESSAGE)


def known_providers(mass: Any) -> set[str]:
    """The provider instance ids and domains Music Assistant has loaded."""
    names = {"library"}
    for provider in getattr(mass, "providers", None) or []:
        for attribute in ("instance_id", "domain", "lookup_key"):
            value = getattr(provider, attribute, None)
            if isinstance(value, str) and value:
                names.add(value)
    return names


def check_uri_provider(mass: Any, uri: str) -> tuple[str, str, str]:
    parsed = parse_uri(uri)
    if parsed is None or parsed[0] not in known_providers(mass):
        raise UnknownItemError("Music Assistant has no such item.")
    return parsed


def resolve_player(hass: HomeAssistant, mass: Any, user: Any, entity_id: str, policy: str) -> str:
    """The Music Assistant player id behind a player entity the user may use."""
    if not PLAYER_ENTITY.fullmatch(entity_id):
        raise UnknownPlayerError("Unknown player.")
    entry = er.async_get(hass).async_get(entity_id)
    if (
        entry is None
        or entry.platform != MUSIC_ASSISTANT_DOMAIN
        or entry.domain != "media_player"
        or entry.disabled_by is not None
    ):
        raise UnknownPlayerError("This is not a Music Assistant player.")
    player_id = entry.unique_id
    players = getattr(mass, "players", None)
    if not isinstance(player_id, str) or players is None or players.get(player_id) is None:
        raise UnknownPlayerError("Music Assistant does not know this player.")
    permissions = getattr(user, "permissions", None)
    if permissions is not None and not permissions.check_entity(entity_id, policy):
        raise MusicUnauthorizedError("You may not use this player.")
    return player_id


# ── Answers ─────────────────────────────────────────────────────────────────


def _text(value: Any, limit: int = MAX_NAME_LENGTH) -> str | None:
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else None


def _kind(item: Any) -> str | None:
    kind = str(getattr(item, "media_type", "") or "")
    return kind if kind in MEDIA_KINDS else None


def _names(values: Any) -> list[str]:
    names: list[str] = []
    for value in values or []:
        name = _text(getattr(value, "name", None))
        if name and name not in names:
            names.append(name)
        if len(names) >= MAX_ARTISTS_PER_ITEM:
            break
    return names


def _positive_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return value if isinstance(value, int) and value > 0 else None


class MusicSerializer:
    """Turns Music Assistant objects into the plain answers of the commands.

    Covers become image paths of this user's image session, and their ids are
    remembered so the image view will serve them.
    """

    def __init__(self, mass: Any, images: MusicImages | None, user_id: str) -> None:
        self._mass = mass
        self._images = images
        self._user_id = user_id
        self._session: str | None = None

    def image(self, item: Any) -> str | None:
        if item is None or self._images is None:
            return None
        try:
            image = self._mass.music.get_media_item_image(item)
        except Exception:  # noqa: BLE001 - a cover is optional
            image = getattr(item, "image", None)
        image_id = image_id_of(image)
        if image_id is None:
            return None
        if self._session is None:
            self._session = self._images.sessions.session_for(self._user_id)
        self._images.cache.remember(image_id)
        return image_path(self._session, image_id)

    def item(self, item: Any) -> dict[str, Any] | None:
        kind = _kind(item)
        uri = getattr(item, "uri", None)
        name = _text(getattr(item, "name", None))
        if kind is None or name is None or parse_uri(uri) is None:
            return None
        album = getattr(item, "album", None) if kind == "track" else None
        year = getattr(item, "year", None) if kind == "album" else None
        return {
            "uri": uri,
            "kind": kind,
            "name": name,
            "version": _text(getattr(item, "version", None), 120),
            "artists": _names(getattr(item, "artists", None)) if kind in ("album", "track") else [],
            "album": _text(getattr(album, "name", None)) if album is not None else None,
            "year": year if isinstance(year, int) and not isinstance(year, bool) and 0 < year < 10000 else None,
            "duration": _positive_int(getattr(item, "duration", None)) if kind == "track" else None,
            "favorite": getattr(item, "favorite", False) is True,
            "image": self.image(item),
        }

    def items(self, items: Any) -> list[dict[str, Any]]:
        return [entry for entry in (self.item(item) for item in items or []) if entry is not None]

    def queue_item(self, queue_item: Any) -> dict[str, Any] | None:
        if queue_item is None:
            return None
        media_item = getattr(queue_item, "media_item", None)
        name = _text(getattr(queue_item, "name", None)) or _text(getattr(media_item, "name", None))
        item_id = getattr(queue_item, "queue_item_id", None)
        if name is None or not isinstance(item_id, str):
            return None
        uri = getattr(media_item, "uri", None)
        album = getattr(media_item, "album", None)
        cover = self.image(media_item) if media_item is not None else None
        if cover is None:
            cover = self._queue_image(getattr(queue_item, "image", None))
        return {
            "id": item_id[:80],
            "name": name,
            "uri": uri if parse_uri(uri) else None,
            "kind": _kind(media_item),
            "artists": _names(getattr(media_item, "artists", None)),
            "album": _text(getattr(album, "name", None)) if album is not None else None,
            "duration": _positive_int(getattr(queue_item, "duration", None)),
            "image": cover,
        }

    def _queue_image(self, image: Any) -> str | None:
        image_id = image_id_of(image)
        if image_id is None or self._images is None:
            return None
        if self._session is None:
            self._session = self._images.sessions.session_for(self._user_id)
        self._images.cache.remember(image_id)
        return image_path(self._session, image_id)


def _page_answer(entries: list[dict[str, Any]], page: int, limit: int, has_more: bool) -> dict[str, Any]:
    return {"items": entries, "page": page, "limit": limit, "has_more": has_more}


async def async_browse(
    mass: Any, serializer: MusicSerializer, kind: str, page: int, limit: int, favorite: bool
) -> dict[str, Any]:
    _media_type, method = BROWSE_KINDS[kind]
    # One more than a page says whether there is a next one.
    items = await getattr(mass.music, method)(
        favorite=True if favorite else None,
        limit=limit + 1,
        offset=page * limit,
        order_by="sort_name",
    )
    items = list(items or [])
    return {
        "kind": kind,
        "favorite": favorite,
        **_page_answer(serializer.items(items[:limit]), page, limit, len(items) > limit),
    }


async def async_search(mass: Any, serializer: MusicSerializer, query: str, limit: int) -> dict[str, Any]:
    results = await mass.music.search(
        query,
        media_types=["artist", "album", "track", "playlist", "radio"],
        limit=limit,
        library_only=True,
    )
    answer: dict[str, Any] = {"query": query}
    for key, attribute in SEARCH_GROUPS:
        answer[key] = serializer.items(list(getattr(results, attribute, None) or [])[:limit])
    return answer


async def async_item(
    mass: Any, serializer: MusicSerializer, uri: str, page: int, limit: int
) -> dict[str, Any]:
    _provider, kind, _item_id = check_uri_provider(mass, uri)
    try:
        item = await mass.music.get_item_by_uri(uri)
    except Exception as error:  # noqa: BLE001 - reported as an unknown item
        raise UnknownItemError("Music Assistant has no such item.") from error
    entry = serializer.item(item)
    if entry is None or entry["kind"] != kind:
        raise UnknownItemError("Music Assistant has no such item.")
    item_id, provider = getattr(item, "item_id", None), getattr(item, "provider", None)
    answer: dict[str, Any] = {"item": entry, "tracks": None, "albums": None}
    tracks: list[Any] | None = None
    if kind == "album":
        tracks = list(await mass.music.get_album_tracks(item_id, provider) or [])
    elif kind == "playlist":
        tracks = list(await mass.music.get_playlist_tracks(item_id, provider) or [])
    elif kind == "artist":
        albums = list(await mass.music.get_artist_albums(item_id, provider) or [])
        answer["albums"] = serializer.items(albums[:MAX_ARTIST_ALBUMS])
        tracks = list(await mass.music.get_artist_tracks(item_id, provider) or [])
    if tracks is not None:
        tracks = tracks[:MAX_LISTED_TRACKS]
        start = page * limit
        answer["tracks"] = {
            **_page_answer(serializer.items(tracks[start : start + limit]), page, limit, start + limit < len(tracks)),
            "total": len(tracks),
        }
    return answer


async def async_queue(
    hass: HomeAssistant, mass: Any, serializer: MusicSerializer, user: Any, entity_id: str, page: int, limit: int
) -> dict[str, Any]:
    player_id = resolve_player(hass, mass, user, entity_id, POLICY_READ)
    queue = await mass.player_queues.get_active_queue(player_id)
    empty = {"player": entity_id, "available": False, "state": "idle", "shuffle": False, "repeat": "off",
             "total": 0, "current_index": None, "current": None, **_page_answer([], page, limit, False)}
    if queue is None:
        return empty
    total = getattr(queue, "items", 0)
    total = total if isinstance(total, int) and not isinstance(total, bool) and total > 0 else 0
    current_index = getattr(queue, "current_index", None)
    current_index = current_index if isinstance(current_index, int) and not isinstance(current_index, bool) else None
    # What comes after the current item, a page at a time.
    start = (current_index + 1 if current_index is not None and current_index >= 0 else 0) + page * limit
    upcoming: list[Any] = []
    if start < total:
        upcoming = list(await mass.player_queues.get_queue_items(queue.queue_id, limit=limit + 1, offset=start) or [])
    entries = [entry for entry in (serializer.queue_item(item) for item in upcoming[:limit]) if entry is not None]
    return {
        **empty,
        "available": getattr(queue, "available", True) is not False,
        "state": str(getattr(queue, "state", "idle") or "idle"),
        "shuffle": getattr(queue, "shuffle_enabled", False) is True,
        "repeat": str(getattr(queue, "repeat_mode", "off") or "off"),
        "total": total,
        "current_index": current_index,
        "current": serializer.queue_item(getattr(queue, "current_item", None)),
        **_page_answer(entries, page, limit, len(upcoming) > limit),
    }


async def async_play(
    hass: HomeAssistant, mass: Any, user: Any, context: Any, entity_id: str, uris: list[str], mode: str
) -> None:
    for uri in uris:
        check_uri_provider(mass, uri)
    resolve_player(hass, mass, user, entity_id, POLICY_CONTROL)
    async with asyncio.timeout(PLAY_TIMEOUT_SECONDS):
        await hass.services.async_call(
            MUSIC_ASSISTANT_DOMAIN,
            "play_media",
            {"entity_id": entity_id, "media_id": list(uris), "enqueue": mode},
            blocking=True,
            context=context,
        )


async def async_queue_command(
    hass: HomeAssistant, mass: Any, user: Any, context: Any, entity_id: str, command: str
) -> None:
    resolve_player(hass, mass, user, entity_id, POLICY_CONTROL)
    async with asyncio.timeout(MA_TIMEOUT_SECONDS):
        await hass.services.async_call(
            "media_player", QUEUE_COMMANDS[command], {"entity_id": entity_id}, blocking=True, context=context
        )


async def async_set_favorite(mass: Any, uri: str, favorite: bool) -> None:
    parsed = parse_library_uri(uri)
    if parsed is None:
        raise UnknownItemError("Only library items can be favourites.")
    kind, item_id = parsed
    if favorite:
        await mass.music.add_item_to_favorites(uri)
    else:
        await mass.music.remove_item_from_favorites(kind, item_id)


# ── Websocket commands ──────────────────────────────────────────────────────


class MusicImages:
    """The image sessions and the cover cache, one per Home Assistant start."""

    def __init__(self, sessions: MusicImageSessions, cache: MusicImageCache) -> None:
        self.sessions = sessions
        self.cache = cache


def _images(hass: HomeAssistant) -> MusicImages | None:
    return hass.data.get(DOMAIN, {}).get("music_images")


async def _async_answer(
    connection: websocket_api.ActiveConnection, msg: dict[str, Any], work: Callable[[], Any]
) -> None:
    """Runs one command and sends its result, or the reason it failed."""
    try:
        async with asyncio.timeout(PLAY_TIMEOUT_SECONDS + 5):
            result = await work()
    except MusicError as error:
        connection.send_error(msg["id"], error.code, str(error))
        return
    except TimeoutError:
        connection.send_error(msg["id"], "music_failed", "Music Assistant did not answer in time.")
        return
    except Exception as error:  # noqa: BLE001 - any failure is reported, not raised
        _LOGGER.debug("%s failed: %s", msg.get("type"), error)
        connection.send_error(msg["id"], "music_failed", f"Music Assistant could not do this: {error}")
        return
    connection.send_result(msg["id"], result)


def _serializer(hass: HomeAssistant, mass: Any, connection: websocket_api.ActiveConnection) -> MusicSerializer:
    return MusicSerializer(mass, _images(hass), connection.user.id)


@websocket_api.websocket_command(
    {
        vol.Required("type"): BROWSE_TYPE,
        vol.Required("kind"): _one_of(BROWSE_KINDS),
        vol.Required("page"): _whole(0, MAX_PAGE),
        vol.Optional("limit"): _whole(1, MAX_PAGE_SIZE),
        vol.Optional("favorite"): _boolean,
    }
)
@websocket_api.async_response
async def _ws_browse(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        return await async_browse(
            mass,
            _serializer(hass, mass, connection),
            msg["kind"],
            msg["page"],
            msg.get("limit", DEFAULT_PAGE_SIZE),
            msg.get("favorite", False),
        )

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): SEARCH_TYPE,
        vol.Required("query"): _query,
        vol.Optional("limit"): _whole(1, MAX_SEARCH_LIMIT),
    }
)
@websocket_api.async_response
async def _ws_search(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        return await async_search(
            mass, _serializer(hass, mass, connection), msg["query"], msg.get("limit", DEFAULT_SEARCH_LIMIT)
        )

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): ITEM_TYPE,
        vol.Required("uri"): _uri,
        vol.Optional("page"): _whole(0, MAX_LISTED_TRACKS),
        vol.Optional("limit"): _whole(1, MAX_PAGE_SIZE),
    }
)
@websocket_api.async_response
async def _ws_item(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        return await async_item(
            mass,
            _serializer(hass, mass, connection),
            msg["uri"],
            msg.get("page", 0),
            msg.get("limit", DEFAULT_PAGE_SIZE),
        )

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): PLAY_TYPE,
        vol.Required("uris"): _uris,
        vol.Required("player"): _player,
        vol.Required("mode"): _one_of(PLAY_MODES),
    }
)
@websocket_api.async_response
async def _ws_play(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        await async_play(
            hass, mass, connection.user, connection.context(msg), msg["player"], msg["uris"], msg["mode"]
        )
        return {"player": msg["player"], "mode": msg["mode"], "count": len(msg["uris"])}

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): QUEUE_TYPE,
        vol.Required("player"): _player,
        vol.Optional("page"): _whole(0, MAX_PAGE),
        vol.Optional("limit"): _whole(1, MAX_PAGE_SIZE),
    }
)
@websocket_api.async_response
async def _ws_queue(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        return await async_queue(
            hass,
            mass,
            _serializer(hass, mass, connection),
            connection.user,
            msg["player"],
            msg.get("page", 0),
            msg.get("limit", DEFAULT_PAGE_SIZE),
        )

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): QUEUE_COMMAND_TYPE,
        vol.Required("player"): _player,
        vol.Required("command"): _one_of(QUEUE_COMMANDS),
    }
)
@websocket_api.async_response
async def _ws_queue_command(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        await async_queue_command(hass, mass, connection.user, connection.context(msg), msg["player"], msg["command"])
        return {"player": msg["player"], "command": msg["command"]}

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): FAVORITE_TYPE,
        vol.Required("uri"): _library_uri,
        vol.Required("favorite"): _boolean,
    }
)
@websocket_api.async_response
async def _ws_favorite(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        await async_set_favorite(music_assistant_client(hass), msg["uri"], msg["favorite"])
        return {"uri": msg["uri"], "favorite": msg["favorite"]}

    await _async_answer(connection, msg, work)


class MusicImageHttpView(HomeAssistantView):
    """/api/casaui/music/image/<session>/<image id>: one cover, see music_images.py."""

    url = IMAGE_URL_PREFIX + "/{session}/{image_id}"
    name = "api:casaui:music:image"
    # The session id in the path stands for the user: an <img> element cannot
    # send Home Assistant's token.
    requires_auth = False

    def __init__(self, handler: MusicImageView) -> None:
        self._handler = handler

    async def get(self, request: web.Request, session: str, image_id: str) -> web.Response:
        return await self._handler.async_handle(session, image_id)


COMMANDS = (_ws_browse, _ws_search, _ws_item, _ws_play, _ws_queue, _ws_queue_command, _ws_favorite)


def async_register_music(hass: HomeAssistant) -> None:
    """Register the library commands and the cover view, once per start."""

    async def fetch(image_id: str) -> bytes | None:
        try:
            mass = music_assistant_client(hass)
        except MusicUnavailableError:
            return None
        base = imageproxy_base(getattr(mass, "server_url", None))
        if base is None:
            return None
        return await async_fetch_from_imageproxy(async_get_clientsession(hass), base, image_id)

    async def is_user_active(user_id: str) -> bool:
        user = await hass.auth.async_get_user(user_id)
        return bool(user and user.is_active)

    images = MusicImages(MusicImageSessions(), MusicImageCache(fetch))
    hass.data.setdefault(DOMAIN, {})["music_images"] = images
    hass.http.register_view(MusicImageHttpView(MusicImageView(images.sessions, images.cache, is_user_active)))
    for command in COMMANDS:
        websocket_api.async_register_command(hass, command)
