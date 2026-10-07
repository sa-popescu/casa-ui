"""Says which of the two layers can run in this environment.

plain  modules that import no Home Assistant code. Runs anywhere.
ha     everything else, inside pytest-homeassistant-custom-component (Home
       Assistant's own fixtures). Needs Linux and Python 3.14.

Where the `ha` layer cannot run, its folder is not collected, so
`python -m pytest tests/python` still works: it runs the plain layer, and the
header of the run says what was left out and why.
"""

from __future__ import annotations

import importlib.metadata
import importlib.util
from pathlib import Path

import pytest

HA_FOLDER = Path(__file__).parent / "ha"
# The name pytest-homeassistant-custom-component registers its plugin under;
# `-p no:homeassistant` switches it off.
HA_PLUGIN = "homeassistant"


def ha_layer_left_out(config: pytest.Config) -> str | None:
    """Why the `ha` layer cannot run here, or None when it can."""
    if importlib.util.find_spec("homeassistant") is None:
        return "Home Assistant is not installed (it needs Linux and Python 3.14)"
    if not config.pluginmanager.has_plugin(HA_PLUGIN):
        return "the Home Assistant test plugin is not loaded"
    return None


def pytest_ignore_collect(collection_path: Path, config: pytest.Config) -> bool | None:
    """Leaves the `ha` folder out where it cannot run; decides nothing else."""
    if collection_path == HA_FOLDER and ha_layer_left_out(config) is not None:
        return True
    return None


def pytest_report_header(config: pytest.Config) -> str:
    reason = ha_layer_left_out(config)
    if reason is None:
        version = importlib.metadata.version("homeassistant")
        return f"casaui: the plain and ha layers can run here (Home Assistant {version})"
    return f"casaui: the plain layer runs; the ha layer is left out: {reason}"
