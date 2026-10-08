"""Running a house mode: the waves, the plan, the calls, the runtime, presence.

Activating a mode goes through house_modes.py in four steps. The actions are
grouped into waves that are safe to run together; the plan turns them into
service calls for the house as it is now; the calls run, each on its own, so
one that fails does not stop the rest; and the runtime does this for one mode
at a time, recording the mode the house is in and what happened. The last part
tells an arrival and a departure from a tracker that only woke up.

The house is a dict of EntityView, as modes.py builds it from Home Assistant.
The document itself is in test_house_modes_document.py.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import copy
import logging
import re
from typing import Any

import pytest

from casaui_plain import house_modes
from casaui_plain.house_modes import (
    ActivationContext,
    ActivationPlan,
    EntityView,
    HouseModesRuntime,
    HouseModesStore,
    ModesRecord,
    PlannedCall,
    RunProgress,
    UnknownModeError,
    action_domain,
    activation_status,
    async_run_plan,
    build_waves,
    error_text,
    failure,
    is_room_climate,
    plan_activation,
    presence_summary,
    presence_transition,
    should_auto_activate,
)
from plain_fakes import ADMIN, FakeBackend, FakeClock

LOGGER = house_modes.__name__
ALEX = ActivationContext("user", user_id=ADMIN.id, user_name="Alex")
BY_THE_CLOCK = ActivationContext("trigger", trigger="time")


# ── Sample modes ─────────────────────────────────────────────────────────────


def targeted(*targets: str) -> dict[str, Any]:
    """An action's scope and targets.

    No target is the whole house, ids with a dot are entities, the rest are rooms.
    """
    if not targets:
        return {"scope": "all", "targets": []}
    return {"scope": "entities" if "." in targets[0] else "areas", "targets": list(targets)}


def lights(power: str, *targets: str, brightness: int | None = None) -> dict[str, Any]:
    return {"kind": "lights", "power": power, **targeted(*targets), "brightness": brightness}


def climate(*targets: str, hvac_mode: str | None = None, temperature: float | None = None) -> dict[str, Any]:
    return {"kind": "climate", **targeted(*targets), "hvac_mode": hvac_mode, "temperature": temperature}


def covers(position: str, *targets: str) -> dict[str, Any]:
    return {"kind": "covers", "position": position, **targeted(*targets)}


def media(command: str, *targets: str) -> dict[str, Any]:
    return {"kind": "media", "command": command, **targeted(*targets)}


def locks(*targets: str, command: str = "lock") -> dict[str, Any]:
    return {"kind": "locks", "command": command, **targeted(*targets)}


def run(entity: str) -> dict[str, Any]:
    return {"kind": "run", "entity": entity}


def triggers(**changes: Any) -> dict[str, Any]:
    """A mode's triggers with nothing automatic, except what `changes` says."""
    return {"away": None, "arrive": False, "time": None, "sun": None, "from_modes": [], **changes}


def mode(mode_id: str = "home", *actions: dict[str, Any], **changes: Any) -> dict[str, Any]:
    """A valid mode named after its id ("away" is "Away"), with these actions."""
    return {
        "id": mode_id,
        "name": mode_id.capitalize(),
        "icon": "home",
        "actions": list(actions),
        "triggers": triggers(),
        **changes,
    }


def planned(house: dict[str, EntityView], *actions: dict[str, Any]) -> ActivationPlan:
    """The plan of a mode with these actions, for this house."""
    return plan_activation(mode("night", *actions), house)


def calls_of(plan: ActivationPlan) -> list[list[str]]:
    """Each wave's calls as "domain.service entity_id", in order."""
    return [[f"{call.domain}.{call.service} {call.entity_id}" for call in wave] for wave in plan.waves]


def logged(caplog: pytest.LogCaptureFixture, level: int) -> list[str]:
    """What house_modes.py wrote to the log at one level."""
    return [entry.getMessage() for entry in caplog.records if entry.name == LOGGER and entry.levelno == level]


# ── Waves ────────────────────────────────────────────────────────────────────


def test_actions_on_different_kinds_of_device_share_a_wave() -> None:
    actions = [lights("off"), climate(hvac_mode="off"), covers("close"), media("pause"), locks()]

    assert build_waves(actions) == [[0, 1, 2, 3, 4]]


def test_a_second_action_on_the_same_kind_of_device_starts_a_new_wave() -> None:
    assert build_waves([lights("off"), lights("on", "light.hall", brightness=10)]) == [[0], [1]]
    assert build_waves([lights("off"), media("pause"), lights("on", "hall"), media("turn_off")]) == [[0, 1], [2, 3]]


def test_a_scene_or_a_script_runs_alone() -> None:
    assert build_waves([lights("off"), run("scene.movie_night"), covers("close")]) == [[0], [1], [2]]
    assert build_waves([run("script.leaving"), run("scene.movie_night")]) == [[0], [1]]


def test_the_waves_keep_the_order_the_actions_were_listed_in() -> None:
    actions = [
        covers("close"),
        lights("off"),
        covers("open", "bedroom"),
        run("script.leaving"),
        lights("on", "light.hall", brightness=10),
        media("pause"),
        media("turn_off", "media_player.tv"),
    ]

    assert build_waves(actions) == [[0, 1], [2], [3], [4, 5], [6]]


def test_no_actions_make_no_waves() -> None:
    assert build_waves([]) == []


def test_a_device_action_touches_one_domain_and_a_scene_or_script_any() -> None:
    actions = [lights("off"), climate(hvac_mode="off"), covers("close"), media("pause"), locks()]

    assert [action_domain(action) for action in actions] == ["light", "climate", "cover", "media_player", "lock"]
    assert action_domain(run("scene.movie_night")) == "*"


# ── The plan: which devices an action reaches ────────────────────────────────


def test_all_lights_off_turns_off_the_lights_that_are_on_in_the_order_of_their_ids() -> None:
    house = {
        "light.living": EntityView("on"),
        "light.hall": EntityView("off"),
        "light.bedroom": EntityView("on"),
        "media_player.tv": EntityView("playing"),
    }

    plan = planned(house, lights("off"))

    assert calls_of(plan) == [["light.turn_off light.bedroom", "light.turn_off light.living"]]
    assert (plan.call_count, plan.skipped, plan.failures) == (2, 1, [])


def test_a_room_s_action_reaches_the_devices_of_those_rooms_only() -> None:
    house = {
        "light.living": EntityView("on", "living_room"),
        "light.hall": EntityView("on", "hall"),
        "light.bedroom": EntityView("on", "bedroom"),
        "light.portable": EntityView("on"),
    }

    plan = planned(house, lights("off", "hall", "bedroom"))

    assert calls_of(plan) == [["light.turn_off light.bedroom", "light.turn_off light.hall"]]
    assert (plan.skipped, plan.failures) == (0, [])


def test_a_room_with_no_device_of_that_kind_gives_nothing_to_do_and_is_no_failure() -> None:
    plan = planned({"light.living": EntityView("on", "living_room")}, lights("off", "garage"))

    assert (plan.waves, plan.skipped, plan.failures) == ([], 0, [])


def test_named_devices_are_reached_in_the_order_they_were_named() -> None:
    house = {"light.living": EntityView("on"), "light.hall": EntityView("on"), "light.bedroom": EntityView("on")}

    plan = planned(house, lights("off", "light.living", "light.bedroom"))

    assert calls_of(plan) == [["light.turn_off light.living", "light.turn_off light.bedroom"]]


def test_hidden_and_diagnostic_entities_are_left_out_of_the_whole_house_and_of_rooms() -> None:
    house = {
        "light.living": EntityView("on", "living_room"),
        "light.living_indicator": EntityView("on", "living_room", indirect=False),
    }

    for action in (lights("off"), lights("off", "living_room")):
        plan = planned(house, action)

        assert calls_of(plan) == [["light.turn_off light.living"]]
        # Not counted as skipped either: the mode was never about them.
        assert plan.skipped == 0


def test_a_hidden_entity_is_reached_when_it_is_named() -> None:
    house = {"light.living_indicator": EntityView("on", "living_room", indirect=False)}

    assert calls_of(planned(house, lights("off", "light.living_indicator"))) == [
        ["light.turn_off light.living_indicator"]
    ]


def test_a_water_heater_is_left_out_of_all_climate_and_of_a_room_s_climate() -> None:
    house = {
        "climate.living_room": EntityView("heat", "living_room"),
        "climate.water_heater": EntityView("heat", "living_room", room_climate=False),
    }

    for action in (climate(hvac_mode="off"), climate("living_room", hvac_mode="off")):
        plan = planned(house, action)

        assert calls_of(plan) == [["climate.set_hvac_mode climate.living_room"]]
        assert plan.skipped == 0


def test_a_water_heater_is_switched_when_it_is_named() -> None:
    house = {"climate.water_heater": EntityView("heat", room_climate=False)}

    assert calls_of(planned(house, climate("climate.water_heater", hvac_mode="off"))) == [
        ["climate.set_hvac_mode climate.water_heater"]
    ]


def test_whether_it_heats_a_room_is_asked_of_climate_only() -> None:
    house = {"light.living": EntityView("on", room_climate=False)}

    assert calls_of(planned(house, lights("off"))) == [["light.turn_off light.living"]]


@pytest.mark.parametrize(
    ("hvac_modes", "min_temp", "unit", "is_room"),
    [
        pytest.param(["off", "heat", "cool"], 7, "°C", True, id="a room thermostat"),
        pytest.param(("off", "heat"), 16, "°C", True, id="modes as a tuple"),
        pytest.param(["heat"], 40, "°C", False, id="a formula maker: its range starts at 40"),
        pytest.param(["off"], 7, "°C", False, id="it can only be off"),
        pytest.param([], 7, "°C", False, id="no modes"),
        pytest.param(None, 7, "°C", False, id="modes unknown"),
        pytest.param("heat", 7, "°C", False, id="modes as text"),
        pytest.param(["heat"], 35, "°C", True, id="a range starting at 35 °C"),
        pytest.param(["heat"], 35.5, "°C", False, id="a range starting just above 35 °C"),
        pytest.param(["heat"], 45, "°F", True, id="a thermostat in Fahrenheit"),
        pytest.param(["heat"], 95, "°F", True, id="a range starting at 95 °F"),
        pytest.param(["heat"], 96, "°F", False, id="a range starting above 95 °F"),
        pytest.param(["heat"], 40, None, False, id="no unit counts as Celsius"),
        pytest.param(["heat"], 40, "K", False, id="another unit counts as Celsius"),
        pytest.param(["heat"], None, "°C", True, id="no lowest set point"),
        pytest.param(["heat"], "40", "°C", True, id="a lowest set point as text"),
        pytest.param(["heat"], True, "°C", True, id="a lowest set point of true"),
        pytest.param(["heat"], float("inf"), "°C", True, id="a lowest set point without end"),
    ],
)
def test_climate_counts_as_room_heating_unless_its_range_starts_too_high(
    hvac_modes: Any, min_temp: Any, unit: str | None, is_room: bool
) -> None:
    assert is_room_climate(hvac_modes, min_temp, unit) is is_room


@pytest.mark.parametrize("hvac_mode", ["heat", "cool", "heat_cool", "auto", "dry", "fan_only"])
def test_a_device_that_can_do_anything_but_be_off_counts_as_room_climate(hvac_mode: str) -> None:
    # A dehumidifier or a fan too: "all climate off" reaches it with the thermostats.
    assert is_room_climate(["off", hvac_mode], 16, "°C") is True


# ── The plan: which call a device gets ───────────────────────────────────────


@pytest.mark.parametrize(
    ("action", "state", "service", "extra"),
    [
        pytest.param(lights("on", "light.hall"), "off", "light.turn_on", {}, id="lights on"),
        pytest.param(
            lights("on", "light.hall", brightness=10),
            "off",
            "light.turn_on",
            {"brightness_pct": 10},
            id="lights at 10 %",
        ),
        pytest.param(lights("off", "light.hall"), "on", "light.turn_off", {}, id="lights off"),
        pytest.param(
            climate("climate.living_room", hvac_mode="cool"),
            "off",
            "climate.set_hvac_mode",
            {"hvac_mode": "cool"},
            id="a climate mode",
        ),
        pytest.param(
            climate("climate.living_room", temperature=21.5),
            "heat",
            "climate.set_temperature",
            {"temperature": 21.5},
            id="a temperature",
        ),
        pytest.param(
            climate("climate.living_room", hvac_mode="heat", temperature=21.5),
            "off",
            "climate.set_temperature",
            {"temperature": 21.5, "hvac_mode": "heat"},
            id="a climate mode and a temperature",
        ),
        pytest.param(covers("open", "cover.bedroom_blinds"), "closed", "cover.open_cover", {}, id="covers open"),
        pytest.param(covers("close", "cover.bedroom_blinds"), "open", "cover.close_cover", {}, id="covers closed"),
        pytest.param(media("pause", "media_player.tv"), "playing", "media_player.media_pause", {}, id="media paused"),
        pytest.param(media("turn_off", "media_player.tv"), "playing", "media_player.turn_off", {}, id="media off"),
        pytest.param(locks("lock.front_door"), "unlocked", "lock.lock", {}, id="locks locked"),
        pytest.param(run("scene.movie_night"), "unknown", "scene.turn_on", {}, id="a scene"),
        pytest.param(run("script.leaving"), "off", "script.turn_on", {}, id="a script"),
    ],
)
def test_an_action_becomes_the_service_call_of_its_kind(
    action: dict[str, Any], state: str, service: str, extra: dict[str, Any]
) -> None:
    entity_id = action["entity"] if action["kind"] == "run" else action["targets"][0]
    domain, name = service.split(".")

    plan = planned({entity_id: EntityView(state)}, action)

    assert plan.waves == [
        [PlannedCall(0, action["kind"], domain, name, {"entity_id": entity_id, **extra}, entity_id)]
    ]


@pytest.mark.parametrize(
    ("action", "state"),
    [
        pytest.param(lights("off", "light.hall"), "off", id="a light to turn off that is off"),
        pytest.param(lights("on", "light.hall"), "on", id="a light to turn on that is on"),
        pytest.param(climate("climate.living_room", hvac_mode="off"), "off", id="climate to turn off that is off"),
        pytest.param(covers("open", "cover.bedroom_blinds"), "open", id="a cover to open that is open"),
        pytest.param(covers("close", "cover.bedroom_blinds"), "closed", id="a cover to close that is closed"),
        pytest.param(media("pause", "media_player.tv"), "paused", id="a player to pause that is paused"),
        pytest.param(media("pause", "media_player.tv"), "idle", id="a player to pause that is idle"),
        pytest.param(media("pause", "media_player.tv"), "off", id="a player to pause that is off"),
        pytest.param(media("pause", "media_player.tv"), "standby", id="a player to pause in standby"),
        # Only "playing" is paused: a player that is on, or still loading, is left alone too.
        pytest.param(media("pause", "media_player.tv"), "on", id="a player to pause that is on"),
        pytest.param(media("pause", "media_player.tv"), "buffering", id="a player to pause that is buffering"),
        pytest.param(media("turn_off", "media_player.tv"), "off", id="a player to turn off that is off"),
        pytest.param(locks("lock.front_door"), "locked", id="a lock that is locked"),
    ],
)
def test_a_device_already_as_the_mode_wants_it_gets_no_call(action: dict[str, Any], state: str) -> None:
    plan = planned({action["targets"][0]: EntityView(state)}, action)

    assert (plan.waves, plan.skipped, plan.failures) == ([], 1, [])


@pytest.mark.parametrize(
    ("action", "state"),
    [
        # On, but perhaps at another brightness.
        pytest.param(lights("on", "light.hall", brightness=60), "on", id="a light to set to 60 % that is on"),
        # Only "off" is known to need nothing; a mode or a temperature is always sent.
        pytest.param(climate("climate.living_room", hvac_mode="heat"), "heat", id="climate to heat that heats"),
        pytest.param(climate("climate.living_room", temperature=21.5), "heat", id="a temperature where it heats"),
        pytest.param(climate("climate.living_room", hvac_mode="off"), "heat", id="climate to turn off that heats"),
        pytest.param(covers("open", "cover.bedroom_blinds"), "closing", id="a cover to open that is closing"),
        pytest.param(covers("close", "cover.bedroom_blinds"), "opening", id="a cover to close that is opening"),
        pytest.param(media("turn_off", "media_player.tv"), "idle", id="a player to turn off that is idle"),
        pytest.param(media("turn_off", "media_player.tv"), "paused", id="a player to turn off that is paused"),
        pytest.param(locks("lock.front_door"), "unlocking", id="a lock that is unlocking"),
        pytest.param(locks("lock.front_door"), "jammed", id="a lock that is jammed"),
    ],
)
def test_a_device_in_any_other_state_gets_its_call(action: dict[str, Any], state: str) -> None:
    plan = planned({action["targets"][0]: EntityView(state)}, action)

    assert (plan.call_count, plan.skipped, plan.failures) == (1, 0, [])


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
def test_a_named_device_that_cannot_be_reached_is_a_failure(state: str) -> None:
    plan = planned({"light.hall": EntityView(state)}, lights("off", "light.hall"))

    assert (plan.waves, plan.skipped) == ([], 0)
    assert plan.failures == [{"action": 0, "kind": "lights", "entity_id": "light.hall", "error": "unavailable"}]


def test_a_named_device_the_house_does_not_have_is_a_failure() -> None:
    plan = planned({"light.hall": EntityView("on")}, lights("off", "light.hall", "light.attic"))

    assert calls_of(plan) == [["light.turn_off light.hall"]]
    assert plan.failures == [{"action": 0, "kind": "lights", "entity_id": "light.attic", "error": "not_found"}]


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
def test_a_device_that_cannot_be_reached_behind_the_whole_house_or_a_room_is_only_skipped(state: str) -> None:
    house = {"light.hall": EntityView(state, "hall"), "light.living": EntityView("on", "living_room")}

    for action in (lights("off"), lights("off", "hall", "living_room")):
        plan = planned(house, action)

        assert calls_of(plan) == [["light.turn_off light.living"]]
        assert (plan.skipped, plan.failures) == (1, [])


@pytest.mark.parametrize("state", ["unknown", "unavailable", "off", "on", "2026-03-01T20:00:00+00:00"])
def test_a_scene_or_a_script_is_run_whatever_its_state(state: str) -> None:
    # A scene nobody has activated yet is "unknown"; that is no reason to leave it out.
    plan = planned({"scene.movie_night": EntityView(state)}, run("scene.movie_night"))

    assert calls_of(plan) == [["scene.turn_on scene.movie_night"]]
    assert (plan.skipped, plan.failures) == (0, [])


def test_a_scene_the_house_does_not_have_is_a_failure() -> None:
    plan = planned({}, run("scene.movie_night"))

    assert plan.waves == []
    assert plan.failures == [{"action": 0, "kind": "run", "entity_id": "scene.movie_night", "error": "not_found"}]


@pytest.mark.parametrize("unlock", [locks(command="unlock"), locks("lock.front_door", command="unlock")])
def test_an_unlock_left_from_an_older_release_is_skipped_with_a_warning(
    unlock: dict[str, Any], caplog: pytest.LogCaptureFixture
) -> None:
    house = {
        "lock.front_door": EntityView("locked"),
        "lock.back_door": EntityView("locked"),
        "light.hall": EntityView("off"),
    }

    plan = plan_activation(mode("home", lights("on", "light.hall"), unlock), house)

    assert calls_of(plan) == [["light.turn_on light.hall"]]
    # Once for the action, however many locks it would have reached.
    assert (plan.skipped, plan.failures) == (1, [])
    assert logged(caplog, logging.WARNING) == [
        "House mode Home: action 2 would unlock locks; house modes no longer unlock, so it is skipped"
    ]


def test_a_failure_s_text_is_cut_at_200_characters() -> None:
    assert failure(2, "run", "script.leaving", "x" * 500) == {
        "action": 2,
        "kind": "run",
        "entity_id": "script.leaving",
        "error": "x" * 200,
    }


# ── The plan: its waves and its limit ────────────────────────────────────────


def test_a_plan_keeps_the_waves_in_order_and_drops_a_wave_with_nothing_to_do() -> None:
    house = {
        "light.living": EntityView("off"),
        "light.hall": EntityView("off"),
        "media_player.tv": EntityView("paused"),
        "scene.movie_night": EntityView("unknown"),
    }

    plan = planned(
        house, lights("off"), media("pause"), run("scene.movie_night"), lights("on", "light.hall", brightness=10)
    )

    assert calls_of(plan) == [["scene.turn_on scene.movie_night"], ["light.turn_on light.hall"]]
    # Each call remembers which action of the mode it came from.
    assert [call.action_index for wave in plan.waves for call in wave] == [2, 3]
    assert (plan.call_count, plan.skipped) == (2, 3)


def test_a_mode_with_no_actions_plans_nothing() -> None:
    plan = planned({"light.living": EntityView("on")})

    assert (plan.waves, plan.call_count, plan.skipped, plan.failures) == ([], 0, 0, [])


def test_all_lights_off_then_one_light_on_at_a_brightness_stay_in_that_order() -> None:
    house = {"light.hall": EntityView("on"), "light.living": EntityView("on")}

    plan = planned(house, lights("off"), lights("on", "light.hall", brightness=10))

    assert calls_of(plan) == [
        ["light.turn_off light.hall", "light.turn_off light.living"],
        ["light.turn_on light.hall"],
    ]
    assert plan.waves[1][0].data == {"entity_id": "light.hall", "brightness_pct": 10}


def test_a_light_an_earlier_action_turns_off_is_turned_on_again_by_a_later_one() -> None:
    # The house is looked at once, before anything runs: the hall was on then,
    # and will be off by the time the second action has its turn.
    house = {"light.hall": EntityView("on"), "light.living": EntityView("on")}

    plan = planned(house, lights("off"), lights("on", "light.hall"))

    assert calls_of(plan) == [
        ["light.turn_off light.hall", "light.turn_off light.living"],
        ["light.turn_on light.hall"],
    ]


def test_a_light_an_earlier_action_turns_on_is_turned_off_again_by_a_later_one() -> None:
    house = {"light.hall": EntityView("off"), "light.living": EntityView("off")}

    plan = planned(house, lights("on"), lights("off", "light.hall"))

    assert calls_of(plan) == [
        ["light.turn_on light.hall", "light.turn_on light.living"],
        ["light.turn_off light.hall"],
    ]


def test_a_later_action_still_skips_a_device_no_earlier_action_changes() -> None:
    # The hall is off and the first action leaves it alone, so "hall off" has nothing to do.
    house = {"light.hall": EntityView("off"), "light.living": EntityView("on")}

    plan = planned(house, lights("off", "light.living"), lights("off", "light.hall"))

    assert calls_of(plan) == [["light.turn_off light.living"]]
    assert plan.skipped == 1


def test_after_a_scene_nothing_is_taken_as_already_there() -> None:
    # A scene may change any device, so what the house looked like before it says nothing.
    house = {"scene.evening": EntityView("scening"), "light.hall": EntityView("off")}

    plan = planned(house, run("scene.evening"), lights("off", "light.hall"))

    assert calls_of(plan) == [["scene.turn_on scene.evening"], ["light.turn_off light.hall"]]
    assert plan.skipped == 0


def test_the_201st_call_of_one_activation_is_refused() -> None:
    house = {f"light.lamp_{number:03}": EntityView("on") for number in range(201)}

    plan = planned(house, lights("off"))

    assert plan.call_count == 200
    assert plan.failures == [{"action": 0, "kind": "lights", "entity_id": "light.lamp_200", "error": "too_many_calls"}]


def test_the_limit_of_200_calls_counts_all_the_actions_and_waves_together() -> None:
    house = {f"light.lamp_{number:03}": EntityView("on") for number in range(150)}

    plan = planned(house, lights("off"), lights("on", brightness=5))

    assert [len(wave) for wave in plan.waves] == [150, 50]
    # The second action's first fifty lights fit; its other hundred do not.
    assert [refused["entity_id"] for refused in plan.failures] == [
        f"light.lamp_{number:03}" for number in range(50, 150)
    ]
    assert {(refused["action"], refused["error"]) for refused in plan.failures} == {(1, "too_many_calls")}


def test_a_device_that_needs_no_call_does_not_count_towards_the_limit() -> None:
    house = {f"light.lamp_{number:03}": EntityView("on") for number in range(201)}
    house["light.lamp_000"] = EntityView("off")

    plan = planned(house, lights("off"))

    assert (plan.call_count, plan.skipped, plan.failures) == (200, 1, [])


# ── Running a plan ───────────────────────────────────────────────────────────


class FakeServices:
    """The house's services: every call is recorded; one can fail, or wait until it is let go.

    Fits both shapes the module calls: async_run_plan's (domain, service,
    data) and the runtime's, which adds who asked.
    """

    def __init__(self) -> None:
        # "light.turn_off light.hall" for every call, in the order they started.
        self.calls: list[str] = []
        # The data and the context each of those calls came with.
        self.data: list[dict[str, Any]] = []
        self.contexts: list[ActivationContext | None] = []
        # "start light.hall" and "end light.hall", to see what ran together.
        self.log: list[str] = []
        # Entity id to the error its call raises.
        self.errors: dict[str, Exception] = {}
        # How many times a call lets the others run before it answers.
        self.turns = 0
        # Called in the middle of every call, with the entity id.
        self.during: Callable[[str], None] | None = None
        self.most_at_once = 0
        # The held calls that were cancelled before they were let go.
        self.cancelled: list[str] = []
        self._held: dict[str, asyncio.Event] = {}
        self._in_flight = 0

    def hold(self, entity_id: str) -> asyncio.Event:
        """Makes that entity's call wait until the event is set; never set, it never answers."""
        self._held[entity_id] = asyncio.Event()
        return self._held[entity_id]

    async def __call__(
        self, domain: str, service: str, data: dict[str, Any], context: ActivationContext | None = None
    ) -> None:
        entity_id = data["entity_id"]
        self.calls.append(f"{domain}.{service} {entity_id}")
        self.data.append(dict(data))
        self.contexts.append(context)
        self.log.append(f"start {entity_id}")
        self._in_flight += 1
        self.most_at_once = max(self.most_at_once, self._in_flight)
        try:
            for _ in range(self.turns):
                await asyncio.sleep(0)
            if self.during is not None:
                self.during(entity_id)
            if entity_id in self._held:
                await self._wait_until_let_go(entity_id)
            if entity_id in self.errors:
                raise self.errors[entity_id]
        finally:
            self._in_flight -= 1
        self.log.append(f"end {entity_id}")

    async def _wait_until_let_go(self, entity_id: str) -> None:
        try:
            await self._held[entity_id].wait()
        except asyncio.CancelledError:
            self.cancelled.append(entity_id)
            raise


def plan_of(*waves: list[str]) -> ActivationPlan:
    """A plan that turns these lights off, wave by wave; each wave stands for one action."""

    def turn_off(action: int, entity_id: str) -> PlannedCall:
        return PlannedCall(action, "lights", "light", "turn_off", {"entity_id": entity_id}, entity_id)

    return ActivationPlan(waves=[[turn_off(index, entity) for entity in wave] for index, wave in enumerate(waves)])


async def until(happened: Callable[[], Any]) -> None:
    """Lets the other tasks run until `happened` answers something true."""
    for _ in range(1000):
        if happened():
            return
        await asyncio.sleep(0)
    raise AssertionError("it never happened")


async def let_others_run() -> None:
    """Gives every other task many chances to go on, for showing that one of them does not."""
    for _ in range(50):
        await asyncio.sleep(0)


async def test_the_calls_of_a_wave_run_together_and_the_waves_one_after_the_other() -> None:
    services = FakeServices()
    services.turns = 2

    progress = await async_run_plan(plan_of(["light.living", "light.hall"], ["light.bedroom"]), services)

    assert services.log == [
        "start light.living",
        "start light.hall",
        "end light.living",
        "end light.hall",
        "start light.bedroom",
        "end light.bedroom",
    ]
    assert (progress.total, progress.succeeded, progress.failures, progress.pending) == (3, 3, [], 0)


async def test_a_call_gets_its_service_and_its_own_copy_of_the_data() -> None:
    call = PlannedCall(0, "lights", "light", "turn_on", {"entity_id": "light.hall", "brightness_pct": 10}, "light.hall")
    received: list[tuple[str, str, dict[str, Any]]] = []

    async def service(domain: str, name: str, data: dict[str, Any]) -> None:
        received.append((domain, name, dict(data)))
        data["entity_id"] = "light.changed_by_the_service"

    await async_run_plan(ActivationPlan(waves=[[call]]), service)

    assert received == [("light", "turn_on", {"entity_id": "light.hall", "brightness_pct": 10})]
    assert call.data == {"entity_id": "light.hall", "brightness_pct": 10}


async def test_a_call_that_fails_is_recorded_and_the_others_carry_on() -> None:
    services = FakeServices()
    services.errors["light.hall"] = RuntimeError("the bulb   did not\nanswer")

    progress = await async_run_plan(plan_of(["light.living", "light.hall"], ["light.bedroom"]), services)

    assert services.calls == [
        "light.turn_off light.living",
        "light.turn_off light.hall",
        "light.turn_off light.bedroom",
    ]
    assert (progress.succeeded, progress.pending) == (2, 0)
    assert progress.failures == [
        {"action": 0, "kind": "lights", "entity_id": "light.hall", "error": "the bulb did not answer"}
    ]


async def test_a_call_that_does_not_answer_in_time_is_a_timeout_and_the_others_carry_on() -> None:
    services = FakeServices()
    # Never let go, so only the timeout can end this call; the other two do
    # not wait for anything, so no slow machine can time them out.
    services.hold("light.hall")

    # If the call's own timeout were lost, this one fails the test instead of hanging it.
    async with asyncio.timeout(5):
        progress = await async_run_plan(
            plan_of(["light.living", "light.hall"], ["light.bedroom"]), services, call_timeout=0.01
        )

    assert progress.failures == [{"action": 0, "kind": "lights", "entity_id": "light.hall", "error": "timeout"}]
    assert (progress.succeeded, progress.pending) == (2, 0)
    assert services.cancelled == ["light.hall"]
    assert services.calls[-1] == "light.turn_off light.bedroom"


async def test_a_call_that_waits_for_its_turn_is_not_timed_while_it_waits() -> None:
    services = FakeServices()
    # One call at a time, and the first one never answers. The bedroom's own
    # time starts when its turn comes, so its call is made and goes through;
    # it does not wait for anything, so no slow machine can time it out.
    services.hold("light.hall")

    async with asyncio.timeout(5):
        progress = await async_run_plan(
            plan_of(["light.hall", "light.bedroom"]), services, call_timeout=0.01, max_parallel=1
        )

    assert services.calls == ["light.turn_off light.hall", "light.turn_off light.bedroom"]
    assert progress.failures == [{"action": 0, "kind": "lights", "entity_id": "light.hall", "error": "timeout"}]
    assert (progress.succeeded, progress.pending) == (1, 0)


@pytest.mark.parametrize(
    ("error", "text"),
    [
        pytest.param(RuntimeError("the bulb   did not\nanswer"), "the bulb did not answer", id="spaces and line ends"),
        pytest.param(ValueError(""), "ValueError", id="no message"),
        pytest.param(ValueError("  \n "), "ValueError", id="a blank message"),
        pytest.param(TimeoutError(), "timeout", id="a timeout"),
        pytest.param(TimeoutError("the hub gave up after 30 s"), "timeout", id="a timeout with its own words"),
        pytest.param(RuntimeError("x" * 500), "x" * 200, id="a very long message"),
    ],
)
def test_an_error_is_told_in_one_short_line(error: Exception, text: str) -> None:
    assert error_text(error) == text


async def test_at_most_eight_calls_are_in_flight_at_once() -> None:
    services = FakeServices()
    services.turns = 3

    progress = await async_run_plan(plan_of([f"light.lamp_{number}" for number in range(20)]), services)

    assert services.most_at_once == 8
    assert progress.succeeded == 20


async def test_the_number_of_calls_in_flight_can_be_set() -> None:
    three = FakeServices()
    three.turns = 3
    one = FakeServices()
    one.turns = 3

    await async_run_plan(plan_of([f"light.lamp_{number}" for number in range(20)]), three, max_parallel=3)
    await async_run_plan(plan_of(["light.living", "light.hall"]), one, max_parallel=1)

    assert three.most_at_once == 3
    assert one.log == ["start light.living", "end light.living", "start light.hall", "end light.hall"]


async def test_the_progress_handed_in_is_filled_while_the_plan_runs() -> None:
    services = FakeServices()
    let_go = services.hold("light.bedroom")
    progress = RunProgress()

    running = asyncio.create_task(
        async_run_plan(plan_of(["light.living", "light.hall"], ["light.bedroom"]), services, progress=progress)
    )
    await until(lambda: "start light.bedroom" in services.log)
    so_far = (progress.total, progress.succeeded, progress.pending)
    let_go.set()

    assert await running is progress
    assert so_far == (3, 2, 1)
    assert (progress.succeeded, progress.pending) == (3, 0)


async def test_cancelling_a_run_stops_it_without_recording_a_failure() -> None:
    services = FakeServices()
    services.hold("light.hall")
    progress = RunProgress()
    running = asyncio.create_task(
        async_run_plan(plan_of(["light.hall"], ["light.bedroom"]), services, progress=progress)
    )
    await until(lambda: services.calls)

    running.cancel()
    with pytest.raises(asyncio.CancelledError):
        await running

    assert services.cancelled == ["light.hall"]
    assert services.calls == ["light.turn_off light.hall"]
    assert (progress.succeeded, progress.failures, progress.pending) == (0, [], 2)


async def test_an_empty_plan_calls_nothing() -> None:
    services = FakeServices()

    progress = await async_run_plan(ActivationPlan(), services)

    assert services.calls == []
    assert (progress.total, progress.succeeded, progress.failures, progress.pending) == (0, 0, [], 0)


def test_what_is_pending_never_goes_below_zero() -> None:
    progress = RunProgress(total=1, succeeded=1, failures=[failure(0, "lights", "light.hall", "timeout")])

    assert progress.pending == 0


# ── What an activation is called, and when a trigger may start one ───────────


@pytest.mark.parametrize(
    ("succeeded", "failed", "pending", "status"),
    [
        (0, 0, 0, "ok"),
        (5, 0, 0, "ok"),
        (4, 1, 0, "partial"),
        (0, 3, 0, "failed"),
        # While anything is still to come it is running, whatever happened so far.
        (0, 0, 3, "running"),
        (2, 0, 1, "running"),
        (0, 1, 4, "running"),
    ],
)
def test_an_activation_is_ok_partial_failed_or_still_running(
    succeeded: int, failed: int, pending: int, status: str
) -> None:
    assert activation_status(succeeded, failed, pending) == status


def house_in(active: str | None) -> ModesRecord:
    """The record of a house in that mode. Away starts by itself only from home or night; night from any."""
    modes = [
        mode("home"),
        mode("away", triggers=triggers(away={"minutes": 10}, from_modes=["home", "night"])),
        mode("night", triggers=triggers(time="23:30")),
        mode("vacation"),
    ]
    return ModesRecord(
        value={"modes": modes},
        revision=1,
        updated_at=None,
        updated_by=None,
        fingerprint="",
        active_mode=active,
        last_activation=None,
    )


@pytest.mark.parametrize(
    ("active", "mode_id", "allowed"),
    [
        pytest.param("home", "away", True, id="from a mode it lists"),
        pytest.param("night", "away", True, id="from the other mode it lists"),
        pytest.param("vacation", "away", False, id="from a mode it does not list"),
        pytest.param(None, "away", True, id="from no mode at all"),
        pytest.param("away", "away", False, id="to the mode the house is in"),
        pytest.param("vacation", "night", True, id="a mode that lists none starts from any"),
        pytest.param("night", "night", False, id="a mode that lists none, already in it"),
        pytest.param("home", "movie", False, id="a mode the document does not have"),
    ],
)
def test_a_trigger_may_switch_the_house_only_from_the_modes_listed_and_never_to_its_own(
    active: str | None, mode_id: str, allowed: bool
) -> None:
    assert should_auto_activate(house_in(active), mode_id) is allowed


# ── The runtime ──────────────────────────────────────────────────────────────


class Home:
    """A house with its modes saved, and the runtime that switches it."""

    def __init__(
        self,
        *modes: dict[str, Any],
        house: dict[str, EntityView] | None = None,
        active: str | None = None,
        call_timeout: float | None = None,
        max_parallel: int | None = None,
    ) -> None:
        self.house: dict[str, EntityView] = house or {}
        self.backend = FakeBackend(
            {
                "value": {"modes": list(modes)},
                "revision": 7,
                "updated_at": "2026-02-27T18:30:00+00:00",
                "updated_by": ADMIN.id,
                "active": {"mode_id": active, "last_activation": None},
            }
        )
        self.clock = FakeClock()
        self.services = FakeServices()
        self.store = HouseModesStore(self.backend, clock=self.clock.iso)
        # How many times the runtime looked at the house.
        self.views = 0
        # Only what a test sets is handed on; the rest stay the runtime's own, as in modes.py.
        limits: dict[str, Any] = {}
        if call_timeout is not None:
            limits["call_timeout"] = call_timeout
        if max_parallel is not None:
            limits["max_parallel"] = max_parallel
        self.runtime = HouseModesRuntime(
            self.store,
            house_view=self._view,
            call_service=self.services,
            clock=self.clock.iso,
            monotonic=self.clock.monotonic,
            **limits,
        )
        # The status of the last activation each time the listeners were told.
        self.heard: list[str] = []
        self.runtime.add_listener(lambda: self.heard.append(self.record.last_activation["status"]))

    def _view(self) -> dict[str, EntityView]:
        self.views += 1
        return self.house

    @property
    def record(self) -> ModesRecord:
        """What the store holds now."""
        record = self.store.cached
        assert record is not None, "nothing has read the modes yet"
        return record

    async def activate(
        self, mode_ref: str, context: ActivationContext = ALEX, **options: Any
    ) -> dict[str, Any] | None:
        return await self.runtime.async_activate(mode_ref, context, **options)


async def test_activating_a_mode_makes_its_calls_and_answers_what_happened() -> None:
    away = mode("away", lights("off"), media("pause"), locks("lock.front_door"))
    home = Home(
        mode("home"),
        away,
        house={
            "light.living": EntityView("on"),
            "light.hall": EntityView("off"),
            "light.bedroom": EntityView("on"),
            "media_player.tv": EntityView("playing"),
            "lock.front_door": EntityView("unlocked"),
        },
    )
    home.services.during = lambda _entity: home.clock.advance(1)

    result = await home.activate("away")

    assert home.services.calls == [
        "light.turn_off light.bedroom",
        "light.turn_off light.living",
        "media_player.media_pause media_player.tv",
        "lock.lock lock.front_door",
    ]
    # Three actions made four calls, a second each; the hall light was off already.
    assert result == {
        "mode_id": "away",
        "mode_name": "Away",
        "status": "ok",
        "actions": 3,
        "calls": 4,
        "succeeded": 4,
        "failed": 0,
        "failures": [],
        "skipped": 1,
        "pending": 0,
        "started_at": "2026-03-02T09:00:00+00:00",
        "finished_at": "2026-03-02T09:00:04+00:00",
        "source": "user",
        "trigger": None,
        "user_id": "user-alex",
        "user_name": "Alex",
    }
    # The house is looked at once, when the mode starts.
    assert home.views == 1


async def test_every_call_is_made_for_whoever_asked() -> None:
    home = Home(
        mode("away", lights("off"), media("pause")),
        house={"light.living": EntityView("on"), "media_player.tv": EntityView("playing")},
    )

    await home.activate("away")

    assert home.services.contexts == [ALEX, ALEX]
    assert home.services.data == [{"entity_id": "light.living"}, {"entity_id": "media_player.tv"}]


async def test_the_calls_of_a_mode_run_eight_at_a_time_unless_the_runtime_is_told_otherwise() -> None:
    lamps = {f"light.lamp_{number:02}": EntityView("on") for number in range(12)}
    usual = Home(mode("night", lights("off")), house=lamps)
    usual.services.turns = 2
    limited = Home(mode("night", lights("off")), house=lamps, max_parallel=2)
    limited.services.turns = 2

    await usual.activate("night")
    await limited.activate("night")

    # modes.py sets no limit of its own, so eight is what a real house gets.
    assert (usual.services.most_at_once, limited.services.most_at_once) == (8, 2)
    assert (len(usual.services.calls), len(limited.services.calls)) == (12, 12)


async def test_the_house_is_in_the_new_mode_while_its_calls_still_run() -> None:
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")}, active="home")
    seen: list[tuple[str | None, dict[str, Any] | None]] = []
    home.services.during = lambda _entity: seen.append(
        (home.record.active_mode, copy.deepcopy(home.record.last_activation))
    )

    result = await home.activate("away")

    assert result is not None
    assert seen == [("away", {**result, "status": "running", "succeeded": 0, "pending": 1, "finished_at": None})]
    assert [save["active"]["mode_id"] for save in home.backend.saves] == ["away", "away"]
    assert [save["active"]["last_activation"]["status"] for save in home.backend.saves] == ["running", "ok"]
    # Switching the house is not a change of the modes: the editors' fingerprint still holds.
    assert {save["revision"] for save in home.backend.saves} == {7}
    assert home.record.last_activation == result


async def test_an_answer_that_cannot_wait_reads_the_counts_so_far() -> None:
    home = Home(
        mode("away", lights("off"), run("script.leaving")),
        house={"light.living": EntityView("on"), "light.hall": EntityView("on"), "script.leaving": EntityView("off")},
    )
    seen: dict[str, dict[str, Any] | None] = {}
    home.services.during = lambda entity_id: seen.update({entity_id: home.runtime.progress_result()})
    assert home.runtime.progress_result() is None

    result = await home.activate("away")

    # The script is the second wave: by then both lights are done.
    so_far = seen["script.leaving"]
    assert result is not None and so_far is not None
    assert so_far == {**result, "status": "running", "succeeded": 2, "pending": 1, "finished_at": None}
    assert home.runtime.progress_result() is None


async def test_listeners_are_told_when_a_mode_starts_and_when_it_has_finished() -> None:
    home = Home(mode("away", lights("off")), house={"light.living": EntityView("on")})

    await home.activate("away")

    assert home.heard == ["running", "ok"]


async def test_a_listener_that_was_removed_is_no_longer_told() -> None:
    home = Home(mode("home"))
    told: list[str] = []
    remove = home.runtime.add_listener(lambda: told.append("removed"))
    home.runtime.add_listener(lambda: told.append("kept"))

    remove()
    # A second time does no harm.
    remove()
    await home.activate("home")

    assert told == ["kept", "kept"]


async def test_a_listener_that_removes_itself_while_it_is_told_does_not_make_the_next_one_miss_out() -> None:
    home = Home(mode("home"))
    told: list[str] = []
    removers: list[Callable[[], None]] = []

    def once() -> None:
        told.append("once")
        removers[0]()

    removers.append(home.runtime.add_listener(once))
    home.runtime.add_listener(lambda: told.append("the next one"))

    await home.activate("home")

    assert told == ["once", "the next one", "the next one"]


async def test_a_listener_that_fails_is_logged_and_stops_neither_the_others_nor_the_mode(
    caplog: pytest.LogCaptureFixture,
) -> None:
    home = Home(mode("away", lights("off")), house={"light.living": EntityView("on")})
    told: list[str] = []

    def broken() -> None:
        raise RuntimeError("the entity is gone")

    home.runtime.add_listener(broken)
    home.runtime.add_listener(lambda: told.append("after the broken one"))

    result = await home.activate("away")

    assert result is not None and result["status"] == "ok"
    assert told == ["after the broken one", "after the broken one"]
    assert logged(caplog, logging.ERROR) == ["A house mode listener failed", "A house mode listener failed"]
    errors = [entry.exc_info[1] for entry in caplog.records if entry.name == LOGGER and entry.exc_info]
    assert [str(error) for error in errors] == ["the entity is gone", "the entity is gone"]


async def test_a_mode_that_does_not_exist_is_refused_and_nothing_happens() -> None:
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")})

    with pytest.raises(UnknownModeError, match=re.escape("There is no house mode 'movie'.")):
        await home.activate("movie")

    assert (home.services.calls, home.backend.saves, home.heard, home.views) == ([], [], [], 0)


async def test_a_mode_is_found_by_its_name_only_when_names_are_asked_for() -> None:
    home = Home(mode("home"), mode("away", name="Out of the house"))

    with pytest.raises(UnknownModeError):
        await home.activate(" OUT OF THE HOUSE ")
    by_name = await home.activate(" OUT OF THE HOUSE ", match_name=True)

    assert by_name is not None and by_name["mode_id"] == "away"


async def test_an_id_is_tried_before_a_name() -> None:
    home = Home(mode("night", name="Away"), mode("away", name="Night"))

    result = await home.activate("night", match_name=True)

    assert result is not None and (result["mode_id"], result["mode_name"]) == ("night", "Away")


async def test_an_activation_that_is_declined_does_nothing_and_answers_nothing() -> None:
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")}, active="home")
    asked: list[tuple[str | None, str]] = []

    def decline(record: ModesRecord, mode_id: str) -> bool:
        asked.append((record.active_mode, mode_id))
        return False

    result = await home.activate("away", BY_THE_CLOCK, only_if=decline)

    assert result is None
    assert asked == [("home", "away")]
    assert (home.services.calls, home.backend.saves, home.heard, home.views) == ([], [], [], 0)


async def test_a_mode_asked_for_by_its_name_is_decided_on_by_its_id() -> None:
    home = Home(mode("home"), mode("away", name="Out of the house"), active="home")
    asked: list[str] = []

    def decline(_record: ModesRecord, mode_id: str) -> bool:
        asked.append(mode_id)
        return False

    await home.activate("out of the house", BY_THE_CLOCK, only_if=decline, match_name=True)

    assert asked == ["away"]


async def test_an_activation_that_is_let_through_says_which_trigger_started_it() -> None:
    home = Home(mode("home"), mode("night"), active="home")

    result = await home.activate("night", BY_THE_CLOCK, only_if=should_auto_activate)

    assert result is not None
    assert (result["source"], result["trigger"], result["user_id"], result["user_name"]) == (
        "trigger",
        "time",
        None,
        None,
    )
    assert home.record.active_mode == "night"


async def test_a_second_activation_waits_for_the_first_and_the_house_ends_in_the_mode_chosen_last() -> None:
    home = Home(
        mode("home"),
        mode("away", lights("off")),
        mode("night", media("pause")),
        house={"light.living": EntityView("on"), "media_player.tv": EntityView("playing")},
    )
    let_go = home.services.hold("light.living")
    first = asyncio.create_task(home.activate("away"))
    await until(lambda: home.services.calls)
    second = asyncio.create_task(home.activate("night"))
    await let_others_run()

    # Night has not started: its call was not made and the house is still in away.
    waiting = (list(home.services.calls), home.record.active_mode)
    let_go.set()
    results = [await first, await second]

    assert waiting == (["light.turn_off light.living"], "away")
    assert [result["mode_id"] for result in results if result] == ["away", "night"]
    assert home.services.calls == ["light.turn_off light.living", "media_player.media_pause media_player.tv"]
    assert home.record.active_mode == "night"


async def test_a_trigger_that_waited_its_turn_decides_by_the_mode_the_house_is_in_by_then() -> None:
    # Night starts by itself only from away. It fires while the house is in away,
    # but behind someone who is switching it back to home.
    home = Home(
        mode("home"),
        mode("away", lights("off")),
        mode("night", media("pause"), triggers=triggers(time="23:30", from_modes=["away"])),
        house={"light.living": EntityView("on"), "media_player.tv": EntityView("playing")},
    )
    let_go = home.services.hold("light.living")
    leaving = asyncio.create_task(home.activate("away"))
    await until(lambda: home.services.calls)
    allowed_when_it_fired = should_auto_activate(home.record, "night")
    back_home = asyncio.create_task(home.activate("home"))
    by_the_clock = asyncio.create_task(home.activate("night", BY_THE_CLOCK, only_if=should_auto_activate))
    let_go.set()

    assert await by_the_clock is None
    await asyncio.gather(leaving, back_home)
    assert allowed_when_it_fired is True
    assert home.record.active_mode == "home"
    assert home.services.calls == ["light.turn_off light.living"]


async def test_a_call_that_fails_makes_the_activation_partial_and_the_house_is_in_the_mode_all_the_same() -> None:
    home = Home(
        mode("home"),
        mode("away", lights("off"), media("pause")),
        house={"light.living": EntityView("on"), "media_player.tv": EntityView("playing")},
        active="home",
    )
    home.services.errors["media_player.tv"] = RuntimeError("the TV is unplugged")

    result = await home.activate("away")

    assert result is not None
    assert (result["status"], result["calls"], result["succeeded"], result["failed"]) == ("partial", 2, 1, 1)
    assert result["failures"] == [
        {"action": 1, "kind": "media", "entity_id": "media_player.tv", "error": "the TV is unplugged"}
    ]
    assert home.record.active_mode == "away"
    assert home.heard == ["running", "partial"]


async def test_an_activation_whose_every_call_fails_has_failed() -> None:
    home = Home(mode("away", lights("off")), house={"light.living": EntityView("on")})
    home.services.errors["light.living"] = RuntimeError("the bridge is offline")

    result = await home.activate("away")

    assert result is not None
    assert (result["status"], result["succeeded"], result["failed"]) == ("failed", 0, 1)
    # Chosen is chosen: the house is in the mode even though nothing was switched.
    assert home.record.active_mode == "away"


async def test_a_named_device_that_is_missing_counts_as_a_failure_but_not_as_a_call() -> None:
    home = Home(mode("night", lights("off", "light.hall", "light.attic")), house={"light.hall": EntityView("on")})

    result = await home.activate("night")

    assert result is not None
    assert (result["status"], result["calls"], result["succeeded"], result["failed"]) == ("partial", 1, 1, 1)
    assert result["failures"] == [{"action": 0, "kind": "lights", "entity_id": "light.attic", "error": "not_found"}]


async def test_a_mode_with_nothing_to_do_is_ok_and_the_house_is_in_it() -> None:
    home = Home(mode("home"), mode("away"), active="away")

    result = await home.activate("home")

    assert result is not None
    assert (result["status"], result["actions"], result["calls"], result["skipped"]) == ("ok", 0, 0, 0)
    assert home.record.active_mode == "home"
    assert home.heard == ["ok", "ok"]


async def test_all_the_failures_are_counted_but_only_the_first_twenty_are_reported() -> None:
    missing = [f"light.missing_{number:02}" for number in range(25)]
    home = Home(mode("night", lights("off", *missing)))

    result = await home.activate("night")

    assert result is not None
    assert (result["status"], result["failed"], result["calls"]) == ("failed", 25, 0)
    assert [reported["entity_id"] for reported in result["failures"]] == missing[:20]
    assert len(home.backend.stored["active"]["last_activation"]["failures"]) == 20


async def test_a_call_that_never_answers_times_out_and_the_rest_of_the_mode_runs() -> None:
    home = Home(
        mode("away", lights("off"), run("script.leaving")),
        house={"light.living": EntityView("on"), "script.leaving": EntityView("off")},
        call_timeout=0.01,
    )
    # Never let go: only the runtime's timeout can end this call. The outer
    # one fails the test if the runtime falls back to its usual ten seconds.
    home.services.hold("light.living")

    async with asyncio.timeout(5):
        result = await home.activate("away")

    assert result is not None
    assert (result["status"], result["succeeded"], result["failed"], result["pending"]) == ("partial", 1, 1, 0)
    assert result["failures"] == [{"action": 0, "kind": "lights", "entity_id": "light.living", "error": "timeout"}]
    assert home.services.calls == ["light.turn_off light.living", "script.turn_on script.leaving"]


async def test_an_activation_is_logged_with_who_asked_and_how_long_it_took(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO, logger=LOGGER)
    home = Home(
        mode("away", lights("off")), house={"light.living": EntityView("on"), "light.hall": EntityView("off")}
    )
    home.services.during = lambda _entity: home.clock.advance(2.5)

    await home.activate("away")

    assert logged(caplog, logging.INFO) == [
        "House mode Away activated by Alex (user) in 2.5 s: 1 done, 0 failed, 1 skipped"
    ]
    assert logged(caplog, logging.WARNING) == []


@pytest.mark.parametrize(
    ("context", "who"),
    [
        pytest.param(ActivationContext("service", user_id="user-alex"), "user-alex (service)", id="a nameless user"),
        pytest.param(ActivationContext("trigger", trigger="sun"), "sun (trigger)", id="a trigger"),
        pytest.param(ActivationContext("select"), "Home Assistant (select)", id="nobody known"),
    ],
)
async def test_the_log_names_the_user_s_id_then_the_trigger_then_home_assistant(
    context: ActivationContext, who: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger=LOGGER)
    home = Home(mode("home"))

    await home.activate("home", context)

    assert logged(caplog, logging.INFO) == [f"House mode Home activated by {who} in 0.0 s: 0 done, 0 failed, 0 skipped"]


async def test_what_failed_is_logged_as_a_warning(caplog: pytest.LogCaptureFixture) -> None:
    home = Home(
        mode("away", lights("off", "light.living", "light.attic"), media("pause")),
        house={"light.living": EntityView("on"), "media_player.tv": EntityView("playing")},
    )
    home.services.errors["media_player.tv"] = RuntimeError("the TV is unplugged")

    await home.activate("away")

    # What the plan could not reach first, then what failed when called.
    assert logged(caplog, logging.WARNING) == [
        "House mode Away: light.attic: not_found; media_player.tv: the TV is unplugged"
    ]


async def test_an_activation_cut_short_stays_recorded_as_running() -> None:
    # Known gap, pinned as it is today: when the task is cancelled (Home
    # Assistant stopping in the middle of a mode) nothing writes the end, so
    # the file, and the select entity after the restart, say "running" until
    # the next activation.
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")})
    home.services.hold("light.living")
    activation = asyncio.create_task(home.activate("away"))
    await until(lambda: home.services.calls)

    activation.cancel()
    with pytest.raises(asyncio.CancelledError):
        await activation

    last = home.backend.stored["active"]["last_activation"]
    assert (last["status"], last["pending"], last["finished_at"]) == ("running", 1, None)
    assert home.heard == ["running"]
    assert home.runtime.progress_result() is None
    # The next activation is not held up by it.
    after = await home.activate("home")
    assert after is not None and after["status"] == "ok"


async def test_a_mode_whose_start_cannot_be_saved_does_not_run() -> None:
    # Pinned as it is today: the mode is saved as the active one before its
    # first call, and when that save fails none of its actions run.
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")}, active="home")
    home.backend.save_error = OSError("the disk is full")

    with pytest.raises(OSError, match="the disk is full"):
        await home.activate("away")

    assert (home.services.calls, home.heard) == ([], [])
    assert home.record.active_mode == "home"


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "known defect, house_modes.py:993: the running activation is set before the first save and only "
        "cleared around the calls, so when that save fails progress_result() keeps answering a mode that "
        "never ran as 'running'"
    ),
)
async def test_a_mode_whose_start_could_not_be_saved_is_not_answered_as_running() -> None:
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")}, active="home")
    home.backend.save_error = OSError("the disk is full")

    with pytest.raises(OSError, match="the disk is full"):
        await home.activate("away")

    assert home.runtime.progress_result() is None


async def test_a_mode_whose_end_cannot_be_saved_stays_recorded_as_running() -> None:
    # Known gap, pinned as it is today, the same record an activation cut
    # short leaves: every call of the mode was made, but the failing save is
    # what whoever asked gets, and nothing writes the end.
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")})

    def the_disk_fills_up(_entity: str) -> None:
        home.backend.save_error = OSError("the disk is full")

    home.services.during = the_disk_fills_up

    with pytest.raises(OSError, match="the disk is full"):
        await home.activate("away")

    assert home.services.calls == ["light.turn_off light.living"]
    last = home.backend.stored["active"]["last_activation"]
    assert (last["status"], last["pending"], last["finished_at"]) == ("running", 1, None)
    assert home.record.last_activation == last
    assert home.heard == ["running"]
    assert home.runtime.progress_result() is None


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "known defect, house_modes.py:1009 with :524: the end of an activation saves its mode as the one the "
        "house is in without looking at the modes again, so a mode an administrator deleted while it ran is "
        "put back; until the next activation or restart the house is in a mode that does not exist, and a "
        "trigger limited by from_modes stays off"
    ),
)
async def test_a_mode_deleted_while_it_runs_is_not_left_as_the_mode_the_house_is_in() -> None:
    home = Home(mode("home"), mode("away", lights("off")), house={"light.living": EntityView("on")})
    let_go = home.services.hold("light.living")
    activation = asyncio.create_task(home.activate("away"))
    await until(lambda: home.services.calls)

    # The save itself drops the mode that is gone, as it does for any other.
    outcome = await home.store.async_write([mode("home")], home.record.fingerprint, ADMIN)
    let_go.set()
    await activation

    # Not an assert: under the marker only the last line may be what fails today.
    if (outcome.status, outcome.record.active_mode) != ("saved", None):
        pytest.fail("the write did not go as this case needs it to")
    assert home.record.active_mode is None


# ── Presence ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("states", "summary"),
    [
        pytest.param({"person.sam": "home", "person.alex": "not_home"}, "home", id="one of two is home"),
        pytest.param({"person.sam": "not_home", "person.alex": "not_home"}, "away", id="both are out"),
        pytest.param({"person.sam": "work", "person.alex": "not_home"}, "away", id="a zone that is not home"),
        pytest.param({"person.sam": "not_home", "person.alex": "unknown"}, "away", id="the only one known is out"),
        pytest.param({"person.sam": "home", "person.alex": "unavailable"}, "home", id="the only one known is home"),
        pytest.param(
            {"person.sam": "unknown", "person.alex": "unavailable", "person.kim": None}, "unknown", id="nobody is known"
        ),
        pytest.param({}, "unknown", id="the house has no persons"),
    ],
)
def test_the_house_is_home_when_someone_is_and_away_when_everyone_known_is_out(
    states: dict[str, str | None], summary: str
) -> None:
    assert presence_summary(states) == summary


def moved(old: str | None, new: str | None, **others: str | None) -> str | None:
    """What presence_transition says when Sam goes from one state to another and the others stay put.

    The others are given by first name: alex="home" is person.alex at home.
    """
    before = {"person.sam": old, **{f"person.{name}": state for name, state in others.items()}}
    after = {**before, "person.sam": new}
    return presence_transition(before, after, "person.sam")


def test_the_first_person_to_come_home_is_an_arrival() -> None:
    assert moved("not_home", "home") == "arrive"
    assert moved("not_home", "home", alex="not_home") == "arrive"
    assert moved("work", "home", alex="not_home") == "arrive"


def test_coming_home_to_someone_is_not_an_arrival() -> None:
    assert moved("not_home", "home", alex="home") is None


def test_the_last_person_to_leave_is_a_departure() -> None:
    assert moved("home", "not_home") == "away"
    assert moved("home", "not_home", alex="not_home") == "away"
    assert moved("home", "work", alex="not_home") == "away"


def test_leaving_someone_at_home_is_not_a_departure() -> None:
    assert moved("home", "not_home", alex="home") is None


@pytest.mark.parametrize("woke_up_from", ["unknown", "unavailable", None])
def test_a_tracker_that_comes_back_at_home_is_not_an_arrival(woke_up_from: str | None) -> None:
    # Also what Home Assistant does at start, when it restores every person's state.
    assert moved(woke_up_from, "home") is None
    assert moved(woke_up_from, "home", alex="not_home") is None


@pytest.mark.parametrize("went_quiet_as", ["unknown", "unavailable", None])
def test_a_tracker_that_goes_quiet_at_home_is_not_a_departure(went_quiet_as: str | None) -> None:
    assert moved("home", went_quiet_as) is None
    assert moved("home", went_quiet_as, alex="not_home") is None


def test_a_person_whose_state_is_unknown_counts_neither_as_home_nor_as_out() -> None:
    assert moved("not_home", "home", alex="unknown") == "arrive"
    assert moved("home", "not_home", alex="unavailable") == "away"


def test_moving_between_two_places_out_of_the_house_is_neither() -> None:
    assert moved("not_home", "work", alex="not_home") is None
    assert moved("work", "not_home") is None


def test_a_state_written_again_is_neither() -> None:
    assert moved("home", "home") is None
    assert moved("not_home", "not_home") is None


def test_a_person_the_house_does_not_know_is_neither() -> None:
    assert presence_transition({"person.alex": "not_home"}, {"person.alex": "not_home"}, "person.sam") is None
