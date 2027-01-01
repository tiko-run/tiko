from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import NamedTuple, Protocol

from pydantic import BaseModel

from app.domain.accounts import Person, Role
from app.domain.errors import NotFound, ValidationFailed
from app.domain.ports import LiveBoards, UserRepo
from app.domain.sessions import Sessions

# The workspace the current request or job works in. Storage reads it, and fails without one.
# Threads of anyio and asyncio timers inherit it from where they were started.
current_workspace: ContextVar[str | None] = ContextVar("current_workspace", default=None)


@contextmanager
def in_workspace(workspace: str | None) -> Iterator[None]:
    token = current_workspace.set(workspace)
    try:
        yield
    finally:
        current_workspace.reset(token)


class WorkspaceMissing(RuntimeError):
    """A mistake in the code: work inside a workspace started without naming it."""


def workspace_here() -> str:
    """The workspace the request or job works in."""
    workspace = current_workspace.get()
    if workspace is None:
        raise WorkspaceMissing("work inside a workspace was started without one")
    return workspace


class Place(NamedTuple):
    """A workspace as a member sees it."""

    id: str
    name: str
    role: Role
    # Answers for the workspace; nobody does in a demo one.
    owner: bool = False


class Leaving(BaseModel):
    """What the person is told before they leave the workspace."""

    # Theirs here, the trash included: they go to the owner.
    boards: int
    # None in a demo workspace, which nobody leaves.
    owner_id: str | None
    owner_name: str | None
    # Nobody else active is in it, so the owner has nobody to hand it to.
    alone: bool


# How long the owner can take a closed workspace back before it is erased.
KEEP_CLOSED_H = 48
# With this many closed ones still kept, nobody creates or is given another.
MAX_CLOSED = 3


class Closing(BaseModel):
    """What the owner is told before they close the workspace."""

    # The default workspace and a demo one stay.
    allowed: bool
    boards: int
    trashed: int
    # Without the owner.
    people: int


class ClosedWorkspace(BaseModel):
    """One its owner can still take back."""

    id: str
    name: str
    erased_at: str


class WorkspaceLookup(Protocol):
    """Finds the workspace of a request before anything in it is read. A closed one is never
    found, by any way in."""

    def of_board(self, board_id: str) -> str | None: ...

    def of_public_token(self, token: str) -> str | None: ...

    def of_person(self, user_id: str) -> list[Place]:
        """Every workspace the person is in, by name."""
        ...

    def role_in(self, user_id: str, workspace: str) -> Role | None:
        """The person's role in the workspace, None when they are not a member."""
        ...

    def is_open(self, workspace: str) -> bool: ...

    def name(self, workspace: str) -> str | None: ...

    def given_name(self, workspace: str) -> str | None:
        """The name people gave the workspace; None while it has only the one it was made with."""
        ...

    def rename(self, workspace: str, name: str) -> None: ...


MAX_NAME = 64


def workspace_name(value: str) -> str:
    name = value.strip()
    if not name or len(name) > MAX_NAME:
        raise ValidationFailed(f"name: 1 to {MAX_NAME} characters")
    return name


def rename(lookup: WorkspaceLookup, by: Person, workspace: str, value: str) -> Place:
    """An admin's change of the name people see on invites and in the menu."""
    lookup.rename(workspace, workspace_name(value))
    return next(place for place in lookup.of_person(by.id) if place.id == workspace)


class Memberships:
    """A person's place in the workspace. The account itself stays the server admin's."""

    def __init__(
        self,
        users: UserRepo,
        sessions: Sessions,
        live: LiveBoards,
        on_removed: Callable[[str, str | None], None] | None = None,
        owns_up_to: Callable[[str], int | None] = lambda _: None,
    ) -> None:
        self._users = users
        self._sessions = sessions
        self._live = live
        # Gets the person and the workspace they left: their API keys there end.
        self._on_removed = on_removed
        # How many workspaces a person may own, None for any number.
        self._owns_up_to = owns_up_to

    def remove(self, by: Person, user_id: str) -> None:
        if user_id == by.id:
            raise ValidationFailed("You cannot remove yourself.")
        person = self._users.get(user_id)
        if person is None or person.demo_expires_at:
            raise NotFound("person not found")
        self._end(user_id, self._users.remove_member(user_id, by.id))

    def leaving(self, person: Person) -> Leaving:
        return self._users.leaving(person.id)

    def leave(self, person: Person) -> None:
        """Their boards go to the workspace's owner, who has to hand it over first."""
        self._end(person.id, self._users.remove_member(person.id, None))

    def hand_over(self, by: Person, user_id: str) -> None:
        # Not left to the transfer: someone joining in between would get it past their limit.
        if self._users.get(user_id) is None:
            raise NotFound("person not found")
        self._users.hand_over(by.id, user_id, self._owns_up_to(user_id))
        # They may have been a member until now.
        self._sessions.forget(user_id, workspace_here())

    def _end(self, user_id: str, boards: list[str]) -> None:
        workspace = workspace_here()
        # Their tabs here read the account again; a board of another workspace stays open.
        self._sessions.forget(user_id, workspace)
        if self._on_removed:
            self._on_removed(user_id, workspace)
        for board_id in boards:
            self._live.recheck_board(board_id)
