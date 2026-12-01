"""The packaged frontend: its cache key, and how its files are served.

A deploy that changes only the frontend reloads the config entry instead of
restarting Home Assistant Core (a Core restart often leaves the Zigbee dongle
hung). A reload runs async_setup_entry again but does not re-import Python,
so the ?v= cache key the panels carry is read from the deployed files at
every setup, not from the VERSION constant imported when Core started.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import logging
from pathlib import Path

from aiohttp import hdrs, web

from homeassistant.components.http import KEY_HASS, HomeAssistantView, StaticPathConfig

from .const import APP_URL_PATH, STATIC_URL_PATH, VERSION

_LOGGER = logging.getLogger(__name__)

INDEX_FILE = "index.html"
PANEL_MODULE_FILE = "ha-dashboard-builder-panel.js"
# index.html names every content-hashed chunk, so it changes whenever any
# chunk does; the panel bridge is loaded by a URL of its own.
CACHE_KEY_FILES = (INDEX_FILE, PANEL_MODULE_FILE)
CACHE_KEY_HEX_DIGITS = 12
# Vite puts each file's content hash in its name under assets/, so those can
# be cached for long. assets/vendor is for files copied under fixed names
# (MapLibre through 1.10; no build has one since).
HASHED_ASSETS_DIRECTORY = "assets"
FIXED_NAME_ASSETS_DIRECTORY = "assets/vendor"


@dataclass(frozen=True)
class FrontendBuild:
    """The deployed frontend, as read from disk at setup."""

    # The release, from the deployed manifest.json.
    version: str
    # Changes whenever index.html or the panel bridge changes.
    cache_key: str


def _deployed_version(manifest_path: Path) -> str:
    """The version in the deployed manifest.json, else the imported VERSION.

    After a frontend-only deploy VERSION can still be the release that was
    installed when Core started, since the module is not imported again.
    """
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        _LOGGER.warning("Casa UI could not read %s (%s); reporting %s", manifest_path, error, VERSION)
        return VERSION
    version = manifest.get("version") if isinstance(manifest, dict) else None
    return version if isinstance(version, str) and version else VERSION


def read_frontend_build(integration_directory: Path) -> FrontendBuild:
    """Read the deployed release and derive the frontend's cache key.

    Runs in an executor: it reads files, which would block the event loop.
    Falls back to the release version as the key, which still works but only
    changes when the version is bumped.
    """
    version = _deployed_version(integration_directory / "manifest.json")
    frontend_directory = integration_directory / "frontend"
    digest = hashlib.sha256()
    try:
        for name in CACHE_KEY_FILES:
            digest.update((frontend_directory / name).read_bytes())
    except OSError as error:
        _LOGGER.warning(
            "Casa UI could not read its frontend to version it (%s); browsers may keep "
            "an older copy until the version changes",
            error,
        )
        return FrontendBuild(version, version)
    return FrontendBuild(version, f"{version}-{digest.hexdigest()[:CACHE_KEY_HEX_DIGITS]}")


def static_path_configs(frontend_directory: Path) -> list[StaticPathConfig]:
    """The static paths that serve the frontend.

    Runs in an executor (it checks directories). The directory as a whole is
    served without cache headers, as before, and index.html is answered by
    FrontendIndexView. assets/ gets Home Assistant's long cache headers,
    except assets/vendor. aiohttp resolves the longest matching path first,
    so the nested paths take precedence over the directory's own.
    """
    configs = [StaticPathConfig(STATIC_URL_PATH, str(frontend_directory), cache_headers=False)]
    hashed_assets = frontend_directory / HASHED_ASSETS_DIRECTORY
    if hashed_assets.is_dir():
        configs.append(
            StaticPathConfig(f"{STATIC_URL_PATH}/{HASHED_ASSETS_DIRECTORY}", str(hashed_assets), cache_headers=True)
        )
        fixed_name_assets = frontend_directory / FIXED_NAME_ASSETS_DIRECTORY
        if fixed_name_assets.is_dir():
            configs.append(
                StaticPathConfig(
                    f"{STATIC_URL_PATH}/{FIXED_NAME_ASSETS_DIRECTORY}", str(fixed_name_assets), cache_headers=False
                )
            )
    return configs


class FrontendIndexView(HomeAssistantView):
    """Serves index.html with Cache-Control: no-cache.

    The panels open index.html?v=<cache key>, but an iframe that reloads
    itself keeps the URL it had, and an old ?v= must not bring back an old
    index.html naming chunks the deploy has removed. no-cache still lets the
    browser keep its copy; it only has to revalidate (a cheap 304) first.
    Unauthenticated like the static path it takes precedence over: the file
    holds no data.
    """

    url = f"{STATIC_URL_PATH}/{INDEX_FILE}"
    name = "casaui:frontend:index"
    requires_auth = False

    def __init__(self, frontend_directory: Path) -> None:
        self._index = frontend_directory / INDEX_FILE

    async def get(self, request: web.Request) -> web.FileResponse:
        # FileResponse stats and opens the file in the executor, and answers
        # 404 by itself if the file is missing.
        return web.FileResponse(self._index, headers={hdrs.CACHE_CONTROL: "no-cache"})


class FrontendAppView(HomeAssistantView):
    """The installed app: the frontend's files under /casaui_app/.

    The same build as STATIC_URL_PATH, at a path of its own so the installed
    app has its own scope (its manifest and service worker belong under it).
    One view rather than static paths: a static path at /casaui_app would
    answer /casaui_app/ itself, with a 403 for a directory.

    /casaui_app/ is index.html. The build names its files relatively
    (./assets/...), so /casaui_app without the slash is sent there, its query
    string kept. Content-hashed files under assets/ are cached for long; the
    rest (index.html, the fixed names under assets/vendor, a manifest, a
    service worker) is revalidated on every load. Only regular files inside
    the frontend directory are served, and no dotfile or dot directory.
    Unauthenticated like the panel's own files: they hold no data, and the
    app signs in to Home Assistant by itself.
    """

    url = f"{APP_URL_PATH}/{{path:.*}}"
    extra_urls = [APP_URL_PATH]
    name = "casaui:frontend:app"
    requires_auth = False

    def __init__(self, frontend_directory: Path) -> None:
        self._root = frontend_directory

    def _file(self, path: str) -> Path | None:
        """The file `path` names inside the frontend directory, or None. Blocks: run in the executor.

        A path with no file extension that names no file is one of the app's
        own pages (an address kept from an older release, or typed): it gets
        index.html, so a reload never lands on a 404.
        """
        parts = [part for part in path.split("/") if part]
        if any(part.startswith(".") or "\\" in part for part in parts):
            return None
        root = self._root.resolve()
        target = (root.joinpath(*parts) if parts else root / INDEX_FILE).resolve()
        if not target.is_relative_to(root):
            return None
        if target.is_file():
            return target
        if parts and "." not in parts[-1] and parts[0] != HASHED_ASSETS_DIRECTORY:
            index = root / INDEX_FILE
            return index if index.is_file() else None
        return None

    async def get(self, request: web.Request, path: str = "") -> web.FileResponse:
        if request.path == APP_URL_PATH:
            query = f"?{request.query_string}" if request.query_string else ""
            raise web.HTTPFound(f"{APP_URL_PATH}/{query}")
        hass = request.app[KEY_HASS]
        target = await hass.async_add_executor_job(self._file, path)
        if target is None:
            raise web.HTTPNotFound
        hashed = path.startswith(f"{HASHED_ASSETS_DIRECTORY}/") and not path.startswith(f"{FIXED_NAME_ASSETS_DIRECTORY}/")
        cache = "public, max-age=31536000, immutable" if hashed else "no-cache"
        headers = {hdrs.CACHE_CONTROL: cache}
        if target.suffix == ".webmanifest":
            # Python's mimetypes may not know the extension.
            headers[hdrs.CONTENT_TYPE] = "application/manifest+json"
        return web.FileResponse(target, headers=headers)
