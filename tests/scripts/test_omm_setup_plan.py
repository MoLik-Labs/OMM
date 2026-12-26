"""Setup discovery is advisory: no installs, hooks, subprocesses or recursive scans."""

import json
import sys
from pathlib import Path
from typing import cast
from unittest.mock import patch

import pytest

from oh_my_molik.application.setup_inventory import (
    LANGUAGES,
    SetupPlan,
    setup_catalog,
    setup_plan,
)


def test_detects_multiple_languages_without_executing_project(tmp_path: Path) -> None:
    for name in ("pyproject.toml", "package.json", "Cargo.toml", "go.mod"):
        (tmp_path / name).write_text("not parsed; untrusted content", encoding="utf-8")
    with (
        patch("shutil.which", return_value=None),
        patch("subprocess.Popen", side_effect=AssertionError("must not execute")),
    ):
        plan = setup_plan(tmp_path)
    assert plan["automatic_install"] is False
    assert plan["policy"] == "manual-install-only"
    assert [entry["id"] for entry in plan["languages"]] == [
        "python",
        "javascript-typescript",
        "rust",
        "go",
    ]
    assert all(not entry["version_verified"] for entry in plan["languages"])


def test_explicit_selection_is_deduplicated_and_does_not_mean_installed(
    tmp_path: Path,
) -> None:
    with patch("shutil.which", return_value="/untrusted/bin/swift"):
        plan = setup_plan(tmp_path, ("swift", "swift"))
    assert len(plan["languages"]) == 1
    entry = plan["languages"][0]
    assert entry["selection"] == "explicit"
    assert entry["executable_on_path"] is True
    assert entry["version_verified"] is False
    assert entry["evidence"] == []


def test_no_recursive_or_symlink_project_detection(tmp_path: Path) -> None:
    nested = tmp_path / "nested"
    nested.mkdir()
    (nested / "Cargo.toml").touch()
    assert setup_plan(tmp_path)["languages"] == []
    try:
        (tmp_path / "Cargo.toml").symlink_to(nested / "Cargo.toml")
    except OSError:
        pytest.skip("Symlink creation unavailable on this host")
    assert setup_plan(tmp_path)["languages"] == []


def test_invalid_inputs_and_static_catalog(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        setup_plan(tmp_path, ("unknown",))
    path = tmp_path / "file"
    path.touch()
    with pytest.raises(ValueError):
        setup_plan(path)
    assert len({entry.id for entry in LANGUAGES}) == len(LANGUAGES)
    assert all(entry.install_url.startswith("https://") for entry in LANGUAGES)


def test_dotnet_globs_and_empty_project(tmp_path: Path) -> None:
    assert setup_plan(tmp_path)["languages"] == []
    (tmp_path / "example.csproj").touch()
    assert setup_plan(tmp_path)["languages"][0]["id"] == "dotnet"


def test_catalog_does_not_probe_host_and_returns_fresh_data() -> None:
    with (
        patch("shutil.which", side_effect=AssertionError("must not probe PATH")),
        patch.object(Path, "glob", side_effect=AssertionError("must not scan files")),
    ):
        catalog = setup_catalog()
    assert catalog["automatic_install"] is False
    assert len(catalog["languages"]) == len(LANGUAGES)
    catalog["languages"].clear()
    assert len(setup_catalog()["languages"]) == len(LANGUAGES)


def test_source_checkout_cli_reports_manual_only_plan(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from scripts.omm_setup_plan import main

    monkeypatch.setattr(
        sys, "argv", ["omm_setup_plan", "--project", str(tmp_path), "--language", "go"]
    )
    assert main() == 0
    result = cast(SetupPlan, json.loads(capsys.readouterr().out))
    assert result["automatic_install"] is False
    assert result["languages"][0]["id"] == "go"


def test_cli_rejects_invalid_project_without_disclosing_path(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from scripts.omm_setup_plan import main

    private_path = tmp_path / "private-project-name"
    monkeypatch.setattr(sys, "argv", ["omm_setup_plan", "--project", str(private_path)])
    with pytest.raises(SystemExit) as error:
        main()
    assert error.value.code == 2
    assert "private-project-name" not in capsys.readouterr().err
