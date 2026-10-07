"""The Home Assistant layer: the integration inside Home Assistant's own test fixtures.

pytest-homeassistant-custom-component brings `hass`, `hass_storage`,
`hass_ws_client`, `hass_client_no_auth`, `aioclient_mock` and the rest. This
file adds what Casa UI's tests share:

    clock            time inside devices.py that moves only when told
    stored_devices   what .storage/casaui_devices holds before the devices load
    devices          the devices' controller, registered without the config entry
    member_user      a signed-in user who is not an administrator
    member_token     that user's access token, for hass_ws_client
    integration_dir  a stand-in for custom_components/casaui on disk
    setup_casaui     sets up a Casa UI config entry, whatever comes of it
    casaui_entry     the config entry, loaded

A test takes the devices from `devices` or from the config entry, not from
both: each registers the same commands and the same view.

Needs Linux and Python 3.14 (CONTRIBUTING.md).
"""

from __future__ import annotations

# Before anything else imports it: the test plugin's config directory holds a
# package named custom_components too, and whichever is imported first is the
# one Home Assistant looks for integrations in.
import custom_components  # isort: skip

from collections.abc import AsyncGenerator, Awaitable, Callable
import json
from pathlib import Path
from typing import Any

import pytest
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
    mock_component,
)

from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.auth.models import Credentials
from homeassistant.auth.providers import homeassistant as local_auth_provider
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

import custom_components.casaui as casaui
from custom_components.casaui import devices as devices_module
from custom_components.casaui.const import DOMAIN, VERSION
from custom_components.casaui.devices import (
    STORAGE_KEY as DEVICES_STORAGE_KEY,
    STORAGE_VERSION as DEVICES_STORAGE_VERSION,
    DevicesController,
    async_register_devices,
    controller_of,
)

REPOSITORY = Path(__file__).resolve().parents[3]
if Path(custom_components.__file__ or "").resolve().parent != REPOSITORY / "custom_components":
    raise RuntimeError(
        f"The tests would run against {custom_components.__file__}, not this repository's "
        "custom_components: another package of that name was imported first."
    )

# How long a device's poll waits for a command in tests, instead of 10 s. Not
# zero: a command sent while the poll waits must still find it waiting.
POLL_WAIT_SECONDS = 0.05
# The integrations Casa UI's manifest depends on that are not set up for real:
# the frontend needs a 120 MB package of its own, and both only keep the
# panels in hass.data, which works without setting them up.
MOCKED_DEPENDENCIES = ("frontend", "panel_custom")

SetupCasaUi = Callable[..., Awaitable[MockConfigEntry]]


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(request: pytest.FixtureRequest) -> None:
    """Lets Home Assistant find Casa UI, in every test that has a `hass`.

    A test without `hass` (a validator, a constant) stays without one.
    """
    if "hass" in request.fixturenames:
        request.getfixturevalue("enable_custom_integrations")


# ── Time inside devices.py ───────────────────────────────────────────────────


class FakeTime:
    """Stands in for the `time` module inside devices.py."""

    def __init__(self) -> None:
        self._monotonic = 1000.0
        # 2026-03-02 09:00:00 UTC.
        self._wall = 1772442000.0

    def monotonic(self) -> float:
        return self._monotonic

    def time(self) -> float:
        return self._wall

    def advance(self, seconds: float) -> None:
        if seconds < 0:
            raise ValueError("the clock only moves forward")
        self._monotonic += seconds
        self._wall += seconds


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> FakeTime:
    """The clock devices.py reads: it stands still until `clock.advance(seconds)`.

    Presence, `seen_at` and the relay tokens follow it. A waiting poll does
    not: its wait is real time, shortened by the `devices` fixture.
    """
    fake = FakeTime()
    monkeypatch.setattr(devices_module, "time", fake)
    return fake


# ── The devices without the config entry ─────────────────────────────────────


@pytest.fixture
def stored_devices() -> dict[str, Any] | None:
    """The `data` of .storage/casaui_devices before the devices load; None for no file.

    Read by `devices` and by the config entry alike. Override it in a test
    module, or per test:

        @pytest.mark.parametrize("stored_devices", [{"devices": {DEVICE: {"name": "Kitchen tablet"}}}])
    """
    return None


@pytest.fixture
def short_poll_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    """A waiting poll gives up after POLL_WAIT_SECONDS here, not after 10 s."""
    monkeypatch.setattr(devices_module, "POLL_WAIT_SECONDS", POLL_WAIT_SECONDS)


@pytest.fixture
def devices_storage(hass_storage: dict[str, Any], stored_devices: dict[str, Any] | None) -> None:
    """Writes `stored_devices` where the controller reads it."""
    if stored_devices is not None:
        hass_storage[DEVICES_STORAGE_KEY] = {
            "version": DEVICES_STORAGE_VERSION,
            "minor_version": 1,
            "key": DEVICES_STORAGE_KEY,
            "data": stored_devices,
        }


@pytest.fixture
async def devices(hass: HomeAssistant, devices_storage: None, short_poll_wait: None) -> DevicesController:
    """The devices' controller with its commands and its relay view registered.

    What async_setup_entry does for the devices and nothing more: no config
    entry, no entities, so it is quick. With a config entry the controller is
    `controller_of(hass)` instead.
    """
    assert await async_setup_component(hass, "websocket_api", {})
    await async_register_devices(hass)
    return controller_of(hass)


# ── A user who is not an administrator ───────────────────────────────────────


@pytest.fixture
async def member_user(hass: HomeAssistant, local_auth: local_auth_provider.HassAuthProvider) -> MockUser:
    """Sam, an ordinary member of the house (the "Users" group)."""
    group = await hass.auth.async_get_group(GROUP_ID_USER)
    return MockUser(name="Sam", groups=[group]).add_to_hass(hass)


@pytest.fixture
async def member_token(
    hass: HomeAssistant, member_user: MockUser, local_auth: local_auth_provider.HassAuthProvider
) -> str:
    """An access token for `member_user`: `await hass_ws_client(hass, member_token)`."""
    credential = Credentials(
        id="mock-member-credential-id",
        auth_provider_type="homeassistant",
        auth_provider_id=None,
        data={"username": "sam"},
        is_new=False,
    )
    member_user.credentials.append(credential)
    refresh_token = await hass.auth.async_create_refresh_token(member_user, CLIENT_ID, credential=credential)
    return hass.auth.async_create_access_token(refresh_token)


# ── The config entry ─────────────────────────────────────────────────────────


@pytest.fixture
def integration_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A stand-in for custom_components/casaui on disk: manifest.json and a built frontend.

    The repository has no built frontend (it is copied in at deploy), and
    async_setup_entry looks for it next to the module's `__file__` each time
    it runs. A test may change the files before the entry is set up.
    """
    directory = tmp_path / "casaui"
    frontend_directory = directory / "frontend"
    frontend_directory.mkdir(parents=True)
    (frontend_directory / "index.html").write_text("<!doctype html><title>Casa UI</title>", encoding="utf-8")
    (frontend_directory / "ha-dashboard-builder-panel.js").write_text("// the panel bridge", encoding="utf-8")
    (directory / "manifest.json").write_text(json.dumps({"domain": DOMAIN, "version": VERSION}), encoding="utf-8")
    monkeypatch.setattr(casaui, "__file__", str(directory / "__init__.py"))
    return directory


@pytest.fixture
async def setup_casaui(
    hass: HomeAssistant, integration_dir: Path, devices_storage: None, short_poll_wait: None
) -> AsyncGenerator[SetupCasaUi]:
    """Sets up a Casa UI config entry and answers it, loaded or not.

        entry = await setup_casaui()                      # version 2, no options
        entry = await setup_casaui(version=1)             # goes through the migration
        entry = await setup_casaui(options={...})

    The keywords are MockConfigEntry's. Whatever must be in place first (files
    in `integration_dir`, `hass_storage`, states) is done before the call. An
    entry still loaded when the test ends is unloaded, which ends its timers.
    """
    entries: list[MockConfigEntry] = []

    async def setup(**fields: Any) -> MockConfigEntry:
        for dependency in MOCKED_DEPENDENCIES:
            if dependency not in hass.config.components:
                mock_component(hass, dependency)
        entry = MockConfigEntry(**{"domain": DOMAIN, "title": "Casa UI", "version": 2, **fields})
        entry.add_to_hass(hass)
        entries.append(entry)
        await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        return entry

    yield setup

    for entry in entries:
        if entry.state is ConfigEntryState.LOADED:
            assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()


@pytest.fixture
async def casaui_entry(setup_casaui: SetupCasaUi) -> MockConfigEntry:
    """The Casa UI config entry, loaded: panels, commands, views and the four platforms."""
    entry = await setup_casaui()
    assert entry.state is ConfigEntryState.LOADED
    return entry
