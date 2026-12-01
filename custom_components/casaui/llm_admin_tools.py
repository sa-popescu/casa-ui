"""Home Assistant administration for an assistant, through Model Context Protocol.

Casa UI is the front of the house and Home Assistant the engine; an assistant
connected through Home Assistant's Model Context Protocol Server does the
administrator's chores so nobody has to open Home Assistant itself. These
tools join the "Casa UI diagnostics" API (llm_tools.py):

* ``casaui_ha_commands`` lists the websocket commands Home Assistant knows
  (integrations, the Marketplace, registries...), optionally by prefix.
* ``casaui_ha_command`` runs one of them as the calling administrator, the
  same way Home Assistant's own pages do: delete or reload an integration
  entry, remove or download a Marketplace repository, rename an entity.
* ``casaui_config_file_read`` / ``casaui_config_file_write`` read and change
  YAML files under the configuration folder. Every write keeps a copy of the
  old file under ``.casaui/backups/<time>/`` and, when Home Assistant's
  configuration check then fails, puts the old file back and says why.

Every call answers an administrator only, and every change is written to
``.casaui/admin_audit.jsonl`` and to the integration's info log. secrets.yaml
and the ``.storage`` folder are never read or written, and subscriptions are
refused (an answer is one result, not a stream).
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
import json
import logging
from pathlib import Path, PurePosixPath
import shutil
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:  # The plain test layer loads this module without Home Assistant.
    from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

STATE_DIR = ".casaui"
BACKUP_DIR = f"{STATE_DIR}/backups"
AUDIT_FILE = f"{STATE_DIR}/admin_audit.jsonl"
COMMAND_TIMEOUT_S = 120
MAX_FILE_BYTES = 512 * 1024
YAML_SUFFIXES = (".yaml", ".yml")
# Never handed to an assistant, never overwritten by one.
FORBIDDEN_NAMES = {"secrets.yaml", "secrets.yml"}
FORBIDDEN_PARTS = {".storage", STATE_DIR, ".git", "deps", "tts", ".cloud"}
# Commands that answer with a stream, or that would hand out or change
# credentials (auth_provider/... sets and changes passwords).
REFUSED_COMMAND_WORDS = ("subscribe", "auth/", "auth_provider", "long_lived_access_token", "refresh_token")
# Payload fields never written to the audit file or the log.
SECRET_KEY_WORDS = ("password", "token", "secret", "api_key", "apikey", "credential")
SECRET_KEYS = {"pin", "code", "otp", "key"}
# Write sessions kept under .casaui/backups; older ones are removed.
MAX_BACKUP_SESSIONS = 50


# One file write at a time: the configuration check before and after a write
# must not see another write half done.
_WRITE_LOCK = asyncio.Lock()


class AdminToolError(Exception):
    """A refusal the assistant reads as the tool's error."""


# --------------------------------------------------------------------- files


def resolve_config_path(config_dir: str, relative: str) -> Path:
    """The file under the configuration folder, or AdminToolError."""
    text = (relative or "").strip().replace("\\", "/")
    if not text:
        raise AdminToolError("Give the file's path relative to the configuration folder.")
    pure = PurePosixPath(text)
    if pure.is_absolute():
        # /config/configuration.yaml is how people name it.
        parts = pure.parts[1:]
        if parts and parts[0] == Path(config_dir).name:
            parts = parts[1:]
        pure = PurePosixPath(*parts) if parts else PurePosixPath(".")
    if any(part in ("..", "") for part in pure.parts) or not pure.parts or pure == PurePosixPath("."):
        raise AdminToolError("The path must stay inside the configuration folder.")
    if pure.suffix.lower() not in YAML_SUFFIXES:
        raise AdminToolError("Only YAML files (.yaml, .yml) can be read or written here.")
    if pure.name.lower() in FORBIDDEN_NAMES or any(part in FORBIDDEN_PARTS for part in pure.parts):
        raise AdminToolError("That file is off limits: it holds secrets or Home Assistant's own storage.")
    base = Path(config_dir).resolve()
    target = (base / Path(*pure.parts)).resolve()
    if base not in target.parents:
        raise AdminToolError("The path must stay inside the configuration folder.")
    # A link with an innocent name must not lead to a forbidden file either.
    inside = target.relative_to(base)
    if target.name.lower() in FORBIDDEN_NAMES or any(part in FORBIDDEN_PARTS for part in inside.parts):
        raise AdminToolError("That file is off limits: it holds secrets or Home Assistant's own storage.")
    return target


def read_config_file(config_dir: str, relative: str) -> dict[str, Any]:
    target = resolve_config_path(config_dir, relative)
    if not target.is_file():
        return {"path": relative, "exists": False, "content": None}
    data = target.read_bytes()
    if len(data) > MAX_FILE_BYTES:
        raise AdminToolError(f"The file is larger than {MAX_FILE_BYTES // 1024} KB.")
    return {"path": relative, "exists": True, "content": data.decode("utf-8", errors="replace")}


def backup_and_write(config_dir: str, relative: str, content: str, stamp: str) -> dict[str, Any]:
    """Copies the old file aside, then writes the new one. Returns what restore() needs."""
    target = resolve_config_path(config_dir, relative)
    encoded = content.encode("utf-8")
    if len(encoded) > MAX_FILE_BYTES:
        raise AdminToolError(f"The new content is larger than {MAX_FILE_BYTES // 1024} KB.")
    base = Path(config_dir).resolve()
    backup: Path | None = None
    if target.exists():
        backup = base / BACKUP_DIR / stamp / target.relative_to(base)
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(target, backup)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.casaui-new")
    temporary.write_bytes(encoded)
    temporary.replace(target)
    return {
        "target": str(target),
        "backup": str(backup) if backup else None,
        "backup_relative": str(backup.relative_to(base)) if backup else None,
    }


def prune_backups(config_dir: str, keep: int = MAX_BACKUP_SESSIONS) -> None:
    """Removes the oldest write sessions under .casaui/backups beyond `keep`.

    The folder names are UTC stamps, so their order is their age.
    """
    root = Path(config_dir) / BACKUP_DIR
    if not root.is_dir():
        return
    sessions = sorted(child for child in root.iterdir() if child.is_dir() and not child.is_symlink())
    for old in sessions[: max(0, len(sessions) - keep)]:
        shutil.rmtree(old, ignore_errors=True)


def _secret_key(key: str) -> bool:
    lowered = key.lower()
    return lowered in SECRET_KEYS or any(word in lowered for word in SECRET_KEY_WORDS)


def redact(value: Any) -> Any:
    """`value` with every field that may hold a secret replaced, for the audit."""
    if isinstance(value, dict):
        return {
            key: "***" if _secret_key(str(key)) else redact(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [redact(item) for item in value]
    return value


def restore(written: dict[str, Any]) -> None:
    target = Path(written["target"])
    if written["backup"]:
        shutil.copy2(written["backup"], target)
    else:
        target.unlink(missing_ok=True)


def append_audit(config_dir: str, row: dict[str, Any]) -> None:
    path = Path(config_dir) / AUDIT_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")


async def audit(hass: HomeAssistant, user_name: str | None, action: str, detail: dict[str, Any]) -> None:
    detail = redact(detail)
    row = {"at": datetime.now(UTC).isoformat(), "user": user_name, "action": action, **detail}
    _LOGGER.info("Assistant administration by %s: %s %s", user_name, action, detail)
    try:
        await hass.async_add_executor_job(append_audit, hass.config.config_dir, row)
    except OSError as err:
        _LOGGER.info("Casa UI could not write its administration audit: %s", err)


async def check_configuration(hass: HomeAssistant) -> list[str]:
    """Home Assistant's own configuration check; the messages of what fails."""
    from homeassistant.helpers.check_config import async_check_ha_config_file  # noqa: PLC0415

    result = await async_check_ha_config_file(hass)
    return [f"{error.domain or 'configuration'}: {error.message}" for error in result.errors]


# ------------------------------------------------------------------ commands


def command_types(hass: HomeAssistant, prefix: str | None = None) -> list[str]:
    from homeassistant.components.websocket_api import const as ws_const  # noqa: PLC0415

    handlers = hass.data.get(ws_const.DOMAIN) or {}
    found = sorted(name for name in handlers if not prefix or name.startswith(prefix))
    return [name for name in found if not _refused(name)]


def _refused(command: str) -> bool:
    lowered = command.lower()
    return any(word in lowered for word in REFUSED_COMMAND_WORDS)


def _decode(message: Any) -> dict[str, Any] | None:
    if callable(message):
        message = message()
    if isinstance(message, (bytes, bytearray)):
        message = message.decode("utf-8")
    if isinstance(message, str):
        message = json.loads(message)
    return message if isinstance(message, dict) else None


async def run_command(hass: HomeAssistant, user: Any, command: str, payload: dict[str, Any]) -> Any:
    """Runs one websocket command as `user` and returns its result, or raises AdminToolError."""
    from homeassistant.components.websocket_api.connection import ActiveConnection  # noqa: PLC0415

    if _refused(command):
        raise AdminToolError("Subscriptions and credential commands are not available here.")
    if command not in (hass.data.get("websocket_api") or {}):
        raise AdminToolError(f"Home Assistant has no command {command!r}; casaui_ha_commands lists them.")
    if "id" in payload or "type" in payload:
        raise AdminToolError("Leave id and type out of the payload.")
    token = next(iter(getattr(user, "refresh_tokens", {}).values()), None)
    if token is None:
        raise AdminToolError("The administrator has no sign-in Home Assistant can run the command with.")

    loop = asyncio.get_running_loop()
    answer: asyncio.Future[dict[str, Any]] = loop.create_future()

    def send(message: Any) -> None:
        try:
            decoded = _decode(message)
        except ValueError:
            return
        if decoded and decoded.get("id") == 1 and decoded.get("type") == "result" and not answer.done():
            answer.set_result(decoded)

    # Newer Home Assistant also wants the remote address the command came from.
    extra: dict[str, Any] = {}
    # The argument names, not inspect.signature: that one evaluates the
    # annotations, some of which Home Assistant only imports for type checking.
    code = ActiveConnection.__init__.__code__
    if "remote" in code.co_varnames[: code.co_argcount + code.co_kwonlyargcount]:
        extra["remote"] = "casaui-assistant"
    connection = ActiveConnection(logging.LoggerAdapter(_LOGGER, {}), hass, send, user, token, **extra)
    try:
        connection.async_handle({"id": 1, "type": command, **payload})
        message = await asyncio.wait_for(answer, COMMAND_TIMEOUT_S)
    except TimeoutError as err:
        raise AdminToolError(f"{command} did not answer within {COMMAND_TIMEOUT_S} seconds.") from err
    finally:
        connection.async_handle_close()
    if not message.get("success"):
        error = message.get("error") or {}
        raise AdminToolError(f"{error.get('code', 'error')}: {error.get('message', 'The command failed.')}")
    return message.get("result")


# --------------------------------------------------------------------- tools


def build_tools(llm: Any, result: Callable[..., Any], is_admin: Callable[..., Any]) -> list[Any]:
    """The tools, made against Home Assistant's llm module (llm_tools.py imports it)."""
    import voluptuous as vol  # noqa: PLC0415 - not in the plain test layer

    annotations: dict[str, Any] = {}
    if hasattr(llm, "ToolAnnotations"):
        annotations = {
            "read": llm.ToolAnnotations(read_only=True, destructive=False, idempotent=True, open_world=False),
            "write": llm.ToolAnnotations(read_only=False, destructive=True, idempotent=False, open_world=False),
        }

    class _AdminTool(llm.Tool):
        # Home Assistant wants every tool to name the integration it comes from.
        integration = "casaui"
        kind = "write"

        def __init__(self) -> None:
            if annotations:
                self.annotations = annotations[self.kind]

        async def _run(self, hass: HomeAssistant, args: dict[str, Any], user: Any) -> dict[str, Any]:
            raise NotImplementedError

        async def async_call(self, hass: HomeAssistant, tool_input: Any, llm_context: Any) -> Any:
            user = await is_admin(hass, llm_context)
            if user is None:
                return result({"error": "Only a Home Assistant administrator may do this."}, error=True)
            try:
                return result(await self._run(hass, dict(getattr(tool_input, "tool_args", None) or {}), user))
            except AdminToolError as err:
                return result({"error": str(err)}, error=True)

    class CommandsTool(_AdminTool):
        name = "casaui_ha_commands"
        kind = "read"
        description = (
            "List Home Assistant's websocket commands, optionally those starting with a prefix "
            "(for example 'config_entries/', 'config/entity_registry/', 'hacs/', 'marketplace/', 'casaui/'). "
            "Run one with casaui_ha_command."
        )
        parameters = vol.Schema({vol.Optional("prefix"): str})

        async def _run(self, hass: HomeAssistant, args: dict[str, Any], user: Any) -> dict[str, Any]:
            return {"commands": command_types(hass, args.get("prefix") or None)}

    class CommandTool(_AdminTool):
        name = "casaui_ha_command"
        description = (
            "Run one Home Assistant websocket command as the administrator, as Home Assistant's own pages do, "
            "and return its result. 'command' is the type (from casaui_ha_commands), 'payload' its other fields. "
            "Examples: casaui/ha/integration_action {entry_id, action: delete|reload|enable|disable}; "
            "config/entity_registry/update {entity_id, new_entity_id, name, area_id}. Subscriptions are refused. "
            "Every call is audited."
        )
        parameters = vol.Schema({vol.Required("command"): str, vol.Optional("payload"): dict})

        async def _run(self, hass: HomeAssistant, args: dict[str, Any], user: Any) -> dict[str, Any]:
            command = str(args.get("command") or "").strip()
            payload = args.get("payload") or {}
            if not isinstance(payload, dict):
                raise AdminToolError("payload must be an object.")
            try:
                answer = await run_command(hass, user, command, payload)
            except AdminToolError as err:
                await audit(hass, user.name, "command_failed", {"command": command, "payload": payload, "error": str(err)})
                raise
            await audit(hass, user.name, "command", {"command": command, "payload": payload})
            return {"command": command, "result": answer}

    class FileReadTool(_AdminTool):
        name = "casaui_config_file_read"
        kind = "read"
        description = (
            "Read a YAML file of Home Assistant's configuration folder, by its path relative to it "
            "(configuration.yaml, automations.yaml, packages/x.yaml). secrets.yaml and .storage are off limits."
        )
        parameters = vol.Schema({vol.Required("path"): str})

        async def _run(self, hass: HomeAssistant, args: dict[str, Any], user: Any) -> dict[str, Any]:
            return await hass.async_add_executor_job(read_config_file, hass.config.config_dir, str(args.get("path") or ""))

    class FileWriteTool(_AdminTool):
        name = "casaui_config_file_write"
        description = (
            "Replace a YAML file of Home Assistant's configuration folder with 'content' (the whole file). "
            "The old file is kept under .casaui/backups/<time>/; Home Assistant's configuration check runs "
            "after the write, and a failing check puts the old file back and returns the errors. "
            "Only errors the write adds count. Restart Home Assistant (homeassistant.restart) or reload the "
            "domain for the change to apply."
        )
        parameters = vol.Schema({vol.Required("path"): str, vol.Required("content"): str})

        async def _run(self, hass: HomeAssistant, args: dict[str, Any], user: Any) -> dict[str, Any]:
            path = str(args.get("path") or "")
            content = args.get("content")
            if not isinstance(content, str):
                raise AdminToolError("content must be the whole file as text.")
            await hass.async_add_executor_job(resolve_config_path, hass.config.config_dir, path)
            async with _WRITE_LOCK:
                # Only what this write breaks counts: a problem already there
                # before it must not block the fix of another one.
                before = set(await check_configuration(hass))
                stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
                written = await hass.async_add_executor_job(
                    backup_and_write, hass.config.config_dir, path, content, stamp
                )
                errors = [error for error in await check_configuration(hass) if error not in before]
                if errors:
                    await hass.async_add_executor_job(restore, written)
                    await audit(hass, user.name, "file_write_reverted", {"path": path, "errors": errors})
                    raise AdminToolError(
                        "Home Assistant's configuration check failed; the old file is back: " + "; ".join(errors)
                    )
                await hass.async_add_executor_job(prune_backups, hass.config.config_dir)
            await audit(hass, user.name, "file_write", {"path": path, "backup": written["backup_relative"]})
            return {"path": path, "backup": written["backup_relative"], "check": "passed"}

    return [CommandsTool(), CommandTool(), FileReadTool(), FileWriteTool()]
