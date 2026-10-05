"""The photo of the day behind the Casa UI screensaver, served by Home Assistant.

Bing publishes one photograph a day (the one Windows shows on its lock
screen). Its list of images cannot be read from a browser on another origin,
so Home Assistant reads it, downloads the day's photograph and hands it to the
dashboards from its own origin:

    /api/casaui/wallpaper/daily.jpg

* Only two addresses are ever asked for, both on www.bing.com: the list of
  images, and the photograph the list names. Nothing the browser sends takes
  part in either. The photograph's path is checked against the one shape Bing
  uses before it is fetched, and both requests go through public_http's
  session: a redirect is followed to public internet addresses only, three
  times at most.
* The view needs no sign-in: an <img> element cannot send Home Assistant's
  token, and the photograph is the same public one for everybody. It takes no
  input and answers with that photograph or with 404.
* Bing is asked a few times a day at most, however often the view is called.
  The last photograph is kept in memory and on disk, so a restart or a day
  without internet still has one to show.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from pathlib import Path

import aiohttp
from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import DOMAIN
from .public_http import PublicSession, UnsafeUrlError

_LOGGER = logging.getLogger(__name__)

WALLPAPER_URL_PATH = "/api/casaui/wallpaper/daily.jpg"
BING_ORIGIN = "https://www.bing.com"
# In the URL rather than as request parameters: a redirect replaces the URL.
BING_IMAGE_LIST = f"{BING_ORIGIN}/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=en-US"
# What the list calls a photograph: "/th?id=OHR.LaDigue_EN-US1115146431".
BING_URL_BASE = re.compile(r"/th\?id=OHR\.[A-Za-z0-9_\-]{1,120}")
# Enough for a wall tablet, and a few hundred kilobytes.
IMAGE_SUFFIX = "_1920x1080.jpg"
MAX_LIST_BYTES = 100_000
MAX_IMAGE_BYTES = 4_000_000
JPEG_SIGNATURE = b"\xff\xd8\xff"
# The photograph changes once a day; this often finds the new one soon enough.
REFRESH_SECONDS = 3 * 3600
# After a failure (no internet, Bing down) the next try waits this long.
RETRY_SECONDS = 15 * 60
FETCH_TIMEOUT = aiohttp.ClientTimeout(total=20)
USER_AGENT = "Mozilla/5.0 (compatible; CasaUI wallpaper)"


class WallpaperError(Exception):
    """Bing's answer was not what the screensaver can use."""


def photo_url(image_list: object) -> tuple[str, str]:
    """The day's photograph in Bing's list: (what Bing calls it, its address)."""
    if not isinstance(image_list, dict):
        raise WallpaperError("The list of images is not an object.")
    images = image_list.get("images")
    first = images[0] if isinstance(images, list) and images else None
    url_base = first.get("urlbase") if isinstance(first, dict) else None
    if not isinstance(url_base, str) or not BING_URL_BASE.fullmatch(url_base):
        raise WallpaperError("The list of images names no photograph.")
    return url_base, f"{BING_ORIGIN}{url_base}{IMAGE_SUFFIX}"


class DailyWallpaper:
    """The last photograph of the day, refreshed from Bing a few times a day."""

    def __init__(self, hass: HomeAssistant, session: PublicSession) -> None:
        self._hass = hass
        self._session = session
        self._path = Path(hass.config.path(".storage", "casaui_wallpaper.jpg"))
        self._image: bytes | None = None
        # What Bing calls the photograph in memory; None for one read from disk.
        self._source: str | None = None
        self._disk_read = False
        self._next_check = 0.0
        self._lock = asyncio.Lock()
        self._refresh_task: asyncio.Task[None] | None = None

    async def async_image(self) -> bytes | None:
        """The photograph to show now, or None when there has never been one."""
        if not self._disk_read:
            async with self._lock:
                if not self._disk_read:
                    self._image = await self._hass.async_add_executor_job(self._read_from_disk)
                    self._disk_read = True
        if time.monotonic() >= self._next_check:
            if self._image is None:
                # Nothing to show yet: this caller waits for the first one.
                await self._async_refresh()
            elif self._refresh_task is None or self._refresh_task.done():
                # Yesterday's is shown meanwhile; nobody waits for Bing.
                self._refresh_task = self._hass.async_create_background_task(
                    self._async_refresh(), "casaui_wallpaper_refresh"
                )
        return self._image

    async def _async_refresh(self) -> None:
        async with self._lock:
            if time.monotonic() < self._next_check:
                return
            try:
                await self._async_fetch()
            except (aiohttp.ClientError, asyncio.TimeoutError, UnsafeUrlError, WallpaperError, ValueError) as error:
                self._next_check = time.monotonic() + RETRY_SECONDS
                _LOGGER.info("The photo of the day could not be refreshed: %s", error or type(error).__name__)
                return
            self._next_check = time.monotonic() + REFRESH_SECONDS

    async def _async_fetch(self) -> None:
        headers = {"User-Agent": USER_AGENT}
        async with self._session.async_get(BING_IMAGE_LIST, headers=headers, timeout=FETCH_TIMEOUT) as response:
            response.raise_for_status()
            listing = await _read_capped(response, MAX_LIST_BYTES)
        source, url = photo_url(json.loads(listing))
        if source == self._source and self._image is not None:
            return
        async with self._session.async_get(url, headers=headers, timeout=FETCH_TIMEOUT) as response:
            response.raise_for_status()
            image = await _read_capped(response, MAX_IMAGE_BYTES)
        if not image.startswith(JPEG_SIGNATURE):
            raise WallpaperError("The photograph is not a JPEG.")
        self._image = image
        self._source = source
        await self._hass.async_add_executor_job(self._write_to_disk, image)

    def _read_from_disk(self) -> bytes | None:
        try:
            image = self._path.read_bytes()
        except OSError:
            return None
        return image if image.startswith(JPEG_SIGNATURE) and len(image) <= MAX_IMAGE_BYTES else None

    def _write_to_disk(self, image: bytes) -> None:
        # Written beside the file and moved over it, so a reader never sees half.
        temporary = self._path.with_suffix(".tmp")
        try:
            temporary.write_bytes(image)
            temporary.replace(self._path)
        except OSError as error:
            _LOGGER.warning("The photo of the day could not be kept on disk: %s", error)


async def _read_capped(response: aiohttp.ClientResponse, limit: int) -> bytes:
    """The whole body, refused once it is larger than the limit."""
    chunks: list[bytes] = []
    size = 0
    async for chunk in response.content.iter_chunked(65536):
        size += len(chunk)
        if size > limit:
            raise WallpaperError("The answer is larger than expected.")
        chunks.append(chunk)
    return b"".join(chunks)


class WallpaperView(HomeAssistantView):
    """Hands the screensaver the photo of the day."""

    url = WALLPAPER_URL_PATH
    name = "api:casaui:wallpaper"
    # A public photograph, the same for everybody; see the module docstring.
    requires_auth = False

    def __init__(self, wallpaper: DailyWallpaper) -> None:
        self._wallpaper = wallpaper

    async def get(self, request: web.Request) -> web.Response:
        image = await self._wallpaper.async_image()
        if image is None:
            return web.Response(status=404)
        return web.Response(
            body=image,
            content_type="image/jpeg",
            headers={
                "Cache-Control": "public, max-age=3600",
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'",
            },
        )


def async_register_wallpaper(hass: HomeAssistant) -> None:
    """Register the photo of the day's view, once per start."""
    wallpaper = DailyWallpaper(hass, PublicSession(hass))
    hass.data.setdefault(DOMAIN, {})["wallpaper"] = wallpaper
    hass.http.register_view(WallpaperView(wallpaper))
