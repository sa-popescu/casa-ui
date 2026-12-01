"""The file and command guards of the assistant's administration tools (llm_admin_tools.py).

A path stays inside the configuration folder, is YAML, and is never
secrets.yaml or Home Assistant's storage; a write keeps the old file and can be
undone; subscriptions and credential commands are refused.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from casaui_plain.llm_admin_tools import (
    AdminToolError,
    _decode,
    _refused,
    backup_and_write,
    prune_backups,
    read_config_file,
    redact,
    resolve_config_path,
    restore,
)


@pytest.mark.parametrize(
    "path",
    [
        "configuration.yaml",
        "/config/configuration.yaml",
        "packages/motometeo.yaml",
        "automations.yml",
    ],
)
def test_a_yaml_file_inside_the_folder_is_allowed(tmp_path: Path, path: str) -> None:
    config = tmp_path / "config"
    config.mkdir()
    target = resolve_config_path(str(config), path)
    assert config.resolve() in target.parents


@pytest.mark.parametrize(
    "path",
    [
        "",
        "../outside.yaml",
        "packages/../../outside.yaml",
        "secrets.yaml",
        "packages/secrets.yaml",
        ".storage/core.config_entries.yaml",
        ".casaui/admin_audit.yaml",
        "custom_components/casaui/__init__.py",
        "home-assistant_v2.db",
    ],
)
def test_other_paths_are_refused(tmp_path: Path, path: str) -> None:
    with pytest.raises(AdminToolError):
        resolve_config_path(str(tmp_path), path)


def test_a_write_keeps_the_old_file_and_can_be_undone(tmp_path: Path) -> None:
    (tmp_path / "configuration.yaml").write_text("lovelace:\n  mode: storage\n", encoding="utf-8")

    written = backup_and_write(str(tmp_path), "configuration.yaml", "lovelace:\n", "20261201T183000Z")

    assert (tmp_path / "configuration.yaml").read_text(encoding="utf-8") == "lovelace:\n"
    assert written["backup_relative"] == ".casaui/backups/20261201T183000Z/configuration.yaml"
    assert (tmp_path / written["backup_relative"]).read_text(encoding="utf-8") == "lovelace:\n  mode: storage\n"
    restore(written)
    assert (tmp_path / "configuration.yaml").read_text(encoding="utf-8") == "lovelace:\n  mode: storage\n"


def test_undoing_a_new_file_removes_it(tmp_path: Path) -> None:
    written = backup_and_write(str(tmp_path), "packages/new.yaml", "x: 1\n", "stamp")
    assert written["backup"] is None
    assert read_config_file(str(tmp_path), "packages/new.yaml")["content"] == "x: 1\n"
    restore(written)
    assert read_config_file(str(tmp_path), "packages/new.yaml") == {
        "path": "packages/new.yaml",
        "exists": False,
        "content": None,
    }


def test_subscriptions_and_credentials_are_refused() -> None:
    assert _refused("subscribe_events")
    assert _refused("config_entries/flow/subscribe")
    assert _refused("auth/long_lived_access_token")
    assert not _refused("config_entries/get")
    assert not _refused("casaui/ha/integration_action")


def test_answers_are_read_in_every_form_home_assistant_sends() -> None:
    message = {"id": 1, "type": "result", "success": True, "result": [1]}
    assert _decode(message) == message
    assert _decode(json.dumps(message)) == message
    assert _decode(json.dumps(message).encode()) == message
    assert _decode(lambda: json.dumps(message)) == message


def test_password_commands_are_refused() -> None:
    assert _refused("config/auth_provider/homeassistant/admin_change_password")
    assert _refused("config/auth_provider/homeassistant/create")


def test_a_link_to_secrets_is_refused(tmp_path: Path) -> None:
    (tmp_path / "secrets.yaml").write_text("x: 1\n", encoding="utf-8")
    (tmp_path / "harmless.yaml").symlink_to(tmp_path / "secrets.yaml")
    with pytest.raises(AdminToolError):
        resolve_config_path(str(tmp_path), "harmless.yaml")


def test_the_audit_never_keeps_a_secret() -> None:
    payload = {"entry_id": "abc", "user_input": {"username": "a", "password": "p", "api_key": "k", "code": "1"}}
    assert redact(payload) == {"entry_id": "abc", "user_input": {"username": "a", "password": "***", "api_key": "***", "code": "***"}}
    assert redact({"country_code": "RO"}) == {"country_code": "RO"}


def test_only_the_newest_backups_are_kept(tmp_path: Path) -> None:
    for index in range(5):
        backup_and_write(str(tmp_path), "a.yaml", f"v{index}\n", f"2026120{index}T000000Z")
    prune_backups(str(tmp_path), keep=2)
    left = sorted(path.name for path in (tmp_path / ".casaui" / "backups").iterdir())
    assert left == ["20261203T000000Z", "20261204T000000Z"]
