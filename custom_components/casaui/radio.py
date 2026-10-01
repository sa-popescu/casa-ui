"""Radio for Casa UI: the station list and a stream relay for the browser.

The stations are the radio library the owner curated in Music Assistant. A
player Music Assistant drives (the TV, a Chromecast) is sent the station by
the dashboard through the ``music_assistant.play_media`` action. Playing on
the device that shows Casa UI needs the station's own stream in an <audio>
element, which is what this module adds:

* ``casaui/radio/stations`` (websocket) lists the library radios.
* ``casaui/radio/favorite`` (websocket) adds a library radio to Music
  Assistant's favourites or takes it out.
* ``/api/casaui/radio/stream?uri=library://radio/<id>`` relays a station's
  stream through Home Assistant. Most Romanian stations only stream over plain
  http, which a browser refuses to play inside the https dashboard, and the
  relay also answers the old "ICY 200 OK" status line some Shoutcast servers
  still send. It only ever fetches a URL resolved from a Music Assistant
  library item, never one given by the client. The browser opens it with a
  short-lived signed path.

Those URLs still come partly from Radio Browser, whose entries anyone can
edit and which are matched by name, so the relay treats them as untrusted: it
follows redirects itself (at most three), and every hop, in the aiohttp path
and in the raw fallback alike, may only connect to public internet addresses,
never to the LAN, loopback or link-local ranges Home Assistant can reach.
The checks live in public_http, which the station logos use as well.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import logging
import re
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import aiohttp
from aiohttp import web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.http.const import KEY_HASS_USER
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util.ssl import client_context

from .const import DOMAIN, VERSION
from .public_http import (
    MAX_REDIRECTS,
    REDIRECT_STATUSES,
    BlockedAddressError,
    PublicSession,
    UnsafeUrlError,
    async_public_addresses,
    blocked_address,
    check_url,
    redirect_target,
)
from .radio_logos import RadioLogoCache

_LOGGER = logging.getLogger(__name__)

MUSIC_ASSISTANT_DOMAIN = "music_assistant"
STREAM_URL_PATH = "/api/casaui/radio/stream"
LIBRARY_RADIO_URI = re.compile(r"library://radio/\d{1,9}")
# Music Assistant's MediaType.RADIO; it travels as this string either way.
RADIO_MEDIA_TYPE = "radio"
RADIO_BROWSER_STATION_URL = "https://all.api.radio-browser.info/json/stations/byuuid/{uuid}"
RADIO_BROWSER_BY_NAME_URL = "https://all.api.radio-browser.info/json/stations/byname/{name}"
# Other Radio Browser entries of the same station tried after the first.
MAX_ALTERNATE_STREAMS = 4
SOMAFM_STREAM_URL = "https://ice1.somafm.com/{channel}-128-mp3"
USER_AGENT = f"CasaUI/{VERSION} (Home Assistant)"
# Resolved stream addresses are kept for a while: a reconnect after a dropped
# stream should not wait on Music Assistant and Radio Browser again.
RESOLVE_CACHE_SECONDS = 6 * 3600
# More would be one person's radio playing in many tabs; the limit keeps a
# forgotten tab loop from tying up the Home Assistant host.
MAX_CONCURRENT_STREAMS = 6
# On top of the global cap, so one account (or one leaked signed path) cannot
# take every slot. Two covers a phone and a tablet on the same account; a
# station switch that briefly overlaps the old stream gets a 429 and the
# player's own retry, which comes after the old stream has been released.
MAX_STREAMS_PER_USER = 2
CHUNK_BYTES = 16 * 1024
UPSTREAM_TIMEOUT = aiohttp.ClientTimeout(total=None, connect=10, sock_connect=10, sock_read=30)
# Limits for the raw ICY fallback, which parses the answer itself: a status
# line and headers longer or more numerous than any real Shoutcast server
# sends are refused instead of being read without end.
RAW_CONNECT_TIMEOUT_SECONDS = 10
RAW_HEADER_TIMEOUT_SECONDS = 15
MAX_STATUS_LINE_BYTES = 1024
MAX_HEADER_LINE_BYTES = 8 * 1024
MAX_HEADER_LINES = 64
MAX_HEADER_BLOCK_BYTES = 32 * 1024
# What the browser is told it receives. AAC+ servers announce audio/aacp,
# which browsers do not recognise although they play the ADTS stream itself.
CONTENT_TYPES = {
    "audio/aacp": "audio/aac",
    "audio/x-aac": "audio/aac",
    "audio/x-mpeg": "audio/mpeg",
    "audio/mp3": "audio/mpeg",
}


class RadioUnavailableError(Exception):
    """The station cannot be listed or played; the message says why."""


@dataclass
class _CachedStreams:
    urls: list[str]
    expires: float


def _music_assistant_client(hass: HomeAssistant) -> Any:
    """Return the connected Music Assistant client of the MA integration."""
    for entry in hass.config_entries.async_entries(MUSIC_ASSISTANT_DOMAIN):
        if entry.state is ConfigEntryState.LOADED and getattr(entry, "runtime_data", None):
            return entry.runtime_data.mass
    raise RadioUnavailableError("Music Assistant is not set up or not running.")


def _loaded_music_assistant_entry_id(hass: HomeAssistant) -> str:
    for entry in hass.config_entries.async_entries(MUSIC_ASSISTANT_DOMAIN):
        if entry.state is ConfigEntryState.LOADED:
            return entry.entry_id
    raise RadioUnavailableError("Music Assistant is not set up or not running.")


async def async_list_stations(hass: HomeAssistant) -> list[dict[str, Any]]:
    """The library radios, through Music Assistant's public action."""
    try:
        response = await hass.services.async_call(
            MUSIC_ASSISTANT_DOMAIN,
            "get_library",
            {
                "config_entry_id": _loaded_music_assistant_entry_id(hass),
                "media_type": "radio",
                "limit": 500,
                "order_by": "name",
            },
            blocking=True,
            return_response=True,
        )
    except RadioUnavailableError:
        raise
    except Exception as error:  # noqa: BLE001 - any failure is reported, not raised
        raise RadioUnavailableError(f"Music Assistant did not return its radios: {error}") from error

    stations: list[dict[str, Any]] = []
    for item in (response or {}).get("items", []):
        uri = item.get("uri")
        name = item.get("name")
        if not isinstance(uri, str) or not LIBRARY_RADIO_URI.fullmatch(uri) or not isinstance(name, str):
            continue
        image = item.get("image")
        stations.append(
            {
                "uri": uri,
                "name": name,
                # Fetched by Home Assistant for the logo, never by the browser.
                "source_image": image if isinstance(image, str) else None,
                "favorite": bool(item.get("favorite")),
            }
        )
    return stations


async def async_set_favorite(hass: HomeAssistant, uri: str, favorite: bool) -> None:
    """Add a library radio to Music Assistant's favourites, or take it out.

    Through the same Music Assistant client the station list is read with, so
    the favourite lands on the same Music Assistant user the list reports.
    """
    if not LIBRARY_RADIO_URI.fullmatch(uri):
        raise RadioUnavailableError("Unknown station.")
    mass = _music_assistant_client(hass)
    try:
        if favorite:
            await mass.music.add_item_to_favorites(uri)
        else:
            await mass.music.remove_item_from_favorites(RADIO_MEDIA_TYPE, uri.rsplit("/", 1)[1])
    except Exception as error:  # noqa: BLE001 - any failure is reported, not raised
        raise RadioUnavailableError(f"Music Assistant did not update the favourite: {error}") from error


class RadioStreamResolver:
    """Turns a Music Assistant library radio into stream URLs to try in order.

    First the address Music Assistant itself would play. Radio Browser often
    lists a station several times, and the entry Music Assistant picked can be
    dead (Europa FM answered 404) or HLS (Radio ZU), which an <audio> element
    in most browsers cannot play; so other entries with the same name follow.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._cache: dict[str, _CachedStreams] = {}
        # Country of each Radio Browser station looked up, to keep alternates
        # to the same station and not a namesake abroad.
        self._countries: dict[str, str] = {}

    def forget(self, uri: str) -> None:
        """Drop the cached addresses, so the next attempt looks them up again."""
        self._cache.pop(uri, None)

    def prefer(self, uri: str, url: str) -> None:
        """Put the address that just worked first for the next connection."""
        cached = self._cache.get(uri)
        if cached and url in cached.urls:
            cached.urls.remove(url)
            cached.urls.insert(0, url)

    async def async_candidates(self, uri: str) -> list[str]:
        cached = self._cache.get(uri)
        if cached and cached.expires > time.monotonic():
            return list(cached.urls)

        mass = _music_assistant_client(self._hass)
        try:
            item = await mass.music.get_item_by_uri(uri)
        except Exception as error:  # noqa: BLE001 - reported to the caller
            raise RadioUnavailableError(f"Music Assistant does not know {uri}.") from error

        mappings = sorted(
            getattr(item, "provider_mappings", None) or [],
            key=lambda mapping: not getattr(mapping, "available", True),
        )
        urls: list[str] = []
        country: str | None = None
        for mapping in mappings:
            url = await self._url_for_mapping(mapping.provider_domain, mapping.item_id)
            if url and url not in urls:
                urls.append(url)
            country = country or self._countries.get(mapping.item_id)
        name = getattr(item, "name", None)
        if isinstance(name, str) and name.strip():
            for url in await self._radio_browser_alternates(name.strip(), country):
                if url not in urls:
                    urls.append(url)
        if not urls:
            providers = ", ".join(sorted({mapping.provider_domain for mapping in mappings})) or "none"
            raise RadioUnavailableError(
                f"This station cannot play in the browser (its source: {providers}); "
                "choose a Music Assistant player instead."
            )
        self._cache[uri] = _CachedStreams(urls, time.monotonic() + RESOLVE_CACHE_SECONDS)
        return list(urls)

    async def _radio_browser_alternates(self, name: str, country: str | None) -> list[str]:
        """Working, non-HLS Radio Browser entries of the same station.

        First under its exact name, then, within its own country, under the
        name without its last word: "Europa FM Romania" has one entry, which is
        dead, while "Europa FM" has working ones.
        """
        searches: list[tuple[str, str | None]] = [(name, None)]
        words = name.split()
        if country and len(words) > 2:
            searches.append((" ".join(words[:-1]), country))
        urls: list[str] = []
        for query, required_country in searches:
            for station in await self._radio_browser_search(query):
                if str(station.get("name", "")).strip().casefold() != query.casefold():
                    continue
                if required_country and station.get("countrycode") != required_country:
                    continue
                url = station.get("url_resolved") or station.get("url")
                if (
                    station.get("hls") in (0, "0", False)
                    and station.get("lastcheckok") in (1, "1", True)
                    and isinstance(url, str)
                    and url.startswith(("http://", "https://"))
                    and ".m3u8" not in url
                    and url not in urls
                ):
                    urls.append(url)
                if len(urls) >= MAX_ALTERNATE_STREAMS:
                    return urls
        return urls

    async def _radio_browser_search(self, name: str) -> list[dict[str, Any]]:
        session = async_get_clientsession(self._hass)
        try:
            async with session.get(
                RADIO_BROWSER_BY_NAME_URL.format(name=quote(name, safe="")),
                params={"hidebroken": "true", "order": "clickcount", "reverse": "true", "limit": "30"},
                headers={"User-Agent": USER_AGENT},
                timeout=aiohttp.ClientTimeout(total=15),
            ) as response:
                if response.status != 200:
                    return []
                stations = await response.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
            _LOGGER.warning("Radio Browser search for %s failed: %s", name, error)
            return []
        return [station for station in stations if isinstance(station, dict)] if isinstance(stations, list) else []

    async def _url_for_mapping(self, provider: str, item_id: str) -> str | None:
        if provider == "radiobrowser":
            return await self._radio_browser_url(item_id)
        if provider == "somafm" and re.fullmatch(r"[a-z0-9]{1,40}", item_id):
            return SOMAFM_STREAM_URL.format(channel=item_id)
        if provider == "builtin" and item_id.startswith(("http://", "https://")):
            return item_id
        return None

    async def _radio_browser_url(self, uuid: str) -> str | None:
        if not re.fullmatch(r"[0-9a-f-]{36}", uuid):
            return None
        session = async_get_clientsession(self._hass)
        try:
            async with session.get(
                RADIO_BROWSER_STATION_URL.format(uuid=uuid),
                headers={"User-Agent": USER_AGENT},
                timeout=aiohttp.ClientTimeout(total=15),
            ) as response:
                if response.status != 200:
                    return None
                stations = await response.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
            _LOGGER.warning("Radio Browser lookup for %s failed: %s", uuid, error)
            return None
        if not stations:
            return None
        station = stations[0]
        if isinstance(station.get("countrycode"), str) and station["countrycode"]:
            self._countries[uuid] = station["countrycode"]
        url = station.get("url_resolved") or station.get("url")
        return url if isinstance(url, str) and url.startswith(("http://", "https://")) else None


def _browser_content_type(announced: str | None) -> str:
    content_type = (announced or "audio/mpeg").split(";", 1)[0].strip().lower()
    content_type = CONTENT_TYPES.get(content_type, content_type)
    return content_type if content_type.startswith("audio/") else "audio/mpeg"


def _stream_response(content_type: str) -> web.StreamResponse:
    response = web.StreamResponse(status=200)
    response.content_type = content_type
    # A live stream: never cached, never sniffed into something else.
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@dataclass(frozen=True)
class _Redirect:
    """A hop answered with a redirect to this absolute URL."""

    location: str


async def _relay_with_aiohttp(
    session: aiohttp.ClientSession, request: web.Request, url: str, *, on_start: Callable[[], None]
) -> web.StreamResponse | _Redirect:
    """Relay one hop, or return where it redirects to."""
    check_url(url)
    try:
        async with session.get(
            url,
            headers={"Icy-MetaData": "0", "User-Agent": USER_AGENT},
            timeout=UPSTREAM_TIMEOUT,
            # Redirects are followed by the caller, one checked hop at a time.
            allow_redirects=False,
        ) as upstream:
            if upstream.status in REDIRECT_STATUSES:
                return _Redirect(redirect_target(url, upstream.headers.get("Location")))
            if upstream.status != 200:
                raise RadioUnavailableError(f"The station answered HTTP {upstream.status}.")
            announced = upstream.headers.get("Content-Type", "")
            if "mpegurl" in announced.lower():
                raise RadioUnavailableError("This station streams HLS, which the relay does not carry.")
            response = _stream_response(_browser_content_type(announced))
            await response.prepare(request)
            on_start()
            try:
                async for chunk in upstream.content.iter_chunked(CHUNK_BYTES):
                    await response.write(chunk)
            except (aiohttp.ClientError, asyncio.TimeoutError, ConnectionResetError) as error:
                # Once the response has started it is the one to return: the
                # browser hears the stream stop and reconnects on its own.
                _LOGGER.debug("Radio relay of %s stopped: %s", url, error)
            return response
    except aiohttp.ClientConnectorError as error:
        blocked = blocked_address(error)
        if blocked is None:
            raise
        raise RadioUnavailableError(str(blocked)) from error


async def _async_open_vetted(
    addresses: list[tuple[int, str]], port: int, server_hostname: str | None
) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
    """Connect to the first of the checked addresses that answers.

    The connection goes to the checked IP address itself, not to the name,
    so the name cannot resolve to something else in between. For https the
    name still goes to TLS, for SNI and the certificate check.
    """
    last_error: OSError | None = None
    async with asyncio.timeout(RAW_CONNECT_TIMEOUT_SECONDS):
        for _family, address in addresses:
            try:
                return await asyncio.open_connection(
                    address,
                    port,
                    ssl=client_context() if server_hostname else None,
                    server_hostname=server_hostname,
                )
            except OSError as error:
                last_error = error
    raise last_error or OSError("No address to connect to.")


async def _async_read_raw_head(reader: asyncio.StreamReader) -> str:
    """Read a raw answer's status line and headers; returns the content type.

    Everything is bounded: the status line, each header line, how many there
    are and their total size, so a server that never stops sending headers is
    refused instead of being read without end.
    """
    status_bytes = await reader.readline()
    if len(status_bytes) > MAX_STATUS_LINE_BYTES:
        raise RadioUnavailableError("The station's status line is too long.")
    status_line = status_bytes.decode("latin-1").strip()
    if " 200" not in status_line:
        raise RadioUnavailableError(f"The station answered {status_line or 'nothing'}.")
    content_type = "audio/mpeg"
    header_bytes = 0
    for _ in range(MAX_HEADER_LINES):
        raw_line = await reader.readline()
        header_bytes += len(raw_line)
        if len(raw_line) > MAX_HEADER_LINE_BYTES or header_bytes > MAX_HEADER_BLOCK_BYTES:
            raise RadioUnavailableError("The station sent oversized headers.")
        line = raw_line.decode("latin-1").strip()
        if not line:
            return content_type
        name, _, value = line.partition(":")
        if name.strip().lower() == "content-type":
            content_type = _browser_content_type(value.strip())
    raise RadioUnavailableError(f"The station sent more than {MAX_HEADER_LINES} headers.")


async def _relay_raw(request: web.Request, url: str, *, on_start: Callable[[], None]) -> web.StreamResponse:
    """For Shoutcast servers whose "ICY 200 OK" status line aiohttp rejects.

    It does not follow redirects: a server this old answers 200 or nothing.
    """
    parts, port = check_url(url)
    secure = parts.scheme == "https"
    host = parts.hostname or ""
    path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
    try:
        addresses = await async_public_addresses(host, port)
    except BlockedAddressError as error:
        raise RadioUnavailableError(str(error)) from error
    reader, writer = await _async_open_vetted(addresses, port, host if secure else None)
    try:
        writer.write(
            (
                f"GET {path} HTTP/1.0\r\nHost: {host}\r\nIcy-MetaData: 0\r\n"
                f"User-Agent: {USER_AGENT}\r\nAccept: */*\r\n\r\n"
            ).encode("latin-1")
        )
        await writer.drain()
        try:
            # One deadline for the whole head, not one per line, so a server
            # trickling header lines cannot hold the slot for minutes.
            async with asyncio.timeout(RAW_HEADER_TIMEOUT_SECONDS):
                content_type = await _async_read_raw_head(reader)
        except ValueError as error:
            # readline raises ValueError for a line longer than the reader's
            # buffer; before, it escaped the view as a 500.
            raise RadioUnavailableError(f"The station sent a malformed answer: {error}") from error
        response = _stream_response(content_type)
        await response.prepare(request)
        on_start()
        try:
            while True:
                chunk = await asyncio.wait_for(reader.read(CHUNK_BYTES), timeout=30)
                if not chunk:
                    break
                await response.write(chunk)
        except (asyncio.TimeoutError, OSError) as error:
            _LOGGER.debug("Radio relay of %s stopped: %s", url, error)
        return response
    finally:
        writer.close()


def _request_user_id(request: web.Request) -> str:
    """The Home Assistant user the request is authenticated as.

    requires_auth guarantees there is one, whether the request carried a
    token or a signed path (which Home Assistant ties to the user who had it
    signed). Should it ever be missing, such requests share one bucket.
    """
    user_id = getattr(request.get(KEY_HASS_USER), "id", None)
    return user_id if isinstance(user_id, str) else ""


class RadioStreamView(HomeAssistantView):
    """Relays one library station's stream to the browser."""

    url = STREAM_URL_PATH
    name = "api:casaui:radio:stream"
    requires_auth = True

    def __init__(self, resolver: RadioStreamResolver, session: PublicSession) -> None:
        self._resolver = resolver
        self._session = session
        self._active = 0
        self._active_by_user: dict[str, int] = {}

    async def get(self, request: web.Request) -> web.StreamResponse:
        uri = request.query.get("uri", "")
        if not LIBRARY_RADIO_URI.fullmatch(uri):
            return web.json_response({"message": "Unknown station."}, status=400)
        if self._active >= MAX_CONCURRENT_STREAMS:
            return web.json_response({"message": "Too many radio streams are open."}, status=429)
        user_id = _request_user_id(request)
        if self._active_by_user.get(user_id, 0) >= MAX_STREAMS_PER_USER:
            return web.json_response(
                {"message": "Too many radio streams are open for this account."}, status=429
            )

        # Counted before the first await, so parallel requests cannot all
        # pass the checks above.
        self._active += 1
        self._active_by_user[user_id] = self._active_by_user.get(user_id, 0) + 1
        try:
            try:
                candidates = await self._resolver.async_candidates(uri)
            except RadioUnavailableError as error:
                return web.json_response({"message": str(error)}, status=502)
            reasons: list[str] = []
            # The relays raise before they start answering the browser, so a
            # failed address simply moves on to the next one.
            for url in candidates:
                try:
                    return await self._async_relay_candidate(request, uri, url)
                except (RadioUnavailableError, UnsafeUrlError) as error:
                    reasons.append(str(error))
                except (aiohttp.ClientError, asyncio.TimeoutError, OSError, ValueError) as error:
                    reasons.append(f"{type(error).__name__}")
            # Every address failed: look them up afresh next time.
            self._resolver.forget(uri)
            return web.json_response({"message": "; ".join(reasons) or "No stream."}, status=502)
        finally:
            self._active -= 1
            remaining = self._active_by_user.get(user_id, 1) - 1
            if remaining > 0:
                self._active_by_user[user_id] = remaining
            else:
                self._active_by_user.pop(user_id, None)

    async def _async_relay_candidate(self, request: web.Request, uri: str, candidate: str) -> web.StreamResponse:
        """Relay one candidate address, following at most MAX_REDIRECTS redirects."""

        def started() -> None:
            # The candidate, not the hop it redirected to, is what the cache
            # holds, so that is the address moved to the front.
            self._resolver.prefer(uri, candidate)

        url = candidate
        for _ in range(MAX_REDIRECTS + 1):
            try:
                outcome = await _relay_with_aiohttp(self._session.get(), request, url, on_start=started)
            except (aiohttp.ClientResponseError, aiohttp.ServerDisconnectedError) as error:
                # llhttp refuses the "ICY 200 OK" status line of old
                # Shoutcast servers (a parse error, reported as a response
                # error or a dropped connection); speak HTTP/1.0 to them
                # directly instead, at the hop that failed.
                _LOGGER.debug("Radio %s: raw request to %s (%s)", uri, url, error)
                return await _relay_raw(request, url, on_start=started)
            if isinstance(outcome, _Redirect):
                url = outcome.location
                continue
            return outcome
        raise RadioUnavailableError(f"The station redirected more than {MAX_REDIRECTS} times.")


@websocket_api.websocket_command({vol.Required("type"): "casaui/radio/stations"})
@websocket_api.async_response
async def _ws_radio_stations(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    try:
        stations = await async_list_stations(hass)
    except RadioUnavailableError as error:
        connection.send_error(msg["id"], "radio_unavailable", str(error))
        return
    logos, pending = await hass.data[DOMAIN]["radio_logos"].async_logos(stations)
    connection.send_result(
        msg["id"],
        {
            "stations": [
                {
                    "uri": station["uri"],
                    "name": station["name"],
                    "favorite": station["favorite"],
                    "logo": logos.get(station["uri"]),
                }
                for station in stations
            ],
            # Logos still being fetched: the dashboard asks again shortly.
            "logos_pending": pending,
        },
    )


def _library_radio_uri(value: Any) -> str:
    """A voluptuous validator: one Music Assistant library radio, nothing else."""
    if not isinstance(value, str) or not LIBRARY_RADIO_URI.fullmatch(value):
        raise vol.Invalid("expected library://radio/<id>")
    return value


@websocket_api.websocket_command(
    {
        vol.Required("type"): "casaui/radio/favorite",
        vol.Required("uri"): _library_radio_uri,
        vol.Required("favorite"): bool,
    }
)
@websocket_api.async_response
async def _ws_radio_favorite(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    try:
        await async_set_favorite(hass, msg["uri"], msg["favorite"])
    except RadioUnavailableError as error:
        connection.send_error(msg["id"], "radio_unavailable", str(error))
        return
    connection.send_result(msg["id"], {"uri": msg["uri"], "favorite": msg["favorite"]})


async def _async_radio_browser_ids(hass: HomeAssistant, uri: str) -> list[str]:
    """The Radio Browser entries Music Assistant maps a library radio to."""
    item = await _music_assistant_client(hass).music.get_item_by_uri(uri)
    return [
        mapping.item_id
        for mapping in getattr(item, "provider_mappings", None) or []
        if mapping.provider_domain == "radiobrowser" and re.fullmatch(r"[0-9a-f-]{36}", mapping.item_id)
    ]


def async_register_radio(hass: HomeAssistant) -> None:
    """Register the station list and the stream relay, once per start."""
    # One public-only session for the stream relay and the logo fetches.
    session = PublicSession(hass)
    hass.data.setdefault(DOMAIN, {})["radio_logos"] = RadioLogoCache(
        hass, session, lambda uri: _async_radio_browser_ids(hass, uri)
    )
    hass.http.register_view(RadioStreamView(RadioStreamResolver(hass), session))
    websocket_api.async_register_command(hass, _ws_radio_stations)
    websocket_api.async_register_command(hass, _ws_radio_favorite)
