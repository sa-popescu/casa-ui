"""casaui.notify: the action automations send their notifications through.

What it sends and its flood limit are tested in the plain layer
(test_notification_engine.py); here, that Home Assistant offers it and checks
what it is given.
"""

from __future__ import annotations

import pytest
import voluptuous as vol

from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.casaui.const import DOMAIN


async def test_the_action_is_offered_and_answers_who_it_reached(
    hass: HomeAssistant, casaui_entry: MockConfigEntry
) -> None:
    assert hass.services.has_service(DOMAIN, "notify")

    answer = await hass.services.async_call(
        DOMAIN,
        "notify",
        {"title": "Întreținere plătită", "message": "669,85 lei", "page": "ebloc", "level": "passive"},
        blocking=True,
        return_response=True,
    )

    # No phone with the companion app in this house.
    assert answer == {"status": "no_recipients", "targets": []}


@pytest.mark.parametrize(
    "data",
    [
        {"title": "t", "message": "m", "page": "../config"},
        {"title": "t", "message": "m", "to": "light.kitchen"},
        {"title": "t", "message": "m", "tag": "Not A Tag"},
        {"title": "t", "message": "m", "level": "loud"},
        {"title": "", "message": "m"},
        {"message": "m"},
    ],
)
async def test_what_it_cannot_send_is_refused(
    hass: HomeAssistant, casaui_entry: MockConfigEntry, data: dict[str, str]
) -> None:
    with pytest.raises(vol.Invalid):
        await hass.services.async_call(DOMAIN, "notify", data, blocking=True)
