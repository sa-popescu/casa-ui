"""The plain layer itself: which modules belong to it, and the fakes they share.

A plain module imports the standard library and other plain modules, nothing
else, so it can be tested on any machine. The check reads the source with
`ast`, which also sees imports inside functions. Looking at sys.modules would
not work: where the Home Assistant test plugin is installed it imports Home
Assistant before the first test runs.
"""

from __future__ import annotations

import ast
from datetime import datetime, timedelta
import importlib
import inspect
from pathlib import Path
import sys
from typing import get_protocol_members

import pytest

import casaui_plain
from casaui_plain.house_modes import HouseModesStore, ModesPermissionError, default_modes_document
from casaui_plain.notification_engine import EngineHost, NotificationEngine
from casaui_plain.notification_rules import KINDS, parse_rules, validate_document
from plain_fakes import (
    ADMIN,
    LOCAL_ZONE,
    MEMBER,
    START,
    FakeBackend,
    FakeClock,
    FakeEngineHost,
    sample_document,
    sample_rule,
)

INTEGRATION_DIRECTORY = Path(casaui_plain.__path__[0])

# Every plain module, with the packages outside the standard library it may
# import. Five of them need aiohttp, which the Windows Python may not have.
PLAIN_MODULES: dict[str, frozenset[str]] = {
    "app_host": frozenset({"aiohttp"}),
    "automation_yaml_text": frozenset(),
    "calendar_caldav": frozenset(),
    "client_reports": frozenset(),
    "const": frozenset(),
    "digi_api": frozenset({"aiohttp", "yarl"}),
    "ebloc_api": frozenset({"aiohttp"}),
    "house_modes": frozenset(),
    "music_images": frozenset({"aiohttp"}),
    "notification_engine": frozenset(),
    "notification_rules": frozenset(),
    "notification_texts": frozenset(),
    "shared_store": frozenset(),
    "supervisor_fixer": frozenset(),
    "supervisor_rules": frozenset(),
    "tv_relay": frozenset({"aiohttp", "yarl"}),
    "webpush_crypto": frozenset({"cryptography"}),
}
# What a plain module may import at all besides the standard library.
PLAIN_PACKAGES = frozenset({"aiohttp", "cryptography", "yarl"})


def imports_of(name: str) -> tuple[set[str], set[str]]:
    """What one module of the integration imports, anywhere in its source.

    Answers the packages outside the standard library, and the modules of the
    integration it reaches with a relative import.
    """
    tree = ast.parse((INTEGRATION_DIRECTORY / f"{name}.py").read_text(encoding="utf-8"))
    packages: set[str] = set()
    siblings: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            packages.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0:
            packages.add((node.module or "").split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            siblings.add(node.module.split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            # `from . import name`: each name is a module of the integration.
            siblings.update(alias.name for alias in node.names)
    return packages - set(sys.stdlib_module_names), siblings


@pytest.mark.parametrize("name", sorted(PLAIN_MODULES))
def test_a_plain_module_imports_only_the_standard_library_and_plain_modules(name: str) -> None:
    packages, siblings = imports_of(name)

    assert packages <= PLAIN_MODULES[name], f"{name}.py must not import {sorted(packages - PLAIN_MODULES[name])}"
    assert siblings <= set(PLAIN_MODULES), f"{name}.py must not import {sorted(siblings - set(PLAIN_MODULES))}"


def test_every_module_without_home_assistant_is_listed_as_plain() -> None:
    others = sorted(path.stem for path in INTEGRATION_DIRECTORY.glob("*.py") if path.stem not in PLAIN_MODULES)

    unlisted = [
        name
        for name in others
        if imports_of(name)[0] <= PLAIN_PACKAGES and imports_of(name)[1] <= set(PLAIN_MODULES)
    ]

    # A module that stopped needing Home Assistant belongs in PLAIN_MODULES,
    # so it is guarded above and its tests can run on every machine.
    assert unlisted == []


@pytest.mark.parametrize("name", sorted(PLAIN_MODULES))
def test_a_plain_module_loads_under_the_stand_in_package(name: str) -> None:
    for package in sorted(PLAIN_MODULES[name]):
        # ImportError too: a compiled module blocked by policy raises that,
        # and pytest 9 skips only on ModuleNotFoundError by default.
        pytest.importorskip(package, exc_type=ImportError)

    module = importlib.import_module(f"casaui_plain.{name}")

    assert Path(module.__file__ or "").resolve() == INTEGRATION_DIRECTORY / f"{name}.py"
    assert module.__package__ == "casaui_plain"


# ── The fake host's clock, timers and tasks ──────────────────────────────────


def test_the_fake_host_has_every_method_the_engine_asks_of_its_host() -> None:
    for name in sorted(get_protocol_members(EngineHost)):
        asked = getattr(EngineHost, name)
        offered = getattr(FakeEngineHost, name, None)

        assert offered is not None, f"FakeEngineHost lacks {name}"
        assert list(inspect.signature(offered).parameters) == list(inspect.signature(asked).parameters), name
        assert inspect.iscoroutinefunction(offered) == inspect.iscoroutinefunction(asked), name


def test_timers_run_in_time_order_each_at_its_own_time() -> None:
    host = FakeEngineHost()
    ran: list[tuple[str, datetime]] = []
    host.schedule(START + timedelta(minutes=10), lambda: ran.append(("later", host.now())))
    host.schedule(START + timedelta(minutes=5), lambda: ran.append(("sooner", host.now())))
    host.schedule(START + timedelta(minutes=20), lambda: ran.append(("not yet", host.now())))

    host.advance(minutes=15)

    assert ran == [("sooner", START + timedelta(minutes=5)), ("later", START + timedelta(minutes=10))]
    assert host.now() == START + timedelta(minutes=15)
    assert host.timer_times == [START + timedelta(minutes=20)]


def test_a_timer_set_by_a_timer_runs_in_the_same_stretch_when_it_is_due() -> None:
    host = FakeEngineHost()
    ran: list[datetime] = []

    def repeat() -> None:
        ran.append(host.now())
        host.schedule(host.now() + timedelta(minutes=5), repeat)

    host.schedule(START + timedelta(minutes=5), repeat)

    host.advance(minutes=12)

    assert ran == [START + timedelta(minutes=5), START + timedelta(minutes=10)]


def test_a_cancelled_timer_never_runs() -> None:
    host = FakeEngineHost()
    ran: list[str] = []
    cancel = host.schedule(START + timedelta(minutes=5), lambda: ran.append("cancelled"))
    host.schedule(START + timedelta(minutes=5), lambda: ran.append("kept"))

    cancel()
    host.advance(hours=1)

    assert ran == ["kept"]


def test_timers_that_never_stop_fail_the_test_instead_of_hanging_it() -> None:
    host = FakeEngineHost()

    def again() -> None:
        host.schedule(host.now(), again)

    host.schedule(START, again)

    with pytest.raises(AssertionError, match="loop"):
        host.advance(seconds=1)


async def test_drain_also_runs_what_a_task_starts() -> None:
    host = FakeEngineHost()
    ran: list[str] = []

    async def second() -> None:
        ran.append("second")

    async def first() -> None:
        ran.append("first")
        host.create_task(second())

    host.create_task(first())
    assert ran == []

    await host.drain()

    assert ran == ["first", "second"]
    assert host.pending_tasks == 0


def test_writing_the_state_an_entity_already_has_keeps_when_it_changed() -> None:
    host = FakeEngineHost()
    host.set_state("binary_sensor.refrigerator_door", "on")
    host.advance(minutes=3)

    host.set_state("binary_sensor.refrigerator_door", "on", {"device_class": "door"})
    assert host.states["binary_sensor.refrigerator_door"].last_changed == START

    host.set_state("binary_sensor.refrigerator_door", "off")
    assert host.states["binary_sensor.refrigerator_door"].last_changed == START + timedelta(minutes=3)


def test_the_fake_house_keeps_local_time_three_hours_ahead_of_utc() -> None:
    local = FakeEngineHost().to_local(START)

    assert (local.hour, local.utcoffset()) == (12, timedelta(hours=3))
    assert local.tzinfo is LOCAL_ZONE


def test_the_fake_clock_moves_all_its_faces_together() -> None:
    clock = FakeClock()
    before = (clock.monotonic(), clock.time(), clock.now())

    clock.advance(90)

    assert clock.monotonic() - before[0] == 90
    assert clock.time() - before[1] == 90
    assert clock.now() - before[2] == timedelta(seconds=90)
    assert clock.iso() == "2026-03-02T09:01:30+00:00"


async def test_a_save_is_kept_as_it_was_when_it_was_saved() -> None:
    backend = FakeBackend()
    data = {"value": {"modes": []}, "revision": 1}

    await backend.async_save(data)
    data["revision"] = 2

    assert backend.saves == [{"value": {"modes": []}, "revision": 1}]
    assert await backend.async_load() == {"value": {"modes": []}, "revision": 1}


# ── The fakes against the real modules ───────────────────────────────────────


@pytest.mark.parametrize("kind", KINDS)
def test_the_sample_rule_of_every_kind_is_a_valid_rule(kind: str) -> None:
    validate_document(sample_document(sample_rule(kind)))


async def test_the_engine_runs_a_rule_against_the_fake_host() -> None:
    host = FakeEngineHost()
    host.add_recipient("person.sam", "mobile_app_sam_phone", user_id="user-sam")
    engine = NotificationEngine(host)
    host.set_state("binary_sensor.refrigerator_door", "on")
    engine.apply_rules(parse_rules(sample_document(sample_rule("left_open"))))

    host.advance(minutes=4)
    await host.drain()
    assert host.notifications == []

    host.advance(minutes=1)
    await host.drain()
    assert [(sent.service, sent.tag) for sent in host.notifications] == [
        ("mobile_app_sam_phone", "casaui_r1_binary_sensor.refrigerator_door")
    ]
    assert len(host.notifications[0].action_ids) == 1

    host.set_state("binary_sensor.refrigerator_door", "off")
    engine.on_state_changed("binary_sensor.refrigerator_door")
    await host.drain()
    assert [sent.is_clear for sent in host.notifications] == [False, True]


async def test_the_modes_store_reads_and_writes_through_the_fake_backend() -> None:
    backend = FakeBackend()
    clock = FakeClock()
    store = HouseModesStore(backend, language=lambda: "en", clock=clock.iso)
    modes = default_modes_document("en")["modes"]

    with pytest.raises(ModesPermissionError):
        await store.async_write(modes, None, MEMBER)
    assert backend.loads == 0

    seeded = await store.async_read()
    clock.advance(60)
    outcome = await store.async_write(modes[:1], seeded.fingerprint, ADMIN)

    assert outcome.status == "saved"
    assert [save["revision"] for save in backend.saves] == [1, 2]
    assert backend.saves[1]["updated_by"] == ADMIN.id
    assert backend.saves[1]["updated_at"] == "2026-03-02T09:01:00+00:00"


async def test_a_backend_told_to_fail_fails_the_store_that_reads_it() -> None:
    backend = FakeBackend()
    backend.load_error = OSError("the disk is gone")
    store = HouseModesStore(backend)

    with pytest.raises(OSError, match="the disk is gone"):
        await store.async_read()

    assert (backend.loads, backend.saves) == (1, [])
