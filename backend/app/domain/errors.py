class DomainError(Exception):
    """Base for expected business errors; the API layer maps them to HTTP responses."""

    code = "domain_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message
        # What a client needs to act on the error, such as the trackers to choose from.
        self.details: dict = {}
        # Replaces or joins the rest for an admin of the workspace, who can do more about it.
        self.for_admins: dict = {}


class ValidationFailed(DomainError):
    code = "validation_failed"


class NotFound(DomainError):
    code = "not_found"


class DependencyUnavailable(DomainError):
    code = "dependency_unavailable"


class VersionConflict(DomainError):
    code = "version_conflict"


class InvalidRef(DomainError):
    code = "invalid_ref"


class InvalidJql(DomainError):
    code = "invalid_jql"


class AmbiguousKey(DomainError):
    """A bare key whose prefix two of the person's trackers know, with no choice remembered."""

    code = "ambiguous_key"

    def __init__(self, message: str, prefix: str, sources: list[str]) -> None:
        super().__init__(message)
        self.details = {"prefix": prefix, "sources": sources}


class HostMismatch(DomainError):
    code = "host_mismatch"


class TaskNotFound(DomainError):
    code = "task_not_found"


class TaskLimit(DomainError):
    code = "task_limit"


class DescriptionChanged(DomainError):
    """Somebody else wrote the description since the person opened it."""

    code = "description_changed"

    def __init__(self, description: str, version: int) -> None:
        super().__init__("Somebody else changed this description meanwhile.")
        self.details = {"description": description, "description_version": version}


class SecretKeyMissing(DomainError):
    code = "secret_key_missing"


class SecretUnreadable(DomainError):
    code = "secret_unreadable"


class JiraNotConfigured(DomainError):
    code = "jira_not_configured"


class JiraUnauthorized(DomainError):
    code = "jira_unauthorized"


class TrackerRateLimited(DomainError):
    code = "tracker_rate_limited"

    def __init__(self, message: str, retry_after: int) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class TrackerUnavailable(DependencyUnavailable):
    code = "tracker_unavailable"


class TrackerUnreachable(TrackerUnavailable):
    """No answer at all. Backoff only when the tracker took the request and then hung: a network
    or a VPN that comes back shows on the next poll."""

    def __init__(self, message: str, hung: bool = False) -> None:
        super().__init__(message)
        self.hung = hung


class TrackerBusy(DomainError):
    """Too many threads wait for trackers; this tracker was not asked."""

    code = "tracker_busy"
    retry_after = 2

    def __init__(self) -> None:
        super().__init__("Trackers are answering slowly right now. Try again in a moment.")


class CalDavRejected(TrackerUnavailable):
    """The CalDAV server did not accept the user name or the password."""

    code = "caldav_rejected"


class LinearRejected(TrackerUnavailable):
    """Linear did not accept the person's API key; cards keep what they last showed."""

    code = "linear_rejected"


class TodoistRejected(TrackerUnavailable):
    """Todoist did not accept the person's token; cards keep what they last showed."""

    code = "todoist_rejected"


class TrackerAddressRefused(ValidationFailed):
    """The instance does not connect to private networks, and the address is on one."""

    code = "tracker_address_refused"


class CalDavAddressRefused(TrackerAddressRefused):
    code = "caldav_address_refused"


class TooManyRepositories(DomainError):
    code = "too_many_repositories"


class JiraRateLimited(TrackerRateLimited):
    code = "jira_rate_limited"


class JiraUnavailable(TrackerUnavailable):
    code = "jira_unavailable"


class JiraUnreachable(JiraUnavailable, TrackerUnreachable):
    """Jira gave no answer at all."""


class InvalidCredentials(DomainError):
    code = "invalid_credentials"


class WrongCode(DomainError):
    code = "wrong_code"

    def __init__(self, left: int) -> None:
        super().__init__("This code is wrong.")
        # Tries the code still has.
        self.details = {"left": left}


class SignInExpired(DomainError):
    code = "sign_in_expired"

    def __init__(self) -> None:
        super().__init__("This code no longer works. Ask for a new one.")


class ConfirmSignIn(DomainError):
    code = "confirm_sign_in"


class ServiceFailed(DomainError):
    """A service people sign in with did not say who came."""

    code = "service_failed"


class ServiceRefused(DomainError):
    """A sign-in with a service ends here; `code` tells the page why."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class IdentityTaken(DomainError):
    code = "taken"


class LastWay(DomainError):
    code = "last_way"


class EmailTaken(DomainError):
    code = "email_taken"


class AccountDisabled(DomainError):
    code = "account_disabled"


class UsernameTaken(DomainError):
    code = "username_taken"


class WeakPassword(DomainError):
    code = "weak_password"


class Forbidden(DomainError):
    code = "forbidden"


class LastAdmin(DomainError):
    code = "last_admin"


class OwnerMustStay(DomainError):
    code = "owner_must_stay"


class InWorkspace(DomainError):
    code = "in_workspace"


class WorkspaceLimit(DomainError):
    code = "workspace_limit"

    def __init__(self, message: str, action: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.details = {"action": action} if action else {}


class WorkspacesClosing(DomainError):
    code = "workspaces_closing"


class WorkspaceGone(NotFound):
    code = "workspace_not_found"


class SignUpFirst(DomainError):
    code = "sign_up_first"


class InviteExpired(DomainError):
    code = "invite_expired"

    def __init__(self, message: str, workspace: str | None = None) -> None:
        super().__init__(message)
        # Said only to someone who is in the workspace it led to.
        self.details = {"workspace": workspace} if workspace else {}


class OwnerRequired(DomainError):
    code = "owner_required"


class DemoFull(DomainError):
    code = "demo_full"


class BoardLimit(DomainError):
    code = "board_limit"


class TooManyAttempts(DomainError):
    code = "too_many_attempts"

    def __init__(self, message: str, retry_after: int) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class UpdateNotPossible(DomainError):
    code = "update_not_possible"


class NotEnoughSpace(DomainError):
    code = "not_enough_space"


class FolderLimit(DomainError):
    code = "folder_limit"


class FileTooLarge(DomainError):
    code = "file_too_large"


class UnsupportedFile(DomainError):
    code = "unsupported_file"


class FileQuota(DomainError):
    code = "file_quota"


class StickerLimit(DomainError):
    code = "sticker_limit"


class VoteRunning(DomainError):
    code = "vote_running"


class ElementLocked(DomainError):
    code = "element_locked"


class VoteClosed(DomainError):
    code = "vote_closed"


class VoteRefused(DomainError):
    code = "vote_refused"


class NewerFile(DomainError):
    code = "newer_file"


class KeyRefused(DomainError):
    """An API key that signs nobody in; the code says why."""

    code = "auth_required"


class TokenExpired(KeyRefused):
    code = "token_expired"


class TokenRevoked(KeyRefused):
    code = "token_revoked"


class ApiDisabled(Forbidden):
    code = "api_disabled"


class RateLimited(DomainError):
    code = "rate_limited"

    def __init__(self, message: str, retry_after: int) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class ScopeRequired(Forbidden):
    code = "scope_required"


class PublicBoard(Forbidden):
    code = "public_board"


class Conflict(DomainError):
    code = "conflict"


class NotApiElement(DomainError):
    code = "not_api_element"


class KeepsPeopleWork(DomainError):
    code = "keeps_people_work"


class TimerLimit(DomainError):
    code = "timer_limit"
