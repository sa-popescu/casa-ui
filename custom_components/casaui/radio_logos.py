"""Station logos for the Casa UI radio, served as small inline images.

The dashboard's Content Security Policy only lets images come from Home
Assistant itself or from data: URIs, so a logo on a radio's own website can
never load in the browser. Home Assistant fetches each logo instead, shrinks
it to a 96 px WebP and hands it over inside the station list as a data: URI.

Where a logo comes from, in order: the image Music Assistant has for the
station, then the favicon of its Radio Browser entry, then of any Radio
Browser entry with the same name. Stations with none get a monogram in the
dashboard. Logos are kept on disk (a few kilobytes each), so after the first
fill a restart does not fetch them again.

Favicon URLs are community-edited Radio Browser data, so every request goes
through public_http's session: public internet addresses only, and at most
three redirects, each checked like the first request.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import logging
import re
import time
from pathlib import Path
from collections.abc import Awaitable, Callable
from typing import Any
from urllib.parse import quote, urlencode

import aiohttp

from homeassistant.core import HomeAssistant

from .public_http import PublicSession, UnsafeUrlError

_LOGGER = logging.getLogger(__name__)

LOGO_SIZE = 96
# A source this large is good enough; a smaller one (a 16 px favicon) is kept
# only until a better one turns up among the other candidates.
GOOD_ENOUGH_SOURCE = 64
MAX_LOGO_BYTES = 1_500_000
# The byte cap above does not bound memory: a highly compressible PNG of
# 170 megapixels fits in 1.5 MB and decodes to about 700 MB, enough to kill
# Home Assistant on a Raspberry Pi. Decoding plus the RGBA copy costs about
# 8 bytes per pixel, so this budget keeps one logo near 34 MB and the six
# fetched in parallel near 200 MB; a 96 px logo gains nothing from more.
# Pillow's own decompression-bomb limit (89 MP warns, 179 MP raises) stays in
# force underneath; this budget is only stricter, and does not depend on the
# process-wide Image.MAX_IMAGE_PIXELS that other code could change.
MAX_SOURCE_PIXELS = 2048 * 2048
# Only the formats logos and favicons come in. Fewer decoders means fewer
# plugins whose size header could be misleading or that decode while opening.
LOGO_FORMATS = ("PNG", "JPEG", "GIF", "WEBP", "ICO", "BMP")
ICO_SIGNATURE = b"\x00\x00\x01\x00"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
# A station whose logo could not be found is tried again after this long.
MISSING_RETRY_SECONDS = 24 * 3600
FETCH_TIMEOUT = aiohttp.ClientTimeout(total=10)
PARALLEL_FETCHES = 6
RADIO_BROWSER = "https://all.api.radio-browser.info/json/stations"
# In the URL rather than as request parameters: a redirect replaces the URL.
RADIO_BROWSER_QUERY = urlencode({"hidebroken": "true", "order": "clickcount", "reverse": "true", "limit": "10"})
USER_AGENT = "Mozilla/5.0 (compatible; CasaUI radio logos)"


def _ico_frames_within_budget(raw: bytes) -> bool:
    """Whether every frame of an .ico stays within MAX_SOURCE_PIXELS.

    Pillow decodes an .ico's first frame inside Image.open, before a size can
    be checked, and a PNG frame can be far larger than the 256 px at most that
    the icon directory declares. So the real size of each frame is read here
    from the raw bytes, before Pillow sees the file. A directory or frame
    header cut short counts as over budget: Pillow could not read it anyway.
    """
    if len(raw) < 6:
        return False
    frame_count = int.from_bytes(raw[4:6], "little")
    for index in range(frame_count):
        entry = 6 + 16 * index
        if entry + 16 > len(raw):
            return False
        offset = int.from_bytes(raw[entry + 12 : entry + 16], "little")
        header = raw[offset : offset + 24]
        if header[:8] == PNG_SIGNATURE:
            # The IHDR chunk always comes first: its width and height follow
            # the signature, the chunk length and the chunk type.
            if len(header) < 24:
                return False
            width = int.from_bytes(header[16:20], "big")
            height = int.from_bytes(header[20:24], "big")
        else:
            # A DIB frame: BITMAPCOREHEADER (12 bytes, 16-bit sizes) or a
            # later BITMAPINFOHEADER (signed 32-bit sizes). Its height counts
            # the colour image and the transparency mask stacked together.
            if len(header) < 12:
                return False
            if int.from_bytes(header[0:4], "little") == 12:
                width = int.from_bytes(header[4:6], "little")
                height = int.from_bytes(header[6:8], "little")
            else:
                width = abs(int.from_bytes(header[4:8], "little", signed=True))
                height = abs(int.from_bytes(header[8:12], "little", signed=True))
            height //= 2
        if width * height > MAX_SOURCE_PIXELS:
            return False
    return True


def _render_logo(raw: bytes) -> tuple[bytes, int] | None:
    """Square, transparent-padded 96 px WebP and the source's size in pixels;
    None for what Pillow cannot read or what is too large to decode safely."""
    from PIL import Image  # Home Assistant ships Pillow; imported where it runs

    if raw[:4] == ICO_SIGNATURE and not _ico_frames_within_budget(raw):
        _LOGGER.debug("Logo skipped: an icon frame exceeds %s pixels", MAX_SOURCE_PIXELS)
        return None
    try:
        # Image.open reads only the header (the .ico case is checked above),
        # so the size can be judged before any pixels are decoded.
        with Image.open(io.BytesIO(raw), formats=LOGO_FORMATS) as source:
            # An .ico holds several sizes; take the largest.
            if getattr(source, "format", None) == "ICO" and hasattr(source, "ico"):
                sizes = sorted(source.ico.sizes(), key=lambda size: size[0] * size[1])
                if sizes:
                    source.size = sizes[-1]
            original_size = max(source.size)
            # A JPEG can decode straight at 1/2, 1/4 or 1/8 scale, which cuts
            # its memory by up to 64 times; other formats ignore this. Twice
            # the logo size keeps the final downscale sharp.
            drafted = source.draft(None, (LOGO_SIZE * 2, LOGO_SIZE * 2)) is not None
            if source.width * source.height > MAX_SOURCE_PIXELS:
                _LOGGER.debug(
                    "Logo skipped: %sx%s exceeds %s pixels", source.width, source.height, MAX_SOURCE_PIXELS
                )
                return None
            image = source.convert("RGBA")
    except Exception:  # noqa: BLE001 - any unreadable file just has no logo
        return None
    # Candidates are ranked by the size of the source itself, not by the size
    # a JPEG was decoded at.
    source_size = original_size if drafted else max(image.width, image.height)
    # Scaled to fill the square either way: a small favicon is enlarged,
    # which is softer but reads, where a 16 px mark in a 96 px tile did not.
    scale = LOGO_SIZE / max(image.width, image.height)
    image = image.resize(
        (max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.Resampling.LANCZOS
    )
    canvas = Image.new("RGBA", (LOGO_SIZE, LOGO_SIZE), (0, 0, 0, 0))
    canvas.paste(image, ((LOGO_SIZE - image.width) // 2, (LOGO_SIZE - image.height) // 2), image)
    output = io.BytesIO()
    canvas.save(output, format="WEBP", quality=85, method=4)
    return output.getvalue(), source_size


class RadioLogoCache:
    """Logos by station URI, filled in the background and kept on disk."""

    def __init__(
        self,
        hass: HomeAssistant,
        session: PublicSession,
        radio_browser_ids: Callable[[str], Awaitable[list[str]]],
    ) -> None:
        self._hass = hass
        # Shared with the stream relay; it can only reach the public internet.
        self._session = session
        # The station's own Radio Browser entries, from Music Assistant.
        self._radio_browser_ids = radio_browser_ids
        self._directory = Path(hass.config.path(".storage", "casaui_radio_logos"))
        self._logos: dict[str, str] = {}
        self._missing: dict[str, float] = {}
        self._loaded_from_disk = False
        self._fill_task: asyncio.Task | None = None

    @staticmethod
    def _file_name(uri: str) -> str:
        return hashlib.sha1(uri.encode()).hexdigest() + ".webp"

    def _read_disk(self) -> dict[str, bytes]:
        if not self._directory.is_dir():
            return {}
        return {path.name: path.read_bytes() for path in self._directory.glob("*.webp")}

    def _write_disk(self, name: str, data: bytes) -> None:
        self._directory.mkdir(parents=True, exist_ok=True)
        (self._directory / name).write_bytes(data)

    async def async_logos(self, stations: list[dict[str, Any]]) -> tuple[dict[str, str], int]:
        """The logos known now, and how many are still being looked up."""
        if not self._loaded_from_disk:
            self._loaded_from_disk = True
            try:
                on_disk = await self._hass.async_add_executor_job(self._read_disk)
            except OSError as error:
                _LOGGER.warning("Radio logos on disk could not be read: %s", error)
                on_disk = {}
            for station in stations:
                data = on_disk.get(self._file_name(station["uri"]))
                if data:
                    self._logos[station["uri"]] = "data:image/webp;base64," + base64.b64encode(data).decode()

        now = time.monotonic()
        wanted = [
            station
            for station in stations
            if station["uri"] not in self._logos and self._missing.get(station["uri"], 0) <= now
        ]
        if wanted and (self._fill_task is None or self._fill_task.done()):
            self._fill_task = self._hass.async_create_background_task(
                self._async_fill(wanted), "casaui radio logos"
            )
        pending = len(wanted) if self._fill_task and not self._fill_task.done() else 0
        return dict(self._logos), pending

    async def _async_fill(self, stations: list[dict[str, Any]]) -> None:
        limit = asyncio.Semaphore(PARALLEL_FETCHES)

        async def one(station: dict[str, Any]) -> None:
            async with limit:
                try:
                    data = await self._async_find_logo(station)
                except Exception as error:  # noqa: BLE001 - one logo never stops the rest
                    _LOGGER.debug("Logo for %s failed: %s", station.get("name"), error)
                    data = None
            uri = station["uri"]
            if data is None:
                self._missing[uri] = time.monotonic() + MISSING_RETRY_SECONDS
                return
            self._logos[uri] = "data:image/webp;base64," + base64.b64encode(data).decode()
            try:
                await self._hass.async_add_executor_job(self._write_disk, self._file_name(uri), data)
            except OSError as error:
                _LOGGER.warning("Radio logo could not be stored: %s", error)

        await asyncio.gather(*(one(station) for station in stations))

    async def _async_find_logo(self, station: dict[str, Any]) -> bytes | None:
        best: tuple[bytes, int] | None = None
        for url in await self._async_candidate_urls(station):
            raw = await self._async_download(url)
            if not raw:
                continue
            rendered = await self._hass.async_add_executor_job(_render_logo, raw)
            if rendered and (best is None or rendered[1] > best[1]):
                best = rendered
            if best and best[1] >= GOOD_ENOUGH_SOURCE:
                break
        return best[0] if best else None

    async def _async_candidate_urls(self, station: dict[str, Any]) -> list[str]:
        urls: list[str] = []
        image = station.get("source_image")
        if isinstance(image, str) and image.startswith(("http://", "https://")):
            urls.append(image)
        try:
            uuids = await self._radio_browser_ids(station["uri"])
        except Exception:  # noqa: BLE001 - the name search below still runs
            uuids = []
        for uuid in uuids:
            urls.extend(await self._async_radio_browser_favicons(f"{RADIO_BROWSER}/byuuid/{uuid}", None))
        urls.extend(
            await self._async_radio_browser_favicons(
                f"{RADIO_BROWSER}/byname/{quote(station['name'], safe='')}", station["name"]
            )
        )
        seen: set[str] = set()
        return [url for url in urls if not (url in seen or seen.add(url))]

    async def _async_radio_browser_favicons(self, url: str, exact_name: str | None) -> list[str]:
        try:
            async with self._session.async_get(
                f"{url}?{RADIO_BROWSER_QUERY}",
                headers={"User-Agent": USER_AGENT},
                timeout=FETCH_TIMEOUT,
            ) as response:
                if response.status != 200:
                    return []
                stations = await response.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, UnsafeUrlError):
            return []
        favicons: list[str] = []
        for entry in stations if isinstance(stations, list) else []:
            if exact_name and str(entry.get("name", "")).strip().casefold() != exact_name.casefold():
                continue
            favicon = entry.get("favicon")
            if isinstance(favicon, str) and re.match(r"https?://", favicon):
                favicons.append(favicon)
        return favicons

    async def _async_download(self, url: str) -> bytes | None:
        try:
            async with self._session.async_get(url, headers={"User-Agent": USER_AGENT}, timeout=FETCH_TIMEOUT) as response:
                if response.status != 200:
                    return None
                content_type = response.headers.get("Content-Type", "").lower()
                if content_type and not content_type.startswith(("image/", "application/octet-stream")):
                    return None
                # read(n) returns whatever has arrived, not n bytes: a larger
                # logo came back cut after its first chunk and Pillow refused it.
                chunks: list[bytes] = []
                size = 0
                async for chunk in response.content.iter_chunked(64 * 1024):
                    size += len(chunk)
                    if size > MAX_LOGO_BYTES:
                        return None
                    chunks.append(chunk)
        except (aiohttp.ClientError, asyncio.TimeoutError):
            return None
        except UnsafeUrlError as error:
            # A LAN address, or a redirect to one: this candidate has no logo.
            _LOGGER.debug("Logo %s refused: %s", url, error)
            return None
        raw = b"".join(chunks)
        return raw if raw else None
