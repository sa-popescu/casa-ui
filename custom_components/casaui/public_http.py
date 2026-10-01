"""HTTP requests to addresses that come from untrusted data, kept off the LAN.

Station stream URLs and logo URLs come partly from Radio Browser, whose
entries anyone can edit. Fetched naively, one of them (or a redirect it
answers with) could make Home Assistant call a device on the local network.
Everything here makes sure a request only ever reaches the public internet:

* PublicSession is an aiohttp session whose resolver refuses any name with
  an address that is private, loopback, link-local, unspecified, multicast
  or reserved (IPv4 and IPv6). The connector connects to exactly the
  addresses the resolver returned, so a DNS answer cannot change between the
  check and the connection.
* check_url refuses IP addresses written in the URL itself, which aiohttp
  never passes to a resolver.
* Redirects are never followed by aiohttp: callers follow at most
  MAX_REDIRECTS themselves, and every hop goes through the same checks.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import ipaddress
import socket
from typing import Any
from urllib.parse import SplitResult, urljoin, urlsplit

import aiohttp
from aiohttp.abc import AbstractResolver

from homeassistant.const import EVENT_HOMEASSISTANT_CLOSE
from homeassistant.core import Event, HomeAssistant
from homeassistant.util.ssl import client_context

# Redirects one request may follow; every hop is checked like the first.
MAX_REDIRECTS = 3
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})
# NAT64 maps IPv4 addresses into this prefix; the IPv4 address inside is
# what gets reached, so that is the one checked.
NAT64_PREFIX = ipaddress.IPv6Network("64:ff9b::/96")

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address


class UnsafeUrlError(Exception):
    """A URL, or a redirect it answered with, may not be requested; the
    message says why."""


class BlockedAddressError(OSError):
    """A host is, or resolves to, an address that must not be reached.

    An OSError so that aiohttp's connector wraps it like any other failed
    lookup (as the os_error of a ClientConnectorError), where
    blocked_address finds it again.
    """


def ip_literal(host: str) -> IPAddress | None:
    """The address a host string spells out, or None for a name."""
    try:
        # A scope (fe80::1%eth0) only occurs on link-local addresses, which
        # are refused either way.
        return ipaddress.ip_address(host.split("%", 1)[0])
    except ValueError:
        return None


def is_public_address(address: IPAddress) -> bool:
    """Whether an address is on the public internet, not the LAN or the host."""
    if isinstance(address, ipaddress.IPv6Address):
        # An IPv4 address carried inside IPv6 reaches that IPv4 address.
        if address.ipv4_mapped is not None:
            address = address.ipv4_mapped
        elif address in NAT64_PREFIX:
            address = ipaddress.IPv4Address(int(address) & 0xFFFFFFFF)
    return not (
        address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_unspecified
        or address.is_multicast
        or address.is_reserved
        # Also the shared 100.64.0.0/10 range of carrier-grade NAT and
        # Tailscale, which is_private leaves out but is not the internet.
        or not address.is_global
    )


async def async_public_addresses(
    host: str, port: int, family: int = socket.AF_UNSPEC
) -> list[tuple[int, str]]:
    """The addresses of a host, as (family, address), all of them public.

    Names are resolved with the event loop's getaddrinfo, which runs in the
    loop's executor and never blocks it. A host with any address that is not
    public is refused as a whole rather than filtered: a name that mixes an
    internet and a LAN address is not a radio station or a logo server.
    """
    literal = ip_literal(host)
    if literal is not None:
        if not is_public_address(literal):
            raise BlockedAddressError(f"{host} is not a public internet address.")
        return [(socket.AF_INET6 if literal.version == 6 else socket.AF_INET, str(literal))]

    infos = await asyncio.get_running_loop().getaddrinfo(host, port, family=family, type=socket.SOCK_STREAM)
    addresses: list[tuple[int, str]] = []
    for info_family, _type, _proto, _canonical_name, socket_address in infos:
        address = ip_literal(str(socket_address[0]))
        if address is None or not is_public_address(address):
            raise BlockedAddressError(
                f"{host} resolves to {socket_address[0]}, which is not a public internet address."
            )
        if (info_family, str(address)) not in addresses:
            addresses.append((info_family, str(address)))
    if not addresses:
        raise OSError(f"{host} did not resolve to any address.")
    return addresses


def check_url(url: str) -> tuple[SplitResult, int]:
    """Parse one hop's URL, refusing what must never be requested.

    Returns the parts and the port. Names are checked when they are resolved
    (by PublicOnlyResolver, or by async_public_addresses for raw sockets); an
    IP address written in the URL bypasses every resolver, so it is checked
    here.
    """
    try:
        parts = urlsplit(url)
        # .port raises ValueError for a port that is not a number or out of range.
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError as error:
        raise UnsafeUrlError(f"The address is malformed: {error}") from error
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise UnsafeUrlError("The address is not an http(s) URL.")
    literal = ip_literal(parts.hostname)
    if literal is not None and not is_public_address(literal):
        raise UnsafeUrlError(f"The address {parts.hostname} is not on the public internet.")
    return parts, port


def redirect_target(url: str, location: str | None) -> str:
    """The absolute URL a redirect points to; checked when it is requested."""
    if not location or not location.strip():
        raise UnsafeUrlError("The server redirected without saying where.")
    # Relative locations are allowed by HTTP.
    return urljoin(url, location.strip())


def blocked_address(error: aiohttp.ClientConnectorError) -> BlockedAddressError | None:
    """The resolver's refusal behind a connection error, if that was the cause."""
    # getattr: older aiohttp releases left os_error unset on some subclasses
    # (certificate errors), where reading it raised AttributeError.
    for cause in (getattr(error, "os_error", None), error.__cause__):
        if isinstance(cause, BlockedAddressError):
            return cause
    return None


class PublicOnlyResolver(AbstractResolver):
    """PublicSession's resolver: public addresses only."""

    async def resolve(
        self, host: str, port: int = 0, family: socket.AddressFamily = socket.AF_INET
    ) -> list[dict[str, Any]]:
        return [
            {
                "hostname": host,
                "host": address,
                "port": port,
                "family": address_family,
                "proto": 0,
                "flags": socket.AI_NUMERICHOST | socket.AI_NUMERICSERV,
            }
            for address_family, address in await async_public_addresses(host, port, family)
        ]

    async def close(self) -> None:
        """Nothing to release: lookups go through the event loop."""


class PublicSession:
    """An aiohttp session that can only reach public internet addresses.

    A session of its own rather than Home Assistant's shared one, because
    the resolver belongs to a connector, and the shared session's connector
    serves every integration. Created on first use, inside the running loop,
    and closed when Home Assistant shuts down.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._session: aiohttp.ClientSession | None = None
        self._close_listener_added = False

    def get(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession(
                connector=aiohttp.TCPConnector(resolver=PublicOnlyResolver(), ssl=client_context())
            )
            if not self._close_listener_added:
                self._hass.bus.async_listen_once(EVENT_HOMEASSISTANT_CLOSE, self.async_close)
                self._close_listener_added = True
        return self._session

    async def async_close(self, _event: Event | None = None) -> None:
        if self._session is not None and not self._session.closed:
            await self._session.close()

    @asynccontextmanager
    async def async_get(self, url: str, **request_options: Any) -> AsyncIterator[aiohttp.ClientResponse]:
        """GET a URL, following at most MAX_REDIRECTS checked redirects.

        Yields the first answer that is not a redirect. Raises UnsafeUrlError
        for a refused hop or too many redirects, and aiohttp's own errors
        otherwise. Query parameters belong in the URL: a redirect replaces it.
        """
        for _ in range(MAX_REDIRECTS + 1):
            check_url(url)
            try:
                response = await self.get().get(url, allow_redirects=False, **request_options)
            except aiohttp.ClientConnectorError as error:
                blocked = blocked_address(error)
                if blocked is None:
                    raise
                raise UnsafeUrlError(str(blocked)) from error
            if response.status in REDIRECT_STATUSES:
                location = response.headers.get("Location")
                response.release()
                url = redirect_target(url, location)
                continue
            try:
                yield response
            finally:
                response.release()
            return
        raise UnsafeUrlError(f"The server redirected more than {MAX_REDIRECTS} times.")
