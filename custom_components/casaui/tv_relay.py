"""The DigiTV relay behind Casa UI's TV page, free of Home Assistant imports.

The TV page plays the channels of a DigiTV add-on installed on the Home
Assistant host (any add-on whose slug ends in digitv_m3u). The add-on answers
on the home network only, so
the page reaches it through Home Assistant instead: it asks for a session over
the websocket (tv.py) and then fetches the channel list, the guide, manifests,
segments and licences under /api/casaui/tv/<session>/..., which this module
relays to the add-on. Browsers without Widevine (every browser on iPhone and
iPad) play the few channels with an official clear stream instead, through the
add-on's /hls/<slug>/ proxy: HLS playlists and their segments, relayed alike.

* The session id in the path is the credential. A <video> element and Shaka
  cannot send Home Assistant's bearer token, so the relay view is open; the id
  is 256 random bits, bound to the user who asked for it, and lives 12 hours
  from its last renewal.
* Each session also has a media id, which carries the clear HLS paths
  (hls/...) and nothing else. A browser playing HLS itself needs the address
  in <video src>, in the page's DOM: that address carries the media id, which
  can reach only public broadcasts, never the session id.
* Only the add-on's own API is relayed, path by path (parse_relay_path).
* The add-on builds its links from X-Forwarded-Proto and X-Forwarded-Host. The
  relay sends a marker origin that can never resolve and replaces it with the
  prefix the request came in on (the session's, or its media id's) in every
  JSON, DASH and HLS playlist answer, so each link the page receives leads
  back through the relay.
* The add-on's access token (its `access_token` option) is sent as
  X-DigiTV-Token by Home Assistant alone. It is never logged and never reaches
  a browser.

Plain aiohttp only, so the relay can be exercised outside Home Assistant.
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
import ipaddress
import logging
import re
import secrets
import time
from typing import Any
from urllib.parse import unquote

import aiohttp
from aiohttp import web
from yarl import URL

_LOGGER = logging.getLogger(__name__)

ADDON_SLUG_SUFFIX = "digitv_m3u"
# The port the add-on's server listens on inside its own container.
ADDON_PORT = 8091
TOKEN_HEADER = "X-DigiTV-Token"
USER_AGENT = "CasaUI-TV-relay"
# The origin the add-on is told it is served from. A .invalid name never
# resolves (RFC 6761), so a link that escaped the rewrite fails instead of
# leading somewhere real.
MARKER_HOST = "casaui-tv.invalid"
MARKER_ORIGIN = f"http://{MARKER_HOST}"

SESSION_TTL_SECONDS = 12 * 3600
MAX_SESSIONS_PER_USER = 8
# secrets.token_urlsafe(32): 43 characters of the URL-safe alphabet.
SESSION_ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")

# A player pulls a manifest, video and audio segments and a licence at once;
# twelve leaves room for a channel change overlapping the previous requests.
MAX_REQUESTS_PER_SESSION = 12
MAX_REQUESTS_TOTAL = 48
# The /seg/ targets remembered per session, from the manifests it was given.
MAX_SEGMENT_PREFIXES = 32

DISCOVERY_TTL_SECONDS = 300
# A stopped or unreachable add-on is looked up again soon: someone may be
# starting it right now.
UNAVAILABLE_TTL_SECONDS = 15
PROBE_TIMEOUT = aiohttp.ClientTimeout(total=3)

MAX_LICENCE_REQUEST_BYTES = 64 * 1024
MAX_LICENCE_ANSWER_BYTES = 1024 * 1024
MAX_DOCUMENT_BYTES = 4 * 1024 * 1024
CHUNK_BYTES = 64 * 1024

DOCUMENT_TIMEOUT = aiohttp.ClientTimeout(total=45, connect=5, sock_connect=5)
# The guide may first be rebuilt from a 70 MB XMLTV file.
GUIDE_TIMEOUT = aiohttp.ClientTimeout(total=90, connect=5, sock_connect=5)
# The add-on may hold a segment request a few seconds while the CDN edge
# publishes it, and then streams it as it arrives.
MEDIA_TIMEOUT = aiohttp.ClientTimeout(total=None, connect=5, sock_connect=5, sock_read=30)
LICENCE_TIMEOUT = aiohttp.ClientTimeout(total=45, connect=5, sock_connect=5)

NO_STORE = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}

# Slugs name channels in the add-on's paths.
SLUG_PATTERN = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
# What may appear raw in a relayed segment path: RFC 3986 path characters
# and complete percent escapes. Neither "?" nor "#" nor "\" nor spaces.
PATH_PATTERN = re.compile(r"(?:[A-Za-z0-9._~!$&'()*+,;=:@/-]|%[0-9A-Fa-f]{2}){1,2048}")
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")
# An absolute segment address as the add-on's /seg/ route takes it, decoded.
SEGMENT_URL_PATTERN = re.compile(r"https?://[A-Za-z0-9.-]{1,253}(?::\d{1,5})?/[^\s\\]*")
MEDIA_TYPES = ("video/", "audio/", "application/mp4", "application/octet-stream")
# The add-on's clear HLS proxy (/hls/<slug>/<path>): what a file name ends
# with says whether it is a playlist, rewritten like a manifest, or a segment,
# streamed. A name without any extension is legal HLS too: the type of the
# add-on's answer decides (a playlist type, or video or audio). Any other
# extension is not relayed. The add-on carries a query string inside the path
# as %3F, so the name is read up to that.
HLS_PLAYLIST_TYPE = "application/vnd.apple.mpegurl"
HLS_PLAYLIST_TYPES = ("application/vnd.apple.mpegurl", "application/x-mpegurl", "audio/mpegurl", "audio/x-mpegurl")
HLS_PLAYLIST_EXTENSIONS = (".m3u8", ".m3u")
HLS_SEGMENT_EXTENSIONS = (".ts", ".aac", ".m4s", ".mp4", ".m4a", ".m4v")


# ── Sessions ────────────────────────────────────────────────────────────────


@dataclass
class TvSession:
    """One page's access to the relay."""

    session_id: str
    user_id: str
    # Wall-clock time, so it can be handed to the page as it is.
    expires_at: float
    active: int = 0
    # The second id, for the clear HLS paths only (see the module docstring).
    media_id: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    # Decoded /seg/ address prefixes this session's manifests pointed at: the
    # only targets that route may fetch for it.
    segment_prefixes: OrderedDict[str, None] = field(default_factory=OrderedDict)

    def remember_segment_prefix(self, prefix: str) -> None:
        self.segment_prefixes[prefix] = None
        self.segment_prefixes.move_to_end(prefix)
        while len(self.segment_prefixes) > MAX_SEGMENT_PREFIXES:
            self.segment_prefixes.popitem(last=False)

    def allows_segment(self, decoded_url: str) -> bool:
        return any(decoded_url.startswith(prefix) for prefix in self.segment_prefixes)


class TvSessionStore:
    """Sessions in memory: a restart of Home Assistant simply asks for new ones."""

    def __init__(
        self,
        *,
        ttl_seconds: float = SESSION_TTL_SECONDS,
        max_per_user: int = MAX_SESSIONS_PER_USER,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._ttl = ttl_seconds
        self._max_per_user = max_per_user
        self._clock = clock
        # Insertion order is issue (or renewal) order: the oldest come first.
        self._sessions: dict[str, TvSession] = {}
        # media id -> session id
        self._media: dict[str, str] = {}

    def issue(self, user_id: str, renew: str | None = None) -> TvSession:
        """Renew the user's own live session `renew`, or start a new one."""
        now = self._clock()
        self._purge(now)
        current = self._sessions.get(renew) if renew else None
        if current is not None and current.user_id == user_id:
            current.expires_at = now + self._ttl
            # Moved to the end, so the eviction below spares it longest.
            self._sessions[current.session_id] = self._sessions.pop(current.session_id)
            return current
        session = TvSession(secrets.token_urlsafe(32), user_id, now + self._ttl)
        self._sessions[session.session_id] = session
        self._media[session.media_id] = session.session_id
        mine = [entry for entry in self._sessions.values() if entry.user_id == user_id]
        for evicted in mine[: max(0, len(mine) - self._max_per_user)]:
            self.revoke(evicted.session_id)
        return session

    def get(self, session_id: str) -> TvSession | None:
        session = self._sessions.get(session_id)
        if session is None:
            return None
        if session.expires_at <= self._clock():
            self.revoke(session_id)
            return None
        return session

    def get_by_media_id(self, media_id: str) -> TvSession | None:
        """The live session whose media id this is."""
        session_id = self._media.get(media_id)
        return self.get(session_id) if session_id else None

    def revoke(self, session_id: str) -> None:
        session = self._sessions.pop(session_id, None)
        if session is not None:
            self._media.pop(session.media_id, None)

    def _purge(self, now: float) -> None:
        for session_id in [key for key, entry in self._sessions.items() if entry.expires_at <= now]:
            self.revoke(session_id)


# ── Paths ───────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class RelayTarget:
    """What one relayed request asks the add-on for."""

    # "json", "guide", "dash", "playlist" (HLS), "media", "licence", or "hls"
    # for an HLS name without an extension, which the answer's type settles.
    kind: str
    # The path on the add-on, percent escapes kept exactly as received.
    path: str
    # For /seg/: the decoded address, checked against the session's manifests.
    segment_url: str | None = None


def _decoded_path_is_safe(decoded: str) -> bool:
    return ".." not in decoded and "\\" not in decoded and not CONTROL_CHARACTERS.search(decoded)


def _hls_kind(decoded_file: str) -> str | None:
    """What a file under /hls/<slug>/ is, by its name: a playlist, a media
    segment, "hls" when only the answer can tell, or None when not relayed."""
    name = decoded_file.split("?", 1)[0].rsplit("/", 1)[-1].lower()
    if name.endswith(HLS_PLAYLIST_EXTENSIONS):
        return "playlist"
    if name.endswith(HLS_SEGMENT_EXTENSIONS):
        return "media"
    return "hls" if name and "." not in name else None


def _hls_answer_kind(announced: str | None) -> str | None:
    """For an HLS name without an extension: the answer's type settles it."""
    content_type = (announced or "").split(";", 1)[0].strip().lower()
    if content_type in HLS_PLAYLIST_TYPES:
        return "playlist"
    if content_type.startswith(("video/", "audio/")):
        return "media"
    return None


def parse_relay_path(method: str, raw_path: str) -> RelayTarget | None:
    """The add-on request for a path below the session prefix, if relayed at all.

    `raw_path` is still percent-encoded, as the browser sent it, and is passed
    on in that form: segment names are relative paths on Digi's CDN that the
    add-on appends without decoding.
    """
    if method == "POST":
        name, _, slug = raw_path.partition("/")
        if name == "drm" and SLUG_PATTERN.fullmatch(slug):
            return RelayTarget("licence", f"/drm/{slug}")
        return None
    if method != "GET":
        return None
    if raw_path == "channels":
        return RelayTarget("json", "/channels")
    if raw_path == "now":
        return RelayTarget("guide", "/now")
    name, _, rest = raw_path.partition("/")
    if name in ("stream", "mpd"):
        if not SLUG_PATTERN.fullmatch(rest):
            return None
        return RelayTarget("json" if name == "stream" else "dash", f"/{name}/{rest}")
    if not PATH_PATTERN.fullmatch(rest):
        return None
    decoded = unquote(rest, errors="replace")
    if not _decoded_path_is_safe(decoded):
        return None
    if name == "s":
        slug, _, file_name = rest.partition("/")
        if SLUG_PATTERN.fullmatch(slug) and file_name and not file_name.startswith("/"):
            return RelayTarget("media", f"/s/{slug}/{file_name}")
        return None
    if name == "hls":
        slug, _, file_name = rest.partition("/")
        kind = _hls_kind(unquote(file_name, errors="replace"))
        if SLUG_PATTERN.fullmatch(slug) and file_name and not file_name.startswith("/") and kind:
            return RelayTarget(kind, f"/hls/{slug}/{file_name}")
        return None
    if name == "seg" and SEGMENT_URL_PATTERN.fullmatch(decoded):
        return RelayTarget("media", f"/seg/{rest}", segment_url=decoded)
    return None


def relative_raw_path(raw_path: str, session_prefix: str) -> str | None:
    """What follows "<session prefix>/" in the request path, still encoded."""
    head = f"{session_prefix}/"
    return raw_path[len(head):] if raw_path.startswith(head) else None


# ── Rewriting ───────────────────────────────────────────────────────────────

_MARKER_BYTES = MARKER_ORIGIN.encode("ascii")
_SEGMENT_REFERENCE = re.compile(
    rb'(?:initialization|media)="' + re.escape(_MARKER_BYTES) + rb'/seg/([^"]+)"'
)
_SEGMENT_PREFIX_PATTERN = re.compile(r"https?://[A-Za-z0-9.-]{1,253}(?::\d{1,5})?/")


def rewrite_document(body: bytes, session_prefix: str) -> bytes:
    """Every link the add-on built on the marker now leads through the session."""
    return body.replace(_MARKER_BYTES, session_prefix.encode("ascii"))


def segment_prefixes(manifest: bytes) -> list[str]:
    """The decoded /seg/ addresses a manifest names, up to its first template variable.

    A prefix without at least a scheme, a host and a path separator is not
    remembered: it would pin nothing.
    """
    prefixes: list[str] = []
    for match in _SEGMENT_REFERENCE.finditer(manifest):
        encoded = match.group(1).decode("ascii", "replace").split("$", 1)[0]
        decoded = unquote(encoded, errors="replace")
        if _SEGMENT_PREFIX_PATTERN.match(decoded) and _decoded_path_is_safe(decoded) and decoded not in prefixes:
            prefixes.append(decoded)
    return prefixes


# ── Finding the add-on ──────────────────────────────────────────────────────


class SupervisorMissingError(Exception):
    """Home Assistant runs without a Supervisor, so there are no add-ons."""


@dataclass(frozen=True)
class AddonFacts:
    """What the Supervisor says about the installed DigiTV add-on."""

    slug: str
    state: str
    ip_address: str | None
    hostname: str | None
    host_network: bool
    published_port: int | None
    token: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class AddonEndpoint:
    """Where the relay reaches the add-on, and with which token."""

    base_url: str
    token: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class AddonUnavailable:
    """Why there is no TV: "not_installed", "stopped" or "unreachable"."""

    reason: str


def is_digitv_slug(slug: str) -> bool:
    return slug.endswith(ADDON_SLUG_SUFFIX)


def facts_from_addon_info(info: Any) -> AddonFacts:
    """Read the Supervisor's add-on info (an aiohasupervisor model or alike)."""
    state = getattr(info, "state", "")
    state = str(getattr(state, "value", state))
    address = getattr(info, "ip_address", None)
    ip_text: str | None = None
    if address is not None:
        try:
            ip_text = str(ipaddress.ip_address(str(address)))
        except ValueError:
            ip_text = None
    hostname = getattr(info, "hostname", None)
    if not isinstance(hostname, str) or not re.fullmatch(r"[a-z0-9-]{1,63}", hostname):
        hostname = None
    network = getattr(info, "network", None) or {}
    published = network.get(f"{ADDON_PORT}/tcp") if isinstance(network, dict) else None
    options = getattr(info, "options", None) or {}
    token = options.get("access_token") if isinstance(options, dict) else None
    return AddonFacts(
        slug=str(getattr(info, "slug", "")),
        state=state,
        ip_address=ip_text,
        hostname=hostname,
        host_network=bool(getattr(info, "host_network", False)),
        published_port=published if isinstance(published, int) and 0 < published < 65536 else None,
        token=token.strip() if isinstance(token, str) and token.strip() else None,
    )


def endpoint_candidates(facts: AddonFacts) -> list[str]:
    """Where Home Assistant may reach the add-on, most direct first.

    The add-on's own address on the Supervisor network needs no published
    port, so it keeps working if the host port is ever closed.
    """
    candidates: list[str] = []
    if facts.host_network:
        candidates.append(f"http://127.0.0.1:{ADDON_PORT}")
    if facts.ip_address:
        host = f"[{facts.ip_address}]" if ":" in facts.ip_address else facts.ip_address
        candidates.append(f"http://{host}:{ADDON_PORT}")
    if facts.hostname:
        candidates.append(f"http://{facts.hostname}:{ADDON_PORT}")
    if facts.published_port:
        candidates.append(f"http://127.0.0.1:{facts.published_port}")
    return list(dict.fromkeys(candidates))


def upstream_headers(token: str | None, *, licence: bool = False) -> dict[str, str]:
    headers = {
        # The add-on builds its links on these: the marker, never a real origin.
        "X-Forwarded-Proto": "http",
        "X-Forwarded-Host": MARKER_HOST,
        "Accept-Encoding": "identity",
        "User-Agent": USER_AGENT,
    }
    if token:
        headers[TOKEN_HEADER] = token
    if licence:
        headers["Content-Type"] = "application/octet-stream"
    return headers


async def async_probe(session: aiohttp.ClientSession, base_url: str, token: str | None) -> bool:
    """Whether the add-on answers at `base_url` at all; any HTTP status counts."""
    try:
        async with session.get(
            URL(f"{base_url}/favicon.ico"),
            headers=upstream_headers(token),
            timeout=PROBE_TIMEOUT,
            allow_redirects=False,
        ):
            return True
    except (aiohttp.ClientError, asyncio.TimeoutError, OSError):
        return False


class AddonLocator:
    """Finds the add-on through the Supervisor and remembers it for a while."""

    def __init__(
        self,
        fetch_facts: Callable[[], Awaitable[AddonFacts | None]],
        probe: Callable[[str, str | None], Awaitable[bool]],
        *,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._fetch_facts = fetch_facts
        self._probe = probe
        self._clock = clock
        self._cached: tuple[AddonEndpoint | AddonUnavailable, float] | None = None
        self._lock = asyncio.Lock()

    def invalidate(self) -> None:
        """Forget the add-on, after it failed to answer or refused the token."""
        self._cached = None

    async def async_locate(self) -> AddonEndpoint | AddonUnavailable:
        cached = self._cached
        if cached and cached[1] > self._clock():
            return cached[0]
        # One lookup at a time; the requests waiting on it share its answer.
        async with self._lock:
            cached = self._cached
            if cached and cached[1] > self._clock():
                return cached[0]
            result = await self._async_discover()
            ttl = DISCOVERY_TTL_SECONDS if isinstance(result, AddonEndpoint) else UNAVAILABLE_TTL_SECONDS
            self._cached = (result, self._clock() + ttl)
            return result

    async def _async_discover(self) -> AddonEndpoint | AddonUnavailable:
        try:
            facts = await self._fetch_facts()
        except SupervisorMissingError:
            return AddonUnavailable("not_installed")
        except Exception as error:  # noqa: BLE001 - any Supervisor failure means "cannot tell now"
            _LOGGER.warning("The Supervisor did not describe the DigiTV add-on: %s", type(error).__name__)
            return AddonUnavailable("unreachable")
        if facts is None:
            return AddonUnavailable("not_installed")
        if facts.state not in ("started", "startup"):
            return AddonUnavailable("stopped")
        for base_url in endpoint_candidates(facts):
            if await self._probe(base_url, facts.token):
                return AddonEndpoint(base_url, facts.token)
        _LOGGER.warning("The DigiTV add-on is started but does not answer on any of its addresses")
        return AddonUnavailable("unreachable")


# ── The relay ───────────────────────────────────────────────────────────────


def _json_error(status: int, message: str, reason: str | None = None) -> web.Response:
    body: dict[str, str] = {"message": message}
    if reason:
        body["reason"] = reason
    return web.json_response(body, status=status, headers=NO_STORE)


def _timeout_for(kind: str) -> aiohttp.ClientTimeout:
    if kind in ("media", "hls"):
        return MEDIA_TIMEOUT
    if kind == "guide":
        return GUIDE_TIMEOUT
    if kind == "licence":
        return LICENCE_TIMEOUT
    return DOCUMENT_TIMEOUT


def _document_type(kind: str) -> str:
    if kind == "dash":
        return "application/dash+xml"
    if kind == "playlist":
        return HLS_PLAYLIST_TYPE
    return "application/json"


def _media_type(announced: str | None) -> str:
    content_type = (announced or "").split(";", 1)[0].strip().lower()
    return content_type if content_type.startswith(MEDIA_TYPES) else "application/octet-stream"


async def _async_read_limited(stream: aiohttp.StreamReader, limit: int) -> bytes | None:
    """The whole body, or None when it is larger than `limit`."""
    body = await stream.read(limit + 1)
    if len(body) > limit:
        return None
    # read(n) may return early; collect the rest up to the limit.
    chunks = [body]
    size = len(body)
    while body:
        body = await stream.read(limit + 1 - size)
        size += len(body)
        if size > limit:
            return None
        chunks.append(body)
    return b"".join(chunks)


class _Refused(Exception):
    """The add-on refused the relay's token."""


class TvRelay:
    """Answers /api/casaui/tv/<session>/<path> by asking the add-on."""

    def __init__(
        self,
        sessions: TvSessionStore,
        locator: AddonLocator,
        client_session: Callable[[], aiohttp.ClientSession],
        *,
        url_prefix: str,
        is_user_active: Callable[[str], Awaitable[bool]] | None = None,
        max_total: int = MAX_REQUESTS_TOTAL,
        max_per_session: int = MAX_REQUESTS_PER_SESSION,
    ) -> None:
        self.sessions = sessions
        self.locator = locator
        self._client_session = client_session
        self._url_prefix = url_prefix.rstrip("/")
        self._is_user_active = is_user_active
        self._max_total = max_total
        self._max_per_session = max_per_session
        self._active = 0

    def session_prefix(self, session: TvSession) -> str:
        return f"{self._url_prefix}/{session.session_id}"

    def media_prefix(self, session: TvSession) -> str:
        return f"{self._url_prefix}/{session.media_id}"

    async def async_session_answer(self, user_id: str, renew: str | None = None) -> dict[str, Any]:
        """The websocket answer: a session, or why there is no TV."""
        located = await self.locator.async_locate()
        if isinstance(located, AddonUnavailable):
            return {"available": False, "reason": located.reason}
        session = self.sessions.issue(user_id, renew)
        return {
            "available": True,
            "prefix": self.session_prefix(session),
            "media_prefix": self.media_prefix(session),
            "expires_at": int(session.expires_at),
        }

    async def async_handle(self, request: web.Request, session_id: str) -> web.StreamResponse:
        well_formed = SESSION_ID_PATTERN.fullmatch(session_id) is not None
        session = self.sessions.get(session_id) if well_formed else None
        # A media id carries the clear HLS paths of its session, and only those.
        media_only = False
        if session is None and well_formed:
            session = self.sessions.get_by_media_id(session_id)
            media_only = session is not None
        if session is not None and self._is_user_active and not await self._is_user_active(session.user_id):
            self.sessions.revoke(session.session_id)
            session = None
        if session is None:
            return _json_error(403, "Unknown or expired TV session.")

        prefix = self.media_prefix(session) if media_only else self.session_prefix(session)
        rest = relative_raw_path(request.rel_url.raw_path, prefix)
        target = parse_relay_path(request.method, rest) if rest is not None else None
        if (
            target is None
            or (media_only and not target.path.startswith("/hls/"))
            or (target.segment_url is not None and not session.allows_segment(target.segment_url))
        ):
            return _json_error(404, "The TV relay does not carry this path.")

        body: bytes | None = None
        if target.kind == "licence":
            if (request.content_length or 0) > MAX_LICENCE_REQUEST_BYTES:
                return _json_error(413, "The licence request is too large.")
            body = await _async_read_limited(request.content, MAX_LICENCE_REQUEST_BYTES)
            if body is None:
                return _json_error(413, "The licence request is too large.")

        if self._active >= self._max_total or session.active >= self._max_per_session:
            return _json_error(429, "Too many TV requests at once.")
        # Counted before the next await, so parallel requests cannot all pass.
        self._active += 1
        session.active += 1
        try:
            return await self._async_relay(request, session, target, body, prefix)
        finally:
            self._active -= 1
            session.active -= 1

    async def _async_relay(
        self, request: web.Request, session: TvSession, target: RelayTarget, body: bytes | None, prefix: str
    ) -> web.StreamResponse:
        # A second attempt after a fresh lookup: the add-on may have restarted
        # on another address, or its token may have been rotated.
        for attempt in (1, 2):
            located = await self.locator.async_locate()
            if isinstance(located, AddonUnavailable):
                return _json_error(503, "The TV add-on is not available.", located.reason)
            try:
                return await self._async_exchange(request, session, target, body, located, prefix)
            except _Refused:
                self.locator.invalidate()
                if attempt == 2:
                    _LOGGER.warning("The DigiTV add-on refused the relay's access token")
            except (aiohttp.ClientConnectorError, aiohttp.ConnectionTimeoutError):
                # Nothing was sent: safe to try again at a freshly found address.
                self.locator.invalidate()
                if attempt == 2:
                    return _json_error(502, "The TV add-on could not be reached.", "unreachable")
            except asyncio.TimeoutError:
                return _json_error(504, "The TV add-on did not answer in time.")
            except aiohttp.ClientError as error:
                _LOGGER.debug("TV relay of %s failed: %s", target.kind, type(error).__name__)
                self.locator.invalidate()
                return _json_error(502, "The TV add-on could not be reached.", "unreachable")
        return _json_error(502, "The TV add-on refused the relay.")

    async def _async_exchange(
        self,
        request: web.Request,
        session: TvSession,
        target: RelayTarget,
        body: bytes | None,
        located: AddonEndpoint,
        prefix: str,
    ) -> web.StreamResponse:
        # `prefix`: the one the request came in on, which the links in the
        # answer keep (the media id's for a native player's playlists).
        async with self._client_session().request(
            "POST" if body is not None else "GET",
            URL(f"{located.base_url}{target.path}", encoded=True),
            headers=upstream_headers(located.token, licence=body is not None),
            data=body,
            timeout=_timeout_for(target.kind),
            # The add-on never redirects; if it did, the page would not follow.
            allow_redirects=False,
        ) as upstream:
            if upstream.status in (401, 403):
                raise _Refused
            if 300 <= upstream.status < 400:
                return _json_error(502, "The TV add-on answered with a redirect.")
            if target.kind == "hls":
                # An error status has no body worth passing on, as for a segment.
                kind = _hls_answer_kind(upstream.headers.get("Content-Type")) if upstream.status == 200 else "media"
                if kind is None:
                    return _json_error(502, "The TV add-on answered neither a playlist nor media.")
                target = RelayTarget(kind, target.path)
            if target.kind == "media":
                return await self._async_stream(request, upstream)
            if upstream.status != 200:
                # The add-on's error bodies can name internal addresses; the
                # status says enough.
                status = upstream.status if 400 <= upstream.status < 600 else 502
                return _json_error(status, f"The TV add-on answered HTTP {upstream.status}.")
            if target.kind == "licence":
                licence = await _async_read_limited(upstream.content, MAX_LICENCE_ANSWER_BYTES)
                if licence is None:
                    return _json_error(502, "The licence answer is too large.")
                return web.Response(body=licence, content_type="application/octet-stream", headers=NO_STORE)
            document = await _async_read_limited(upstream.content, MAX_DOCUMENT_BYTES)
            if document is None:
                return _json_error(502, "The TV add-on's answer is too large.")
            if target.kind == "dash":
                for segment_prefix in segment_prefixes(document):
                    session.remember_segment_prefix(segment_prefix)
            return web.Response(
                body=rewrite_document(document, prefix),
                content_type=_document_type(target.kind),
                headers=NO_STORE,
            )

    @staticmethod
    async def _async_stream(request: web.Request, upstream: aiohttp.ClientResponse) -> web.StreamResponse:
        """A segment, passed on chunk by chunk as the add-on sends it."""
        if upstream.status != 200:
            # 410 asks the player to fetch the manifest again; 404 and 5xx are
            # the add-on's own failures. None has a body the player needs.
            status = upstream.status if 200 <= upstream.status < 600 else 502
            return web.Response(status=status, headers=NO_STORE)
        response = web.StreamResponse(status=200, headers=NO_STORE)
        response.content_type = _media_type(upstream.headers.get("Content-Type"))
        length = upstream.headers.get("Content-Length", "")
        if length.isdigit():
            response.content_length = int(length)
        await response.prepare(request)
        try:
            async for chunk in upstream.content.iter_chunked(CHUNK_BYTES):
                await response.write(chunk)
        except (aiohttp.ClientError, asyncio.TimeoutError, ConnectionResetError) as error:
            # Started answers cannot become errors any more: the connection is
            # closed so the player sees a short segment and asks again.
            _LOGGER.debug("TV relay of a segment stopped: %s", type(error).__name__)
            response.force_close()
        return response
