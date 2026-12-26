"""Isolated workflow routes: preparation does not execute or grant permissions."""

from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from oh_my_molik.api.workflow_routes import WorkflowPreparation, router
from oh_my_molik.application.workflow_registry import PreparedWorkflow, WorkflowCatalog


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(router)
    with TestClient(app) as instance:
        yield instance


def test_catalog_has_no_cache_and_no_execution(client: TestClient) -> None:
    response = client.get("/admin/api/workflows")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = cast(WorkflowCatalog, response.json())
    assert body["execution_enabled"] is False
    assert len(body["workflows"]) == 10
    assert len(body["profiles"]) == 4


def test_prepare_returns_recipe_without_executing(client: TestClient) -> None:
    response = client.post(
        "/admin/api/workflows/prepare",
        json={
            "workflow": "plan",
            "task": "Inspect the project",
            "context_window": 8192,
            "max_output_tokens": 512,
        },
    )
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = cast(PreparedWorkflow, response.json())
    assert body["permission_change"] is False
    assert body["execution_enabled"] is False
    assert body["budget"]["output_tokens"] == 512
    assert body["task"] == "Inspect the project"


@pytest.mark.parametrize(
    "fields",
    [
        {"workflow": "missing"},
        {"profile": "unlimited"},
        {"task": "   "},
        {"task": "has\x00nul"},
    ],
)
def test_semantic_validation(client: TestClient, fields: dict[str, str]) -> None:
    response = client.post(
        "/admin/api/workflows/prepare",
        json={
            "workflow": "code",
            "task": "Task",
            **fields,
        },
    )
    assert response.status_code == 400


@pytest.mark.parametrize(
    "extra", ["permission", "auto_install", "execute", "provider", "api_key"]
)
def test_rejects_permission_and_execution_fields(
    client: TestClient, extra: str
) -> None:
    response = client.post(
        "/admin/api/workflows/prepare",
        json={
            "workflow": "code",
            "task": "Task",
            extra: True,
        },
    )
    assert response.status_code == 422


@pytest.mark.parametrize("value", [True, "8192", 512, 1048577])
def test_strict_model_limit_validation(
    client: TestClient, value: bool | str | int
) -> None:
    response = client.post(
        "/admin/api/workflows/prepare",
        json={
            "workflow": "code",
            "task": "Task",
            "context_window": value,
        },
    )
    assert response.status_code == 422


def test_task_does_not_appear_in_payload_repr() -> None:
    payload = WorkflowPreparation(workflow="code", task="private task content")
    assert "private task content" not in repr(payload)
