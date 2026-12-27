"""Render image contracts; actual image boot is a separate Docker CI gate."""

import json
from pathlib import Path
from typing import TypedDict, cast

import yaml

ROOT = Path(__file__).resolve().parents[2]


def test_container_health_probe_uses_public_liveness_without_secrets() -> None:
    dockerfile = (ROOT / "Dockerfile").read_text()
    health = dockerfile.split("HEALTHCHECK", 1)[1].split("CMD [", 1)[0]
    assert "/health" in health
    assert "/admin/" not in health
    assert "TOKEN" not in health


class LockedPackage(TypedDict):
    version: str
    integrity: str
    resolved: str


def test_container_explicitly_bundles_locked_coding_runtime_without_install_hooks() -> (
    None
):
    dockerfile = (ROOT / "Dockerfile").read_text()
    lock = cast(
        dict[str, dict[str, LockedPackage]],
        json.loads((ROOT / "deploy/codex/package-lock.json").read_text()),
    )
    package = lock["packages"]["node_modules/@openai/codex"]
    assert package["version"] == "0.153.0-linux-x64"
    assert package["integrity"].startswith("sha512-")
    assert package["resolved"].startswith("https://registry.npmjs.org/")
    assert "npm ci" in dockerfile and "--ignore-scripts" in dockerfile
    assert "COPY --from=coding-runtime" in dockerfile
    assert "/opt/omm-codex/bin" in dockerfile
    assert (
        'CMD ["python", "-m", "oh_my_molik.runtime.container_entrypoint"]' in dockerfile
    )
    assert "USER omm" in dockerfile
    assert "WORKDIR /home/omm/workspace" in dockerfile
    assert "uv:latest" not in dockerfile
    assert "COPY deploy/licenses/codex" in dockerfile
    for name in ("LICENSE", "NOTICE"):
        assert (ROOT / "deploy/licenses/codex" / name).is_file()


class RenderService(TypedDict):
    plan: str
    branch: str
    autoDeploy: bool
    region: str
    runtime: str
    healthCheckPath: str
    numInstances: int
    envVars: list[dict[str, str | bool]]


class Blueprint(TypedDict):
    services: list[RenderService]


class WorkflowStep(TypedDict, total=False):
    run: str


WorkflowJob = TypedDict("WorkflowJob", {"runs-on": str, "steps": list[WorkflowStep]})


class WorkflowFile(TypedDict):
    jobs: dict[str, WorkflowJob]


def test_render_blueprint_keeps_independent_credentials_and_public_health() -> None:
    blueprint = cast(Blueprint, yaml.safe_load((ROOT / "render.yaml").read_text()))
    service = blueprint["services"][0]
    assert service["runtime"] == "docker"
    assert service["healthCheckPath"] == "/health"
    assert service["numInstances"] == 1
    assert service["plan"] == "free"
    assert service["branch"] == "main"
    assert service["autoDeploy"] is True
    assert service["region"] == "singapore"
    values = {item["key"]: item for item in service["envVars"]}
    for key in ("OMM_ADMIN_TOKEN", "OMM_READ_TOKEN", "ANTHROPIC_AUTH_TOKEN"):
        assert values[key] == {"key": key, "generateValue": True}
    assert values["PROXY_AUTH_ENABLED"]["value"] == "true"
    assert values["HOST"]["value"] == "0.0.0.0"
    assert values["FCC_OPEN_BROWSER"]["value"] == "false"
    assert values["PROVIDER_MAX_CONCURRENCY"]["value"] == "1"
    assert values["PROVIDER_MAX_ATTEMPTS"]["value"] == "3"
    assert (
        "OPENAI_API_KEY" not in values
    )  # Configure the chosen provider after sign-in.
    assert all(item.get("sync") is not False for item in service["envVars"])
    assert "disk" not in service  # Free edition must not imply persistence.


def test_docker_context_excludes_local_previews_credentials_and_large_projects() -> (
    None
):
    ignored = set((ROOT / ".dockerignore").read_text().splitlines())
    assert {
        "untracked",
        ".arena",
        ".design-skill-sources",
        ".env",
        "**/.env",
    } <= ignored


def test_render_container_gets_its_own_build_and_boot_gate() -> None:
    workflow = cast(
        WorkflowFile, yaml.safe_load((ROOT / ".github/workflows/tests.yml").read_text())
    )
    job = workflow["jobs"]["render-container"]
    assert job["runs-on"] == "ubuntu-latest"
    commands = "\n".join(step.get("run", "") for step in job["steps"])
    assert "docker build" in commands
    assert "smoke_render.py" in commands
    assert "smoke_codex_runtime.py" in commands
    assert "/tmp/" not in (ROOT / ".github/workflows/tests.yml").read_text()
