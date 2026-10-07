"""The plain layer: the integration's modules that need no Home Assistant.

custom_components/casaui/__init__.py imports Home Assistant, so nothing can be
imported as custom_components.casaui.<name> without it. Here the modules are
loaded under a stand-in package, casaui_plain, whose only content is a
__path__ pointing at the integration's directory:

    from casaui_plain import shared_store

runs shared_store.py itself, its relative imports resolve inside the stand-in,
and the real __init__.py never runs.

The fakes the tests share are in plain_fakes.py, next to this file.
"""

from __future__ import annotations

from pathlib import Path
import sys
import types

PLAIN_PACKAGE = "casaui_plain"
INTEGRATION_DIRECTORY = Path(__file__).resolve().parents[3] / "custom_components" / "casaui"


def install_plain_package() -> None:
    """Puts the stand-in package in sys.modules, once."""
    if PLAIN_PACKAGE in sys.modules:
        return
    package = types.ModuleType(PLAIN_PACKAGE)
    package.__path__ = [str(INTEGRATION_DIRECTORY)]
    sys.modules[PLAIN_PACKAGE] = package


# At import, so it is there before pytest imports the first test module.
install_plain_package()
