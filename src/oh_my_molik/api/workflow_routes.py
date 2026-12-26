"""Admin workflow preparation only: no provider calls, tool execution or storage."""

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from oh_my_molik.application.workflow_registry import (
    PreparedWorkflow,
    WorkflowCatalog,
    prepare_workflow,
    workflow_catalog,
)

router = APIRouter()


class WorkflowPreparation(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    workflow: str = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z-]*$")
    profile: str = Field(
        default="balanced", min_length=1, max_length=64, pattern=r"^[a-z][a-z-]*$"
    )
    task: str = Field(min_length=1, max_length=8000, repr=False)
    context_window: int = Field(default=32768, ge=2048, le=1048576)
    max_output_tokens: int = Field(default=8192, ge=1, le=262144)


@router.get("/admin/api/workflows")
def get_workflows(response: Response) -> WorkflowCatalog:
    response.headers["Cache-Control"] = "no-store"
    return workflow_catalog()


@router.post("/admin/api/workflows/prepare")
def prepare_task(payload: WorkflowPreparation, response: Response) -> PreparedWorkflow:
    response.headers["Cache-Control"] = "no-store"
    try:
        return prepare_workflow(
            payload.workflow,
            payload.profile,
            payload.task,
            context_window=payload.context_window,
            max_output_tokens=payload.max_output_tokens,
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
