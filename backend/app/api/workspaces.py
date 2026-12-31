from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.api.deps import WorkspaceAdmin
from app.domain import workspaces as service
from app.domain.workspaces import Place, WorkspaceLookup, workspace_here

router = APIRouter(tags=["workspaces"])


def lookup(request: Request) -> WorkspaceLookup:
    return request.app.state.workspaces


WorkspacesDep = Annotated[WorkspaceLookup, Depends(lookup)]


class WorkspaceEntry(BaseModel):
    """A workspace as its member sees it in `me.workspaces`."""

    id: str
    name: str
    role: Literal["admin", "member"]


def entry(place: Place) -> WorkspaceEntry:
    return WorkspaceEntry(**place._asdict())


class NameIn(BaseModel):
    name: str = Field(max_length=200)


@router.patch("/workspace")
def rename_workspace(
    body: NameIn, admin: WorkspaceAdmin, workspaces: WorkspacesDep
) -> WorkspaceEntry:
    return entry(service.rename(workspaces, admin, workspace_here(), body.name))
