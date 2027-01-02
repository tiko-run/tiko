import time
from collections.abc import Callable, Mapping
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import AwareDatetime, BaseModel, Field, SecretStr

from app.api import deps
from app.api.auth import me
from app.api.deps import AccountsDep, ByPassword, CurrentPerson, NotDemoVisitor
from app.domain.api_keys import ApiKey, ApiKeys, KeyIn
from app.domain.caldav import CalDavAccount, CalDavIn, CalDavSource, TaskList, normalize_address
from app.domain.day import Day, DayChange, merge
from app.domain.errors import (
    CalDavRejected,
    Forbidden,
    NotFound,
    TrackerUnavailable,
    ValidationFailed,
)
from app.domain.my_tasks import MySource, MyTasksAnswer, MyTasksService, my_sources
from app.domain.onboarding import Onboarding, OnboardingChange
from app.domain.places import places
from app.domain.ports import DayRepo, PrefixChoiceRepo, SnapshotRepo, TaskProvider
from app.domain.refresh import RefreshService
from app.domain.reminders import MyReminders, Reminders
from app.domain.settings import JiraKind, SettingsService, TokenState
from app.domain.sources import credential_kinds, prefix_choice
from app.domain.tasks import Task
from app.domain.workspaces import current_workspace

router = APIRouter(prefix="/me", tags=["me"])


class MeUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    username: str | None = Field(default=None, max_length=200)


class PasswordChange(BaseModel):
    current: str = Field(max_length=1024)
    new: str = Field(max_length=1024)


@router.patch("", dependencies=[NotDemoVisitor])
def update_me(
    body: MeUpdate, person: CurrentPerson, accounts: AccountsDep, request: Request
) -> dict:
    return me(request, accounts.update(person, body.name, body.username))


@router.put("/password", status_code=204, dependencies=[NotDemoVisitor, ByPassword])
def change_password(
    body: PasswordChange,
    request: Request,
    person: CurrentPerson,
    accounts: AccountsDep,
) -> Response:
    accounts.change_password(person, body.current, body.new, keep_token=request.state.session)
    return Response(status_code=204)


@router.get("/reminders")
def my_reminders(
    person: CurrentPerson,
    reminders: Annotated[Reminders, Depends(deps.reminders)],
    until: AwareDatetime,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    left: Annotated[str | None, Query(max_length=100)] = None,
) -> MyReminders:
    """What the person asked to be reminded of, from every board they can edit. `until` is the
    end of their day; `left` the board they come from."""
    return reminders.mine(person, until, limit, left)


class CheckOut(BaseModel):
    # How many went off now.
    fired: int


@router.post("/reminders/check")
def check_reminders(
    person: CurrentPerson,
    reminders: Annotated[Reminders, Depends(deps.reminders)],
    snapshots: Annotated[SnapshotRepo, Depends(deps.snapshots)],
    settings: Annotated[SettingsService, Depends(deps.settings)],
    tracker: Annotated[str, Depends(deps.tracker)],
    # Resolved in order: the stamps must be read before the providers read the tokens.
    tokens_before: Annotated[dict[str, str | None], Depends(deps.token_stamps)],
    providers: Annotated[dict[str, TaskProvider], Depends(deps.providers)],
    refresher: Annotated[RefreshService, Depends(deps.refresher)],
    owner: Annotated[str, Depends(deps.owner)],
) -> CheckOut:
    """Sets off the person's reminders whose task changed status, on every board they can edit,
    open or not. The trackers are read with their own access."""

    def read(refs: list[str]) -> dict[str, Task]:
        return refresher.fresh(
            refs,
            settings.refresh_interval_s(),
            snapshots,
            providers,
            owner,
            tokens_before,
            lambda: settings.token_stamps(owner),
        )

    return CheckOut(fired=reminders.check(person, tracker, read))


class MySources(BaseModel):
    sources: list[MySource]


Providers = Annotated[dict[str, TaskProvider], Depends(deps.providers)]
Tracker = Annotated[str, Depends(deps.tracker)]
Visitor = Annotated[bool, Depends(deps.is_visitor)]


@router.get("/tasks")
def my_task_sources(providers: Providers, tracker: Tracker, visitor: Visitor) -> MySources:
    """The trackers My day may ask for the person's own tasks; asks none of them."""
    return MySources(sources=my_sources(providers, tracker, visitor))


@router.get("/tasks/{source}")
def my_tasks(
    source: str,
    person: CurrentPerson,
    settings: Annotated[SettingsService, Depends(deps.settings)],
    service: Annotated[MyTasksService, Depends(deps.my_tasks)],
    # Resolved in order: the stamps must be read before the providers read the tokens.
    stamps: Annotated[dict[str, str | None], Depends(deps.token_stamps)],
    providers: Providers,
    tracker: Tracker,
    visitor: Visitor,
) -> MyTasksAnswer:
    """The person's open tasks in one tracker, read with their own access."""
    ready = {s.id for s in my_sources(providers, tracker, visitor) if s.state == "ready"}
    if source not in ready:
        raise NotFound("This tracker is not connected.")
    return service.read(
        person.id, source, stamps.get(source), providers, settings.refresh_interval_s()
    )


Days = Annotated[DayRepo, Depends(deps.day)]


@router.get("/day")
def get_day(person: CurrentPerson, days: Days) -> Day:
    """What the person changed in the widgets of My day."""
    return Day(widgets=days.get(person.id))


@router.patch("/day")
def change_day(body: DayChange, person: CurrentPerson, days: Days) -> Day:
    return Day(widgets=days.change(person.id, lambda kept: merge(kept, body)))


@router.get("/onboarding")
def get_onboarding(person: CurrentPerson, accounts: AccountsDep) -> Onboarding:
    return accounts.onboarding(person.id)


@router.patch("/onboarding")
def change_onboarding(
    body: OnboardingChange, person: CurrentPerson, accounts: AccountsDep
) -> Onboarding:
    return accounts.change_onboarding(person.id, body, time.time())


Settings = Annotated[SettingsService, Depends(deps.settings)]


class TrackerView(BaseModel):
    provider: str
    base_url: str | None
    kind: JiraKind | None = None
    # The person's own Jira Cloud e-mail, never anyone else's.
    email: str | None = None
    # The person's own credentials by tracker; GitHub and CalDAV are read on every instance.
    tokens: dict[str, TokenState]
    # Who the token just saved signs in as, said once after saving it.
    connected_as: str | None = None


class TokenIn(BaseModel):
    token: SecretStr
    source: str = Field(default="jira", max_length=40)
    email: str | None = Field(default=None, max_length=320)


def _tracker(person_id: str, settings: SettingsService) -> TrackerView:
    return TrackerView(
        provider=settings.provider(),
        base_url=settings.base_url(),
        kind=settings.jira_kind(),
        email=settings.email(person_id),
        tokens=settings.token_states(person_id),
    )


@router.get("/tracker")
def get_tracker(person: CurrentPerson, settings: Settings) -> TrackerView:
    if person.demo_expires_at:
        # The instance's tracker is for people with an account; a visitor is not shown it.
        none = dict.fromkeys(credential_kinds(), "none")
        return TrackerView(provider="demo", base_url=None, tokens=none)
    return _tracker(person.id, settings)


@router.put("/tracker", dependencies=[NotDemoVisitor])
def set_tracker_token(
    body: TokenIn,
    person: CurrentPerson,
    settings: Settings,
    checks: Annotated[Mapping[str, Callable[[str], str]], Depends(deps.token_checks)],
) -> TrackerView:
    if body.source == "jira":
        settings.set_token(person.id, body.token, body.email)
        return _tracker(person.id, settings)
    who = settings.connect_source_token(person.id, body.source, body.token, checks)
    return _tracker(person.id, settings).model_copy(update={"connected_as": who})


@router.delete("/tracker", status_code=204)
def remove_tracker_token(
    person: CurrentPerson, settings: Settings, source: str = "jira"
) -> Response:
    if source == "jira":
        settings.remove_token(person.id)
    else:
        settings.remove_source_token(person.id, source)
    return Response(status_code=204)


class CalDavView(BaseModel):
    state: TokenState
    address: str | None = None
    username: str | None = None


class CalDavConnected(CalDavView):
    # The name the server gives the account, shown to say the connection works.
    display_name: str
    lists: list[TaskList]


class ListsOut(BaseModel):
    lists: list[TaskList]


class ListsIn(BaseModel):
    # Ids of the lists the person switched off.
    hidden: list[str] = Field(max_length=500)


CalDav = Annotated[CalDavSource, Depends(deps.caldav_source)]


def _caldav(person_id: str, settings: SettingsService) -> CalDavView:
    state, account = settings.caldav_account(person_id)
    if account is None:
        return CalDavView(state=state)
    return CalDavView(state=state, address=account.address, username=account.username)


@router.get("/caldav")
def get_caldav(person: CurrentPerson, settings: Settings) -> CalDavView:
    if person.demo_expires_at:
        return CalDavView(state="none")
    return _caldav(person.id, settings)


@router.put("/caldav", dependencies=[NotDemoVisitor])
def connect_caldav(
    body: CalDavIn, person: CurrentPerson, settings: Settings, request: Request
) -> CalDavConnected:
    address = normalize_address(body.address)
    username = body.username.strip()
    _, stored = settings.caldav_account(person.id)
    password = body.password.get_secret_value().strip() if body.password else ""
    same = stored is not None and (stored.address, stored.username) == (address, username)
    if not password and stored is not None and same:
        password = stored.password.get_secret_value()
    if not password:
        raise ValidationFailed("password: enter the app password of this account")
    account = CalDavAccount(
        address=address,
        username=username,
        password=SecretStr(password),
        hidden=stored.hidden if stored is not None and same else frozenset(),
    )
    readers = request.app.state.caldav_readers
    reader = readers.reader(account)
    # An account the server does not accept is not stored.
    try:
        with places.take("setup"):
            name = reader.check()
            lists = reader.lists()
    except CalDavRejected as exc:
        raise ValidationFailed(
            "password: the server did not accept this user name and password"
        ) from exc
    except TrackerUnavailable as exc:
        raise ValidationFailed(f"address: {exc.message}") from exc
    settings.connect_caldav(person.id, account)
    readers.forget(person.id)
    return CalDavConnected(
        state="set", address=address, username=username, display_name=name, lists=lists
    )


@router.delete("/caldav", status_code=204)
def remove_caldav(person: CurrentPerson, settings: Settings, request: Request) -> Response:
    settings.remove_caldav(person.id)
    request.app.state.caldav_readers.forget(person.id)
    return Response(status_code=204)


@router.get("/caldav/lists")
def caldav_lists(caldav: CalDav) -> ListsOut:
    return ListsOut(lists=caldav.lists())


@router.put("/caldav/lists", dependencies=[NotDemoVisitor])
def show_caldav_lists(
    body: ListsIn, person: CurrentPerson, settings: Settings, request: Request
) -> ListsOut:
    _, account = settings.caldav_account(person.id)
    if account is None:
        raise ValidationFailed("Connect your CalDAV account in Settings → Connections.")
    changed = CalDavAccount(
        address=account.address,
        username=account.username,
        password=account.password,
        hidden=frozenset(body.hidden),
    )
    settings.set_caldav(person.id, changed)
    return ListsOut(lists=request.app.state.caldav_readers.of(person.id, changed).lists())


ApiKeysDep = Annotated[ApiKeys, Depends(deps.api_keys)]


class ApiKeyList(BaseModel):
    keys: list[ApiKey]
    # Whether the workspace lets people make keys.
    enabled: bool
    # Whether the admin lets keys change and remove everyone's work (spec 055).
    full: bool = False


class ApiKeyMade(BaseModel):
    key: ApiKey
    # Shown once; only its hash is kept.
    token: str


def _workspace() -> str:
    workspace = current_workspace.get()
    if workspace is None:
        raise Forbidden("You are not in a workspace.")
    return workspace


class PrefixChoice(BaseModel):
    prefix: str
    source: str


class PrefixChoices(BaseModel):
    choices: list[PrefixChoice]


class PrefixChoiceIn(BaseModel):
    source: str = Field(max_length=40)


def _choices(repo: PrefixChoiceRepo, person_id: str) -> PrefixChoices:
    found = repo.all(person_id)
    return PrefixChoices(choices=[PrefixChoice(prefix=p, source=s) for p, s in found.items()])


@router.get("/key-prefixes", dependencies=[NotDemoVisitor])
def key_prefixes(
    person: CurrentPerson, repo: Annotated[PrefixChoiceRepo, Depends(deps.prefix_choices)]
) -> PrefixChoices:
    """Which tracker a bare key goes to when two of the person's trackers know its prefix."""
    return _choices(repo, person.id)


@router.put("/key-prefixes/{prefix}", dependencies=[NotDemoVisitor])
def choose_key_prefix(
    prefix: str,
    body: PrefixChoiceIn,
    person: CurrentPerson,
    repo: Annotated[PrefixChoiceRepo, Depends(deps.prefix_choices)],
) -> PrefixChoices:
    repo.set(person.id, *prefix_choice(prefix, body.source))
    return _choices(repo, person.id)


@router.delete("/key-prefixes/{prefix}", status_code=204, dependencies=[NotDemoVisitor])
def forget_key_prefix(
    prefix: str,
    person: CurrentPerson,
    repo: Annotated[PrefixChoiceRepo, Depends(deps.prefix_choices)],
) -> Response:
    repo.delete(person.id, prefix.strip().upper())
    return Response(status_code=204)


@router.get("/api-keys", dependencies=[NotDemoVisitor])
def list_api_keys(person: CurrentPerson, keys: ApiKeysDep) -> ApiKeyList:
    return ApiKeyList(
        keys=keys.list(person.id, _workspace()), enabled=keys.enabled(), full=keys.full_allowed()
    )


@router.post("/api-keys", status_code=201, dependencies=[NotDemoVisitor])
def create_api_key(
    body: KeyIn, person: CurrentPerson, keys: ApiKeysDep, accounts: AccountsDep, request: Request
) -> ApiKeyMade:
    # A key outlives the session, so it takes more than one: the password, or a recent sign-in of
    # someone who has none.
    trusted = not accounts.has_password(person)
    if trusted:
        request.app.state.sign_in.need_fresh(request.state.session, time.time())
    key, token = keys.create(person, _workspace(), body, trusted)
    return ApiKeyMade(key=key, token=token)


@router.delete("/api-keys/{key_id}", status_code=204, dependencies=[NotDemoVisitor])
def revoke_api_key(key_id: str, person: CurrentPerson, keys: ApiKeysDep) -> Response:
    keys.revoke(person.id, _workspace(), key_id)
    return Response(status_code=204)
