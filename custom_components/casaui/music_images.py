"""Artwork for the Casa UI music library, served by Home Assistant itself.

The dashboard's Content Security Policy only lets images come from Home
Assistant's own origin, data: and blob:, so an album cover cannot be loaded
from Music Assistant or a streaming service directly. Every cover the library
commands hand out is a path on Home Assistant instead:

    /api/casaui/music/image/<session>/<image id>[?size=512]

* ``<image id>`` is the opaque ``proxy_id`` Music Assistant puts on each
  image it serialises (64 hex characters). The view only serves ids a library
  answer handed out, never one made up by the browser.
* The image is fetched from Music Assistant's own ``/imageproxy`` on the
  server Home Assistant's Music Assistant integration is connected to, at one
  of two fixed sizes: the small one for lists and grids, and the large one,
  asked for with ``?size=512``, for the one cover a player shows in large. No
  other size and no other address is ever fetched: not the image's original
  URL, not anything else the browser sends.
* ``<session>`` is a random id tied to the signed-in user who received the
  answer, like the TV relay's media id: an <img> element cannot send Home
  Assistant's token. It lasts 12 hours and dies with a deleted or deactivated
  user. It only ever opens images.

Memory stays bounded: at most MAX_ISSUED_IDS ids are remembered and at most
MAX_CACHE_BYTES of image bytes are kept, oldest first out.
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
import logging
import re
import secrets
import time
from typing import Any
from urllib.parse import urlsplit

import aiohttp
from aiohttp import web

_LOGGER = logging.getLogger(__name__)

IMAGE_URL_PREFIX = "/api/casaui/music/image"
# Music Assistant's imageproxy id: sha256 hex of (provider, path).
IMAGE_ID = re.compile(r"[0-9a-f]{64}")
# secrets.token_urlsafe(32)
SESSION_ID = re.compile(r"[A-Za-z0-9_-]{43}")
# The size of every cover in a list or a grid (one of the sizes Music Assistant
# accepts): a grid tile is at most about 170 CSS pixels, so this is sharp on
# most screens.
IMAGE_SIZE = 256
# The cover a player shows in large (Media, the screensaver): up to about 320
# CSS pixels, on screens that draw two device pixels for each.
LARGE_IMAGE_SIZE = 512
IMAGE_SIZES = (IMAGE_SIZE, LARGE_IMAGE_SIZE)
SESSION_TTL_SECONDS = 12 * 3600
# A session with less than this left is not handed out again: a page loaded
# now keeps working for at least this long.
SESSION_REISSUE_MARGIN_SECONDS = 3600
MAX_SESSIONS = 200
MAX_ISSUED_IDS = 5000
MAX_CACHE_BYTES = 8 * 1024 * 1024
MAX_IMAGE_BYTES = 1_500_000
# A cover Music Assistant could not give is not asked for again this soon.
MISSING_RETRY_SECONDS = 600
MAX_MISSING = 2000
PARALLEL_FETCHES = 4
FETCH_TIMEOUT = aiohttp.ClientTimeout(total=15)

# What the browser is told it receives: decided by the bytes, never by the
# upstream Content-Type. SVG is refused (it can carry script).
_SIGNATURES: tuple[tuple[bytes, int, str], ...] = (
    (b"\xff\xd8\xff", 0, "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", 0, "image/png"),
    (b"GIF87a", 0, "image/gif"),
    (b"GIF89a", 0, "image/gif"),
)


def sniff_image_type(data: bytes) -> str | None:
    """The image type of these bytes, or None when they are no image we serve."""
    for signature, offset, content_type in _SIGNATURES:
        if data[offset : offset + len(signature)] == signature:
            return content_type
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def imageproxy_base(server_url: Any) -> str | None:
    """scheme://host[:port] of the Music Assistant server, or None.

    The integration connects to e.g. http://<add-on host>:8094; the imageproxy
    is served on the same web server. Only the scheme and the host are kept.
    """
    if not isinstance(server_url, str) or not server_url:
        return None
    try:
        parts = urlsplit(server_url.strip())
    except ValueError:
        return None
    scheme = {"ws": "http", "wss": "https"}.get(parts.scheme, parts.scheme)
    if scheme not in ("http", "https") or not parts.netloc or "@" in parts.netloc:
        return None
    return f"{scheme}://{parts.netloc}"


def image_size_of(value: str | None) -> int | None:
    """The size a request asks for: the small one unless it names the large
    one, and None for anything else (which is then not served)."""
    if value is None:
        return IMAGE_SIZE
    return LARGE_IMAGE_SIZE if value == str(LARGE_IMAGE_SIZE) else None


def image_id_of(image: Any) -> str | None:
    """The imageproxy id of a Music Assistant MediaItemImage, when it has one."""
    proxy_id = getattr(image, "proxy_id", None)
    if isinstance(proxy_id, str) and IMAGE_ID.fullmatch(proxy_id.lower()):
        return proxy_id.lower()
    return None


@dataclass
class _Session:
    session_id: str
    user_id: str
    expires_at: float


class MusicImageSessions:
    """Random ids that stand for a signed-in user in image paths."""

    def __init__(
        self,
        *,
        ttl_seconds: float = SESSION_TTL_SECONDS,
        max_sessions: int = MAX_SESSIONS,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._ttl = ttl_seconds
        self._max = max_sessions
        self._clock = clock
        # Insertion order is issue order: the oldest come first.
        self._sessions: OrderedDict[str, _Session] = OrderedDict()

    def session_for(self, user_id: str) -> str:
        """The user's newest session with time left, else a new one.

        An older session of the same user stays valid until it expires, so
        pages already open keep their covers.
        """
        now = self._clock()
        self._purge(now)
        for session in reversed(self._sessions.values()):
            if session.user_id == user_id and session.expires_at - now > SESSION_REISSUE_MARGIN_SECONDS:
                return session.session_id
        session = _Session(secrets.token_urlsafe(32), user_id, now + self._ttl)
        self._sessions[session.session_id] = session
        while len(self._sessions) > self._max:
            self._sessions.popitem(last=False)
        return session.session_id

    def user_for(self, session_id: str) -> str | None:
        session = self._sessions.get(session_id)
        if session is None:
            return None
        if session.expires_at <= self._clock():
            self._sessions.pop(session_id, None)
            return None
        return session.user_id

    def _purge(self, now: float) -> None:
        for session_id in [key for key, entry in self._sessions.items() if entry.expires_at <= now]:
            self._sessions.pop(session_id, None)


class MusicImageCache:
    """Covers by image id and size: which ids were handed out, and their bytes."""

    def __init__(
        self,
        fetch: Callable[[str, int], Awaitable[bytes | None]],
        *,
        max_issued: int = MAX_ISSUED_IDS,
        max_bytes: int = MAX_CACHE_BYTES,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._fetch = fetch
        self._max_issued = max_issued
        self._max_bytes = max_bytes
        self._clock = clock
        self._issued: OrderedDict[str, None] = OrderedDict()
        # Keyed by (image id, size): the two sizes of a cover are two images.
        self._images: OrderedDict[tuple[str, int], tuple[bytes, str]] = OrderedDict()
        self._bytes = 0
        self._missing: OrderedDict[tuple[str, int], float] = OrderedDict()
        self._pending: dict[tuple[str, int], asyncio.Task[tuple[bytes, str] | None]] = {}
        self._limit = asyncio.Semaphore(PARALLEL_FETCHES)

    @property
    def cached_bytes(self) -> int:
        return self._bytes

    def remember(self, image_id: str) -> None:
        """An id a library answer is about to hand out."""
        self._issued[image_id] = None
        self._issued.move_to_end(image_id)
        while len(self._issued) > self._max_issued:
            self._issued.popitem(last=False)

    def is_issued(self, image_id: str) -> bool:
        return image_id in self._issued

    async def async_get(self, image_id: str, size: int = IMAGE_SIZE) -> tuple[bytes, str] | None:
        """The cover's bytes and type, fetched once and then kept for a while."""
        key = (image_id, size)
        cached = self._images.get(key)
        if cached is not None:
            self._images.move_to_end(key)
            return cached
        retry_at = self._missing.get(key)
        if retry_at is not None and retry_at > self._clock():
            return None
        # Requests for the same cover share one fetch, which runs on its own:
        # a browser that goes away does not cancel it for the others.
        task = self._pending.get(key)
        if task is None:
            task = asyncio.get_running_loop().create_task(self._async_load(key))
            self._pending[key] = task
            task.add_done_callback(lambda done: self._finish(key, done))
        return await asyncio.shield(task)

    def _finish(self, key: tuple[str, int], task: asyncio.Task[tuple[bytes, str] | None]) -> None:
        self._pending.pop(key, None)
        if not task.cancelled() and task.exception() is not None:
            _LOGGER.debug("Music cover %s failed: %s", key[0][:12], task.exception())

    async def _async_load(self, key: tuple[str, int]) -> tuple[bytes, str] | None:
        image_id, size = key
        async with self._limit:
            data = await self._fetch(image_id, size)
        content_type = sniff_image_type(data) if data else None
        if not data or content_type is None or len(data) > MAX_IMAGE_BYTES:
            self._missing[key] = self._clock() + MISSING_RETRY_SECONDS
            self._missing.move_to_end(key)
            while len(self._missing) > MAX_MISSING:
                self._missing.popitem(last=False)
            return None
        self._missing.pop(key, None)
        self._store(key, data, content_type)
        return data, content_type

    def _store(self, key: tuple[str, int], data: bytes, content_type: str) -> None:
        if len(data) > self._max_bytes:
            return
        previous = self._images.pop(key, None)
        if previous is not None:
            self._bytes -= len(previous[0])
        self._images[key] = (data, content_type)
        self._bytes += len(data)
        while self._bytes > self._max_bytes and self._images:
            _, (evicted, _type) = self._images.popitem(last=False)
            self._bytes -= len(evicted)


async def async_fetch_from_imageproxy(
    session: aiohttp.ClientSession, base: str, image_id: str, size: int = IMAGE_SIZE
) -> bytes | None:
    """One cover from Music Assistant's imageproxy, at one of IMAGE_SIZES, or None."""
    if not IMAGE_ID.fullmatch(image_id) or size not in IMAGE_SIZES:
        return None
    url = f"{base}/imageproxy/{image_id}?size={size}&fmt=jpg"
    try:
        async with session.get(url, timeout=FETCH_TIMEOUT, allow_redirects=False) as response:
            if response.status != 200:
                return None
            chunks: list[bytes] = []
            size = 0
            async for chunk in response.content.iter_chunked(64 * 1024):
                size += len(chunk)
                if size > MAX_IMAGE_BYTES:
                    return None
                chunks.append(chunk)
    except (aiohttp.ClientError, asyncio.TimeoutError) as error:
        _LOGGER.debug("Music cover %s could not be fetched: %s", image_id[:12], error)
        return None
    return b"".join(chunks) or None


class MusicImageView:
    """Serves one handed-out cover to a live image session.

    Kept free of Home Assistant's base class here so it can be tested on its
    own; music.py registers it through a HomeAssistantView subclass.
    """

    def __init__(
        self,
        sessions: MusicImageSessions,
        cache: MusicImageCache,
        is_user_active: Callable[[str], Awaitable[bool]],
    ) -> None:
        self._sessions = sessions
        self._cache = cache
        self._is_user_active = is_user_active

    async def async_handle(self, session_id: str, image_id: str, size: str | None = None) -> web.Response:
        """`size` is the request's ?size= as sent: absent for the small cover."""
        not_found = web.Response(status=404, headers={"Cache-Control": "no-store"})
        if not SESSION_ID.fullmatch(session_id) or not IMAGE_ID.fullmatch(image_id):
            return not_found
        pixels = image_size_of(size)
        if pixels is None:
            return not_found
        user_id = self._sessions.user_for(session_id)
        if user_id is None or not self._cache.is_issued(image_id):
            return not_found
        if not await self._is_user_active(user_id):
            return not_found
        image = await self._cache.async_get(image_id, pixels)
        if image is None:
            return not_found
        data, content_type = image
        return web.Response(
            body=data,
            content_type=content_type,
            headers={
                # The path holds the session, so a cached copy is this user's.
                "Cache-Control": "private, max-age=86400",
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'",
            },
        )


def image_path(session_id: str, image_id: str) -> str:
    return f"{IMAGE_URL_PREFIX}/{session_id}/{image_id}"
