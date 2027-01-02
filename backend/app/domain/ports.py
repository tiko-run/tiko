from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from datetime import datetime
from typing import TYPE_CHECKING, Literal, NamedTuple, Protocol, runtime_checkable

if TYPE_CHECKING:
    from app.domain.accounts import Account, Person, PersonRecord, Role
    from app.domain.api_keys import ApiKey, EndReason, StoredKey
    from app.domain.batch import Applied, Batch
    from app.domain.boards import BoardDoc, BoardRecord, BoardRow, TrashRow
    from app.domain.copies import Copy, CopyInfo, Latest, Written
    from app.domain.day import Widgets
    from app.domain.files import Picture, Served, StoredFile
    from app.domain.folders import Folder
    from app.domain.invites import Invite
    from app.domain.jql import JqlValue, JqlVocabulary
    from app.domain.members import BoardRole, Member, ShareRole
    from app.domain.onboarding import Onboarding
    from app.domain.people_sync import PeoplePlan
    from app.domain.planning import (
        IndexedStage,
        PlanningField,
        PlanningPerson,
        SavedView,
        StageType,
        TimeOff,
    )
    from app.domain.relations import Related
    from app.domain.reminders import MyReminders, WaitingReminder
    from app.domain.services import MyIdentity
    from app.domain.sign_in import Flow
    from app.domain.stickers import PackSticker, Sticker
    from app.domain.task_changes import TaskChange, TaskDetails
    from app.domain.tasks import MyTasks, SearchResult, Task, TrackerField
    from app.domain.updates import Release, UpdaterStatus
    from app.domain.voting import Ballot, Participant, Round
    from app.domain.webhooks import Delivery, StoredHook, Webhook
    from app.domain.workspaces import ClosedWorkspace, Closing, Leaving


class TaskProvider(Protocol):
    source_id: str
    """Stable tracker id, such as "jira"; the sync status is reported per id."""
    source_name: str
    source_note: str | None
    """Shown next to the sync status, such as a slower pace without a token."""

    @property
    def base_host(self) -> str: ...

    def resolve(self, key: str) -> Task:
        """Raises TaskNotFound when the task is missing or not visible."""
        ...

    def poll(self, keys: list[str]) -> list[Task]:
        """Missing keys come back with state="not_found"."""
        ...

    def check(self) -> str:
        """Display name of the authenticated user."""
        ...

    def search(self, jql: str, limit: int) -> SearchResult:
        """Up to `limit` matching tasks and the match count when the tracker gives one;
        raises InvalidJql."""
        ...

    def jql_vocabulary(self) -> JqlVocabulary:
        """Fields the user can search, with their operators, and JQL functions."""
        ...

    def jql_values(self, field: str, prefix: str) -> list[JqlValue]: ...


@runtime_checkable
class KnowsRelations(Protocol):
    """A tracker that can say which tasks sit under others or are linked to them (spec 059)."""

    source_id: str

    def related(self, keys: list[str], links: bool) -> list[Related]:
        """Tasks one level away from each key, at most MAX_CALL; links only when asked."""
        ...


@runtime_checkable
class KnowsMine(Protocol):
    """A tracker that can say which open tasks are the person's own (spec 071).

    Holds no lock that `poll` takes while it waits for the tracker: a board must not wait for
    My day."""

    source_id: str
    source_name: str

    def my_tasks(self, limit: int) -> MyTasks:
        """Up to `limit` of them, those with a due date first, the soonest first."""
        ...


@runtime_checkable
class KnowsFields(Protocol):
    """A tracker that offers short fields for Gantt columns, read with every task (spec 061)."""

    source_id: str

    @property
    def base_host(self) -> str: ...

    def short_fields(self) -> list[TrackerField]:
        """The short fields the person's token sees on the site."""
        ...


@runtime_checkable
class KnowsPrefixes(Protocol):
    """A tracker that can say whether a key prefix like `ENG` is one of its projects or teams."""

    source_id: str

    def has_prefix(self, prefix: str) -> bool | None:
        """None when the tracker could not be asked: it may still know the prefix."""
        ...

    def key_for(self, identifier: str) -> str:
        """The key a bare identifier like `ENG-12` has in this tracker."""
        ...


@runtime_checkable
class WritesTasks(Protocol):
    """A tracker that takes new tasks and changes; the sheet says which fields."""

    source_id: str

    def details(self, key: str) -> TaskDetails:
        """The task with what only its editor needs."""
        ...

    def create(self, change: TaskChange) -> Task: ...

    def change(self, key: str, change: TaskChange, description_version: int | None) -> TaskDetails:
        """Changes the fields set in `change`. DescriptionChanged when the description is not
        the one of `description_version` any more."""
        ...


class OwnTaskSource(TaskProvider, WritesTasks, Protocol):
    """tiko's own tasks as one more tracker."""


class NamedField(Protocol):
    id: str
    name: str


class JiraChoices(Protocol):
    """The lists of the Jira site an admin picks from in Settings → Jira."""

    source_id: str

    def date_fields(self) -> Sequence[NamedField]:
        """The site's date fields, for the start date."""
        ...

    def link_types(self) -> list[tuple[str, str]]:
        """Each link type twice, as (group id, Jira's words) per direction."""
        ...


class BoardRepo(Protocol):
    def listing(
        self, user_id: str, board_id: str | None = None, others: bool = False
    ) -> list[BoardRow]:
        """The boards this person has a role on, or one board, by last change, with their
        role and the owner. `others` adds every other board, except those of demo visitors."""
        ...

    def owned(self, user_id: str) -> int:
        """How many boards the person owns."""
        ...

    def owner(self, board_id: str) -> str | None: ...

    def create(
        self, name: str, doc: BoardDoc, owner_id: str, limit: int | None = None
    ) -> str | None:
        """Returns the new board's id; None when the owner already holds `limit` boards. Raises
        BoardLimit when the workspace has no room for one more."""
        ...

    def create_welcome(self, user_id: str, name: str, doc: BoardDoc) -> str | None:
        """Creates the person's welcome board once, only while they own no board and the
        workspace has room."""
        ...

    def get(self, board_id: str) -> BoardRecord | None: ...

    def save(
        self,
        board_id: str,
        version: int,
        doc: BoardDoc,
        ydoc: bytes | None = None,
        made: Mapping[str, str] | None = None,
    ) -> int:
        """Compare-and-set on version; raises NotFound or VersionConflict, returns new version.

        The doc and its CRDT state are written together; without a state the stored one is
        cleared, so the two never disagree. `made` names who put a new element on the board.
        """
        ...

    def load(self, board_id: str) -> tuple[BoardRecord, bytes | None] | None:
        """The board with its CRDT state, for opening it live."""
        ...

    def preview(self, board_id: str, drawing: int) -> tuple[int, str | None] | None:
        """The board's version and its kept preview when that follows this version and way
        of drawing."""
        ...

    def keep_preview(self, board_id: str, version: int, drawing: int, svg: str) -> None:
        """Keeps a drawing unless one of a newer version is already kept."""
        ...

    def save_live(
        self,
        board_id: str,
        doc: BoardDoc,
        ydoc: bytes,
        made: Mapping[str, str] | None = None,
    ) -> int:
        """Saves an open board whatever the stored version; raises NotFound, returns new version."""
        ...

    def keep_live_state(self, board_id: str, ydoc: bytes) -> None:
        """Stores the first live state of a board nobody edited: no new version; raises NotFound."""
        ...

    def rename(self, board_id: str, name: str) -> None:
        """Leaves the doc version alone so open tabs keep saving; raises NotFound."""
        ...

    def delete(self, board_id: str, by_id: str) -> None:
        """Moves the board to the trash; NotFound when it is missing or already there."""
        ...

    def trash(self, owner_id: str | None, board_id: str | None = None) -> list[TrashRow]:
        """Trashed boards, newest first: of `owner_id`, or the workspace's for None."""
        ...

    def restore(self, board_id: str) -> bool:
        """Takes the board out of the trash; False when it is not there."""
        ...

    def purge(self, board_id: str) -> bool:
        """Deletes a trashed board for good with every row of it."""
        ...

    def purge_trashed(self, before: str, batch: int = 500) -> int:
        """Deletes, in every workspace, boards trashed at `before` or earlier; returns how many."""
        ...

    def public_token(self, board_id: str) -> str | None: ...

    def ensure_public_token(self, board_id: str, token: str) -> str | None:
        """Stores the token unless the board has one already, and returns the stored one;
        None when the board is gone. One step, so two callers end up with the same link."""
        ...

    def clear_public_token(self, board_id: str) -> str | None:
        """Removes the board's token and returns it."""
        ...

    def by_public_token(self, token: str) -> tuple[str, int, str] | None:
        """The id, version and last change time of the board with this public link."""
        ...


class FolderRepo(Protocol):
    """A person's stars and folders in the workspace; nobody else reads them."""

    def star(self, user_id: str, board_id: str, starred: bool) -> None: ...

    def folders(self, user_id: str) -> list[Folder]:
        """By position."""
        ...

    def add(self, user_id: str, name: str, limit: int) -> Folder | None:
        """A folder after the others; None when the person already keeps `limit`."""
        ...

    def change(
        self, user_id: str, folder_id: str, name: str | None, position: int | None
    ) -> Folder | None:
        """Renames and moves to `position`, the others shifting; None for no such folder."""
        ...

    def remove(self, user_id: str, folder_id: str) -> bool: ...

    def place(self, user_id: str, board_id: str, folder_id: str | None) -> bool:
        """False when `folder_id` is not one of the person's folders."""
        ...

    def forget_unreachable(self) -> int:
        """Deletes, in every workspace, stars and folder places on boards their person can no
        longer open, and folders of people who left the workspace; returns how many went."""
        ...


class Attempts(Protocol):
    """Counts of what is limited (wrong passwords, requests of a link) by scope and key, shared
    by every process of the instance. Times are seconds of the wall clock."""

    def recent(self, scope: str, key: str, since: float) -> tuple[int, float]:
        """How many events later than `since` are counted, and the time of the oldest."""
        ...

    def add(self, scope: str, key: str, at: float, since: float) -> None:
        """Counts an event; the scope forgets what it holds from `since` or earlier."""
        ...

    def add_under(self, scope: str, key: str, limit: int, at: float, since: float) -> float | None:
        """Counts an event unless `limit` later than `since` are counted already; then nothing
        is counted and the time of the oldest comes back. One step."""
        ...

    def spend(self, scope: str, key: str, limit: int, window_s: float, at: float) -> float | None:
        """Takes one of the `limit` requests of the key's window, which opens at its first
        request and lasts `window_s`. A spent window returns the time it opened. One step."""
        ...

    def drop(self, scope: str, key: str) -> None:
        """Forgets the key's window."""
        ...

    def forget(self, scope: str, before: float) -> None:
        """Forgets the scope's windows opened at `before` or earlier."""
        ...


class KnownBrowsers(Protocol):
    """Browsers a person signed in from, by the hash of their cookie's token."""

    def add(self, token_hash: str, user_id: str, at: float, since: float) -> None:
        """Keeps a browser; forgets those added at `since` or earlier, and all but the person's
        newest `BROWSERS_PER_PERSON`."""
        ...

    def owner(self, token_hash: str, since: float) -> str | None:
        """The person of a browser added later than `since`."""
        ...

    def forget(self, user_id: str) -> None:
        """Forgets every browser of a person."""
        ...


class LiveBoards(Protocol):
    """Open sockets of live boards. Every call returns at once and is safe from any thread."""

    def end_session(self, token: str) -> None:
        """Closes the sockets opened with this session."""
        ...

    def end_person(self, user_id: str, keep_token: str | None = None) -> None:
        """Closes the person's sockets, except those of the session to keep."""
        ...

    def recheck_person(self, user_id: str, workspace: str | None = None) -> None:
        """The person's account changed, or their place in `workspace`: their sockets, there or
        everywhere, reconnect with the new rights."""
        ...

    def recheck_board(self, board_id: str) -> None:
        """Access to the board changed: sockets whose role is no longer the same are closed."""
        ...

    def end_workspace(self, workspace: str) -> None:
        """The workspace was closed: the sockets of its people and guests are closed."""
        ...

    def end_public(self, board_id: str | None = None, workspace: str | None = None) -> None:
        """The public link of the board, or of every board of the workspace, stopped working:
        its guests' sockets are closed."""
        ...

    def planning_changed(self, workspace: str | None = None) -> None:
        """People on the open boards of the workspace, or of every one, are told to read
        `/api/planning` again."""
        ...

    def votes_changed(self, board_id: str) -> None:
        """A vote on the board started, changed or ended: people on it are told to read
        `/api/boards/{id}/votes` again, and the board's room takes the new lock."""
        ...

    def settle(self, board_id: str) -> None:
        """Saves what the open board holds unsaved, before a read that must see it."""
        ...

    def put(self, board_id: str, version: int, doc: BoardDoc) -> int:
        """A REST save, applied to the shared document as one update so people on the board
        see it; compare-and-set on version like `BoardRepo.save`."""
        ...

    def apply(self, board_id: str, batch: Batch) -> Applied:
        """An API batch, written whole into the shared document or not at all, and saved
        before it returns."""
        ...


class MemberRepo(Protocol):
    def roles(
        self, board_id: str, user_id: str
    ) -> tuple[BoardRole | None, ShareRole | None] | None:
        """The person's own role and the board's "everyone" role; None when the board is gone."""
        ...

    def role(self, board_id: str, user_id: str) -> BoardRole | None: ...

    def members(self, board_id: str) -> list[Member]: ...

    def everyone(self, board_id: str) -> ShareRole | None: ...

    def set_role(self, board_id: str, user_id: str, role: BoardRole) -> None: ...

    def remove(self, board_id: str, user_id: str) -> None: ...

    def set_everyone(self, board_id: str, role: ShareRole | None) -> None: ...

    def transfer(self, board_id: str, user_id: str) -> None: ...

    def adopt_orphans(self, owner_id: str) -> None:
        """Makes this person the owner of every board without one, as after an upgrade."""
        ...


class CredentialRepo(Protocol):
    def get(self, user_id: str, provider: str) -> tuple[str, str] | None:
        """The encrypted token and the URL it was entered for."""
        ...

    def set(self, user_id: str, provider: str, token_enc: str, base_url: str) -> None: ...

    def delete(self, user_id: str, provider: str) -> None: ...

    def adopt_instance_token(self, user_id: str) -> None:
        """Moves the token and task cache from before accounts to this person, once."""
        ...


class SnapshotRepo(Protocol):
    def scoped(self, owner: str) -> SnapshotRepo:
        """The snapshots of one person."""
        ...

    def get_many(self, refs: list[str]) -> dict[str, Task]:
        """The cached tasks among these refs, by ref."""
        ...

    def put_many(self, tasks: list[Task]) -> None: ...

    def forget(self, source: str) -> None:
        """Drops the cached tasks of one tracker."""
        ...


class SecretBox(Protocol):
    def encrypt(self, plain: str) -> str:
        """Raises SecretKeyMissing when no key is configured."""
        ...

    def decrypt(self, token: str) -> str:
        """Raises SecretUnreadable when the key is missing or different."""
        ...


class PrefixChoiceRepo(Protocol):
    """Which tracker a person picked for a key prefix two of their trackers know."""

    def all(self, user_id: str) -> dict[str, str]: ...

    def get(self, user_id: str, prefix: str) -> str | None: ...

    def set(self, user_id: str, prefix: str, source: str) -> None: ...

    def delete(self, user_id: str, prefix: str) -> None: ...


class DayRepo(Protocol):
    """A person's settings of My day in the workspace; nobody else reads them."""

    def get(self, user_id: str) -> Widgets: ...

    def change(self, user_id: str, change: Callable[[Widgets], Widgets]) -> Widgets:
        """Stores what `change` makes of the kept settings; two changes at once both count."""
        ...


class SettingsRepo(Protocol):
    def get_all(self) -> dict[str, str]: ...

    def set_many(self, values: dict[str, str | None]) -> None:
        """None deletes the key."""
        ...


class PlanningTypeRepo(Protocol):
    def all(self) -> list[StageType]:
        """In the order they were added."""
        ...

    def add(self, stage_type: StageType) -> None: ...

    def update(self, stage_type: StageType) -> None: ...


class PlanningPeopleRepo(Protocol):
    def all(self) -> list[PlanningPerson]:
        """In the order they were added."""
        ...

    def add(self, person: PlanningPerson) -> None: ...

    def update(self, person: PlanningPerson) -> bool:
        """Name, teams and archived of a person no webhook owns; False, and nothing stored,
        when one does. Time off changes through its own methods."""
        ...

    def sync(
        self, plan: Callable[[list[PlanningPerson]], PeoplePlan], write: bool = True
    ) -> PeoplePlan:
        """Runs `plan` on the list as stored and writes what it returns, all in one transaction
        that no other delivery to the workspace overlaps; `write=False` only plans."""
        ...

    def set_archived(self, person_id: str, archived: bool) -> None: ...

    def add_off(self, person_id: str, off: TimeOff, limit: int) -> bool:
        """False, and nothing stored, when the person already has `limit` ranges."""
        ...

    def remove_off(self, person_id: str, off_id: str) -> None: ...


class WebhookRepo(Protocol):
    """Webhooks are global, found by the secret's hash; their deliveries live in a workspace."""

    def add(self, hook: Webhook, token_hash: str, workspace: str, by: str, limit: int) -> bool:
        """False, and nothing stored, when the workspace already has `limit` webhooks."""
        ...

    def list(self, workspace: str) -> list[Webhook]: ...

    def by_hash(self, token_hash: str) -> StoredHook | None: ...

    def update(self, hook: Webhook) -> None:
        """Name and paused."""
        ...

    def set_secret(self, hook_id: str, token_hash: str) -> None: ...

    def remove(self, hook_id: str) -> None:
        """Its people stay, hand-kept; its deliveries go."""
        ...

    def add_delivery(self, hook_id: str, workspace: str, delivery: Delivery, keep: int) -> None:
        """Logs a delivery and keeps the webhook's last `keep`."""
        ...

    def deliveries(self, hook_id: str, workspace: str) -> list[Delivery]:
        """Newest first."""
        ...


class PlanningFieldRepo(Protocol):
    def all(self) -> list[PlanningField]:
        """In the order they were added, the seeded ones first."""
        ...

    def add(self, field: PlanningField, limit: int) -> bool:
        """False, and nothing stored, when `limit` fields are active."""
        ...

    def update(self, field: PlanningField, options: bool = False) -> None:
        """Name and archived; a list field's options too when `options` is set."""
        ...

    def restore(self, field: PlanningField, limit: int) -> bool:
        """Stores the field active again; False, and nothing stored, when `limit` are active."""
        ...


class ReminderRepo(Protocol):
    def for_person(self, person: Person, now: datetime, until: datetime, limit: int) -> MyReminders:
        """The person's reminders on boards they can edit, from the index saved with each
        board: those that went off and those due before `until`."""
        ...

    def waiting(self, person: Person) -> list[WaitingReminder]:
        """Those of them that wait for a task to leave a status."""
        ...


class PlanningStageRepo(Protocol):
    def for_person(self, person_id: str) -> list[IndexedStage]:
        """The person's stages on every board, from the index saved with each board."""
        ...


class PlanningViewRepo(Protocol):
    def all(self) -> list[SavedView]:
        """In the order they were saved."""
        ...

    def add(self, view: SavedView, limit: int) -> bool:
        """False, and nothing stored, at `limit` views or when the name is taken."""
        ...

    def remove(self, view_id: str) -> bool:
        """False when there was no such view."""
        ...


class DemoTasks(TaskProvider, Protocol):
    def set_status(self, key: str, status: str) -> Task: ...


class DemoStatusRepo(Protocol):
    def get(self, user_id: str) -> dict[str, tuple[str, str]]:
        """The statuses this person changed: key to status and the time of the change."""
        ...

    def set(self, user_id: str, key: str, status: str, updated_at: str) -> None: ...


class ReleaseFeed(Protocol):
    def releases(self) -> list[Release]:
        """Recent published releases; raises DependencyUnavailable when they can't be fetched."""
        ...


class UsageCounts(Protocol):
    def people(self) -> int:
        """Active accounts: no demo visitors, no disabled people."""
        ...

    def boards(self) -> int: ...

    def boards_active(self, since: str) -> int:
        """Boards changed by someone after `since`; a board as it was made does not count."""
        ...

    def sources(self) -> set[tuple[str, str | None]]:
        """Trackers the cards on this instance were read from, demo workspaces aside, each with
        the kind of Jira its workspace has. Nothing tells which workspace it was."""
        ...


class StatsSender(Protocol):
    def send(self, body: dict) -> None:
        """Raises DependencyUnavailable when the collector cannot be reached."""
        ...


class Updater(Protocol):
    """The service that swaps the running containers for a release; DependencyUnavailable when
    it does not answer, as on an install without it."""

    def status(self) -> UpdaterStatus: ...

    def start(self, version: str, current: str) -> UpdaterStatus:
        """The updater copies the database itself once the old API has stopped writing."""
        ...


class UpdateBackups(Protocol):
    def free_and_needed(self, version: str) -> tuple[int, int]:
        """Free bytes next to the database and the bytes its copy before an update from
        `version` needs."""
        ...


class NewIdentity(NamedTuple):
    service: str
    subject: str
    email: str | None


class UserRepo(Protocol):
    def count(self) -> int: ...

    def add(
        self,
        person: Person,
        password_hash: str,
        email: str | None = None,
        identity: NewIdentity | None = None,
    ) -> None:
        """A new account in the workspace of the request. Raises UsernameTaken, EmailTaken,
        IdentityTaken."""
        ...

    def add_newcomer(
        self, person: Person, password_hash: str, email: str, identity: NewIdentity | None
    ) -> None:
        """A new account in no workspace yet. Raises as `add` does."""
        ...

    def reachable_admin(self) -> bool:
        """Whether an active server admin has an e-mail address."""
        ...

    def add_visitor(self, person: Person, password_hash: str) -> str:
        """Adds a demo visitor with a workspace of their own; returns its id."""
        ...

    def find(self, username: str) -> tuple[Person, str] | None:
        """The person and their password hash, matching the username without regard to case."""
        ...

    def by_email(self, email: str) -> Person | None:
        """The account with this address, which is kept in lower case."""
        ...

    def email(self, user_id: str) -> str | None: ...

    def set_email(self, user_id: str, email: str) -> None:
        """Raises EmailTaken."""
        ...

    def update(self, person: Person) -> None:
        """Saves name and username; raises UsernameTaken."""
        ...

    def set_password(self, user_id: str, password_hash: str) -> None:
        """Also clears the mark that the password must change."""
        ...

    def onboarding(self, user_id: str) -> Onboarding: ...

    def set_onboarding(self, user_id: str, state: Onboarding) -> None: ...

    def get(self, user_id: str) -> Person | None: ...

    def list(self) -> list[PersonRecord]: ...

    def set_role(self, user_id: str, role: Role) -> None:
        """Raises OwnerMustStay when it would make the workspace's owner a member."""
        ...

    def create_workspace(self, user_id: str, name: str, limit: int | None) -> str | None:
        """Adds a workspace the person owns, with its Planning fields and what the tour has
        shown them; returns its id, None when they own `limit` already. Raises
        WorkspacesClosing."""
        ...

    def hand_over(self, by_id: str, user_id: str, limit: int | None = None) -> None:
        """The workspace's owner makes another active member its owner and admin. Raises
        Forbidden for anyone else and in a demo workspace, NotFound, ValidationFailed, and
        WorkspaceLimit when the other one owns `limit` already, WorkspacesClosing."""
        ...

    def closing(self) -> Closing: ...

    def close_workspace(self, by_id: str, name: str) -> None:
        """Nobody finds the workspace from now on; its rows stay. Raises Forbidden for anyone
        but its owner and for the default and a demo workspace, ValidationFailed for another
        name."""
        ...

    def reopen_workspace(self, user_id: str, workspace: str, limit: int | None) -> bool:
        """Takes a closed workspace back with all it had; False when the person owns `limit`
        already. Raises WorkspaceGone when it is not theirs or its time is over."""
        ...

    def closed_workspaces(self, user_id: str) -> list[ClosedWorkspace]:
        """Those the person can take back, the first to be erased first."""
        ...

    def closed_for_good(self) -> list[str]:
        """The closed workspaces whose time is over."""
        ...

    def erase_workspace(self, workspace: str) -> bool:
        """Erases one of them with everything in it; False when it is gone already."""
        ...

    def settle_owners(self) -> None:
        """Gives every ordinary workspace without an owner who is an active admin of it one:
        the server admin for the default workspace, or the admin with the oldest account."""
        ...

    def leaving(self, user_id: str) -> Leaving: ...

    def set_disabled(self, user_id: str, disabled: bool) -> Literal["server", "workspace"] | None:
        """What disabling would leave without an active admin; then nothing changes. The
        workspaces the person owns go to the other admin of each with the oldest account."""
        ...

    def join(self, user_id: str, workspace: str, role: Role) -> bool:
        """False when the person is in this workspace already. What the tour and the hints have
        shown them in their oldest workspace counts as shown here too."""
        ...

    def remove_member(self, user_id: str, by_id: str | None) -> list[str]:
        """Takes the person out of the workspace with their board memberships, tokens and task
        caches; boards they owned go to the admin `by_id`, or to the workspace's owner when
        they leave by themselves. The boards whose access changed. Raises NotFound,
        OwnerMustStay and Forbidden."""
        ...

    def accounts(self) -> list[Account]:
        """Every account on the server but demo visitors, in any workspace or none."""
        ...

    def account(self, user_id: str) -> Account | None: ...

    def touch_sign_in(self, user_id: str) -> None: ...

    def touch_demo(self, user_id: str, until: str) -> bool:
        """Moves a demo visitor's expiry; False for anyone who is not a demo visitor."""
        ...

    def sign_up_demo(self, user_id: str, username: str, name: str, password_hash: str) -> bool:
        """Turns a demo visitor into a regular member in place; False when they are not a demo
        visitor any more. Raises UsernameTaken."""
        ...

    def delete_unused_members(self, before: str) -> tuple[list[str], list[str]]:
        """Deletes everyone in one workspace who is not its admin, is no demo visitor and last
        signed in before this time, with their boards and demo workspace; returns the ids of
        the people and of the boards that went."""
        ...

    def demo_alive(self, now: str) -> int: ...

    def delete_expired_demo(self, now: str, untouched: str) -> tuple[list[str], list[str]]:
        """Deletes demo visitors whose expiry is before `now`, or before `untouched` when they
        changed nothing, with their workspaces and sessions in one step; returns the ids of the
        people and of the boards that went."""
        ...

    def evict_untouched_demo(self) -> tuple[list[str], list[str]]:
        """Deletes the demo visitor who changed nothing and is closest to expiry, if any."""
        ...


class SessionRepo(Protocol):
    def add(self, token_hash: str, user_id: str, expires_at: str, created_at: str) -> None: ...

    def get(self, token_hash: str) -> tuple[Person, str] | None:
        """The person and the session's expiry."""
        ...

    def delete(self, token_hash: str) -> None: ...

    def delete_for_user(self, user_id: str, keep: str | None) -> None: ...

    def delete_expired(self, now: str) -> None: ...

    def prove(self, token_hash: str, at: str) -> None:
        """The person proved again who they are; `add` counts as the first time."""
        ...

    def proven_at(self, token_hash: str) -> str | None: ...


class Tried(NamedTuple):
    code_hash: str
    # Tries the code has had, this one included.
    used: int


class Asked(NamedTuple):
    nonce: str
    verifier: str


class IdentityRepo(Protocol):
    """Which account of a service signs in whom. Global."""

    def owner(self, service: str, subject: str) -> Person | None: ...

    def add(self, user_id: str, service: str, subject: str, email: str | None) -> bool:
        """False when it is theirs already. Raises IdentityTaken when it is someone else's, or
        the person has another account of this service."""
        ...

    def of(self, user_id: str) -> list[MyIdentity]: ...

    def remove(self, user_id: str, service: str, mail: bool) -> bool:
        """False when there is none. Raises LastWay when nothing else would let the person in;
        `mail` says whether codes are sent here."""
        ...


class FlowRepo(Protocol):
    """Sign-ins and confirmations that wait for a code. Global."""

    def add(self, flow: Flow, nonce: str | None = None, verifier: str | None = None) -> None:
        """`nonce` and `verifier` go to a service and are given back once, by `answered`."""
        ...

    def get(self, flow_id: str, browser_hash: str, now: str) -> Flow | None:
        """One that is not used or expired, in the browser that started it."""
        ...

    def answered(self, flow_id: str) -> Asked | None:
        """What was sent to the service with this wait, given once: an answer that comes again
        finds None."""
        ...

    def came(
        self, flow_id: str, subject: str, email: str | None, proven: bool, name: str | None
    ) -> None:
        """Keeps who the service says came."""
        ...

    def confirm(self, flow_id: str) -> bool:
        """The address is theirs: the wait goes on for a name, and its code is over. False when
        it was confirmed already."""
        ...

    def first_code(
        self,
        flow_id: str,
        user_id: str | None,
        code_hash: str,
        code_expires_at: str,
        expires_at: str,
    ) -> bool:
        """Starts the wait for a code, and who it is for; False when it waits already."""
        ...

    def new_code(self, flow_id: str, code_hash: str, code_expires_at: str, expires_at: str) -> None:
        """Replaces the code, with all its tries ahead, and moves the end of the wait."""
        ...

    def take_try(self, flow_id: str, tries: int, now: str) -> Tried | None:
        """Counts a try and returns the code to compare with; None when the code has none left,
        is too old or used. One step."""
        ...

    def use(self, flow_id: str, now: str) -> bool:
        """False when another request used it first."""
        ...

    def purge(self, now: str) -> None:
        """Deletes the expired ones."""
        ...


class Mailer(Protocol):
    def send(self, to: str, subject: str, text: str) -> None:
        """Returns at once and never raises: the person is told that a letter is on its way
        whether or not it gets there."""
        ...

    def close(self) -> None: ...


# Named before the class, whose own `list` method would shadow the type there.
ChosenBoards = list[str] | None


class ApiKeyRepo(Protocol):
    """Global: a key is found by its hash before the request's workspace is known."""

    def add(self, key: ApiKey, token_hash: str, user_id: str, workspace: str) -> None: ...

    def get(self, token_hash: str) -> tuple[StoredKey, Person] | None:
        """The key and its person as a member of the key's workspace."""
        ...

    def list(self, user_id: str, workspace: str) -> list[ApiKey]:
        """The person's keys there that have not ended, expired ones included, newest first."""
        ...

    def count_live(self, user_id: str, workspace: str, now: str) -> int: ...

    def count_workspace_live(self, workspace: str, now: str) -> int: ...

    def end(self, key_id: str, user_id: str, workspace: str, now: str, reason: EndReason) -> bool:
        """Ends one of the person's keys; False when there is no such key that has not ended."""
        ...

    def end_for_person(
        self, user_id: str, workspace: str | None, now: str, reason: EndReason
    ) -> None:
        """Ends the person's keys in `workspace`, or in every workspace for None."""
        ...

    def touch(self, key_id: str, day: str) -> None: ...

    def chosen_boards(self, key_id: str) -> ChosenBoards:
        """The key's chosen boards as stored now; None for all boards."""
        ...

    def add_board(self, key_id: str, board_id: str) -> None:
        """Adds a board to a key for chosen boards; a key for all boards stays as it is."""
        ...

    def purge(self, before: str) -> int:
        """Deletes keys that ended or expired before `before`; returns how many."""
        ...


class ApiElementRepo(Protocol):
    """Which elements of a board people added through the API, in the request's workspace."""

    def of_board(self, board_id: str) -> dict[str, str]:
        """Element id to the person who added it."""
        ...

    def add(self, board_id: str, element_ids: list[str], user_id: str, now: str) -> None: ...

    def remove(self, board_id: str, element_ids: list[str]) -> None: ...


class BoardCopies(Protocol):
    """Copies of boards saved before a key with full access changed people's work (spec 055)."""

    def latest(self, board_id: str) -> Latest | None:
        """The newest copy still within `copies.KEEP_DAYS`: an older one is about to go."""
        ...

    def note_written(self, board_id: str, copy_id: str, written: Written) -> None:
        """Adds what a key just wrote over people's work to the record of the copy it was
        checked against."""
        ...

    def add(self, board_id: str, doc: BoardDoc, by_user_id: str | None, reason: str) -> str:
        """Saves a copy, keeping the board's newest `copies.KEEP`; returns its id."""
        ...

    def list(self, board_id: str) -> list[CopyInfo]: ...

    def get(self, board_id: str, copy_id: str) -> Copy | None: ...

    def purge(self, before: str) -> int:
        """Removes copies saved before this moment, in every workspace."""
        ...


class InviteRepo(Protocol):
    def add(self, invite: Invite, token_hash: str, created_by: str) -> None: ...

    def find_open(self, token_hash: str, now: str) -> Invite | None:
        """Not used, not revoked and not expired, in any workspace: the person opening it is
        not in the invite's one yet."""
        ...

    def led_to(self, token_hash: str) -> str | None:
        """The workspace of an invite, also of one that is used or expired."""
        ...

    def consume(self, invite_id: str, now: str) -> bool:
        """Marks it used; False when another request used it first."""
        ...

    def unconsume(self, invite_id: str) -> None: ...

    def pending(self, now: str) -> list[Invite]: ...

    def revoke(self, invite_id: str, now: str) -> bool:
        """False when no open invite has this id."""
        ...


class FileStore(Protocol):
    """Pictures of the current workspace."""

    def find(self, sha256: str) -> StoredFile | None: ...

    def add(self, sha256: str, picture: Picture, size: int, uploaded_by: str) -> StoredFile:
        """Stores the picture; one stored meanwhile with the same hash wins and is returned.
        Raises FileQuota when the workspace has no room for it."""
        ...

    def link(self, board_id: str, file_id: str) -> bool:
        """Lets the board serve the file and marks it used; False when there is no such file."""
        ...

    def get(self, board_id: str, file_id: str, width: int | None, moving: bool) -> Served | None:
        """None unless the board may serve the file."""
        ...


class UnusedFiles(Protocol):
    """Pictures of every workspace that nothing uses any more."""

    def clean(self, now: str, before: str) -> int:
        """Marks unused since `now` the files no saved board shows and no sticker pack holds,
        unmarks the ones used again, and deletes those unused since `before` or earlier.
        Returns how many went."""
        ...


class StickerArt(Protocol):
    """The built-in stickers: drawn on request, the same for every workspace."""

    def catalog(self) -> list[Sticker]: ...

    def picture(self, code: str, large: bool, moving: bool) -> bytes | None:
        """The sticker as WebP: small for the panel or large for a board, still or playing;
        the same bytes for the same request. None for a code not in the set."""
        ...


class StickerPack(Protocol):
    """The stickers people of the current workspace saved from its pictures."""

    def list(self) -> list[PackSticker]: ...

    def get(self, sticker_id: str) -> PackSticker | None: ...

    def add(self, file_id: str, name: str, created_by: str, limit: int) -> PackSticker | None:
        """Saves the file; the one saved already is returned. None past `limit` stickers, and
        NotFound for a file not in the workspace."""
        ...

    def remove(self, sticker_id: str) -> bool: ...

    def picture(self, sticker_id: str, width: int | None, moving: bool) -> Served | None:
        """Moving, the animated WebP of a moving sticker; else drawn still, the smallest copy
        at least `width` wide, else its widest."""
        ...


class PictureMaker(Protocol):
    def make(self, data: bytes) -> Picture:
        """Reads the picture, turns it by its EXIF orientation, drops its metadata and makes
        the copies. Raises UnsupportedFile for what is not a PNG, JPEG, WebP or GIF, and
        FileTooLarge past MAX_PIXELS."""
        ...


class VoteRepo(Protocol):
    def running(self, board_id: str) -> Round | None: ...

    def get(self, board_id: str, round_id: str) -> Round | None: ...

    def add(self, round_: Round) -> bool:
        """False when the board has a running round already."""
        ...

    def past(self, board_id: str, limit: int) -> list[Round]:
        """Ended rounds, newest first."""
        ...

    def people(self, round_id: str) -> list[Participant]: ...

    def ballots(self, round_id: str) -> list[Ballot]: ...

    def join(self, round_id: str, person_id: str) -> None: ...

    def set_done(self, round_id: str, person_id: str, done: bool) -> None: ...

    def cast(
        self,
        round_id: str,
        person_id: str,
        change: Callable[[dict[str, int]], dict[str, int]],
    ) -> dict[str, int]:
        """Replaces the person's votes by element with `change` of them, one person at a time,
        so two clicks at once never pass the limit; joins the person too. Raises VoteClosed
        when the round has ended."""
        ...

    def extend(self, round_id: str, now: str) -> None:
        """A minute more, counted from the deadline or from now, whichever is later."""
        ...

    def end(
        self, round_id: str, ended_at: str, texts: dict[str, str], deadline: str | None = None
    ) -> bool:
        """False when it had ended already, or when `deadline` is given and has moved."""
        ...

    def rename(self, round_id: str, name: str) -> None: ...

    def delete(self, round_id: str) -> None: ...
