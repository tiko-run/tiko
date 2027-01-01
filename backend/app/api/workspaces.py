from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from app.api.deps import CurrentPerson, MembershipsDep, WorkspaceAdmin
from app.domain import workspaces as service
from app.domain.errors import NotFound
from app.domain.ownership import Ownership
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


def creating(request: Request) -> Ownership:
    """Without an extension that sets the rules the route is not there."""
    ownership: Ownership = request.app.state.ownership
    if ownership.rules is None:
        raise NotFound("Not Found")
    return ownership


@router.post("/workspaces", status_code=201)
def create_workspace(
    body: NameIn, person: CurrentPerson, ownership: Annotated[Ownership, Depends(creating)]
) -> WorkspaceEntry:
    return entry(ownership.create(person, body.name))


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
