from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from app.api.deps import CurrentPerson, MembershipsDep, WorkspaceAdmin
from app.domain import workspaces as service
from app.domain.workspaces import Leaving, Place, WorkspaceLookup, workspace_here

router = APIRouter(tags=["workspaces"])


def lookup(request: Request) -> WorkspaceLookup:
    return request.app.state.workspaces


WorkspacesDep = Annotated[WorkspaceLookup, Depends(lookup)]


class WorkspaceEntry(BaseModel):
    """A workspace as its member sees it in `me.workspaces`."""

    id: str
    name: str
    role: Literal["admin", "member"]
    owner: bool


def entry(place: Place) -> WorkspaceEntry:
    return WorkspaceEntry(**place._asdict())


class NameIn(BaseModel):
    name: str = Field(max_length=200)


@router.patch("/workspace")
def rename_workspace(
    body: NameIn, admin: WorkspaceAdmin, workspaces: WorkspacesDep
) -> WorkspaceEntry:
    return entry(service.rename(workspaces, admin, workspace_here(), body.name))


class OwnerIn(BaseModel):
    user_id: str


@router.put("/workspace/owner", status_code=204)
def hand_over(body: OwnerIn, person: CurrentPerson, memberships: MembershipsDep) -> Response:
    """Another member becomes the owner and an admin; the old owner stays an admin."""
    memberships.hand_over(person, body.user_id)
    return Response(status_code=204)


@router.get("/me/workspace")
def leaving(person: CurrentPerson, memberships: MembershipsDep) -> Leaving:
    """What leaving would do: how many boards pass on, and to whom."""
    return memberships.leaving(person)


@router.delete("/me/workspace", status_code=204)
def leave(person: CurrentPerson, memberships: MembershipsDep) -> Response:
    memberships.leave(person)
    return Response(status_code=204)
