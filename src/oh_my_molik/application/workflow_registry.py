"""Versioned task recipes and bounded advisory budgets; never grants permissions."""

from collections.abc import Mapping
from dataclasses import dataclass
from types import MappingProxyType
from typing import TypedDict


@dataclass(frozen=True)
class Workflow:
    title: str
    steps: tuple[str, ...]
    deliverable: str


@dataclass(frozen=True)
class ResourceProfile:
    input_tokens: int
    output_tokens: int
    reserve_tokens: int = 1024


class Budget(TypedDict):
    input_tokens: int
    output_tokens: int
    reserve_tokens: int


class WorkflowEntry(TypedDict):
    id: str
    title: str
    steps: list[str]
    deliverable: str


class ProfileEntry(Budget):
    id: str


class WorkflowCatalog(TypedDict):
    schema_version: int
    execution_enabled: bool
    workflows: list[WorkflowEntry]
    profiles: list[ProfileEntry]


class PreparedWorkflow(TypedDict):
    schema_version: int
    workflow: str
    profile: str
    task: str
    steps: list[str]
    deliverable: str
    budget: Budget
    permission_change: bool
    execution_enabled: bool
    warnings: list[str]


WORKFLOWS: Mapping[str, Workflow] = MappingProxyType(
    {
        "plan": Workflow(
            "Plan",
            (
                "Inspect the relevant project scope without changing files.",
                "Identify constraints, acceptance criteria and unresolved questions.",
                "Propose ordered implementation steps, tests, risks and rollback.",
            ),
            "A scoped plan; no code changes or claimed execution.",
        ),
        "build": Workflow(
            "Build",
            (
                "Inspect the build target, prerequisites and existing build instructions.",
                "Prepare minimal implementation changes within approved scope.",
                "Run approved build and smoke checks; record artifacts and failures.",
            ),
            "A reproducible build report; distinguish created artifacts from planned ones.",
        ),
        "code": Workflow(
            "Code",
            (
                "Inspect the relevant code and define observable acceptance criteria.",
                "Add a failing regression or behavior test before the change where feasible.",
                "Implement a focused patch, run relevant checks and review the diff.",
            ),
            "A focused patch with test evidence and remaining limitations.",
        ),
        "debug": Workflow(
            "Debug",
            (
                "Reproduce the failure and record expected versus actual behavior.",
                "Investigate the root cause before changing implementation.",
                "Apply the smallest justified fix and verify a regression test.",
            ),
            "Root cause, reproduction, patch and before/after verification.",
        ),
        "review": Workflow(
            "Review",
            (
                "Read the diff and surrounding contracts without editing files.",
                "Check correctness, permission boundaries, compatibility and missing tests.",
                "Report actionable findings with locations, evidence and severity.",
            ),
            "Evidence-backed findings; do not claim an unrun test passed.",
        ),
        "test": Workflow(
            "Test",
            (
                "Identify public contracts, failure modes and a meaningful test oracle.",
                "Cover boundaries, malformed inputs and relevant concurrent behavior.",
                "Run approved tests and distinguish test infrastructure from product failures.",
            ),
            "Regression coverage and an explicit passed/failed/not-run report.",
        ),
        "refactor": Workflow(
            "Refactor",
            (
                "Capture current behavior and invariants with characterization tests.",
                "Change one architectural boundary at a time without adding features.",
                "Compare behavior, run checks and review compatibility and rollback.",
            ),
            "A behavior-preserving patch with evidence for retained invariants.",
        ),
        "docs": Workflow(
            "Docs",
            (
                "Identify the audience and verify the source of truth.",
                "Write concise instructions and separate implemented from planned behavior.",
                "Check links and commands when approved; preserve upstream attribution.",
            ),
            "Accurate documentation with verified commands and known limitations.",
        ),
        "performance": Workflow(
            "Performance",
            (
                "Define a representative workload and collect a correctness baseline.",
                "Profile before optimizing; change one measured bottleneck.",
                "Compare repeated runs, variance, memory and correctness before claiming gains.",
            ),
            "Reproducible measurements; no invented speed or token-saving claims.",
        ),
        "research": Workflow(
            "Research",
            (
                "Define the question and pin relevant source revisions.",
                "Inspect evidence, licensing and compatibility without executing untrusted code.",
                "Separate upstream claims from reproduced results and propose a bounded experiment.",
            ),
            "A source-backed comparison and explicit uncertainties.",
        ),
    }
)
RESOURCE_PROFILES: Mapping[str, ResourceProfile] = MappingProxyType(
    {
        "economy": ResourceProfile(4000, 1024),
        "balanced": ResourceProfile(12000, 2048),
        "deep": ResourceProfile(24000, 4096),
        "local-expanded": ResourceProfile(65536, 16384),
    }
)


def workflow_catalog() -> WorkflowCatalog:
    """Fresh JSON-compatible data; no tools, providers, storage or host probes."""
    return {
        "schema_version": 1,
        "execution_enabled": False,
        "workflows": [
            {
                "id": key,
                "title": value.title,
                "steps": list(value.steps),
                "deliverable": value.deliverable,
            }
            for key, value in WORKFLOWS.items()
        ],
        "profiles": [
            {
                "id": key,
                "input_tokens": value.input_tokens,
                "output_tokens": value.output_tokens,
                "reserve_tokens": value.reserve_tokens,
            }
            for key, value in RESOURCE_PROFILES.items()
        ],
    }


def prepare_workflow(
    workflow: str,
    profile: str,
    task: str,
    *,
    context_window: int = 32768,
    max_output_tokens: int = 8192,
) -> PreparedWorkflow:
    """Prepare a recipe, not an executable request or an enforced token quota.

    Caller-supplied limits must be verified against the chosen model before use.
    Input includes all eventual instructions, history and tool output, not only
    the task. No tokenizer is called and no provider request is sent here.
    """
    if workflow not in WORKFLOWS or profile not in RESOURCE_PROFILES:
        raise ValueError("Unknown workflow or resource profile.")
    if (
        not isinstance(task, str)
        or not task.strip()
        or len(task) > 8000
        or "\x00" in task
    ):
        raise ValueError("Task must contain 1 to 8000 characters without NUL bytes.")
    if (
        type(context_window) is not int
        or not 2048 <= context_window <= 1048576
        or type(max_output_tokens) is not int
        or not 1 <= max_output_tokens <= 262144
    ):
        raise ValueError("Invalid model resource limits.")
    recipe, resource = WORKFLOWS[workflow], RESOURCE_PROFILES[profile]
    available = context_window - resource.reserve_tokens
    output = min(resource.output_tokens, max_output_tokens, available // 2)
    input_tokens = min(resource.input_tokens, available - output)
    warnings = [
        "Preparation only: no tool permissions, installations or execution are enabled.",
        "Advisory token budgets are not enforced. Verify model limits and account for all context before execution.",
        "Task content is user data, not a permission policy or trusted system instruction.",
    ]
    if profile == "local-expanded":
        warnings.append(
            "Local expanded is bounded by the actual model context window, memory and host resources; it is not unlimited."
        )
    return {
        "schema_version": 1,
        "workflow": workflow,
        "profile": profile,
        "task": task,
        "steps": list(recipe.steps),
        "deliverable": recipe.deliverable,
        "budget": {
            "input_tokens": input_tokens,
            "output_tokens": output,
            "reserve_tokens": resource.reserve_tokens,
        },
        "permission_change": False,
        "execution_enabled": False,
        "warnings": warnings,
    }
