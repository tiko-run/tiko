"""Signing in by e-mail, and the person's own ways to sign in."""

import secrets
import time
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from app.api import deps
from app.api.auth import BROWSER_COOKIE, let_in
from app.api.deps import AccountsDep, CurrentPerson, NotDemoVisitor
from app.domain.errors import NotFound
from app.domain.sign_in import FLOW_TTL_S, Flow, SignIn

router = APIRouter(tags=["auth"])


def ways(request: Request) -> dict:
    """How people sign in here. E-mail works only at the server's own address, as its cookie
    does."""
    sign_in: SignIn = request.app.state.sign_in
    return {"password": True, "mail": sign_in.by_mail and _at_home(request)}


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
    return request.cookies.get(_cookie(request)[0]) or secrets.token_urlsafe(32)


def _hold(request: Request, response: Response, holder: str) -> None:
    name, secure = _cookie(request)
    response.set_cookie(
        name, holder, max_age=int(FLOW_TTL_S), httponly=True, samesite="lax", secure=secure
    )


def _step(request: Request, response: Response, flow: Flow, holder: str) -> dict:
    _hold(request, response, holder)
    return {"flow": flow.id, "step": "code", "email": flow.email}


class EmailIn(BaseModel):
    # Longer than an address may be, so the domain says what is wrong with it.
    email: str = Field(max_length=1000)


class FlowIn(BaseModel):
    flow: str = Field(max_length=64)


class CodeIn(FlowIn):
    code: str = Field(max_length=32)


@router.post("/auth/mail")
def start(body: EmailIn, request: Request, response: Response, sign_in: SignInDep) -> dict:
    holder = _holder(request)
    flow = sign_in.start(
        body.email,
        holder,
        time.time(),
        deps.client_address(request),
        request.cookies.get(BROWSER_COOKIE),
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
    came = sign_in.enter(
        body.flow,
        body.code,
        _holder(request),
        time.time(),
        deps.client_address(request),
        request.cookies.get(BROWSER_COOKIE),
        getattr(request.state, "session", None),
    )
    if came.session is None:
        return Response(status_code=204)
    return let_in(request, came.session, came.browser)


class MySignIn(BaseModel):
    email: str | None
    has_password: bool


@router.get("/me/sign-in", dependencies=[NotDemoVisitor])
def my_sign_in(person: CurrentPerson, accounts: AccountsDep) -> MySignIn:
    return MySignIn(email=accounts.email(person.id), has_password=True)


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
