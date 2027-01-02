"""How much fits in a workspace. An extension may say it (contract in app.extensions); without
one only TIKO_FILES_QUOTA_MB sets a limit."""

from collections.abc import Callable, Mapping
from dataclasses import asdict, dataclass, field
from typing import Literal, NamedTuple, Protocol

from pydantic import BaseModel

from app.domain.accounts import Person
from app.domain.errors import BoardLimit, DomainError, FileQuota
from app.domain.ownership import Action

Kind = Literal["boards", "bytes"]
KINDS: tuple[Kind, ...] = ("boards", "bytes")
# What an admin can do when the extension does not say, or there is none.
_HINTS: dict[Kind, str] = {
    "boards": "Move one to the trash to make room.",
    "bytes": (
        "A picture frees its room a week after it is gone from every board, the trash, saved"
        " copies and the sticker pack."
    ),
}
_FULL: dict[Kind, type[DomainError]] = {"boards": BoardLimit, "bytes": FileQuota}


@dataclass(frozen=True, kw_only=True)
class Room:
    """What an extension answers about a workspace."""

    # By kind: "boards", or "bytes" of pictures with their copies. A kind that is not here, or is
    # None, has no limit; one this tiko does not count is passed over.
    limits: Mapping[str, int | None] = field(default_factory=dict)
    # What an admin of the workspace can do about a limit, said after the numbers.
    message: str = ""
    # A button next to it, for admins too.
    action: Action | None = None


class Use(BaseModel):
    kind: Kind
    used: int
    limit: int


class Usage(BaseModel):
    """Only what has a limit."""

    usage: list[Use]
    message: str | None = None
    action: dict[str, str] | None = None


class RoomUse(Protocol):
    def used(self) -> dict[Kind, int]:
        """How much of each kind the workspace holds."""
        ...


class Limit(NamedTuple):
    """One kind's limit, asked for before the transaction that counts and adds."""

    kind: Kind
    most: int | None
    room: Room

    def fits(self, used: Callable[[], int], more: int = 1) -> bool:
        return self.most is None or used() + more <= self.most

    def check(self, used: Callable[[], int], more: int = 1) -> None:
        """Raises the error of the kind when `more` does not fit; counts only under a limit."""
        if self.most is None or (taken := used()) + more <= self.most:
            return
        said = _said(self.kind, self.most, taken, more)
        refusal = _FULL[self.kind](f"{said} Ask an admin of the workspace to make room.")
        refusal.details = {"kind": self.kind, "used": taken, "limit": self.most}
        refusal.for_admins = {"message": f"{said} {self.room.message or _HINTS[self.kind]}"}
        if self.room.action:
            refusal.for_admins["action"] = asdict(self.room.action)
        raise refusal


class Rooms:
    """Asks the extension each time: a changed limit holds at once, in every process."""

    def __init__(self, files_quota: int | None = None) -> None:
        self._files_quota = files_quota
        # Set once the extensions have started.
        self.ask: Callable[[str], Room] | None = None

    def of(self, workspace: str) -> Room:
        """Never inside a transaction: the extension's own may wait for a row it holds."""
        room = self.ask(workspace) if self.ask else Room()
        if self._files_quota is None:
            return room
        said = room.limits.get("bytes")
        least = self._files_quota if said is None else min(said, self._files_quota)
        return Room(
            limits={**room.limits, "bytes": least}, message=room.message, action=room.action
        )

    def limit(self, workspace: str, kind: Kind) -> Limit:
        room = self.of(workspace)
        return Limit(kind, room.limits.get(kind), room)

    def usage(self, workspace: str, person: Person, store: RoomUse) -> Usage:
        room = self.of(workspace)
        limits = {kind: most for kind in KINDS if (most := room.limits.get(kind)) is not None}
        if not limits:
            return Usage(usage=[])
        used = store.used()
        admin = person.role == "admin"
        return Usage(
            usage=[Use(kind=kind, used=used[kind], limit=most) for kind, most in limits.items()],
            message=room.message or None if admin else None,
            action=asdict(room.action) if admin and room.action else None,
        )


def _size(n: int, up: bool = False) -> str:
    """Rounded against the reader's hopes: what is taken or left down, what is needed up. The
    web app shows sizes by the same rule: frontend/src/lib/sizes.ts."""
    unit, name = (1024**3, "GB") if n >= 1024**3 else (1024**2, "MB")
    small = n < 10 * unit
    parts = (100 if small else 10) if name == "GB" else (10 if small else 1)
    counted = -(-n * parts // unit) if up else n * parts // unit
    return f"{counted / parts:g} {name}"


def _said(kind: Kind, most: int, taken: int, more: int) -> str:
    if kind == "bytes":
        left = _size(max(0, most - taken))
        return (
            f"This picture needs {_size(more, up=True)}, and {left} of the"
            f" {_size(most)} this workspace has for media is left."
        )
    boards, are = "board" if most == 1 else "boards", "is" if taken == 1 else "are"
    return f"This workspace has room for {most} {boards}, and {taken} {are} in it."
