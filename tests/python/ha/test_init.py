"""The config entry: setting it up, its sidebar panels, the migration and the unload."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
from aiohttp import web
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.typing import ClientSessionGenerator

from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component

import custom_components.casaui as casaui
from custom_components.casaui.const import (
    BABY_PANEL_URL_PATH,
    CONF_APP_HOSTNAMES,
    CONF_BABY_MONITOR_PANEL,
    CONF_BABY_MONITOR_TITLE,
    DOMAIN,
    PANEL_URL_PATH,
    VERSION,
)
from custom_components.casaui.modes import SELECT_ENTITY_ID, SELECT_UNIQUE_ID

if TYPE_CHECKING:
    # For the annotations only. At run time `conftest` may be another folder's.
    from conftest import SetupCasaUi


def panel(hass: HomeAssistant, url_path: str) -> frontend.Panel | None:
    """A sidebar panel as the frontend integration keeps it, or None."""
    return hass.data.get(frontend.DATA_PANELS, {}).get(url_path)


def panel_config(hass: HomeAssistant, url_path: str) -> dict[str, Any]:
    """What a registered panel hands to the page that shows it."""
    registered = panel(hass, url_path)
    assert registered is not None, f"no panel is registered at /{url_path}"
    return registered.config


def cache_key(integration_dir: Path, version: str) -> str:
    """The ?v= key a build gets: its version and a hash of the two files that name the rest."""
    digest = hashlib.sha256()
    for name in ("index.html", "ha-dashboard-builder-panel.js"):
        digest.update((integration_dir / "frontend" / name).read_bytes())
    return f"{version}-{digest.hexdigest()[:12]}"


# ── Setting the entry up ─────────────────────────────────────────────────────


async def test_a_loaded_entry_shows_casa_ui_in_the_sidebar_for_everyone(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    registered = panel(hass, PANEL_URL_PATH)

    assert registered is not None
    assert (registered.sidebar_title, registered.sidebar_icon) == ("Casa UI", "mdi:home-assistant")
    assert registered.require_admin is False


async def test_the_panel_is_embedded_in_an_iframe_and_opens_the_deployed_build(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, integration_dir: Path
) -> None:
    key = cache_key(integration_dir, VERSION)

    config = panel_config(hass, PANEL_URL_PATH)

    # Embedded, so Home Assistant does not drop the page after five minutes hidden.
    assert config["_panel_custom"]["embed_iframe"] is True
    assert config["_panel_custom"]["name"] == "ha-dashboard-builder-panel"
    assert config["_panel_custom"]["module_url"] == f"/casaui_static/ha-dashboard-builder-panel.js?v={key}"
    assert config["app_url"] == f"/casaui_static/index.html?v={key}"
    assert (config["integration_domain"], config["version"]) == (DOMAIN, VERSION)


async def test_the_version_is_read_from_the_deployed_manifest(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, integration_dir: Path
) -> None:
    (integration_dir / "manifest.json").write_text(json.dumps({"version": "9.9.9"}), encoding="utf-8")

    await setup_casaui()

    config = panel_config(hass, PANEL_URL_PATH)
    assert config["version"] == "9.9.9"
    assert config["app_url"] == f"/casaui_static/index.html?v={cache_key(integration_dir, '9.9.9')}"


async def test_the_built_frontend_is_served_without_a_sign_in(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    integration_dir: Path,
    hass_client_no_auth: ClientSessionGenerator,
) -> None:
    client = await hass_client_no_auth()

    index = await client.get("/casaui_static/index.html")
    bridge = await client.get("/casaui_static/ha-dashboard-builder-panel.js")

    assert index.status == 200
    assert await index.text() == (integration_dir / "frontend" / "index.html").read_text(encoding="utf-8")
    # Revalidated on every load, so an old ?v= never brings back an old page.
    assert index.headers["Cache-Control"] == "no-cache"
    assert bridge.status == 200
    assert await bridge.text() == "// the panel bridge"


async def test_the_installed_app_is_the_same_build_at_a_path_of_its_own_without_a_sign_in(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    integration_dir: Path,
    hass_client_no_auth: ClientSessionGenerator,
) -> None:
    client = await hass_client_no_auth()

    page = await client.get("/casaui_app/")
    bare = await client.get("/casaui_app?route=/bebe", allow_redirects=False)
    bridge = await client.get("/casaui_app/ha-dashboard-builder-panel.js")

    assert page.status == 200
    assert await page.text() == (integration_dir / "frontend" / "index.html").read_text(encoding="utf-8")
    assert page.headers["Cache-Control"] == "no-cache"
    # The build names its files relatively, so the page is opened with the slash.
    assert bare.status == 302
    assert bare.headers["Location"] == "/casaui_app/?route=/bebe"
    assert bridge.status == 200
    assert bridge.headers["Cache-Control"] == "no-cache"


async def test_the_installed_app_serves_nothing_outside_the_frontend_and_no_dotfile(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    integration_dir: Path,
    hass_client_no_auth: ClientSessionGenerator,
) -> None:
    (integration_dir / "frontend" / ".vite").mkdir(exist_ok=True)
    (integration_dir / "frontend" / ".vite" / "manifest.json").write_text("{}", encoding="utf-8")
    client = await hass_client_no_auth()

    for path in (
        "/casaui_app/%2e%2e/manifest.json",
        "/casaui_app/..%2fmanifest.json",
        "/casaui_app/.vite/manifest.json",
        "/casaui_app/no-such-file.js",
        "/casaui_app/assets",
    ):
        answer = await client.get(path)
        # Refused, whichever part of Home Assistant refuses it first.
        assert answer.status in (400, 404), path


async def test_an_app_page_reloads_onto_the_app_and_its_manifest_is_one(
    hass: HomeAssistant,
    casaui_entry: MockConfigEntry,
    integration_dir: Path,
    hass_client_no_auth: ClientSessionGenerator,
) -> None:
    (integration_dir / "frontend" / "app.webmanifest").write_text('{"name": "Casa UI"}', encoding="utf-8")
    client = await hass_client_no_auth()

    page = await client.get("/casaui_app/rooms/kitchen")
    manifest = await client.get("/casaui_app/app.webmanifest")

    assert page.status == 200
    assert await page.text() == (integration_dir / "frontend" / "index.html").read_text(encoding="utf-8")
    assert manifest.status == 200
    assert manifest.headers["Content-Type"].startswith("application/manifest+json")
    assert manifest.headers["Cache-Control"] == "no-cache"


async def test_casa_ui_own_address_opens_the_app_instead_of_home_assistant(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_client_no_auth: ClientSessionGenerator
) -> None:
    await setup_casaui(options={CONF_APP_HOSTNAMES: "casaui.example.com"})
    client = await hass_client_no_auth()
    page = {"Sec-Fetch-Dest": "document"}

    own = await client.get("/", headers={"Host": "casaui.example.com", **page}, allow_redirects=False)
    login = await client.get("/auth/authorize", headers={"Host": "casaui.example.com", **page}, allow_redirects=False)
    app = await client.get("/casaui_app/", headers={"Host": "casaui.example.com", **page}, allow_redirects=False)
    other = await client.get("/", headers={"Host": "ha.example.com", **page}, allow_redirects=False)

    assert own.status == 302
    assert own.headers["Location"] == "/casaui_app/"
    assert login.status == 302
    assert app.status == 200
    assert other.headers.get("Location") != "/casaui_app/"


async def test_casa_ui_own_address_works_when_the_server_already_runs(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, hass_client_no_auth: ClientSessionGenerator
) -> None:
    # As in a real start: Home Assistant's server runs before Casa UI loads,
    # so no middleware can be added and the page routes are guarded instead.
    # The frontend is mocked here, so its two pages stand in for it.
    assert await async_setup_component(hass, "http", {})

    async def home_assistant_page(_request: web.Request) -> web.Response:
        return web.Response(text="home assistant")

    hass.http.app.router.add_get("/", home_assistant_page)
    hass.http.app.router.add_get("/auth/authorize", home_assistant_page)
    client = await hass_client_no_auth()
    await setup_casaui(options={CONF_APP_HOSTNAMES: "casaui.example.com"})
    page = {"Sec-Fetch-Dest": "document"}

    own = await client.get("/", headers={"Host": "casaui.example.com", **page}, allow_redirects=False)
    login = await client.get("/auth/authorize", headers={"Host": "casaui.example.com", **page}, allow_redirects=False)
    app = await client.get("/casaui_app/", headers={"Host": "casaui.example.com", **page}, allow_redirects=False)
    other = await client.get("/auth/authorize", headers={"Host": "ha.example.com", **page}, allow_redirects=False)

    assert own.status == 302
    assert own.headers["Location"] == "/casaui_app/"
    assert login.status == 302
    assert login.headers["Location"] == "/casaui_app/"
    assert app.status == 200
    assert other.status == 200


async def test_a_reload_after_a_frontend_deploy_gives_the_panel_a_new_cache_key(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, integration_dir: Path
) -> None:
    before = panel_config(hass, PANEL_URL_PATH)["app_url"]
    (integration_dir / "frontend" / "index.html").write_text("<!doctype html><title>Next</title>", encoding="utf-8")

    assert await hass.config_entries.async_reload(casaui_entry.entry_id)
    await hass.async_block_till_done()

    after = panel_config(hass, PANEL_URL_PATH)["app_url"]
    assert casaui_entry.state is ConfigEntryState.LOADED
    assert after == f"/casaui_static/index.html?v={cache_key(integration_dir, VERSION)}"
    assert after != before


async def test_the_house_mode_select_exists_with_the_four_default_modes(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    registry = er.async_get(hass)

    assert registry.async_get_entity_id("select", DOMAIN, SELECT_UNIQUE_ID) == SELECT_ENTITY_ID
    state = hass.states.get("select.casaui_mod_casa")
    assert state is not None
    assert state.attributes["options"] == ["Home", "Away", "Night", "Vacation"]
    # No mode was chosen yet: the house is in none of them.
    assert state.state == "unknown"


# ── When it cannot be set up ─────────────────────────────────────────────────


async def test_without_the_built_frontend_the_entry_fails_with_a_reason_a_person_can_read(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, integration_dir: Path
) -> None:
    (integration_dir / "frontend" / "ha-dashboard-builder-panel.js").unlink()

    entry = await setup_casaui()

    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert entry.reason == "Casa UI frontend assets are missing. Reinstall the integration from HACS."
    assert panel(hass, PANEL_URL_PATH) is None


async def test_a_panel_path_already_taken_fails_the_entry_and_leaves_that_panel_alone(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    frontend.async_register_built_in_panel(hass, "iframe", "Someone else", frontend_url_path=PANEL_URL_PATH)

    entry = await setup_casaui()

    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert entry.reason == (
        "The 'casaui' panel path is already in use. Remove the legacy "
        "panel_custom entry before setting up the HACS integration."
    )
    other = panel(hass, PANEL_URL_PATH)
    assert other is not None and other.sidebar_title == "Someone else"


async def test_an_entry_made_by_a_newer_release_is_not_set_up(hass: HomeAssistant, setup_casaui: SetupCasaUi) -> None:
    entry = await setup_casaui(version=3)

    assert entry.state is ConfigEntryState.MIGRATION_ERROR
    assert panel(hass, PANEL_URL_PATH) is None


# Until 1.11 a setup that failed after the panel was registered left the
# panel in place, and every retry stopped at 'panel path is already in use'
# until Home Assistant restarted.
async def test_a_setup_that_failed_in_its_last_steps_can_be_tried_again(
    hass: HomeAssistant, setup_casaui: SetupCasaUi, monkeypatch: pytest.MonkeyPatch
) -> None:
    start_modes = casaui.async_start_modes
    attempts = 0

    async def fail_the_first_time(instance: HomeAssistant) -> None:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise OSError("the house modes could not be read")
        await start_modes(instance)

    monkeypatch.setattr(casaui, "async_start_modes", fail_the_first_time)
    entry = await setup_casaui()
    assert entry.state is ConfigEntryState.SETUP_ERROR

    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()

    assert entry.state is ConfigEntryState.LOADED


# ── Unloading, and the baby monitor's own panel ──────────────────────────────


async def test_unloading_the_entry_removes_its_panel(hass: HomeAssistant, casaui_entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_unload(casaui_entry.entry_id)
    await hass.async_block_till_done()

    assert casaui_entry.state is ConfigEntryState.NOT_LOADED
    assert panel(hass, PANEL_URL_PATH) is None


async def test_a_new_entry_has_no_baby_monitor_panel(hass: HomeAssistant, casaui_entry: MockConfigEntry) -> None:
    assert casaui_entry.options == {}
    assert panel(hass, BABY_PANEL_URL_PATH) is None


async def test_a_version_1_entry_moves_to_version_2_and_keeps_its_baby_monitor_panel(
    hass: HomeAssistant, setup_casaui: SetupCasaUi
) -> None:
    entry = await setup_casaui(version=1)

    assert entry.state is ConfigEntryState.LOADED
    assert entry.version == 2
    assert entry.options == {CONF_BABY_MONITOR_PANEL: True, CONF_BABY_MONITOR_TITLE: "Bebe"}
    baby_panel = panel(hass, BABY_PANEL_URL_PATH)
    assert baby_panel is not None
    assert baby_panel.sidebar_title == "Bebe"
    assert baby_panel.config["_panel_custom"]["embed_iframe"] is True
    assert baby_panel.config["app_url"].endswith("&route=/bebe")


async def test_unloading_removes_the_baby_monitor_panel_too(hass: HomeAssistant, setup_casaui: SetupCasaUi) -> None:
    entry = await setup_casaui(options={CONF_BABY_MONITOR_PANEL: True, CONF_BABY_MONITOR_TITLE: "Nursery"})
    baby_panel = panel(hass, BABY_PANEL_URL_PATH)
    assert baby_panel is not None and baby_panel.sidebar_title == "Nursery"

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()

    assert panel(hass, BABY_PANEL_URL_PATH) is None
