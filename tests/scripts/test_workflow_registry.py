"""Workflow preparation is deterministic data, not permission or execution."""

import pytest

from oh_my_molik.application.workflow_registry import (
    RESOURCE_PROFILES,
    WORKFLOWS,
    prepare_workflow,
    workflow_catalog,
)


def test_catalog_is_fresh_versioned_and_explicitly_advisory() -> None:
    catalog = workflow_catalog()
    assert catalog["schema_version"] == 1
    assert catalog["execution_enabled"] is False
    assert {item["id"] for item in catalog["workflows"]} >= {
        "plan",
        "build",
        "code",
        "debug",
        "review",
        "test",
        "refactor",
        "docs",
    }
    catalog["workflows"].clear()
    assert len(workflow_catalog()["workflows"]) == len(WORKFLOWS)


def test_prepare_preserves_task_and_never_grants_tool_permissions() -> None:
    task = "Fix parser\nDo not run production migrations."
    result = prepare_workflow("debug", "balanced", task)
    assert result["task"] == task
    assert result["permission_change"] is False
    assert result["execution_enabled"] is False
    assert (
        result["steps"][0]
        == "Reproduce the failure and record expected versus actual behavior."
    )
    assert result["budget"]["output_tokens"] > 0


@pytest.mark.parametrize("workflow", WORKFLOWS)
@pytest.mark.parametrize("profile", RESOURCE_PROFILES)
def test_all_combinations_reserve_context_and_obey_limits(
    workflow: str, profile: str
) -> None:
    result = prepare_workflow(
        workflow,
        profile,
        "Inspect this task",
        context_window=8192,
        max_output_tokens=1024,
    )
    budget = result["budget"]
    assert 1 <= budget["output_tokens"] <= 1024
    assert budget["input_tokens"] >= 1
    assert (
        budget["input_tokens"] + budget["output_tokens"] + budget["reserve_tokens"]
        <= 8192
    )
    assert result["profile"] == profile


@pytest.mark.parametrize("task", ["", "   ", "x" * 8001, "nul\x00byte"])
def test_reject_invalid_tasks(task: str) -> None:
    with pytest.raises(ValueError):
        prepare_workflow("code", "balanced", task)


@pytest.mark.parametrize(
    "workflow,profile", [("missing", "balanced"), ("code", "unlimited")]
)
def test_unknown_choices_do_not_silently_fallback(workflow: str, profile: str) -> None:
    with pytest.raises(ValueError):
        prepare_workflow(workflow, profile, "Task")


@pytest.mark.parametrize(
    "window,output", [(0, 100), (512, 200), (8192, 0), (True, 100), (8192, False)]
)
def test_invalid_limits_fail_closed(window: int, output: int) -> None:
    with pytest.raises(ValueError):
        prepare_workflow(
            "code", "balanced", "Task", context_window=window, max_output_tokens=output
        )


def test_local_expanded_is_bounded_and_requires_explicit_selection() -> None:
    normal = prepare_workflow("code", "balanced", "Task")
    local = prepare_workflow("code", "local-expanded", "Task")
    assert local["budget"]["input_tokens"] > normal["budget"]["input_tokens"]
    assert local["budget"]["output_tokens"] > normal["budget"]["output_tokens"]
    assert local["permission_change"] is False
    assert any("model" in warning.lower() for warning in local["warnings"])


def test_mutating_preparation_does_not_change_registry() -> None:
    result = prepare_workflow("plan", "economy", "Task")
    result["steps"].clear()
    result["budget"]["input_tokens"] = 999999
    again = prepare_workflow("plan", "economy", "Task")
    assert again["steps"]
    assert again["budget"]["input_tokens"] != 999999


def test_cli_uses_stdin_without_execution(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    import io
    import sys

    from scripts.omm_workflow_plan import main

    monkeypatch.setattr(sys, "argv", ["omm_workflow_plan", "--workflow", "debug"])
    monkeypatch.setattr(sys, "stdin", io.StringIO("Investigate Unicode: chào"))
    assert main() == 0
    output = capsys.readouterr().out
    assert '"execution_enabled": false' in output
    assert '"permission_change": false' in output
    assert "Investigate Unicode" in output


def test_cli_rejects_oversized_task_without_echoing_it(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    import io
    import sys

    from scripts.omm_workflow_plan import main

    monkeypatch.setattr(sys, "argv", ["omm_workflow_plan", "--workflow", "code"])
    monkeypatch.setattr(sys, "stdin", io.StringIO("private" * 2000))
    with pytest.raises(SystemExit) as error:
        main()
    assert error.value.code == 2
    assert "private" not in capsys.readouterr().err
