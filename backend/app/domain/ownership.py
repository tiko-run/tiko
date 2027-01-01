"""Who may own how many workspaces. An extension sets the rules (contract in app.extensions);
without them nobody creates one."""

import logging
import re
from dataclasses import asdict, dataclass
from typing import Literal, Protocol

from app.domain.accounts import Person
from app.domain.errors import Forbidden, SignUpFirst, WorkspaceLimit
from app.domain.ports import LiveBoards, UserRepo
from app.domain.workspaces import ClosedWorkspace, Closing, Place, workspace_here, workspace_name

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


_Happened = Literal["created", "closed", "reopened", "erased"]


@dataclass(frozen=True, kw_only=True)
class WorkspaceEvent:
    action: _Happened
    workspace_id: str
    # Who did it; None for the server.
    user_id: str | None


class WorkspaceRules(Protocol):
    """Lets people create workspaces; given as `Started.workspaces`, by one extension of a server
    at most. Both functions are plain `def` and may use the database."""

    def quota(self, user_id: str) -> Quota:
        """Asked before a workspace is created for the person, handed to them or taken back.
        An error here answers 500 and changes nothing."""
        ...

    def happened(self, event: WorkspaceEvent) -> None:
        """Told once the change is stored. An error here is logged and undoes nothing, and a
        server that stops right after the change does not tell."""
        ...


class Ownership:
    def __init__(self, users: UserRepo, live: LiveBoards) -> None:
        self._users = users
        self._live = live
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
            raise _refusal(quota)
        self._tell("created", workspace, person.id)
        return Place(workspace, name, "admin", owner=True)

    def limit(self, user_id: str) -> int | None:
        """How many workspaces the person may own; None for any number."""
        return None if self.rules is None else self.rules.quota(user_id).limit

    def closing(self, person: Person) -> Closing:
        if not any(p.owner and p.id == person.id for p in self._users.list()):
            raise Forbidden("Only the owner of the workspace can delete it.")
        return self._users.closing()

    def close(self, person: Person, name: str) -> None:
        """Gone for everyone at once; the owner can take it back for KEEP_CLOSED_H hours."""
        workspace = workspace_here()
        self._users.close_workspace(person.id, name.strip())
        # After the mark: a socket let in between the two is closed by its own check.
        self._live.end_workspace(workspace)
        self._tell("closed", workspace, person.id)

    def reopen(self, person: Person, workspace: str) -> None:
        assert self.rules is not None, "the route is closed without rules"
        quota = self.rules.quota(person.id)
        if not self._users.reopen_workspace(person.id, workspace, quota.limit):
            raise _refusal(quota)
        self._tell("reopened", workspace, person.id)

    def closed(self, person: Person) -> list[ClosedWorkspace]:
        return self._users.closed_workspaces(person.id)

    def erase(self) -> int:
        """Erases the closed ones whose time is over. Without rules nothing is: nobody could
        have taken them back."""
        if self.rules is None:
            return 0
        erased = 0
        # Each on its own: what was done stays done when the server stops.
        for workspace in self._users.closed_for_good():
            if self._users.erase_workspace(workspace):
                self._tell("erased", workspace, None)
                erased += 1
        return erased

    def _tell(self, action: _Happened, workspace: str, user_id: str | None) -> None:
        try:
            self.rules.happened(
                WorkspaceEvent(action=action, workspace_id=workspace, user_id=user_id)
            )
        except Exception:
            log.exception("an extension failed on a workspace %s", action)


def _refusal(quota: Quota) -> WorkspaceLimit:
    action = asdict(quota.action) if quota.action else None
    return WorkspaceLimit(quota.message or "You cannot own another workspace.", action)
