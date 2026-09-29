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
from urllib.parse import quote

import aiohttp

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

_LOGGER = logging.getLogger(__name__)

LOGO_SIZE = 96
# A source this large is good enough; a smaller one (a 16 px favicon) is kept
# only until a better one turns up among the other candidates.
GOOD_ENOUGH_SOURCE = 64
MAX_LOGO_BYTES = 1_500_000
# A station whose logo could not be found is tried again after this long.
MISSING_RETRY_SECONDS = 24 * 3600
FETCH_TIMEOUT = aiohttp.ClientTimeout(total=10)
PARALLEL_FETCHES = 6
RADIO_BROWSER = "https://all.api.radio-browser.info/json/stations"
USER_AGENT = "Mozilla/5.0 (compatible; CasaUI radio logos)"


def _render_logo(raw: bytes) -> tuple[bytes, int] | None:
    """Square, transparent-padded 96 px WebP and the source's size in pixels;
    None for what Pillow cannot read."""
    from PIL import Image  # Home Assistant ships Pillow; imported where it runs

    try:
        with Image.open(io.BytesIO(raw)) as source:
            # An .ico holds several sizes; take the largest.
            if getattr(source, "format", None) == "ICO" and hasattr(source, "ico"):
                sizes = sorted(source.ico.sizes(), key=lambda size: size[0] * size[1])
                if sizes:
                    source.size = sizes[-1]
            image = source.convert("RGBA")
    except Exception:  # noqa: BLE001 - any unreadable file just has no logo
        return None
    source_size = max(image.width, image.height)
    # Scaled to fill the square either way: a small favicon is enlarged,
    # which is softer but reads, where a 16 px mark in a 96 px tile did not.
    scale = LOGO_SIZE / source_size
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
        radio_browser_ids: Callable[[str], Awaitable[list[str]]],
    ) -> None:
        self._hass = hass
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
        session = async_get_clientsession(self._hass)
        try:
            async with session.get(
                url,
                params={"hidebroken": "true", "order": "clickcount", "reverse": "true", "limit": "10"},
                headers={"User-Agent": USER_AGENT},
                timeout=FETCH_TIMEOUT,
            ) as response:
                if response.status != 200:
                    return []
                stations = await response.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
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
        session = async_get_clientsession(self._hass)
        try:
            async with session.get(url, headers={"User-Agent": USER_AGENT}, timeout=FETCH_TIMEOUT) as response:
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
        raw = b"".join(chunks)
        return raw if raw else None
