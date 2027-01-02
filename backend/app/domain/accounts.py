import base64
import hashlib
import hmac
import ipaddress
import math
import re
import secrets
import uuid
from collections.abc import Callable
from functools import cache
from typing import Literal

from pydantic import BaseModel

from app.domain.attempts import MemoryAttempts, MemoryBrowsers
from app.domain.errors import (
    AccountDisabled,
    InvalidCredentials,
    LastAdmin,
    NotFound,
    TooManyAttempts,
    ValidationFailed,
    WeakPassword,
)
from app.domain.onboarding import Onboarding, OnboardingChange, apply
from app.domain.ports import Attempts, KnownBrowsers, UserRepo
from app.domain.sessions import Sessions, iso, token_hash

Role = Literal["admin", "member"]

# In place of a hash: no password matches it.
NO_PASSWORD = "!"

LAST_ADMIN = "The workspace needs another admin first."

USERNAME = re.compile(r"[A-Za-z0-9._-]{3,32}")
MIN_PASSWORD = 10
MAX_PASSWORD = 1024
MAX_NAME = 64
_SCRYPT = {"n": 2**14, "r": 8, "p": 1}

PER_USERNAME_FAILURES = 10
PER_USERNAME_WINDOW_S = 15 * 60.0
PER_ADDRESS_FAILURES = 10
PER_ADDRESS_WINDOW_S = 15 * 60.0
# Backstop against guessing across many usernames and addresses.
INSTANCE_FAILURES = 30
INSTANCE_WINDOW_S = 60.0
# A browser someone signed in from: the limits of others do not hold them up.
BROWSER_TTL_S = 365 * 24 * 3600.0
PER_BROWSER_FAILURES = 10
PER_BROWSER_WINDOW_S = 15 * 60.0


def address_key(address: str) -> str:
    """What an address limit counts: an IPv4 address, or the /64 an IPv6 address is in,
    since one connection has all of its /64 to pick from."""
    try:
        ip = ipaddress.ip_address(address.strip())
    except ValueError:
        return address
    if ip.version == 6 and ip.ipv4_mapped:
        # An IPv4 client as a dual-stack socket sees it: its own address, not a shared /64.
        return str(ip.ipv4_mapped)
    if ip.version == 6:
        return str(ipaddress.ip_network((ip, 64), strict=False))
    return str(ip)


class Person(BaseModel):
    id: str
    username: str
    name: str
    role: Role
    disabled: bool = False
    # Runs the server: updates, privacy, accounts. Not a workspace role.
    server_admin: bool = False
    # Set for a demo visitor only: when they are deleted unless they come back or sign up.
    demo_expires_at: str | None = None
    # The first admin, until they replace the password that sat in a log line or a file.
    must_change_password: bool = False


class PersonRecord(Person):
    # Answers for the workspace; nobody does in a demo one.
    owner: bool = False
    # For the workspace's admins, who may know a person by nothing else.
    email: str | None = None
    last_sign_in_at: str | None
    created_at: str


class PassesOn(BaseModel):
    """A workspace that disabling its owner would hand to another admin."""

    workspace: str
    to: str


class Account(BaseModel):
    """An account as the server admin sees it, whatever workspace it is in."""

    id: str
    username: str
    name: str
    email: str | None = None
    server_admin: bool
    disabled: bool
    # In at least one.
    in_workspace: bool
    must_change_password: bool = False
    last_sign_in_at: str | None
    created_at: str
    passes_on: list[PassesOn] = []


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    params = "$".join(str(_SCRYPT[k]) for k in ("n", "r", "p"))
    b64 = base64.b64encode
    return f"scrypt${params}${b64(salt).decode()}${b64(digest).decode()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, digest = stored.split("$")
        expected = base64.b64decode(digest)
        actual = hashlib.scrypt(
            password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p)
        )
    except ValueError:
        return False
    return hmac.compare_digest(actual, expected)


@cache
def _dummy_hash() -> str:
    return hash_password(secrets.token_urlsafe(16))


def check_username(value: str) -> str:
    username = value.strip()
    if not USERNAME.fullmatch(username):
        raise ValidationFailed("username: 3 to 32 letters, digits, '.', '-' or '_'")
    return username


def check_name(value: str) -> str:
    name = value.strip()
    if not name or len(name) > MAX_NAME:
        raise ValidationFailed(f"name: 1 to {MAX_NAME} characters")
    return name


def check_password(value: str) -> str:
    if len(value) < MIN_PASSWORD or len(value) > MAX_PASSWORD:
        raise WeakPassword(f"Use at least {MIN_PASSWORD} characters.")
    return value


class Limiter:
    """Counts failures per key in a sliding window."""

    def __init__(
        self,
        scope: str,
        limit: int,
        window_s: float,
        message: str = "too many wrong passwords, try again later",
        attempts: Attempts | None = None,
    ) -> None:
        self._scope = scope
        self._limit = limit
        self._window_s = window_s
        self._message = message
        self._attempts = attempts or MemoryAttempts()

    def _refuse(self, oldest: float, now: float) -> TooManyAttempts:
        wait = math.ceil(oldest + self._window_s - now)
        return TooManyAttempts(self._message, max(wait, 1))

    def check(self, key: str, now: float) -> None:
        count, oldest = self._attempts.recent(self._scope, key, now - self._window_s)
        if count >= self._limit:
            raise self._refuse(oldest, now)

    def fail(self, key: str, now: float) -> None:
        self._attempts.add(self._scope, key, now, now - self._window_s)

    def spend(self, key: str, now: float) -> None:
        """Checks and counts in one step, for a budget of requests instead of failures."""
        oldest = self._attempts.add_under(self._scope, key, self._limit, now, now - self._window_s)
        if oldest is not None:
            raise self._refuse(oldest, now)


class Accounts:
    def __init__(
        self,
        users: UserRepo,
        sessions: Sessions,
        attempts: Attempts | None = None,
        browsers: KnownBrowsers | None = None,
        forget_first_password: Callable[[], None] = lambda: None,
    ) -> None:
        self._users = users
        self._sessions = sessions
        self._forget_first_password = forget_first_password
        self._browsers = browsers or MemoryBrowsers()
        attempts = attempts or MemoryAttempts()
        self._per_username = Limiter(
            "sign-in", PER_USERNAME_FAILURES, PER_USERNAME_WINDOW_S, attempts=attempts
        )
        self._per_address = Limiter(
            "sign-in-address", PER_ADDRESS_FAILURES, PER_ADDRESS_WINDOW_S, attempts=attempts
        )
        self._instance = Limiter(
            "sign-in-instance", INSTANCE_FAILURES, INSTANCE_WINDOW_S, attempts=attempts
        )
        self._per_browser = Limiter(
            "sign-in-browser", PER_BROWSER_FAILURES, PER_BROWSER_WINDOW_S, attempts=attempts
        )

    def create(
        self,
        username: str,
        name: str,
        password: str,
        role: Role,
        server_admin: bool = False,
        must_change_password: bool = False,
    ) -> Person:
        person = Person(
            id=uuid.uuid4().hex,
            username=check_username(username),
            name=check_name(name),
            role=role,
            server_admin=server_admin,
            must_change_password=must_change_password,
        )
        self._users.add(person, hash_password(password))
        return person

    def _known(self, browser: str | None, user_id: str | None, now: float) -> str | None:
        """The browser's key when it signed in as this person before and is not over its own
        limit; such a browser is not held up by the limits that others fill."""
        if not browser or not user_id:
            return None
        key = token_hash(browser)
        if self._browsers.owner(key, now - BROWSER_TTL_S) != user_id:
            return None
        try:
            self._per_browser.check(key, now)
        except TooManyAttempts:
            return None
        return key

    def sign_in(
        self,
        username: str,
        password: str,
        now: float,
        address: str = "",
        browser: str | None = None,
    ) -> tuple[str, str | None]:
        """The session, and a token for a browser that was not known for this person yet."""
        key = username.strip().lower()
        found = self._users.find(key)
        known = self._known(browser, found[0].id if found else None, now)
        place = address_key(address) if address else ""
        if not known:
            self._instance.check("", now)
            if place:
                self._per_address.check(place, now)
            self._per_username.check(key, now)
        # An unknown username costs a full hash too, so timing does not tell which exist.
        valid = verify_password(password, found[1] if found else _dummy_hash())
        if not found or not valid:
            if known:
                self._per_browser.fail(known, now)
            else:
                self._instance.fail("", now)
                if place:
                    self._per_address.fail(place, now)
                self._per_username.fail(key, now)
            raise InvalidCredentials("Wrong username or password.")
        return self.let_in(found[0], now, known)

    def let_in(self, person: Person, now: float, known: str | None) -> tuple[str, str | None]:
        """A session for someone who proved who they are; `known` is their browser's key. The
        second is a token for a browser that was not known for them yet."""
        if person.disabled:
            raise AccountDisabled("This account is disabled. Ask your admin.")
        self._users.touch_sign_in(person.id)
        new_browser = None
        if not known:
            new_browser = secrets.token_urlsafe(32)
            self._browsers.add(token_hash(new_browser), person.id, now, now - BROWSER_TTL_S)
        return self._sessions.start(person.id, now), new_browser

    def password_is(self, person: Person, password: str) -> bool:
        found = self._users.find(person.username.lower())
        return bool(found) and verify_password(password, found[1])

    def has_password(self, person: Person) -> bool:
        found = self._users.find(person.username.lower())
        return bool(found) and found[1] != NO_PASSWORD

    def email(self, user_id: str) -> str | None:
        return self._users.email(user_id)

    def came_back(self, user_id: str) -> None:
        """Counts as a sign-in: the person proved who they are by a link instead of a password."""
        self._users.touch_sign_in(user_id)

    def update(self, person: Person, name: str | None, username: str | None) -> Person:
        changed = person.model_copy(
            update={
                "name": check_name(name) if name is not None else person.name,
                "username": check_username(username) if username is not None else person.username,
            }
        )
        self._users.update(changed)
        self._sessions.forget(person.id)
        return changed

    def onboarding(self, user_id: str) -> Onboarding:
        return self._users.onboarding(user_id)

    def change_onboarding(self, user_id: str, patch: OnboardingChange, now: float) -> Onboarding:
        state = apply(self._users.onboarding(user_id), patch, iso(now))
        self._users.set_onboarding(user_id, state)
        return state

    def get(self, user_id: str) -> Person:
        person = self._users.get(user_id)
        if person is None:
            raise NotFound("person not found")
        return person

    def people(self) -> list[PersonRecord]:
        return self._users.list()

    def change_role(self, user_id: str, role: Role, workspace: str | None) -> PersonRecord:
        """A workspace admin's change; the workspace's owner cannot become a member."""
        person = self.get(user_id)
        if person.demo_expires_at:
            raise NotFound("person not found")
        self._users.set_role(user_id, role)
        self._sessions.forget(user_id, workspace)
        return next(record for record in self._users.list() if record.id == user_id)

    def join(self, user_id: str, workspace: str, role: Role) -> bool:
        joined = self._users.join(user_id, workspace, role)
        self._sessions.forget(user_id, workspace)
        return joined

    def accounts(self) -> list[Account]:
        return self._users.accounts()

    def account(self, user_id: str) -> Account:
        found = self._users.account(user_id)
        if found is None:
            raise NotFound("account not found")
        return found

    def set_disabled(self, user_id: str, disabled: bool) -> Account:
        """The server admin's change; the workspaces the person owns go to another admin of
        each. Neither the server nor a workspace loses its last active admin."""
        self.account(user_id)
        left = self._users.set_disabled(user_id, disabled)
        if left == "server":
            raise LastAdmin("The server needs another admin first.")
        if left == "workspace":
            raise LastAdmin(LAST_ADMIN)
        if disabled:
            self._sessions.end_all(user_id)
            self._browsers.forget(user_id)
        self._sessions.forget(user_id)
        return self.account(user_id)

    def set_password(self, user_id: str, password: str) -> None:
        """Sets a password without the current one, as a reset link does; ends every session."""
        found = self._users.account(user_id)
        marked = found is not None and found.must_change_password
        self._users.set_password(user_id, hash_password(check_password(password)))
        self._sessions.end_all(user_id)
        self._browsers.forget(user_id)
        if marked:
            self._forget_first_password()

    def change_password(self, person: Person, current: str, new: str, keep_token: str) -> None:
        """Also clears the first admin's mark; the generated password file goes with it."""
        found = self._users.find(person.username.lower())
        if not found or not verify_password(current, found[1]):
            raise InvalidCredentials("The current password is wrong.")
        if verify_password(new, found[1]):
            raise WeakPassword("Pick a password other than the current one.")
        self._users.set_password(person.id, hash_password(check_password(new)))
        self._sessions.end_all(person.id, keep_token=keep_token)
        self._browsers.forget(person.id)
        if found[0].must_change_password:
            self._forget_first_password()
