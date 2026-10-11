"""Music library for Casa UI: the owner's Music Assistant library in the dashboard.

Websocket commands, for any signed-in user (nothing here is administrative):

* ``casaui/music/browse`` ``{kind, page, limit?, favorite?}`` pages through the
  library's artists, albums, tracks, playlists, radios or podcasts, ``limit``
  (at most 50) at a time, in name order, optionally favourites only; the kind
  ``recent`` answers what was played last (tracks, albums, playlists and
  radios, the latest first, one page); the
  answer also names the music providers a catalogue search reaches
  (``sources``, "Spotify" and the like);
* ``casaui/music/search`` ``{query, limit?, catalog?}`` searches the library,
  or with ``catalog`` also what the music providers (Spotify and the like)
  offer beyond it;
* ``casaui/music/library_add`` ``{uri}`` adds a provider's item (an artist,
  album, track, playlist, radio or podcast found by a catalogue search) to
  the Music Assistant library and answers the library item;
* ``casaui/music/item`` ``{uri, page?, limit?}`` answers one item with its
  tracks or episodes, a page at a time (an album's, a playlist's or an
  artist's tracks, plus an artist's albums; a podcast's episodes, newest
  first);
* ``casaui/music/play`` ``{uris, player, mode, start?, radio?}`` plays up to
  50 items now, next, at the end of the queue or in place of what was to come
  (``replace_next``) on one Music Assistant player; with ``start`` (a track),
  one album or playlist plays now from that track on; with ``radio``, Music
  Assistant goes on from the items with tracks like them (its radio mode);
* ``casaui/music/queue`` ``{player, page?, limit?}`` answers what the player
  plays and what comes next;
* ``casaui/music/queue_command`` ``{player, command}`` skips forward or back,
  clears the player's queue, or turns "go on with similar tracks when the
  queue runs out" on or off (``autoplay_on``, ``autoplay_off``);
* ``casaui/music/favorite`` ``{uri, favorite}`` marks a library item as a
  favourite in Music Assistant or takes the mark off; a provider's item (what
  plays from Spotify) can be marked too, which takes it into the library;
* ``casaui/music/played`` ``{uri, played}`` marks a podcast episode as played
  or as not played in Music Assistant.

Everything goes through the Music Assistant client of Home Assistant's own
Music Assistant integration (``entry.runtime_data.mass``), which radio.py
uses as well. Playing and the queue commands go through Home Assistant's
actions (``music_assistant.play_media``, ``media_player.media_next_track``,
``media_player.clear_playlist``) with the caller's context, so Home
Assistant checks the user's permission on the player, Music Assistant plays
as the linked Music Assistant user, and the logbook names who did it.

The one exception is playing an album or a playlist from one of its tracks:
``music_assistant.play_media`` has no field for the track to start from, so
that call goes to the client's ``player_queues.play_media`` with
``start_item``, after the same checks (the user's control of the player, a
Music Assistant player, loaded providers). It names the Home Assistant user
the same way the action does (by provider link, softly), so Music Assistant
plays as the linked user, and a logbook entry with the caller's context
names who did it.

Items are named by Music Assistant URIs: ``library://<kind>/<id>`` for the
library, ``<provider instance>://<kind>/<id>`` for a track of a playlist or
an album that is not in the library and for a podcast's episodes (they are
never library items). Only the kinds the page shows are accepted, only
providers Music Assistant has loaded, and a player only when it is a media
player of the Music Assistant integration that exists in Music Assistant.
Covers are paths on Home Assistant (music_images.py).
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import date, datetime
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
LIBRARY_ADD_TYPE = "casaui/music/library_add"
PLAYED_TYPE = "casaui/music/played"

EPISODE_KIND = "podcast_episode"
MEDIA_KINDS = ("artist", "album", "track", "playlist", "radio", "podcast", EPISODE_KIND)
# The browse kinds and the Music Assistant client method that lists each.
BROWSE_KINDS: dict[str, tuple[str, str]] = {
    "artists": ("artist", "get_library_artists"),
    "albums": ("album", "get_library_albums"),
    "tracks": ("track", "get_library_tracks"),
    "playlists": ("playlist", "get_library_playlists"),
    "radios": ("radio", "get_library_radios"),
    "podcasts": ("podcast", "get_library_podcasts"),
}
# What was played last, as Music Assistant keeps it: one page, mixed kinds.
RECENT_KIND = "recent"
RECENT_KINDS = ("track", "album", "playlist", "radio")
# Each answer group of a search: the attribute of Music Assistant's
# SearchResults it comes from and the one kind it may hold.
SEARCH_GROUPS = (
    ("artists", "artists", "artist"),
    ("albums", "albums", "album"),
    ("tracks", "tracks", "track"),
    ("playlists", "playlists", "playlist"),
    ("radios", "radio", "radio"),
    ("podcasts", "podcasts", "podcast"),
)
SEARCH_MEDIA_TYPES = ["artist", "album", "track", "playlist", "radio", "podcast"]
# What a list of tracks (an album's, a playlist's, an artist's) shows, as
# before podcasts: a playlist's episode or audiobook is left out of it.
TRACK_LIST_KINDS = ("artist", "album", "track", "playlist", "radio")
# Providers a catalogue search adds nothing from, and what marks a radio,
# sound or podcast directory (by domain or name) rather than a music service.
LIBRARY_ONLY_PROVIDERS = ("builtin", "library")
DIRECTORY_PROVIDER = re.compile(r"radio|soma|tunein|ambient|sounds|podcast|audiobook", re.IGNORECASE)
MAX_SOURCES = 6
MAX_SOURCE_NAME_LENGTH = 60
# What the library keeps: every kind but a single podcast episode.
LIBRARY_KINDS = ("artist", "album", "track", "playlist", "radio", "podcast")
PLAY_MODES = ("play", "next", "add", "replace_next")
# What may start "from a track": the containers Music Assistant's start_item
# applies to, and the mode that plays them right away.
START_CONTAINER_KINDS = ("album", "playlist")
START_MODE = "play"
# Music Assistant's auth provider type for Home Assistant users
# (music_assistant_models.auth.AuthProviderType.HOME_ASSISTANT).
MA_HOME_ASSISTANT_PROVIDER = "homeassistant"
# Home Assistant's logbook listens for this event (logbook.async_log_entry fires it).
LOGBOOK_ENTRY_EVENT = "logbook_entry"
# What each queue command asks the player for, as Home Assistant actions.
QUEUE_COMMANDS: dict[str, str] = {
    "next": "media_next_track",
    "previous": "media_previous_track",
    "clear": "clear_playlist",
}
# A queue setting of Music Assistant's own ("don't stop the music"): when the
# queue runs out it goes on with tracks like the ones it played.
AUTOPLAY_COMMANDS: dict[str, bool] = {"autoplay_on": True, "autoplay_off": False}

LIBRARY_URI = re.compile(r"library://(artist|album|track|playlist|radio|podcast)/(\d{1,12})")
# A provider instance ("spotify--Ab12cD34", "filesystem_local--x1", "builtin")
# and its own item id, which may be a path or an address (a builtin radio, a
# podcast feed). A podcast's episodes only ever have a provider URI.
PROVIDER_URI = re.compile(
    r"([a-z0-9_]{1,40}(?:--[A-Za-z0-9]{1,40})?)://"
    r"(artist|album|track|playlist|radio|podcast_episode|podcast)/([^\x00-\x1f\x7f]{1,512})"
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
# plays all of them. A podcast lists this many of its newest episodes.
MAX_LISTED_TRACKS = 1000
MAX_LISTED_EPISODES = MAX_LISTED_TRACKS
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


class InvalidMusicRequestError(MusicError):
    """Fields that are each valid but do not go together."""

    code = "invalid_format"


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


def uri_kind(value: Any) -> str | None:
    """The kind a URI the library may name stands for, else None."""
    parsed = parse_uri(value)
    return parsed[1] if parsed else None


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
        raise vol.Invalid("expected a Music Assistant artist, album, track, playlist, radio or podcast URI")
    return value


def _item_uri(value: Any) -> str:
    """An item that has a page of its own: anything but a single episode."""
    if uri_kind(value) in (None, EPISODE_KIND):
        raise vol.Invalid("expected a Music Assistant artist, album, track, playlist, radio or podcast URI")
    return value


def _track_uri(value: Any) -> str:
    if uri_kind(value) != "track":
        raise vol.Invalid("expected a Music Assistant track URI")
    return value


def _episode_uri(value: Any) -> str:
    if uri_kind(value) != EPISODE_KIND:
        raise vol.Invalid("expected a Music Assistant podcast episode URI")
    return value


def _favorite_uri(value: Any) -> str:
    """What can be a favourite: a library item, or a provider's item that
    the library can take in (anything but a single episode)."""
    if uri_kind(value) in (None, EPISODE_KIND):
        raise vol.Invalid("expected a Music Assistant artist, album, track, playlist, radio or podcast URI")
    return value


def _library_uri(value: Any) -> str:
    if parse_library_uri(value) is None:
        raise vol.Invalid("expected library://<kind>/<id>")
    return value


def _provider_item_uri(value: Any) -> str:
    """A provider's item the library can take in: not a library item itself."""
    parsed = parse_uri(value)
    if parsed is None or parsed[0] == "library" or parsed[1] not in LIBRARY_KINDS:
        raise vol.Invalid("expected a provider's artist, album, track, playlist, radio or podcast URI")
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


def catalog_sources(mass: Any) -> list[str]:
    """The names of the music providers a catalogue search reaches beyond the
    library: the on-demand services ("Spotify") when there are any, else the
    radio and sound directories. The library's own provider and local folders
    are left out: what they hold is in the library already."""
    services: list[str] = []
    directories: list[str] = []
    for provider in getattr(mass, "providers", None) or []:
        kind = getattr(provider, "type", None)
        if str(getattr(kind, "value", kind)) != "music" or getattr(provider, "available", True) is False:
            continue
        domain = str(getattr(provider, "domain", "") or "")
        if domain in LIBRARY_ONLY_PROVIDERS or domain.startswith("filesystem"):
            continue
        name = _text(getattr(provider, "name", None), MAX_SOURCE_NAME_LENGTH)
        if name is None or name in services or name in directories:
            continue
        (directories if DIRECTORY_PROVIDER.search(f"{domain} {name}") else services).append(name)
    return (services or directories)[:MAX_SOURCES]


def similar_tracks_available(mass: Any) -> bool:
    """Whether a music provider can name tracks like a given one, which is
    what Music Assistant's radio mode and "don't stop the music" run on."""
    for provider in getattr(mass, "providers", None) or []:
        kind = getattr(provider, "type", None)
        if str(getattr(kind, "value", kind)) != "music" or getattr(provider, "available", True) is False:
            continue
        features = {str(getattr(feature, "value", feature)) for feature in getattr(provider, "supported_features", None) or []}
        if "similar_tracks" in features:
            return True
    return False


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


def active_queue_id(mass: Any, player_id: str) -> str:
    """The queue a play request goes to, chosen as Home Assistant's own
    Music Assistant media player does: the queue of the player's active
    source when there is one, else the player's own queue."""
    player = mass.players.get(player_id)
    source = getattr(player, "active_source", None)
    queue = mass.player_queues.get(source) if isinstance(source, str) and source else None
    queue_id = getattr(queue, "queue_id", None)
    return queue_id if isinstance(queue_id, str) and queue_id else player_id


def linked_user(context: Any) -> dict[str, Any] | None:
    """The caller as Music Assistant's user argument, as Home Assistant's own
    Music Assistant media player names it: the Music Assistant user linked to
    this Home Assistant user, or (not required) the integration's own account
    when there is none. Nothing else is impersonated."""
    user_id = getattr(context, "user_id", None)
    if not isinstance(user_id, str) or not user_id:
        return None
    return {"provider": MA_HOME_ASSISTANT_PROVIDER, "user_id": user_id, "required": False}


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


def release_date(item: Any) -> date | None:
    """The day an item (an episode) came out, from its metadata."""
    value = getattr(getattr(item, "metadata", None), "release_date", None)
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.strip())
        except ValueError:
            return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return None


def _episode_position(item: Any) -> int:
    position = getattr(item, "position", 0)
    return position if isinstance(position, int) and not isinstance(position, bool) else 0


def newest_first(episodes: list[Any]) -> list[Any]:
    """A podcast's episodes, the newest first: by release day, then by the
    position Music Assistant gives them (the newest has the highest)."""
    return sorted(
        episodes,
        key=lambda episode: (
            (release_date(episode) or date.min).toordinal(),
            _episode_position(episode),
        ),
        reverse=True,
    )


def episode_progress(item: Any, duration: int | None) -> tuple[bool, int | None]:
    """(played, seconds to resume at) of an episode, as Music Assistant
    reports them for the integration's account. An episode played to the end
    has no resume point."""
    played = getattr(item, "fully_played", None) is True
    resume_ms = _positive_int(getattr(item, "resume_position_ms", None))
    resume = resume_ms // 1000 if resume_ms is not None and not played else None
    if resume is not None and (resume <= 0 or (duration is not None and resume >= duration)):
        resume = None
    return played, resume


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
        duration = _positive_int(getattr(item, "duration", None)) if kind in ("track", EPISODE_KIND) else None
        entry: dict[str, Any] = {
            "uri": uri,
            "kind": kind,
            "name": name,
            "version": _text(getattr(item, "version", None), 120),
            "artists": _names(getattr(item, "artists", None)) if kind in ("album", "track") else [],
            "album": _text(getattr(album, "name", None)) if album is not None else None,
            "year": year if isinstance(year, int) and not isinstance(year, bool) and 0 < year < 10000 else None,
            "duration": duration,
            "favorite": getattr(item, "favorite", False) is True,
            "image": self.image(item),
        }
        if kind == "podcast":
            entry["publisher"] = _text(getattr(item, "publisher", None))
        if kind == EPISODE_KIND:
            released = release_date(item)
            played, resume = episode_progress(item, duration)
            entry["date"] = released.isoformat() if released else None
            entry["played"] = played
            entry["resume"] = resume
        return entry

    def items(self, items: Any, kinds: str | tuple[str, ...] | None = None) -> list[dict[str, Any]]:
        """The items that serialise, only those of `kinds` when it is given."""
        wanted = (kinds,) if isinstance(kinds, str) else kinds
        entries = (self.item(item) for item in items or [])
        return [entry for entry in entries if entry is not None and (wanted is None or entry["kind"] in wanted)]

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
            "favorite": getattr(media_item, "favorite", False) is True,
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
    mass: Any, serializer: MusicSerializer, kind: str, page: int, limit: int, favorite: bool, user: Any = None
) -> dict[str, Any]:
    if kind == RECENT_KIND:
        return {
            "kind": kind,
            "favorite": False,
            "sources": catalog_sources(mass),
            **_page_answer(await async_recent(mass, serializer, limit, user) if page == 0 else [], page, limit, False),
        }
    media_type, method = BROWSE_KINDS[kind]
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
        "sources": catalog_sources(mass),
        "radio": similar_tracks_available(mass),
        **_page_answer(serializer.items(items[:limit], media_type), page, limit, len(items) > limit),
    }


async def recent_accounts(mass: Any, user: Any) -> list[str | None]:
    """The Music Assistant accounts whose listening counts as "recent".

    Music Assistant keeps what was played per account, and the integration's
    own account plays nothing: the music plays as the person's linked account.
    So: the account named like this Home Assistant user when there is one,
    else every account of the house; None (the integration's own) when the
    accounts cannot be listed.
    """
    auth = getattr(mass, "auth", None)
    list_users = getattr(auth, "list_users", None)
    if list_users is None:
        return [None]
    try:
        users = list(await list_users() or [])
    except Exception as error:  # noqa: BLE001 - an account without that right, an older server
        _LOGGER.debug("Music Assistant's accounts could not be listed: %s", error)
        return [None]
    name = str(getattr(user, "name", "") or "").strip().casefold()
    accounts: list[str] = []
    named: list[str] = []
    for account in users:
        account_id = getattr(account, "user_id", None)
        if not isinstance(account_id, str) or not account_id:
            continue
        accounts.append(account_id)
        labels = {
            str(getattr(account, attribute, "") or "").strip().casefold()
            for attribute in ("username", "display_name")
        }
        if name and name in labels:
            named.append(account_id)
    return named or accounts or [None]


async def async_recent(mass: Any, serializer: MusicSerializer, limit: int, user: Any = None) -> list[dict[str, Any]]:
    """What was played last, the latest first. Music Assistant keeps short
    references; each is looked up for its artists and cover, and shown from
    the reference alone when the lookup fails."""

    async def played_by(account: str | None) -> list[Any]:
        try:
            if account is None:
                return list(await mass.music.recently_played(limit=limit) or [])
            # Tracks heard in part count too: a skipped song was still listened to.
            return list(await mass.music.recently_played(limit=limit, userid=account, fully_played_only=False) or [])
        except TypeError:
            # An older client without these arguments.
            return list(await mass.music.recently_played(limit=limit) or [])

    histories = await asyncio.gather(*(played_by(account) for account in await recent_accounts(mass, user)))
    # Several accounts: one from each in turn, since a reference has no time.
    references: list[Any] = []
    seen: set[str] = set()
    for position in range(max((len(history) for history in histories), default=0)):
        for history in histories:
            if position >= len(history):
                continue
            reference = history[position]
            uri = getattr(reference, "uri", None)
            if _kind(reference) in RECENT_KINDS and parse_uri(uri) is not None and uri not in seen:
                seen.add(uri)
                references.append(reference)
    references = references[:limit]

    async def look_up(reference: Any) -> Any:
        try:
            return await mass.music.get_item_by_uri(reference.uri)
        except Exception:  # noqa: BLE001 - the reference itself is shown instead
            return reference

    return serializer.items(await asyncio.gather(*(look_up(reference) for reference in references)), RECENT_KINDS)


async def async_search(
    mass: Any, serializer: MusicSerializer, query: str, limit: int, catalog: bool = False
) -> dict[str, Any]:
    """The library's matches, or with `catalog` the providers' as well (an
    item already in the library comes back as its library item)."""
    results = await mass.music.search(
        query,
        media_types=list(SEARCH_MEDIA_TYPES),
        limit=limit,
        library_only=not catalog,
    )
    answer: dict[str, Any] = {"query": query, "catalog": catalog}
    for key, attribute, kind in SEARCH_GROUPS:
        answer[key] = serializer.items(list(getattr(results, attribute, None) or [])[:limit], kind)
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
    answer: dict[str, Any] = {"item": entry, "tracks": None, "albums": None, "episodes": None}
    tracks: list[Any] | None = None
    if kind == "album":
        tracks = list(await mass.music.get_album_tracks(item_id, provider) or [])
    elif kind == "playlist":
        tracks = list(await mass.music.get_playlist_tracks(item_id, provider) or [])
    elif kind == "artist":
        albums = list(await mass.music.get_artist_albums(item_id, provider) or [])
        answer["albums"] = serializer.items(albums[:MAX_ARTIST_ALBUMS], "album")
        tracks = list(await mass.music.get_artist_tracks(item_id, provider) or [])
    elif kind == "podcast":
        # Music Assistant hands every episode at once (the provider caches its
        # feed); they are put newest first here and answered a page at a time.
        episodes = newest_first(list(await mass.music.get_podcast_episodes(item_id, provider) or []))
        answer["episodes"] = _list_page(serializer, episodes[:MAX_LISTED_EPISODES], EPISODE_KIND, page, limit)
    if tracks is not None:
        answer["tracks"] = _list_page(serializer, tracks[:MAX_LISTED_TRACKS], TRACK_LIST_KINDS, page, limit)
    return answer


def _list_page(
    serializer: MusicSerializer, entries: list[Any], kinds: str | tuple[str, ...], page: int, limit: int
) -> dict[str, Any]:
    start = page * limit
    return {
        **_page_answer(serializer.items(entries[start : start + limit], kinds), page, limit, start + limit < len(entries)),
        "total": len(entries),
    }


async def async_queue(
    hass: HomeAssistant, mass: Any, serializer: MusicSerializer, user: Any, entity_id: str, page: int, limit: int
) -> dict[str, Any]:
    player_id = resolve_player(hass, mass, user, entity_id, POLICY_READ)
    queue = await mass.player_queues.get_active_queue(player_id)
    empty = {"player": entity_id, "available": False, "state": "idle", "shuffle": False, "repeat": "off",
             "autoplay": False, "total": 0, "current_index": None, "current": None,
             **_page_answer([], page, limit, False)}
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
        # "Don't stop the music", under its newer name and its older one.
        "autoplay": getattr(queue, "autoplay_enabled", None) is True
        or getattr(queue, "dont_stop_the_music_enabled", None) is True,
        "current_index": current_index,
        "current": serializer.queue_item(getattr(queue, "current_item", None)),
        **_page_answer(entries, page, limit, len(upcoming) > limit),
    }


def check_start(uris: list[str], mode: str, start: str | None) -> None:
    """A start track goes with exactly one album or playlist, played now."""
    if start is None:
        return
    if (
        mode != START_MODE
        or len(uris) != 1
        or uri_kind(uris[0]) not in START_CONTAINER_KINDS
        or uri_kind(start) != "track"
    ):
        raise InvalidMusicRequestError("A start track goes with one album or playlist played now.")


async def async_play(
    hass: HomeAssistant,
    mass: Any,
    user: Any,
    context: Any,
    entity_id: str,
    uris: list[str],
    mode: str,
    start: str | None = None,
    radio: bool = False,
) -> None:
    check_start(uris, mode, start)
    if radio and start is not None:
        raise InvalidMusicRequestError("A radio starts from the items themselves, not from a track inside one.")
    for uri in [*uris, *([start] if start else [])]:
        check_uri_provider(mass, uri)
    player_id = resolve_player(hass, mass, user, entity_id, POLICY_CONTROL)
    if start is None:
        async with asyncio.timeout(PLAY_TIMEOUT_SECONDS):
            await hass.services.async_call(
                MUSIC_ASSISTANT_DOMAIN,
                "play_media",
                {"entity_id": entity_id, "media_id": list(uris), "enqueue": mode, **({"radio_mode": True} if radio else {})},
                blocking=True,
                context=context,
            )
        return
    await async_play_from(hass, mass, context, entity_id, player_id, uris[0], start)


async def async_play_from(
    hass: HomeAssistant, mass: Any, context: Any, entity_id: str, player_id: str, container: str, start: str
) -> None:
    """One album or playlist from one of its tracks on, so the rest follows.

    Music Assistant's own way: player_queues/play_media with start_item, which
    queues the tracks from that one on. music_assistant.play_media has no field
    for it, so the client is called directly, the way Home Assistant's Music
    Assistant media player calls it (the same queue, the caller as the linked
    user); async_play has checked the player and the providers first.
    """
    async with asyncio.timeout(PLAY_TIMEOUT_SECONDS):
        await mass.player_queues.play_media(
            active_queue_id(mass, player_id),
            media=[container],
            option=START_MODE,
            start_item=start,
            user=linked_user(context),
        )
    kind = uri_kind(container)
    # The logbook names who did it, as it does for the action.
    hass.bus.async_fire(
        LOGBOOK_ENTRY_EVENT,
        {
            "name": "Casa UI",
            "message": f"played the {kind} from a chosen track",
            "domain": MUSIC_ASSISTANT_DOMAIN,
            "entity_id": entity_id,
        },
        context=context,
    )


async def async_queue_command(
    hass: HomeAssistant, mass: Any, user: Any, context: Any, entity_id: str, command: str
) -> None:
    player_id = resolve_player(hass, mass, user, entity_id, POLICY_CONTROL)
    async with asyncio.timeout(MA_TIMEOUT_SECONDS):
        if command in AUTOPLAY_COMMANDS:
            # Not a media player action: Music Assistant's own queue setting.
            await mass.player_queues.dont_stop_the_music(active_queue_id(mass, player_id), AUTOPLAY_COMMANDS[command])
            return
        await hass.services.async_call(
            "media_player", QUEUE_COMMANDS[command], {"entity_id": entity_id}, blocking=True, context=context
        )


async def async_set_favorite(mass: Any, uri: str, favorite: bool) -> None:
    parsed = parse_library_uri(uri)
    if parsed is None:
        # A provider's item (what plays from Spotify, say): Music Assistant
        # takes it into the library and marks it. Taking the mark off is done
        # on the library item it became.
        if not favorite:
            raise UnknownItemError("Only a library item can stop being a favourite.")
        check_uri_provider(mass, uri)
        await mass.music.add_item_to_favorites(uri)
        return
    kind, item_id = parsed
    if favorite:
        await mass.music.add_item_to_favorites(uri)
    else:
        await mass.music.remove_item_from_favorites(kind, item_id)


async def async_add_to_library(mass: Any, serializer: MusicSerializer, uri: str) -> dict[str, Any]:
    """Adds one provider item to the Music Assistant library and answers the
    library item it became. Only items of a provider Music Assistant has
    loaded, and nothing that is already a library item."""
    provider, kind, _item_id = check_uri_provider(mass, uri)
    if provider == "library" or kind not in LIBRARY_KINDS:
        raise UnknownItemError("Only a provider's item can be added to the library.")
    added = await mass.music.add_item_to_library(uri)
    entry = serializer.item(added)
    if entry is None or entry["kind"] != kind:
        raise UnknownItemError("Music Assistant did not add this item.")
    return {"uri": uri, "item": entry}


async def async_set_played(mass: Any, uri: str, played: bool) -> None:
    """Marks one podcast episode as played, or as not played (which also
    forgets where it stopped), in Music Assistant's play log for the
    integration's account, the one whose progress the episode lists show."""
    _provider, kind, _item_id = check_uri_provider(mass, uri)
    if kind != EPISODE_KIND:
        raise UnknownItemError("Only podcast episodes can be marked as played.")
    try:
        episode = await mass.music.get_item_by_uri(uri)
    except Exception as error:  # noqa: BLE001 - reported as an unknown item
        raise UnknownItemError("Music Assistant has no such episode.") from error
    if _kind(episode) != EPISODE_KIND:
        raise UnknownItemError("Music Assistant has no such episode.")
    if played:
        await mass.music.mark_item_played(episode, fully_played=True)
    else:
        await mass.music.mark_item_unplayed(episode)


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
        vol.Required("kind"): _one_of((*BROWSE_KINDS, RECENT_KIND)),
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
            connection.user,
        )

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): SEARCH_TYPE,
        vol.Required("query"): _query,
        vol.Optional("limit"): _whole(1, MAX_SEARCH_LIMIT),
        vol.Optional("catalog"): _boolean,
    }
)
@websocket_api.async_response
async def _ws_search(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        return await async_search(
            mass,
            _serializer(hass, mass, connection),
            msg["query"],
            msg.get("limit", DEFAULT_SEARCH_LIMIT),
            msg.get("catalog", False),
        )

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): ITEM_TYPE,
        vol.Required("uri"): _item_uri,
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
        vol.Optional("start"): _track_uri,
        vol.Optional("radio"): _boolean,
    }
)
@websocket_api.async_response
async def _ws_play(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        await async_play(
            hass,
            mass,
            connection.user,
            connection.context(msg),
            msg["player"],
            msg["uris"],
            msg["mode"],
            msg.get("start"),
            msg.get("radio", False),
        )
        answer: dict[str, Any] = {"player": msg["player"], "mode": msg["mode"], "count": len(msg["uris"])}
        if "start" in msg:
            answer["start"] = msg["start"]
        return answer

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
        vol.Required("command"): _one_of((*QUEUE_COMMANDS, *AUTOPLAY_COMMANDS)),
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
        vol.Required("uri"): _favorite_uri,
        vol.Required("favorite"): _boolean,
    }
)
@websocket_api.async_response
async def _ws_favorite(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        await async_set_favorite(music_assistant_client(hass), msg["uri"], msg["favorite"])
        return {"uri": msg["uri"], "favorite": msg["favorite"]}

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): LIBRARY_ADD_TYPE,
        vol.Required("uri"): _provider_item_uri,
    }
)
@websocket_api.async_response
async def _ws_library_add(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        mass = music_assistant_client(hass)
        return await async_add_to_library(mass, _serializer(hass, mass, connection), msg["uri"])

    await _async_answer(connection, msg, work)


@websocket_api.websocket_command(
    {
        vol.Required("type"): PLAYED_TYPE,
        vol.Required("uri"): _episode_uri,
        vol.Required("played"): _boolean,
    }
)
@websocket_api.async_response
async def _ws_played(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    async def work() -> dict[str, Any]:
        await async_set_played(music_assistant_client(hass), msg["uri"], msg["played"])
        return {"uri": msg["uri"], "played": msg["played"]}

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
        return await self._handler.async_handle(session, image_id, request.query.get("size"))


COMMANDS = (
    _ws_browse,
    _ws_search,
    _ws_item,
    _ws_play,
    _ws_queue,
    _ws_queue_command,
    _ws_favorite,
    _ws_library_add,
    _ws_played,
)


def async_register_music(hass: HomeAssistant) -> None:
    """Register the library commands and the cover view, once per start."""

    async def fetch(image_id: str, size: int) -> bytes | None:
        try:
            mass = music_assistant_client(hass)
        except MusicUnavailableError:
            return None
        base = imageproxy_base(getattr(mass, "server_url", None))
        if base is None:
            return None
        return await async_fetch_from_imageproxy(async_get_clientsession(hass), base, image_id, size)

    async def is_user_active(user_id: str) -> bool:
        user = await hass.auth.async_get_user(user_id)
        return bool(user and user.is_active)

    images = MusicImages(MusicImageSessions(), MusicImageCache(fetch))
    hass.data.setdefault(DOMAIN, {})["music_images"] = images
    hass.http.register_view(MusicImageHttpView(MusicImageView(images.sessions, images.cache, is_user_active)))
    for command in COMMANDS:
        websocket_api.async_register_command(hass, command)
