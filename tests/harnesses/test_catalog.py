"""The discovery catalog must not advertise CLI clients as browser adapters."""

from oh_my_molik.application.harness_catalog import harness_catalog


def test_only_implemented_browser_adapter_can_be_selected() -> None:
    entries = harness_catalog(browser_available=True, browser_message=None)
    assert [entry["id"] for entry in entries if entry["browser_sessions"]] == ["codex"]
    assert [entry["id"] for entry in entries if entry["selectable"]] == ["codex"]
    assert len({entry["id"] for entry in entries}) == len(entries)
    assert all(entry["workspace_scope"] == "execution_host" for entry in entries)


def test_unavailable_runtime_reports_reason_without_claiming_installation() -> None:
    entries = harness_catalog(browser_available=False, browser_message="Codex missing")
    codex = next(entry for entry in entries if entry["id"] == "codex")
    assert codex["selectable"] is False
    assert codex["message"] == "Codex missing"
    assert all(entry["installation"] == "not_checked" for entry in entries)


def test_catalog_returns_fresh_data_and_only_fixed_launcher_names() -> None:
    entries = harness_catalog(browser_available=True, browser_message=None)
    entries[0]["name"] = "changed"
    again = harness_catalog(browser_available=True, browser_message=None)
    assert again[0]["name"] != "changed"
    assert {entry["launcher"] for entry in again} == {
        "fcc-codex",
        "fcc-claude",
        "fcc-opencode",
        "fcc-aider",
        "fcc-pi",
        "fcc-cline",
        "fcc-hermes",
        "fcc-dsh",
        "fcc-grok",
        "fcc-muse",
        "fcc-agy",
    }


def test_each_catalog_launcher_has_a_real_packaged_entrypoint() -> None:
    import tomllib
    from pathlib import Path

    document: object = tomllib.loads(
        (Path(__file__).resolve().parents[2] / "pyproject.toml").read_text()
    )
    assert isinstance(document, dict)
    project = document["project"]
    assert isinstance(project, dict)
    scripts = project["scripts"]
    assert isinstance(scripts, dict)
    for entry in harness_catalog(browser_available=True, browser_message=None):
        assert entry["launcher"] in scripts


def test_opt_in_hermes_does_not_make_unavailable_codex_selectable() -> None:
    entries = harness_catalog(
        browser_available=True, browser_message=None, browser_ids={"hermes"}
    )
    assert [entry["id"] for entry in entries if entry["selectable"]] == ["hermes"]
    assert (
        next(entry for entry in entries if entry["id"] == "codex")["browser_sessions"]
        is True
    )
