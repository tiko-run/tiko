"""Signing in with a code sent by e-mail, and confirming it is still you before changing how."""

import hashlib
import hmac
import logging
import re
import secrets
import uuid
from typing import Literal, NamedTuple

from pydantic import BaseModel

from app.domain.accounts import (
    BROWSER_TTL_S,
    Accounts,
    Limiter,
    Person,
    address_key,
)
from app.domain.errors import (
    ConfirmSignIn,
    InvalidCredentials,
    SignInExpired,
    TooManyAttempts,
    ValidationFailed,
    WrongCode,
)
from app.domain.ports import Attempts, FlowRepo, KnownBrowsers, Mailer, UserRepo
from app.domain.sessions import Sessions, iso, token_hash

log = logging.getLogger(__name__)

CODE_TTL_S = 10 * 60.0
FLOW_TTL_S = 30 * 60.0
# Wrong codes one code survives.
TRIES = 5
# How recent a proof a change of how the person signs in asks for.
FRESH_S = 10 * 60.0
HOUR, DAY = 3600.0, 24 * 3600.0
MAX_EMAIL = 254
# Only what a letter cannot be sent without: the code is what checks the address.
_EMAIL = re.compile(r"[^\s@<>,;:\"()\[\]\\]+@[^\s@<>,;:\"()\[\]\\]+\.[^\s@<>,;:\"()\[\]\\.]+")

Purpose = Literal["sign_in", "confirm", "email"]
SENT_TOO_MANY = "Too many codes were asked for. Try again later."
WRONG_TOO_MANY = "Too many wrong codes. Try again later."


class Flow(BaseModel):
    """One wait for a code. It works only in the browser that started it."""

    id: str
    browser_hash: str
    purpose: Purpose
    # Whose change it is, or who had the address when the code was asked for; None: nobody.
    user_id: str | None
    email: str
    code_hash: str
    code_expires_at: str
    expires_at: str


class Came(NamedTuple):
    """What the right code led to."""

    # A new session, for a sign-in only.
    session: str | None = None
    # A token for a browser that was not known for this person yet.
    browser: str | None = None


def check_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > MAX_EMAIL or not _EMAIL.fullmatch(email) or not email.isprintable():
        raise ValidationFailed("Enter an e-mail address like name@example.com.")
    return email


def _code_hash(flow_id: str, code: str) -> str:
    return hashlib.sha256(f"{flow_id}:{code}".encode()).hexdigest()


class SignIn:
    def __init__(
        self,
        users: UserRepo,
        accounts: Accounts,
        sessions: Sessions,
        flows: FlowRepo,
        browsers: KnownBrowsers,
        attempts: Attempts,
        mailer: Mailer | None,
        # The name in letters, like "tiko.example.com".
        site: str,
        mail_limit: int,
    ) -> None:
        self._users = users
        self._accounts = accounts
        self._sessions = sessions
        self._flows = flows
        self._browsers = browsers
        self._attempts = attempts
        self._mailer = mailer
        self._site = site
        self._mail_limit = mail_limit

        def sent(scope: str, limit: int, window_s: float) -> Limiter:
            return Limiter(scope, limit, window_s, SENT_TOO_MANY, attempts)

        def wrong(scope: str, limit: int, window_s: float) -> Limiter:
            return Limiter(scope, limit, window_s, WRONG_TOO_MANY, attempts)

        self._sent_to = [sent("mail-to-hour", 5, HOUR), sent("mail-to-day", 10, DAY)]
        self._sent_by_known = sent("mail-browser", 10, HOUR)
        self._sent_from = sent("mail-address", 20, HOUR)
        self._sent = sent("mail-server", mail_limit, DAY)
        # Counted the same way as the letters, so an address without an account takes as long.
        self._not_sent = sent("mail-none", mail_limit, DAY)
        self._wrong_for = wrong("code", 20, DAY)
        self._wrong_from = wrong("code-address", 10, 15 * 60.0)
        self._wrong_server = wrong("code-server", 30, 60.0)
        self._wrong_by_known = wrong("code-browser", 10, 15 * 60.0)
        self._wrong_password = Limiter("confirm", 10, 15 * 60.0, attempts=attempts)

    @property
    def by_mail(self) -> bool:
        return self._mailer is not None

    def start(self, email: str, holder: str, now: float, address: str, browser: str | None) -> Flow:
        """Sends a code to an address that has an account. For any other the answer is the same
        and nothing is sent: the server must not write to strangers, nor tell who is here."""
        email = check_email(email)
        found = self._users.by_email(email)
        whose = found.id if found else None
        return self._ask("sign_in", whose, email, holder, now, address, browser)

    def confirm(self, person: Person, holder: str, now: float, address: str) -> Flow:
        email = self._users.email(person.id)
        if email is None:
            raise ValidationFailed("Add an e-mail address first.")
        return self._ask("confirm", person.id, email, holder, now, address, None)

    def change_email(
        self, person: Person, email: str, holder: str, session: str, now: float, address: str
    ) -> Flow:
        """The address changes once the code sent to the new one comes back."""
        self.need_fresh(session, now)
        return self._ask("email", person.id, check_email(email), holder, now, address, None)

    def again(
        self, flow_id: str, holder: str, now: float, address: str, browser: str | None
    ) -> None:
        """Another code for the same wait, which starts anew; the one before stops working."""
        flow = self._open(flow_id, holder, now)
        self._allow(flow.purpose, flow.email, now, address, browser)
        code, code_hash = self._new_code(flow.id)
        self._flows.new_code(flow.id, code_hash, iso(now + CODE_TTL_S), iso(now + FLOW_TTL_S))
        self._send_code(flow, code, now)

    def enter(
        self,
        flow_id: str,
        code: str,
        holder: str,
        now: float,
        address: str,
        browser: str | None,
        session: str | None,
    ) -> Came:
        """What the code opens: a session, a confirmed one, or a new address of the account."""
        flow = self._open(flow_id, holder, now)
        known = self._known(browser, flow.email, now)
        place = address_key(address) if address else ""
        limits = (
            [(self._wrong_by_known, known)]
            if known
            else [(self._wrong_server, ""), (self._wrong_for, token_hash(flow.email))]
            + ([(self._wrong_from, place)] if place else [])
        )
        for limiter, key in limits:
            limiter.check(key, now)
        # Counted before it is compared: a hundred requests at once still get five tries.
        tried = self._flows.take_try(flow.id, TRIES, iso(now))
        if tried is None:
            raise SignInExpired()
        right = hmac.compare_digest(tried.code_hash, _code_hash(flow.id, code.strip()))
        found = self._still_theirs(flow) if flow.purpose == "sign_in" else None
        if not right or (flow.purpose == "sign_in" and found is None):
            for limiter, key in limits:
                limiter.fail(key, now)
            raise WrongCode(TRIES - tried.used)
        if not self._flows.use(flow.id, iso(now)):
            raise SignInExpired()
        if flow.purpose == "sign_in":
            assert found is not None
            return Came(*self._accounts.let_in(found, now, known))
        # A change belongs to the session that asked for it, and to nobody who signed in since.
        person = self._sessions.resolve(session, now) if session else None
        if person is None or session is None or person.id != flow.user_id:
            raise SignInExpired()
        if flow.purpose == "email":
            self._set_email(person, flow.email)
        else:
            self._sessions.prove(session, now)
        return Came()

    def confirm_password(self, person: Person, password: str, session: str, now: float) -> None:
        self._wrong_password.check(person.id, now)
        if not self._accounts.password_is(person, password):
            self._wrong_password.fail(person.id, now)
            raise InvalidCredentials("The password is wrong.")
        self._sessions.prove(session, now)

    def need_fresh(self, session: str, now: float) -> None:
        if not self._sessions.proven_since(session, now - FRESH_S):
            raise ConfirmSignIn("Confirm it is you first.")

    def _open(self, flow_id: str, holder: str, now: float) -> Flow:
        flow = self._flows.get(flow_id, token_hash(holder), iso(now))
        if flow is None:
            raise SignInExpired()
        return flow

    def _still_theirs(self, flow: Flow) -> Person | None:
        """Who the code signs in: the person it was sent to, while the address is theirs. It may
        have gone to another account since."""
        found = self._users.by_email(flow.email)
        return found if found and found.id == flow.user_id else None

    def _new_code(self, flow_id: str) -> tuple[str, str]:
        code = f"{secrets.randbelow(10**6):06}"
        return code, _code_hash(flow_id, code)

    def _ask(
        self,
        purpose: Purpose,
        user_id: str | None,
        email: str,
        holder: str,
        now: float,
        address: str,
        browser: str | None,
    ) -> Flow:
        self._allow(purpose, email, now, address, browser)
        flow_id = uuid.uuid4().hex
        code, code_hash = self._new_code(flow_id)
        flow = Flow(
            id=flow_id,
            browser_hash=token_hash(holder),
            purpose=purpose,
            user_id=user_id,
            email=email,
            code_hash=code_hash,
            code_expires_at=iso(now + CODE_TTL_S),
            expires_at=iso(now + FLOW_TTL_S),
        )
        self._flows.add(flow)
        self._send_code(flow, code, now)
        return flow

    def _known(self, browser: str | None, email: str, now: float) -> str | None:
        """The key of a browser the person of this address signed in from before: what
        strangers ask for in their name does not hold it up."""
        if not browser:
            return None
        found, key = self._users.by_email(email), token_hash(browser)
        if found is None or self._browsers.owner(key, now - BROWSER_TTL_S) != found.id:
            return None
        return key

    def _allow(
        self, purpose: Purpose, email: str, now: float, address: str, browser: str | None
    ) -> None:
        # The same for everyone, so a full day says nothing about one address.
        self._sent.check("", now)
        known = self._known(browser, email, now) if purpose == "sign_in" else None
        if known:
            self._sent_by_known.spend(known, now)
            return
        if address:
            self._sent_from.spend(address_key(address), now)
        for limiter in self._sent_to:
            limiter.spend(token_hash(email), now)

    def _send_code(self, flow: Flow, code: str, now: float) -> None:
        assert self._mailer is not None, "the routes are closed without a mail server"
        if flow.purpose == "sign_in" and self._still_theirs(flow) is None:
            self._not_sent.fail("", now)
            return
        try:
            self._sent.spend("", now)
        except TooManyAttempts:
            # Others took the last letters since the check. Refused here, the answer would tell
            # that the address has an account.
            log.warning("TIKO_MAIL_LIMIT is reached: a code was not sent")
            return
        what = (
            f"to use this address for your tiko account at {self._site}"
            if flow.purpose == "email"
            else f"to sign in to tiko at {self._site}"
            if flow.purpose == "sign_in"
            else f"to confirm it is you in tiko at {self._site}"
        )
        self._mailer.send(
            flow.email,
            f"{code} is your tiko code",
            f"{code} is your code {what}.\n\n"
            "It works for 10 minutes, in the browser where you asked for it.\n\n"
            "If this was not you, ignore this letter. Do not pass the code on: nobody from tiko"
            " asks for it.\n",
        )

    def _set_email(self, person: Person, email: str) -> None:
        before = self._users.email(person.id)
        self._users.set_email(person.id, email)
        if before and before != email and self._mailer:
            self._mailer.send(
                before,
                "Your tiko address was changed",
                f"The e-mail address of your tiko account at {self._site} was changed, and codes"
                " no longer come here.\n\n"
                "If this was not you, write to whoever runs this tiko right away.\n",
            )
