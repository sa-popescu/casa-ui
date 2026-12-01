"""Making an automation from a package or another YAML file editable.

Home Assistant's interface changes only automations.yaml: an automation kept
anywhere else answers 404 to its config route, so neither Home Assistant's
editor nor Casa UI's can change it. These commands move such an automation
into automations.yaml, where both can:

* ``casaui/ha/automation_source`` ``{entity_id}`` says where the automation is
  kept (file and line) and whether it can be moved, and if not, why.
* ``casaui/ha/automation_move`` ``{entity_id}`` moves it.

The move never loses an automation:

1. Both files are copied first, into ``.casaui/automation_backups/<time>/``
   in the configuration folder (the newest 20 moves are kept).
2. Only the lines of that one item leave its file (automation_yaml_text.py);
   the rest of the file stays as written. Both versions of the file are then
   loaded and compared: the new one must be the old one without that item,
   or nothing is written.
3. automations.yaml is written the way Home Assistant's own editor writes it.
4. Automations are reloaded, and the moved one must be running from
   automations.yaml. If it is not, both files are put back from the copies
   and automations are reloaded again.

An item that uses ``!secret``, ``!include``, ``!env_var`` or ``!input`` stays
where it is: its loaded config would write the secret out in clear or copy the
include. Administrators only, like every ``casaui/ha/*`` command.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime
import logging
import os
from pathlib import Path
import re
import shutil
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config import AUTOMATION_CONFIG_PATH, async_hass_config_yaml, extract_domain_configs
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util.file import write_utf8_file_atomic
from homeassistant.util.yaml import Secrets, dump, load_yaml

from .automation_yaml_text import CutRefused, cut_list_item, has_resolved_tags

_LOGGER = logging.getLogger(__name__)

SOURCE_TYPE = "casaui/ha/automation_source"
MOVE_TYPE = "casaui/ha/automation_move"

# The same pattern as the app (src/services/haAdminProtocol.ts).
AUTOMATION_ENTITY_ID = re.compile(r"^automation\.[a-z0-9_]{1,250}$")
AUTOMATION_DOMAIN = "automation"
BACKUP_FOLDER = (".casaui", "automation_backups")
BACKUPS_KEPT = 20
# The order Home Assistant's editor writes the keys in (config/automation.py).
KEY_ORDER = ("id", "alias", "description", "triggers", "trigger", "conditions", "condition", "actions", "action")

# Why an automation cannot be moved; the app words each one.
REASON_UI = "already_editable"  # it is in automations.yaml already
REASON_NOT_FOUND = "not_found"  # no automation entity, or no YAML item found for it
REASON_AMBIGUOUS = "ambiguous"  # several YAML items look like it
REASON_OUTSIDE = "outside_config"  # its file is not under the configuration folder
REASON_TAGS = "uses_tags"  # !secret, !include, !env_var or !input
REASON_LAYOUT = "layout"  # the item cannot be cut out of its file with certainty
REASON_ID_TAKEN = "id_taken"  # automations.yaml already has its id

_MOVE_LOCK = "casaui_automation_move_lock"


@dataclass(frozen=True)
class Source:
    """Where an automation is kept."""

    path: Path
    line: int
    config: dict[str, Any]


class MoveRefused(Exception):
    """The automation stays where it is; ``reason`` says why."""

    def __init__(self, reason: str, detail: str = "") -> None:
        super().__init__(detail or reason)
        self.reason = reason
        self.detail = detail


def _refuse_unless_admin(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return False
    connection.send_error(
        msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only an administrator can change Home Assistant's settings."
    )
    return True


def _automation_entity(hass: HomeAssistant, entity_id: str) -> Any | None:
    component = hass.data.get(AUTOMATION_DOMAIN)
    get_entity = getattr(component, "get_entity", None)
    return get_entity(entity_id) if callable(get_entity) else None


def _automations_yaml(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(AUTOMATION_CONFIG_PATH)).resolve()


def _relative(hass: HomeAssistant, path: Path) -> str:
    try:
        return str(path.relative_to(Path(hass.config.config_dir).resolve()))
    except ValueError:
        return str(path)


async def _find_source(hass: HomeAssistant, entity_id: str) -> Source:
    """The YAML item an automation entity was loaded from."""
    entity = _automation_entity(hass, entity_id)
    raw = getattr(entity, "raw_config", None) if entity is not None else None
    if not isinstance(raw, dict):
        raise MoveRefused(REASON_NOT_FOUND)

    try:
        config = await async_hass_config_yaml(hass)
    except HomeAssistantError as error:
        raise MoveRefused(REASON_LAYOUT, str(error)) from error

    automation_id = raw.get("id")
    matches = []
    for key in extract_domain_configs(config, AUTOMATION_DOMAIN):
        items = config[key]
        for item in items if isinstance(items, list) else [items]:
            if not isinstance(item, dict):
                continue
            same = item.get("id") == automation_id if automation_id is not None else item == raw
            if same:
                matches.append(item)
    if not matches:
        raise MoveRefused(REASON_NOT_FOUND)
    if len(matches) > 1:
        raise MoveRefused(REASON_AMBIGUOUS)
    item = matches[0]
    file = getattr(item, "__config_file__", None)
    line = getattr(item, "__line__", None)
    if not isinstance(file, str) or not isinstance(line, int):
        raise MoveRefused(REASON_LAYOUT)

    path = Path(hass.config.path(file) if not os.path.isabs(file) else file).resolve()
    if path == _automations_yaml(hass):
        raise MoveRefused(REASON_UI)
    config_dir = Path(hass.config.config_dir).resolve()
    if config_dir not in path.parents or not path.is_file():
        raise MoveRefused(REASON_OUTSIDE)
    return Source(path=path, line=line, config=dict(raw))


def _load(path: Path, secrets: Secrets) -> Any:
    return load_yaml(str(path), secrets)


def _plain(value: Any) -> Any:
    """The loaded value as plain dicts, lists and strings, for comparing."""
    if isinstance(value, dict):
        return {str(key): _plain(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_plain(item) for item in value]
    if isinstance(value, str):
        return str(value)
    return value


def _without_item(value: Any, path: Path, line: int) -> tuple[Any, bool]:
    """The loaded file without the item that starts on ``line``."""
    if isinstance(value, list):
        kept = []
        removed = False
        for item in value:
            if (
                not removed
                and isinstance(item, dict)
                and getattr(item, "__line__", None) == line
                and Path(str(getattr(item, "__config_file__", ""))).resolve() == path
            ):
                removed = True
                continue
            plain, removed_inside = _without_item(item, path, line)
            removed = removed or removed_inside
            kept.append(plain)
        return kept, removed
    if isinstance(value, dict):
        result = {}
        removed = False
        for key, item in value.items():
            plain, removed_inside = _without_item(item, path, line)
            removed = removed or removed_inside
            result[str(key)] = plain
        return result, removed
    return _plain(value), False


def _new_id(taken: set[str]) -> str:
    # Like Home Assistant's editor: the time in milliseconds.
    candidate = int(time.time() * 1000)
    while str(candidate) in taken:
        candidate += 1
    return str(candidate)


def _ordered(config: dict[str, Any], automation_id: str) -> dict[str, Any]:
    ordered: dict[str, Any] = {"id": automation_id}
    for key in KEY_ORDER[1:]:
        if key in config:
            ordered[key] = config[key]
    for key, value in config.items():
        if key not in ordered:
            ordered[key] = value
    return ordered


def _prepare(hass: HomeAssistant, source: Source) -> dict[str, Any]:
    """Everything the move writes, checked, before anything is written."""
    secrets = Secrets(Path(hass.config.config_dir))
    text = source.path.read_text(encoding="utf-8")
    try:
        cut = cut_list_item(text, source.line)
    except CutRefused as error:
        raise MoveRefused(error.reason) from error
    if has_resolved_tags(cut.block):
        raise MoveRefused(REASON_TAGS)

    # The cut is right only if the file loads as before, without that item.
    before, removed = _without_item(_load(source.path, secrets), source.path, source.line)
    if not removed:
        raise MoveRefused(REASON_LAYOUT)
    check = source.path.with_name(f".{source.path.name}.casaui-check")
    try:
        write_utf8_file_atomic(str(check), cut.text)
        after = _plain(_load(check, secrets))
    except HomeAssistantError as error:
        raise MoveRefused(REASON_LAYOUT, str(error)) from error
    finally:
        check.unlink(missing_ok=True)
    # load_yaml stamps the check file's name on what it loads, so compare plain.
    if after != before:
        raise MoveRefused(REASON_LAYOUT)

    automations_path = _automations_yaml(hass)
    current = load_yaml(str(automations_path)) if automations_path.is_file() else None
    automations = list(current) if isinstance(current, list) else []
    if current is not None and not isinstance(current, list):
        raise MoveRefused(REASON_LAYOUT)
    taken = {str(item.get("id")) for item in automations if isinstance(item, dict) and item.get("id") is not None}
    automation_id = source.config.get("id")
    if automation_id is not None:
        automation_id = str(automation_id)
        if automation_id in taken:
            raise MoveRefused(REASON_ID_TAKEN)
    else:
        automation_id = _new_id(taken)
    automations.append(_ordered(source.config, automation_id))
    return {
        "id": automation_id,
        "source_text": cut.text,
        "automations_text": dump(automations),
        "automations_path": automations_path,
    }


def _back_up(hass: HomeAssistant, files: list[Path]) -> Path:
    config_dir = Path(hass.config.config_dir).resolve()
    root = config_dir.joinpath(*BACKUP_FOLDER)
    folder = root / datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    for file in files:
        if not file.is_file():
            continue
        target = folder / file.relative_to(config_dir)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, target)
    # The newest moves are enough to undo one by hand.
    older = sorted((entry for entry in root.iterdir() if entry.is_dir()), reverse=True)[BACKUPS_KEPT:]
    for entry in older:
        shutil.rmtree(entry, ignore_errors=True)
    return folder


def _restore(hass: HomeAssistant, folder: Path, files: list[Path]) -> None:
    config_dir = Path(hass.config.config_dir).resolve()
    for file in files:
        copy = folder / file.relative_to(config_dir)
        if copy.is_file():
            shutil.copy2(copy, file)
        elif file.is_file():
            # automations.yaml did not exist before the move.
            file.unlink()


def _write(prepared: dict[str, Any], source: Source) -> None:
    write_utf8_file_atomic(str(prepared["automations_path"]), prepared["automations_text"])
    write_utf8_file_atomic(str(source.path), prepared["source_text"])


def _running_from_automations_yaml(hass: HomeAssistant, automation_id: str) -> str | None:
    """The entity id of the moved automation, if it runs, else None."""
    component = hass.data.get(AUTOMATION_DOMAIN)
    for entity in getattr(component, "entities", []):
        if getattr(entity, "unique_id", None) != automation_id:
            continue
        raw = getattr(entity, "raw_config", None)
        # An automation whose config failed to load is an
        # UnavailableAutomationEntity: present, but not running.
        if type(entity).__name__ == "UnavailableAutomationEntity" or not isinstance(raw, dict):
            return None
        return entity.entity_id
    return None


async def async_move_automation(hass: HomeAssistant, entity_id: str) -> dict[str, Any]:
    """Move one automation into automations.yaml; raise MoveRefused if not."""
    lock: asyncio.Lock = hass.data.setdefault(_MOVE_LOCK, asyncio.Lock())
    async with lock:
        source = await _find_source(hass, entity_id)
        prepared = await hass.async_add_executor_job(_prepare, hass, source)
        files = [source.path, prepared["automations_path"]]
        folder = await hass.async_add_executor_job(_back_up, hass, files)
        new_entity_id: str | None = None
        try:
            await hass.async_add_executor_job(_write, prepared, source)
            await hass.services.async_call(AUTOMATION_DOMAIN, "reload", blocking=True)
            new_entity_id = _running_from_automations_yaml(hass, prepared["id"])
        except (OSError, HomeAssistantError) as error:
            _LOGGER.warning("Moving %s failed: %s", entity_id, error)
        if new_entity_id is None:
            _LOGGER.warning(
                "%s did not run from %s after the move; putting %s back from %s",
                entity_id,
                AUTOMATION_CONFIG_PATH,
                _relative(hass, source.path),
                _relative(hass, folder),
            )
            await hass.async_add_executor_job(_restore, hass, folder, files)
            await hass.services.async_call(AUTOMATION_DOMAIN, "reload", blocking=True)
            raise MoveRefused("rolled_back")
        _LOGGER.info(
            "Moved %s from %s to %s (copies in %s)",
            entity_id,
            _relative(hass, source.path),
            AUTOMATION_CONFIG_PATH,
            _relative(hass, folder),
        )
        return {
            "id": prepared["id"],
            "entity_id": new_entity_id,
            "file": _relative(hass, source.path),
            "backup": _relative(hass, folder),
        }


async def async_automation_source(hass: HomeAssistant, entity_id: str) -> dict[str, Any]:
    """Where an automation is kept and whether it can be moved."""
    try:
        source = await _find_source(hass, entity_id)
    except MoveRefused as refused:
        return {"movable": False, "reason": refused.reason, "file": None, "line": None}
    answer: dict[str, Any] = {"file": _relative(hass, source.path), "line": source.line}
    try:
        await hass.async_add_executor_job(_prepare, hass, source)
    except MoveRefused as refused:
        return {**answer, "movable": False, "reason": refused.reason}
    except (OSError, HomeAssistantError) as error:
        _LOGGER.debug("Checking %s for a move failed: %s", entity_id, error)
        return {**answer, "movable": False, "reason": REASON_LAYOUT}
    return {**answer, "movable": True, "reason": None}


def _valid_entity_id(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if AUTOMATION_ENTITY_ID.match(msg["entity_id"]):
        return True
    connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Unknown automation.")
    return False


@websocket_api.websocket_command({vol.Required("type"): SOURCE_TYPE, vol.Required("entity_id"): str})
@websocket_api.async_response
async def _ws_source(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or not _valid_entity_id(connection, msg):
        return
    connection.send_result(msg["id"], await async_automation_source(hass, msg["entity_id"]))


@websocket_api.websocket_command({vol.Required("type"): MOVE_TYPE, vol.Required("entity_id"): str})
@websocket_api.async_response
async def _ws_move(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if _refuse_unless_admin(connection, msg) or not _valid_entity_id(connection, msg):
        return
    try:
        result = await async_move_automation(hass, msg["entity_id"])
    except MoveRefused as refused:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_ALLOWED, refused.reason)
        return
    except (OSError, HomeAssistantError) as error:
        _LOGGER.exception("Moving %s failed", msg["entity_id"])
        connection.send_error(msg["id"], websocket_api.ERR_UNKNOWN_ERROR, str(error))
        return
    connection.send_result(msg["id"], result)


def async_register_automation_move(hass: HomeAssistant) -> None:
    """Register the commands, once per start."""
    websocket_api.async_register_command(hass, _ws_source)
    websocket_api.async_register_command(hass, _ws_move)
