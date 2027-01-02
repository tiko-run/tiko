"""Signing in by e-mail or with a service, and the person's own ways to sign in."""

import json
import logging
import re
import secrets
import time
from collections.abc import Mapping
from typing import Annotated
from urllib.parse import parse_qsl, urlencode, urlsplit

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from app.api import deps
from app.api.auth import BROWSER_COOKIE, let_in
from app.api.deps import AccountsDep, CurrentPerson, NotDemoVisitor
from app.domain.accounts import Person
from app.domain.errors import (
    DomainError,
    NotFound,
    ServiceFailed,
    ServiceRefused,
    SignInExpired,
)
from app.domain.services import SERVICES, Service
from app.domain.sign_in import FLOW_TTL_S, Flow, SignIn

log = logging.getLogger(__name__)

router = APIRouter(tags=["auth"])

_HOLDER = re.compile(r"[\w-]{43}", re.ASCII)


def ways(request: Request) -> dict:
    """How people sign in here. All but the password work only at the server's own address: a
    service sends people back to it, and the cookie is kept there."""
    sign_in: SignIn = request.app.state.sign_in
    home = _at_home(request)
    return {
        "password": request.app.state.passwords,
        "mail": sign_in.by_mail and home,
        "services": list(request.app.state.services) if home else [],
        "sign_up": "open" if sign_in.open_to_all else "invite",
        **request.app.state.legal,
        # Where the rest works, for a page opened at another address.
        "url": "" if home else request.app.state.site_url,
    }


def _at_home(request: Request) -> bool:
    url = urlsplit(request.app.state.site_url)
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    return host.lower() == url.netloc


def _by_mail(request: Request) -> SignIn:
    if not ways(request)["mail"]:
        raise NotFound("not found")
    return request.app.state.sign_in


SignInDep = Annotated[SignIn, Depends(_by_mail)]


def _cookie(request: Request) -> tuple[str, bool]:
    # The scheme of TIKO_URL, not of a header a client could send.
    secure = request.app.state.site_url.startswith("https://")
    return ("__Host-tiko_flow" if secure else "tiko_flow"), secure


def _holder(request: Request) -> str:
    """What ties a wait for a code to this browser; one for all of its waits."""
    kept = request.cookies.get(_cookie(request)[0], "")
    # Only what we could have made: it goes back into a cookie.
    return kept if _HOLDER.fullmatch(kept) else secrets.token_urlsafe(32)


def _hold(request: Request, response: Response, holder: str) -> None:
    name, secure = _cookie(request)
    response.set_cookie(
        name, holder, max_age=int(FLOW_TTL_S), httponly=True, samesite="lax", secure=secure
    )


def _step(request: Request, response: Response, flow: Flow, holder: str) -> dict:
    _hold(request, response, holder)
    return _said(flow)


def _said(flow: Flow) -> dict:
    # A service that did not check the address is not named: with it, the page would tell that
    # the address has an account.
    service = flow.service if flow.proven else None
    step = "name" if flow.confirmed else "code"
    return {"flow": flow.id, "step": step, "email": flow.email, "service": service}


class EmailIn(BaseModel):
    # Longer than an address may be, so the domain says what is wrong with it.
    email: str = Field(max_length=1000)


class StartIn(BaseModel):
    # Lets somebody new in, where not everyone may come.
    invite: str | None = Field(default=None, max_length=200)


class MailIn(EmailIn, StartIn):
    pass


class NameIn(BaseModel):
    name: str = Field(max_length=200)


class FlowIn(BaseModel):
    flow: str = Field(max_length=64)


class CodeIn(FlowIn):
    code: str = Field(max_length=32)


@router.post("/auth/mail")
def start(body: MailIn, request: Request, response: Response, sign_in: SignInDep) -> dict:
    holder = _holder(request)
    flow = sign_in.start(
        body.email,
        holder,
        time.time(),
        deps.client_address(request),
        request.cookies.get(BROWSER_COOKIE),
        body.invite,
    )
    return _step(request, response, flow, holder)


@router.post("/auth/mail/again", status_code=204)
def again(body: FlowIn, request: Request, sign_in: SignInDep) -> Response:
    holder = _holder(request)
    sign_in.again(
        body.flow,
        holder,
        time.time(),
        deps.client_address(request),
        request.cookies.get(BROWSER_COOKIE),
    )
    response = Response(status_code=204)
    _hold(request, response, holder)
    return response


@router.post("/auth/mail/code", status_code=204)
def enter(body: CodeIn, request: Request, sign_in: SignInDep) -> Response:
    holder = _holder(request)
    came = sign_in.enter(
        body.flow,
        body.code,
        holder,
        time.time(),
        deps.client_address(request),
        request.cookies.get(BROWSER_COOKIE),
        getattr(request.state, "session", None),
    )
    if came.asks_name:
        return JSONResponse(_said(sign_in.waits(body.flow, holder, time.time())))
    if came.session is None:
        return Response(status_code=204)
    return let_in(request, came.session, came.browser)


@router.post("/auth/flow/{flow_id}/name", status_code=204)
def give_name(flow_id: str, body: NameIn, request: Request, sign_in: SignInDep) -> Response:
    address = deps.client_address(request)
    came = sign_in.name(flow_id, body.name, _holder(request), time.time(), address)
    assert came.session is not None
    return let_in(request, came.session, came.browser)


@router.get("/auth/flow/{flow_id}")
def waiting(flow_id: str, request: Request, sign_in: SignInDep) -> dict:
    return _said(sign_in.waits(flow_id, _holder(request), time.time()))


def _service(name: str, request: Request) -> Service:
    if name not in ways(request)["services"]:
        raise NotFound("not found")
    return request.app.state.services[name]


ServiceDep = Annotated[Service, Depends(_service)]
# Comes along when Apple's page posts its answer, which no cookie of ours otherwise does. It holds
# the same as the cookie of the wait, and is checked before anything is taken from the answer.
POSTED = "__Host-tiko_posted"


def _leave(
    request: Request,
    service: Service,
    person: Person | None = None,
    session: str | None = None,
    invite: str | None = None,
) -> JSONResponse:
    holder = _holder(request)
    sign_in: SignIn = request.app.state.sign_in
    address = deps.client_address(request)
    url = sign_in.leave(service, holder, time.time(), address, person, session, invite)
    response = JSONResponse({"url": url})
    _hold(request, response, holder)
    if service.posts:
        response.set_cookie(
            POSTED, holder, max_age=int(FLOW_TTL_S), httponly=True, samesite="none", secure=True
        )
    return response


@router.post("/auth/services/{name}/start")
def to_service(service: ServiceDep, request: Request, body: StartIn | None = None) -> JSONResponse:
    return _leave(request, service, invite=body.invite if body else None)


@router.post("/me/sign-in/services/{name}", dependencies=[NotDemoVisitor])
def add_service(service: ServiceDep, person: CurrentPerson, request: Request) -> JSONResponse:
    return _leave(request, service, person, request.state.session)


@router.delete("/me/sign-in/services/{name}", status_code=204, dependencies=[NotDemoVisitor])
def remove_service(name: str, person: CurrentPerson, request: Request) -> Response:
    if name not in SERVICES:
        raise NotFound("not found")
    sign_in: SignIn = request.app.state.sign_in
    # Also one the server no longer offers.
    sign_in.remove_service(person, name, request.state.session, time.time())
    return Response(status_code=204)


def _to(path: str, **query: str) -> RedirectResponse:
    return RedirectResponse(f"{path}?{urlencode(query)}" if query else path, status_code=303)


def _refused(service: Service, error: DomainError) -> RedirectResponse:
    why = "unavailable"
    if isinstance(error, ServiceRefused):
        why = error.code
    elif isinstance(error, SignInExpired):
        why = "expired"
    else:
        log.warning("sign-in with %s failed: %s", service.name, error.message)
    return _to("/", sign_in_error=why, service=service.name)


# What a service says when the person pressed Cancel there.
CANCELLED = {"access_denied", "user_cancelled_authorize"}


def _hear(request: Request, service: Service, answer: Mapping[str, str], holder: str) -> None:
    if answer.get("error") in CANCELLED:
        raise ServiceRefused("cancelled")
    if answer.get("error") or not answer.get("code"):
        raise ServiceFailed("the service answered with an error")
    sign_in: SignIn = request.app.state.sign_in
    name = _posted_name(answer.get("user"))
    sign_in.hear(service, answer.get("state", ""), answer["code"], holder, time.time(), name)


def _posted_name(user: str | None) -> str | None:
    """Apple sends the name beside the code, the first time only. Nobody signs it, so it is good
    for a name and nothing else."""
    try:
        name = json.loads(user or "{}").get("name") or {}
        return " ".join(str(name[part]) for part in ("firstName", "lastName") if name.get(part))
    except (ValueError, AttributeError, TypeError):
        return None


async def _posted(request: Request) -> dict[str, str]:
    """The fields of a form; read by hand, as a form here is never a file."""
    return dict(parse_qsl((await request.body()).decode("utf-8", "replace")))


@router.post("/auth/services/{name}/return")
def posted_back(
    service: ServiceDep, request: Request, answer: Annotated[dict, Depends(_posted)]
) -> Response:
    """The other site's page brings no cookie of ours but the one made for this. What it says is
    kept, and the browser comes again by itself, with all of them."""
    if not service.posts:
        raise NotFound("not found")
    try:
        _hear(request, service, answer, request.cookies.get(POSTED, ""))
    except DomainError as error:
        return _refused(service, error)
    # The cookie stays for a second tab that is at Apple too; it ends by itself.
    return _to(request.url.path, state=answer.get("state", ""))


@router.get("/auth/services/{name}/return")
def came_back(service: ServiceDep, request: Request) -> Response:
    query, holder = request.query_params, _holder(request)
    sign_in: SignIn = request.app.state.sign_in
    try:
        if not service.posts or "error" in query:
            _hear(request, service, query, holder)
        arrived = sign_in.arrive(
            service,
            query.get("state", ""),
            holder,
            time.time(),
            deps.client_address(request),
            request.cookies.get(BROWSER_COOKIE),
            getattr(request.state, "session", None),
        )
    except DomainError as error:
        return _refused(service, error)
    if arrived.wait:
        response = _to("/", flow=arrived.wait)
        _hold(request, response, holder)
        return response
    if arrived.came is None:
        return _to("/", settings="profile", added=service.name)
    assert arrived.came.session is not None
    return let_in(request, arrived.came.session, arrived.came.browser, _to("/"))


class ServiceView(BaseModel):
    name: str
    email: str | None
    added_at: str


class MySignIn(BaseModel):
    email: str | None
    has_password: bool
    services: list[ServiceView]


@router.get("/me/sign-in", dependencies=[NotDemoVisitor])
def my_sign_in(person: CurrentPerson, accounts: AccountsDep, request: Request) -> MySignIn:
    sign_in: SignIn = request.app.state.sign_in
    return MySignIn(
        email=accounts.email(person.id),
        has_password=deps.has_password(request, person),
        services=[ServiceView(**one._asdict()) for one in sign_in.services_of(person)],
    )


@router.put("/me/sign-in/email", dependencies=[NotDemoVisitor])
def change_email(
    body: EmailIn, person: CurrentPerson, request: Request, response: Response, sign_in: SignInDep
) -> dict:
    holder = _holder(request)
    flow = sign_in.change_email(
        person,
        body.email,
        holder,
        request.state.session,
        time.time(),
        deps.client_address(request),
    )
    return _step(request, response, flow, holder)


class ConfirmIn(BaseModel):
    # Without one a code goes to the person's address.
    password: str | None = Field(default=None, max_length=1024)


@router.post("/me/sign-in/confirm", dependencies=[NotDemoVisitor])
def confirm(
    body: ConfirmIn, person: CurrentPerson, request: Request, response: Response
) -> dict | None:
    now = time.time()
    if body.password is not None:
        sign_in: SignIn = request.app.state.sign_in
        sign_in.confirm_password(person, body.password, request.state.session, now)
        response.status_code = 204
        return None
    holder = _holder(request)
    flow = _by_mail(request).confirm(person, holder, now, deps.client_address(request))
    return _step(request, response, flow, holder)
