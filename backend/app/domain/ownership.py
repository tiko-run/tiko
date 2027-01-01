"""Who may own how many workspaces. An extension sets the rules (contract in app.extensions);
without them nobody creates one."""

import logging
import re
from dataclasses import asdict, dataclass
from typing import Literal, Protocol

from app.domain.accounts import Person
from app.domain.errors import SignUpFirst, WorkspaceLimit
from app.domain.ports import UserRepo
from app.domain.workspaces import Place, workspace_name

log = logging.getLogger(__name__)

# https, or a path on this server; "//host" and "/\host" would lead to another one.
_SAFE_URL = re.compile(r"https://[^\s/\\]\S*|/(?![/\\])\S*")


@dataclass(frozen=True, kw_only=True)
class Action:
    """A button next to a refusal."""

    label: str
    url: str

    def __post_init__(self) -> None:
        if not _SAFE_URL.fullmatch(self.url):
            raise ValueError("an action leads to https:// or to a path on this server")


@dataclass(frozen=True, kw_only=True)
class Quota:
    # How many workspaces the person may own; None for any number.
    limit: int | None
    # What they read when one more is refused.
    message: str = ""
    action: Action | None = None


@dataclass(frozen=True, kw_only=True)
class WorkspaceEvent:
    action: Literal["created"]
    workspace_id: str
    # Who did it; None for the server.
    user_id: str | None


class WorkspaceRules(Protocol):
    """Lets people create workspaces; given as `Started.workspaces`, by one extension of a server
    at most. Both functions are plain `def` and may use the database."""

    def quota(self, user_id: str) -> Quota:
        """Asked before a workspace is created for the person or handed to them. An error here
        answers 500 and changes nothing."""
        ...

    def happened(self, event: WorkspaceEvent) -> None:
        """Told once the change is stored. An error here is logged and undoes nothing, and a
        server that stops right after the change does not tell."""
        ...


class Ownership:
    def __init__(self, users: UserRepo) -> None:
        self._users = users
        # Set once the extensions have started.
        self.rules: WorkspaceRules | None = None

    def create(self, person: Person, name: str) -> Place:
        """A new workspace the person owns, with nobody else in it."""
        assert self.rules is not None, "the route is closed without rules"
        if person.demo_expires_at:
            raise SignUpFirst("Sign up to create a workspace.")
        name = workspace_name(name)
        quota = self.rules.quota(person.id)
        workspace = self._users.create_workspace(person.id, name, quota.limit)
        if workspace is None:
            action = asdict(quota.action) if quota.action else None
            message = quota.message or "You cannot own another workspace."
            raise WorkspaceLimit(message, action)
        self._tell(WorkspaceEvent(action="created", workspace_id=workspace, user_id=person.id))
        return Place(workspace, name, "admin", owner=True)

    def limit(self, user_id: str) -> int | None:
        """How many workspaces the person may own; None for any number."""
        return None if self.rules is None else self.rules.quota(user_id).limit

    def _tell(self, event: WorkspaceEvent) -> None:
        try:
            self.rules.happened(event)
        except Exception:
            log.exception("an extension failed on a workspace %s", event.action)
