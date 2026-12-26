"""Setup discovery is advisory: no installs, hooks, subprocesses or recursive scans."""

from pathlib import Path
from unittest.mock import patch

import pytest

from scripts.omm_setup_plan import LANGUAGES, setup_plan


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
