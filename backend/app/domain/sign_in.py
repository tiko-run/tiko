"""Signing in with a code sent by e-mail or with a service, and confirming it is still you before
changing how."""

import hashlib
import hmac
import logging
import re
import secrets
import threading
import uuid
from contextlib import suppress
from typing import Literal, NamedTuple

from pydantic import BaseModel

from app.domain.accounts import (
    BROWSER_TTL_S,
    Accounts,
    Limiter,
    Person,
    address_key,
    check_name,
)
from app.domain.errors import (
    AccountDisabled,
    ConfirmSignIn,
    EmailTaken,
    IdentityTaken,
    InvalidCredentials,
    InviteExpired,
    NotFound,
    ServiceFailed,
    ServiceRefused,
    SignInExpired,
    TooManyAttempts,
    ValidationFailed,
    WrongCode,
)
from app.domain.newcomers import Newcomer, Newcomers
from app.domain.ports import (
    Attempts,
    FlowRepo,
    IdentityRepo,
    KnownBrowsers,
    Mailer,
    NewIdentity,
    UserRepo,
)
from app.domain.services import TITLES, MyIdentity, Service, ServiceName, said_name
from app.domain.sessions import Sessions, iso, token_hash

log = logging.getLogger(__name__)

CODE_TTL_S = 10 * 60.0
FLOW_TTL_S = 30 * 60.0
# Wrong codes one code survives.
TRIES = 5
# How recent a proof a change of how the person signs in asks for.
FRESH_S = 10 * 60.0
# Threads of this process that may wait for services at once: one that hangs leaves the rest to
# boards.
ASKING = 10
HOUR, DAY = 3600.0, 24 * 3600.0
MAX_EMAIL = 254
# Only what a letter cannot be sent without: the code is what checks the address.
_EMAIL = re.compile(r"[^\s@<>,;:\"()\[\]\\]+@[^\s@<>,;:\"()\[\]\\]+\.[^\s@<>,;:\"()\[\]\\.]+")

Purpose = Literal["sign_in", "confirm", "email", "add"]
SENT_TOO_MANY = "Too many codes were asked for. Try again later."
WRONG_TOO_MANY = "Too many wrong codes. Try again later."


class Flow(BaseModel):
    """One wait for a code. It works only in the browser that started it."""

    id: str
    browser_hash: str
    purpose: Purpose
    # Whose change it is, or who had the address when the code was asked for; None: nobody.
    user_id: str | None
    # None while the person is at a service and has not come back.
    email: str | None = None
    code_hash: str | None = None
    code_expires_at: str | None = None
    expires_at: str
    service: ServiceName | None = None
    # Who came back, and whether the service checked the address.
    subject: str | None = None
    proven: bool = False
    # Lets somebody new in; kept only if it worked when the wait began.
    invite_hash: str | None = None
    name: str | None = None
    # The address is theirs, there is no account with it, and only a name is asked for.
    confirmed: bool = False


class Came(NamedTuple):
    """What the right code led to."""

    # A new session, for a sign-in only.
    session: str | None = None
    # A token for a browser that was not known for this person yet.
    browser: str | None = None
    # Somebody new: the same wait goes on for their name.
    asks_name: bool = False


class Arrived(NamedTuple):
    """Where coming back from a service led: in, to a code, or to one more way to sign in."""

    came: Came | None = None
    wait: str | None = None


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
        identities: IdentityRepo,
        browsers: KnownBrowsers,
        attempts: Attempts,
        mailer: Mailer | None,
        # The name in letters, like "tiko.example.com".
        site: str,
        mail_limit: int,
        newcomers: Newcomers,
    ) -> None:
        self._users = users
        self._accounts = accounts
        self._sessions = sessions
        self._flows = flows
        self._identities = identities
        self._browsers = browsers
        self._attempts = attempts
        self._mailer = mailer
        self._site = site
        self._newcomers = newcomers

        def sent(scope: str, limit: int, window_s: float) -> Limiter:
            return Limiter(scope, limit, window_s, SENT_TOO_MANY, attempts)

        def wrong(scope: str, limit: int, window_s: float) -> Limiter:
            return Limiter(scope, limit, window_s, WRONG_TOO_MANY, attempts)

        self._sent_to = [sent("mail-to-hour", 5, HOUR), sent("mail-to-day", 10, DAY)]
        self._sent_by_known = sent("mail-browser", 10, HOUR)
        self._sent_from = sent("mail-address", 20, HOUR)
        self._sent = sent("mail-server", mail_limit, DAY)
        # The last fifth of a day's letters is for people who have an account: a flood of sign-ups
        # must not close the door to them.
        self._for_new = mail_limit * 4 // 5
        self._sent_to_new = sent("mail-server", self._for_new, DAY)
        # Counted the same way as the letters, so an address without an account takes as long.
        self._not_sent = sent("mail-none", mail_limit, DAY)
        self._wrong_for = wrong("code", 20, DAY)
        self._wrong_from = wrong("code-address", 10, 15 * 60.0)
        self._wrong_server = wrong("code-server", 30, 60.0)
        self._wrong_by_known = wrong("code-browser", 10, 15 * 60.0)
        self._asking = threading.BoundedSemaphore(ASKING)
        self._went_from = Limiter(
            "service-address", 60, HOUR, "Too many sign-ins. Try again later.", attempts
        )
        self._wrong_password = Limiter("confirm", 10, 15 * 60.0, attempts=attempts)

    @property
    def open_to_all(self) -> bool:
        return self._newcomers.open_to_all

    @property
    def by_mail(self) -> bool:
        return self._mailer is not None

    def start(
        self,
        email: str,
        holder: str,
        now: float,
        address: str,
        browser: str | None,
        invite: str | None = None,
    ) -> Flow:
        """Sends a code to an address that has an account, or may get one. For any other the
        answer is the same and nothing is sent: the server must not write to strangers, nor tell
        who is here."""
        email = check_email(email)
        found = self._users.by_email(email)
        whose = found.id if found else None
        hashed = self._newcomers.invite(invite, now)
        return self._ask("sign_in", whose, email, holder, now, address, browser, hashed)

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
        new = flow.purpose == "sign_in" and found is None and self._may_be_new(flow, now)
        if not right or (flow.purpose == "sign_in" and found is None and not new):
            for limiter, key in limits:
                limiter.fail(key, now)
            raise WrongCode(TRIES - tried.used)
        if new:
            return self._new(flow, now, address)
        if not self._flows.use(flow.id, iso(now)):
            raise SignInExpired()
        if flow.purpose == "sign_in":
            assert found is not None
            came = Came(*self._accounts.let_in(found, now, known))
            if flow.service and flow.subject:
                # They are in by the code either way; a service account that signs in someone
                # else, or a second one of theirs, is only not added.
                with suppress(IdentityTaken):
                    self._add(found.id, flow.service, flow.subject, flow.email)
            return came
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

    def leave(
        self,
        service: Service,
        holder: str,
        now: float,
        address: str,
        person: Person | None = None,
        session: str | None = None,
        invite: str | None = None,
    ) -> str:
        """Where to send the person to say yes to a service. With a person: to add the service to
        the ways they sign in."""
        if person:
            assert session is not None
            self.need_fresh(session, now)
        if address:
            self._went_from.spend(address_key(address), now)
        nonce, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        flow = Flow(
            id=uuid.uuid4().hex,
            browser_hash=token_hash(holder),
            purpose="add" if person else "sign_in",
            user_id=person.id if person else None,
            expires_at=iso(now + FLOW_TTL_S),
            service=service.name,
            invite_hash=None if person else self._newcomers.invite(invite, now),
        )
        self._flows.add(flow, nonce, verifier)
        return service.address(flow.id, nonce, verifier)

    def hear(
        self,
        service: Service,
        flow_id: str,
        code: str,
        holder: str,
        now: float,
        name: str | None = None,
    ) -> None:
        """Asks the service who came back with this code; once for each wait. `name` is what came
        along with the code, for a service that sends it only there."""
        flow = self._at(service.name, flow_id, holder, now)
        asked = self._flows.answered(flow.id)
        if asked is None:
            raise SignInExpired()
        if not self._asking.acquire(blocking=False):
            raise ServiceFailed("too many people wait for services already")
        try:
            who = service.identity(code, asked.nonce, asked.verifier)
        finally:
            self._asking.release()
        try:
            email = check_email(who.email) if who.email else None
        except ValidationFailed:
            email = None
        proven = who.proven and email is not None
        self._flows.came(flow.id, who.subject, email, proven, who.name or said_name(name))

    def arrive(
        self,
        service: Service,
        flow_id: str,
        holder: str,
        now: float,
        address: str,
        browser: str | None,
        session: str | None,
    ) -> Arrived:
        """Lets in whom the service named. ServiceRefused tells why it does not."""
        flow = self._at(service.name, flow_id, holder, now)
        if flow.subject is None:
            raise SignInExpired()
        if flow.code_hash or flow.confirmed:
            # The page was loaded again: the code is on its way already.
            return Arrived(wait=flow.id)
        if flow.purpose == "add":
            person = self._sessions.resolve(session, now) if session else None
            if person is None or person.id != flow.user_id or not self._used(flow, now):
                raise SignInExpired()
            try:
                self._add(person.id, service.name, flow.subject, flow.email)
            except IdentityTaken as taken:
                raise ServiceRefused("taken") from taken
            return Arrived()
        owner = self._identities.owner(service.name, flow.subject)
        if owner:
            if not self._used(flow, now):
                raise SignInExpired()
            known = self._known_as(browser, owner.id, now)
            try:
                return Arrived(came=Came(*self._accounts.let_in(owner, now, known)))
            except AccountDisabled as disabled:
                raise ServiceRefused("disabled") from disabled
        if flow.email is None:
            raise ServiceRefused("no_email")
        found = self._users.by_email(flow.email)
        if found is None and flow.proven:
            if not self._may_be_new(flow, now):
                raise ServiceRefused("no_account")
            try:
                came = self._new(flow, now, address)
            except TooManyAttempts as limit:
                raise ServiceRefused("too_many") from limit
            except InviteExpired as gone:
                raise ServiceRefused("no_account") from gone
            return Arrived(wait=flow.id) if came.asks_name else Arrived(came=came)
        # The address has an account: a letter to it says the two are one person, since a
        # service account may outlive the mailbox it was made with. An address the service did
        # not check goes the same way with no account too, or the answer would tell.
        try:
            self._allow("sign_in", flow.email, now, address, browser)
        except TooManyAttempts as limit:
            raise ServiceRefused("too_many") from limit
        whose = found.id if found else None
        code, code_hash = self._new_code(flow.id)
        ends = iso(now + CODE_TTL_S), iso(now + FLOW_TTL_S)
        # A browser may ask twice at once: one of the two sends the letter.
        if self._flows.first_code(flow.id, whose, code_hash, *ends):
            self._send_code(flow.model_copy(update={"user_id": whose}), code, now)
        return Arrived(wait=flow.id)

    def waits(self, flow_id: str, holder: str, now: float) -> Flow:
        """The wait for a code or a name, for a page that was loaded again."""
        flow = self._flows.get(flow_id, token_hash(holder), iso(now))
        if flow is None or not (flow.code_hash or flow.confirmed):
            raise SignInExpired()
        return flow

    def name(self, flow_id: str, name: str, holder: str, now: float, address: str) -> Came:
        """The last step of somebody new."""
        flow = self.waits(flow_id, holder, now)
        if not flow.confirmed:
            raise SignInExpired()
        return self._make(flow, check_name(name), now, address)

    def _may_be_new(self, flow: Flow, now: float) -> bool:
        """Nobody had the address when the wait began, nobody has it now, and they may come."""
        return (
            flow.user_id is None
            and flow.email is not None
            and self._users.by_email(flow.email) is None
            and self._newcomers.welcome(flow.invite_hash, now)
        )

    def _new(self, flow: Flow, now: float, address: str) -> Came:
        if flow.name:
            return self._make(flow, flow.name, now, address)
        if not self._flows.confirm(flow.id):
            raise SignInExpired()
        return Came(asks_name=True)

    def _make(self, flow: Flow, name: str, now: float, address: str) -> Came:
        assert flow.email is not None
        # Of two requests at once, one makes the account.
        if not self._used(flow, now):
            raise SignInExpired()
        identity = (
            NewIdentity(flow.service, flow.subject, flow.email)
            if flow.service and flow.subject
            else None
        )
        who = Newcomer(name, flow.email, identity, flow.invite_hash)
        try:
            person = self._newcomers.make(who, now, address)
        except (EmailTaken, IdentityTaken) as taken:
            # Another wait of theirs made it a moment ago; signing in again finds it.
            raise SignInExpired() from taken
        return Came(*self._accounts.let_in(person, now, None))

    def services_of(self, person: Person) -> list[MyIdentity]:
        return self._identities.of(person.id)

    def remove_service(
        self, person: Person, service: ServiceName, session: str, now: float
    ) -> None:
        self.need_fresh(session, now)
        if not self._identities.remove(person.id, service, self.by_mail):
            raise NotFound("not found")
        self._tell(person.id, f"{TITLES[service]} was removed from", "can no longer sign in with")

    def _at(self, service: ServiceName, flow_id: str, holder: str, now: float) -> Flow:
        flow = self._flows.get(flow_id, token_hash(holder), iso(now))
        if flow is None or flow.service != service:
            raise SignInExpired()
        return flow

    def _used(self, flow: Flow, now: float) -> bool:
        return self._flows.use(flow.id, iso(now))

    def _add(self, user_id: str, service: ServiceName, subject: str, email: str | None) -> None:
        if self._identities.add(user_id, service, subject, email):
            self._tell(user_id, f"{TITLES[service]} was added to", "can now sign in with")

    def _tell(self, user_id: str, what: str, can: str) -> None:
        to = self._users.email(user_id)
        if to and self._mailer:
            self._mailer.send(
                to,
                "How you sign in to tiko was changed",
                f"{what} your tiko account at {self._site}: you {can} it.\n\n"
                "If this was not you, look at Settings, Profile, Sign-in, and write to whoever"
                " runs this tiko.\n",
            )

    def _open(self, flow_id: str, holder: str, now: float) -> Flow:
        flow = self._flows.get(flow_id, token_hash(holder), iso(now))
        if flow is None or flow.code_hash is None:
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
        invite_hash: str | None = None,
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
            invite_hash=invite_hash,
        )
        self._flows.add(flow)
        self._send_code(flow, code, now)
        return flow

    def _known(self, browser: str | None, email: str, now: float) -> str | None:
        """The key of a browser the person of this address signed in from before: what
        strangers ask for in their name does not hold it up."""
        found = self._users.by_email(email) if browser else None
        return self._known_as(browser, found.id, now) if found else None

    def _known_as(self, browser: str | None, user_id: str, now: float) -> str | None:
        if not browser:
            return None
        key = token_hash(browser)
        return key if self._browsers.owner(key, now - BROWSER_TTL_S) == user_id else None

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
        new = False
        if flow.purpose == "sign_in" and self._still_theirs(flow) is None:
            new = self._may_be_new(flow, now)
            if not new:
                self._not_sent.fail("", now)
                return
        try:
            if new and not self._for_new:
                raise TooManyAttempts(SENT_TOO_MANY, int(DAY))
            (self._sent_to_new if new else self._sent).spend("", now)
        except TooManyAttempts:
            # Others took the last letters since the check. Refused here, the answer would tell
            # that the address has an account.
            log.warning("TIKO_MAIL_LIMIT is reached: a code was not sent")
            return
        if flow.purpose == "email":
            what = f"to use this address for your tiko account at {self._site}"
        elif flow.purpose == "confirm":
            what = f"to confirm it is you in tiko at {self._site}"
        else:
            what = f"to sign in to tiko at {self._site}"
            if flow.service:
                what += f" with {TITLES[flow.service]}"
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
