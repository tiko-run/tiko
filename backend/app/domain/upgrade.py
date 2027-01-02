import uuid
from collections.abc import Callable

from app.domain.accounts import NO_PASSWORD, Accounts, Person
from app.domain.errors import EmailTaken, UsernameTaken
from app.domain.ports import CredentialRepo, MemberRepo, UserRepo

ADMIN = "admin"


def bootstrap_admin(
    accounts: Accounts, users: UserRepo, password: Callable[[], str], email: str | None = None
) -> bool:
    """Turns the instance password into the first admin's; True when it created them. That
    password was in a log line, a file or a hosting variable, so the admin must replace it. With
    an address the admin has no password, and signs in with a code sent there."""
    if users.count():
        return False
    try:
        if email:
            admin = Person(
                id=uuid.uuid4().hex, username=ADMIN, name="Admin", role="admin", server_admin=True
            )
            users.add(admin, NO_PASSWORD, email)
        else:
            accounts.create(
                ADMIN, "Admin", password(), "admin", server_admin=True, must_change_password=True
            )
    except (UsernameTaken, EmailTaken):
        # Another worker created the admin first.
        return False
    return True


def adopt_orphans(users: UserRepo, members: MemberRepo, credentials: CredentialRepo) -> None:
    """Boards from before accounts, or left without an owner, go to the first admin, and so
    do the instance's tracker token and task cache."""
    admins = [p for p in users.list() if p.role == "admin" and not p.disabled]
    if admins:
        first = min(admins, key=lambda p: p.created_at).id
        members.adopt_orphans(first)
        credentials.adopt_instance_token(first)
