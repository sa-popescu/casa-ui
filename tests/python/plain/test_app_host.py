"""Casa UI's own address (app_host.py): which requests go to the installed app.

On a hostname that belongs to Casa UI a browser's page load lands on the app;
the API, the sign-in endpoints the app calls, frames and files pass through.
"""

from __future__ import annotations

import pytest

pytest.importorskip("aiohttp")
from aiohttp.test_utils import make_mocked_request  # noqa: E402

from casaui_plain.app_host import app_redirect_for, invalid_hostnames, parse_hostnames  # noqa: E402

HOSTS = frozenset({"casaui.bluemouse.cc"})
PAGE = {"Sec-Fetch-Dest": "document", "Accept": "text/html"}


def request(path: str, host: str = "casaui.bluemouse.cc", headers: dict[str, str] | None = None, method: str = "GET"):
    return make_mocked_request(method, path, headers={"Host": host, **(PAGE if headers is None else headers)})


def test_names_are_read_from_what_people_write() -> None:
    assert parse_hostnames("https://CasaUI.bluemouse.cc/, casa.example.com:443 casaui.bluemouse.cc") == [
        "casaui.bluemouse.cc",
        "casa.example.com",
    ]
    assert parse_hostnames("") == []
    assert invalid_hostnames("casaui.bluemouse.cc, not a host!") == ["not", "a", "host!"]


@pytest.mark.parametrize("path", ["/", "/lovelace/0", "/config/integrations", "/auth/authorize?client_id=x", "/history"])
def test_a_page_of_home_assistant_on_the_app_address_opens_the_app(path: str) -> None:
    assert app_redirect_for(request(path), HOSTS) == "/casaui_app/"


@pytest.mark.parametrize(
    "path",
    [
        "/casaui_app/",
        "/casaui_app",
        "/casaui_app/rooms",
        "/api/websocket",
        "/auth/token",
        "/auth/login_flow",
        "/auth/providers",
        "/local/x.png",
    ],
)
def test_what_the_app_needs_passes_through(path: str) -> None:
    assert app_redirect_for(request(path), HOSTS) is None


def test_home_assistant_own_address_is_left_alone() -> None:
    assert app_redirect_for(request("/", host="ha.bluemouse.cc"), HOSTS) is None
    assert app_redirect_for(request("/", host="casaui.bluemouse.cc:443"), HOSTS) == "/casaui_app/"


def test_frames_scripts_and_writes_pass_through() -> None:
    assert app_redirect_for(request("/config/automation", headers={"Sec-Fetch-Dest": "iframe"}), HOSTS) is None
    assert app_redirect_for(request("/frontend_latest/app.js", headers={"Sec-Fetch-Dest": "script"}), HOSTS) is None
    assert app_redirect_for(request("/", method="POST"), HOSTS) is None
    # A client that names no destination: a page asks for HTML.
    assert app_redirect_for(request("/", headers={"Accept": "text/html"}), HOSTS) == "/casaui_app/"
    assert app_redirect_for(request("/", headers={"Accept": "application/json"}), HOSTS) is None
