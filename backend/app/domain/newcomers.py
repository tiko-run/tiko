"""Accounts of people who sign in for the first time."""

import logging
import uuid
from typing import NamedTuple

from app.domain.accounts import NO_PASSWORD, Limiter, Person, address_key, check_name
from app.domain.errors import InviteExpired, WorkspaceLimit
from app.domain.invites import EXPIRED, Invite
from app.domain.ownership import Ownership
from app.domain.ports import Attempts, InviteRepo, NewIdentity, UserRepo
from app.domain.sessions import iso, token_hash
from app.domain.workspaces import MAX_NAME, in_workspace

log = logging.getLogger(__name__)

PER_ADDRESS = 10
PER_ADDRESS_WINDOW_S = 24 * 3600.0


class Newcomer(NamedTuple):
    name: str
    email: str
    identity: NewIdentity | None
    invite_hash: str | None


def own_workspace(name: str) -> str:
    """What the workspace of a newcomer is called; they can rename it."""
    ends = "'s workspace"
    return name[: MAX_NAME - len(ends)].rstrip() + ends


class Newcomers:
    def __init__(
        self,
        users: UserRepo,
        invites: InviteRepo,
        ownership: Ownership,
        attempts: Attempts,
        # Anyone may make an account; otherwise only who was invited.
        open_to_all: bool,
    ) -> None:
        self._users = users
        self._invites = invites
        self._ownership = ownership
        self._open = open_to_all
        self._from_address = Limiter(
            "sign-up-address",
            PER_ADDRESS,
            PER_ADDRESS_WINDOW_S,
            "Too many accounts were made from this network. Try again later.",
            attempts,
        )

    @property
    def open_to_all(self) -> bool:
        return self._open

    def invite(self, token: str | None, now: float) -> str | None:
        """What a wait keeps of an invite; nothing of one that does not work."""
        if not token:
            return None
        hashed = token_hash(token)
        return hashed if self._find(hashed, now) else None

    def _find(self, invite_hash: str, now: float) -> Invite | None:
        found = self._invites.find_open(invite_hash, iso(now))
        # A link that sets a password is not one that lets somebody new in.
        return found if found and found.kind == "invite" else None

    def welcome(self, invite_hash: str | None, now: float) -> bool:
        return self._open or (invite_hash is not None and self._find(invite_hash, now) is not None)

    def make(self, who: Newcomer, now: float, address: str) -> Person:
        """An account without a password: in the workspace of the invite, or in one of its own.
        Raises EmailTaken and IdentityTaken when another wait made it first."""
        name = check_name(who.name)
        if address:
            self._from_address.spend(address_key(address), now)
        # Nobody types it: it is there because an account has one.
        person = Person(
            id=uuid.uuid4().hex, username=f"u-{uuid.uuid4().hex[:12]}", name=name, role="member"
        )
        if who.invite_hash:
            return self._invited(person, who, who.invite_hash, now)
        if not self._open:
            raise InviteExpired(EXPIRED)
        self._users.add_newcomer(person, NO_PASSWORD, who.email, who.identity)
        try:
            self._ownership.create(person, own_workspace(name))
        except WorkspaceLimit:
            pass
        except Exception:
            # They are in all the same, and can make one from the page that says they have none.
            log.exception("a newcomer got no workspace")
        return person

    def _invited(self, person: Person, who: Newcomer, invite_hash: str, now: float) -> Person:
        invite = self._find(invite_hash, now)
        if invite is None or not self._invites.consume(invite.id, iso(now)):
            raise InviteExpired(EXPIRED)
        person = person.model_copy(update={"role": invite.role or "member"})
        try:
            with in_workspace(invite.workspace):
                self._users.add(person, NO_PASSWORD, who.email, who.identity)
        except Exception:
            # The link stays usable for them: nobody came in by it.
            self._invites.unconsume(invite.id)
            raise
        return person
