import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.domain.errors import (
    AccountDisabled,
    AmbiguousKey,
    BoardLimit,
    ConfirmSignIn,
    Conflict,
    DemoFull,
    DependencyUnavailable,
    DescriptionChanged,
    DomainError,
    ElementLocked,
    EmailTaken,
    FileQuota,
    FileTooLarge,
    FolderLimit,
    Forbidden,
    HostMismatch,
    InvalidCredentials,
    InvalidJql,
    InvalidRef,
    InviteExpired,
    InWorkspace,
    JiraNotConfigured,
    JiraUnauthorized,
    KeepsPeopleWork,
    LastAdmin,
    LastWay,
    NewerFile,
    NotApiElement,
    NotEnoughSpace,
    NotFound,
    OwnerMustStay,
    OwnerRequired,
    RateLimited,
    SecretKeyMissing,
    SignInExpired,
    SignUpFirst,
    StickerLimit,
    TaskLimit,
    TaskNotFound,
    TimerLimit,
    TooManyAttempts,
    TooManyRepositories,
    TrackerBusy,
    TrackerRateLimited,
    UnsupportedFile,
    UpdateNotPossible,
    UsernameTaken,
    ValidationFailed,
    VersionConflict,
    VoteClosed,
    VoteRefused,
    VoteRunning,
    WeakPassword,
    WorkspaceLimit,
    WorkspacesClosing,
    WrongCode,
)
from app.extensions import Refused

log = logging.getLogger(__name__)

_STATUS = {
    ValidationFailed: 422,
    NotFound: 404,
    DependencyUnavailable: 503,
    VersionConflict: 409,
    InvalidRef: 422,
    AmbiguousKey: 409,
    InvalidJql: 422,
    HostMismatch: 422,
    TaskNotFound: 404,
    TaskLimit: 409,
    DescriptionChanged: 409,
    SecretKeyMissing: 400,
    JiraNotConfigured: 400,
    JiraUnauthorized: 401,
    TrackerRateLimited: 429,
    TrackerBusy: 429,
    TooManyRepositories: 429,
    InvalidCredentials: 401,
    WrongCode: 401,
    SignInExpired: 410,
    ConfirmSignIn: 403,
    EmailTaken: 409,
    LastWay: 409,
    AccountDisabled: 403,
    UsernameTaken: 409,
    WeakPassword: 422,
    Forbidden: 403,
    LastAdmin: 409,
    InWorkspace: 409,
    WorkspaceLimit: 409,
    WorkspacesClosing: 409,
    SignUpFirst: 409,
    InviteExpired: 410,
    OwnerMustStay: 409,
    OwnerRequired: 409,
    TooManyAttempts: 429,
    RateLimited: 429,
    Conflict: 409,
    NotApiElement: 409,
    KeepsPeopleWork: 409,
    TimerLimit: 409,
    DemoFull: 429,
    BoardLimit: 409,
    FolderLimit: 409,
    UpdateNotPossible: 409,
    NotEnoughSpace: 507,
    FileTooLarge: 413,
    UnsupportedFile: 415,
    FileQuota: 507,
    StickerLimit: 409,
    VoteRunning: 409,
    ElementLocked: 409,
    VoteClosed: 409,
    VoteRefused: 422,
    NewerFile: 422,
}


def _status(exc: DomainError) -> int:
    if isinstance(exc, Refused):
        return exc.status
    # Subclasses (JiraUnavailable → DependencyUnavailable) share their parent's status.
    for cls in type(exc).__mro__:
        if cls in _STATUS:
            return _STATUS[cls]
    return 400


# Sent with a refused API key, so a client knows a bearer token is what is missing.
KEY_CHALLENGE = {"www-authenticate": 'Bearer realm="tiko", error="invalid_token"'}


def error_body(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(DomainError)
    async def domain_error(request: Request, exc: DomainError) -> JSONResponse:
        retry_after = getattr(exc, "retry_after", None)
        headers = {"retry-after": str(retry_after)} if retry_after else None
        body = error_body(exc.code, exc.message)
        body["error"].update(exc.details)
        person = getattr(request.state, "person", None)
        # A demo visitor is alone in their workspace: there is no admin to ask.
        # A key works as a member; who its person is in the workspace stands apart.
        role = getattr(request.state, "workspace_role", None) or getattr(person, "role", None)
        if person is not None and (role == "admin" or person.demo_expires_at):
            body["error"].update(exc.for_admins)
        return JSONResponse(body, status_code=_status(exc), headers=headers)

    @app.exception_handler(RequestValidationError)
    async def request_invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"][1:]) or "body"
        return JSONResponse(
            error_body("invalid_request", f"{field}: {first['msg']}"), status_code=422
        )

    @app.exception_handler(Exception)
    async def unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error")
        return JSONResponse(error_body("internal", "internal server error"), status_code=500)
