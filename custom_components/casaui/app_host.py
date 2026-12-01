"""Casa UI's own address: a hostname that opens the installed app, never Home Assistant.

Home Assistant answers every address it is reached at with its own frontend
at /. An administrator can name hostnames that belong to Casa UI instead
(CONF_APP_HOSTNAMES, for example casaui.bluemouse.cc on the same Cloudflare
tunnel as Home Assistant's own). A browser that opens a page there (a
top-level navigation: the address typed, a link, the installed app starting)
is sent to the app at APP_URL_PATH, so Home Assistant's pages and its login
page never show on that address. Everything else passes untouched: the API,
the websocket, the sign-in endpoints the app calls, files, and Home
Assistant's pages loaded inside a frame (Casa UI's fallback pages).

aiohttp only takes a middleware before the server starts, and Home
Assistant usually starts its server before custom integrations are set up.
So the redirect is also put in front of the handlers of the pages Home
Assistant answers with its frontend: its index ("/" and every panel) and its
login page (/auth/authorize). Home Assistant keeps its router open after the
start, and those routes are looked up again on every setup, so this works
whenever the integration loads. The hostnames are read at every request, so
changing them applies at once.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
import functools
import logging
import re
from typing import Any

from aiohttp import hdrs, web

from .const import APP_URL_PATH, DOMAIN

_LOGGER = logging.getLogger(__name__)

DATA_APP_HOSTNAMES = "app_hostnames"
# A DNS name: labels of letters, digits and hyphens.
_HOSTNAME = re.compile(r"^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$")
# Never sent to the app, even as a page: what the app itself and Home
# Assistant's clients need on the same address.
_PASS_THROUGH = (
    f"{APP_URL_PATH}/",
    "/api/",
    "/auth/token",
    "/auth/login_flow",
    "/auth/providers",
    "/auth/revoke",
    "/local/",
    "/media/",
    "/.well-known/",
)


def parse_hostnames(value: Any) -> list[str]:
    """The valid hostnames in a comma, space or newline separated text (or a list), lower case, once each."""
    items: Iterable[Any] = value if isinstance(value, (list, tuple)) else re.split(r"[\s,;]+", str(value or ""))
    found: list[str] = []
    for item in items:
        name = str(item).strip().lower().rstrip(".")
        if name.startswith(("http://", "https://")):
            name = name.split("://", 1)[1].split("/", 1)[0]
        name = name.split(":", 1)[0]
        if name and _HOSTNAME.match(name) and name not in found:
            found.append(name)
    return found


def invalid_hostnames(value: Any) -> list[str]:
    """The parts of `value` that are not hostnames, for the options form."""
    items = value if isinstance(value, (list, tuple)) else re.split(r"[\s,;]+", str(value or ""))
    return [str(item) for item in items if str(item).strip() and not parse_hostnames([item])]


def is_page_request(request: web.BaseRequest) -> bool:
    """A top-level page load in a browser, not a frame, a script or a fetch."""
    if request.method != "GET":
        return False
    destination = request.headers.get("Sec-Fetch-Dest")
    if destination is not None:
        return destination == "document"
    # A browser too old to say: a page asks for HTML first.
    return "text/html" in request.headers.get(hdrs.ACCEPT, "")


def app_redirect_for(request: web.BaseRequest, hostnames: Iterable[str]) -> str | None:
    """Where to send this request instead, or None to let Home Assistant answer it."""
    host = (request.host or "").split(":", 1)[0].lower().rstrip(".")
    if host not in hostnames or not is_page_request(request):
        return None
    path = request.path
    if path == APP_URL_PATH or any(path.startswith(prefix) for prefix in _PASS_THROUGH):
        return None
    return f"{APP_URL_PATH}/"


def _middleware(hass: Any) -> Callable[..., Awaitable[web.StreamResponse]]:
    @web.middleware
    async def casaui_app_host(
        request: web.Request, handler: Callable[[web.Request], Awaitable[web.StreamResponse]]
    ) -> web.StreamResponse:
        hostnames = hass.data.get(DOMAIN, {}).get(DATA_APP_HOSTNAMES) or ()
        if hostnames:
            target = app_redirect_for(request, hostnames)
            if target is not None:
                raise web.HTTPFound(target)
        return await handler(request)

    return casaui_app_host


def async_register_app_host(hass: Any) -> bool:
    """Adds the redirect to Home Assistant's web server; False once it has started."""
    try:
        hass.http.app.middlewares.append(_middleware(hass))
    except (RuntimeError, AttributeError) as err:
        # A frozen app (the server already runs, after a reload of the entry
        # or an install without a restart): the next start adds it.
        _LOGGER.info("Casa UI's own address applies after Home Assistant's next start (%s)", err)
        return False
    return True


# The pages Home Assistant answers with its own frontend, login or onboarding.
FRONTEND_PAGE_PATHS = ("/", "/auth/authorize", "/onboarding.html")
_WRAPPED = "_casaui_app_host"


def _guard(hass: Any, handler: Callable[..., Awaitable[web.StreamResponse]]) -> Callable[..., Awaitable[web.StreamResponse]]:
    @functools.wraps(handler)
    async def guarded(request: web.Request) -> web.StreamResponse:
        hostnames = hass.data.get(DOMAIN, {}).get(DATA_APP_HOSTNAMES) or ()
        if hostnames:
            target = app_redirect_for(request, hostnames)
            if target is not None:
                raise web.HTTPFound(target)
        return await handler(request)

    setattr(guarded, _WRAPPED, True)
    return guarded


def guard_frontend_pages(hass: Any) -> int:
    """Puts the redirect in front of Home Assistant's own page routes; how many it guarded now.

    Safe to call again: a route already guarded is left as it is.
    """
    guarded = 0
    try:
        resources = list(hass.http.app.router.resources())
    except AttributeError:
        return 0
    for resource in resources:
        if getattr(resource, "canonical", None) not in FRONTEND_PAGE_PATHS:
            continue
        try:
            routes = list(resource)
        except TypeError:
            continue
        for route in routes:
            handler = getattr(route, "_handler", None)
            if handler is None or getattr(handler, _WRAPPED, False):
                continue
            route._handler = _guard(hass, handler)  # noqa: SLF001 - aiohttp has no public way
            guarded += 1
    return guarded


def set_app_hostnames(hass: Any, value: Any) -> None:
    hass.data.setdefault(DOMAIN, {})[DATA_APP_HOSTNAMES] = frozenset(parse_hostnames(value))
