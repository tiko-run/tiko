import time
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from app.api.auth import signed_in
from app.api.deps import ByPassword, CurrentPerson, InvitesDep, WorkspaceAdmin
from app.api.people import InviteLink, link
from app.api.workspaces import WorkspaceEntry, WorkspacesDep, entry
from app.domain.errors import InviteExpired

router = APIRouter(prefix="/invites", tags=["invites"])


class InviteRequest(BaseModel):
    role: Literal["admin", "member"] = "member"


class InvitedTo(BaseModel):
    id: str
    # None until an admin has named it.
    name: str | None


class InviteInfo(BaseModel):
    kind: Literal["invite", "reset"]
    role: Literal["admin", "member"] | None
    username: str | None
    # Whoever holds the link sees where it leads; null for a password reset.
    workspace: InvitedTo | None


class Acceptance(BaseModel):
    password: str = Field(max_length=1024)
    username: str | None = Field(default=None, max_length=64)
    name: str | None = Field(default=None, max_length=200)


@router.post("", status_code=201)
def create_invite(body: InviteRequest, admin: WorkspaceAdmin, invites: InvitesDep) -> InviteLink:
    return link(*invites.invite(admin, body.role, time.time()))


@router.delete("/{invite_id}", status_code=204)
def revoke_invite(invite_id: str, _: WorkspaceAdmin, invites: InvitesDep) -> Response:
    invites.revoke(invite_id, time.time())
    return Response(status_code=204)


@router.get("/{token}")
def open_invite(
    token: str, request: Request, invites: InvitesDep, workspaces: WorkspacesDep
) -> InviteInfo:
    try:
        invite = invites.open(token, time.time())
    except InviteExpired as error:
        # Someone who joined and clicks the link again is let in there.
        person = getattr(request.state, "person", None)
        place = invites.led_to(token) if person else None
        if place and workspaces.role_in(person.id, place):
            raise InviteExpired(error.message, place) from error
        raise
    to = invite.workspace
    return InviteInfo(
        kind=invite.kind,
        role=invite.role,
        username=invite.username,
        workspace=InvitedTo(id=to, name=workspaces.given_name(to)) if to else None,
    )


@router.post("/{token}/accept", status_code=204, dependencies=[ByPassword])
def accept_invite(token: str, body: Acceptance, request: Request, invites: InvitesDep) -> Response:
    session = invites.accept(token, body.password, time.time(), body.username, body.name)
    return signed_in(request, session)


@router.post("/{token}/join")
def join_workspace(
    token: str, person: CurrentPerson, invites: InvitesDep, workspaces: WorkspacesDep
) -> WorkspaceEntry:
    joined = invites.join(person, token, time.time())
    return next(entry(place) for place in workspaces.of_person(person.id) if place.id == joined)
