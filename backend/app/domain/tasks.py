import re
from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Literal, NamedTuple, NoReturn
from urllib.parse import parse_qs, urlparse

from pydantic import BaseModel, model_validator

from app.domain.errors import DomainError, HostMismatch, InvalidRef
from app.domain.ports import SnapshotRepo, TaskProvider

KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]+-\d+$")
_BROWSE_RE = re.compile(r"/browse/([A-Za-z][A-Za-z0-9_]+-\d+)/?$")

GITHUB = "github"
CALDAV = "caldav"
_REPO = r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9._-]+"
GITHUB_KEY_RE = re.compile(rf"^{_REPO}#[1-9]\d*$")
# A link to an issue or a pull request, with whatever follows: a tab, a comment anchor.
_GITHUB_LINK_RE = re.compile(
    rf"^https?://(?:www\.)?github\.com/({_REPO})/(?:issues|pull)/([1-9]\d*)(?:[/?#].*)?$"
)

LINEAR = "linear"
_WORKSPACE = r"[a-z0-9][a-z0-9-]*"
_IDENTIFIER = r"[A-Z][A-Z0-9_]*-[1-9]\d*"
# The workspace keeps a key apart from the same identifier in another workspace.
LINEAR_KEY_RE = re.compile(rf"^{_WORKSPACE}/{_IDENTIFIER}$")
_LINEAR_LINK_RE = re.compile(
    rf"^https?://linear\.app/({_WORKSPACE})/issue/({_IDENTIFIER})(?:[/?#].*)?$", re.IGNORECASE
)

TODOIST = "todoist"
_TODOIST_ID = r"[0-9A-Za-z]{16}"
# The task's name may stand before its id: `/app/task/buy-milk-6X7rM8997g3RQmvh`.
_TODOIST_LINK_RE = re.compile(
    rf"^https?://(?:app\.)?todoist\.com/app/task/(?:[^/?#]*-)?({_TODOIST_ID})(?:[/?#].*)?$"
)

# tiko's own tasks; the key is an id, as their number means another task on another server.
OWN = "tiko"
_OWN_KEY_RE = re.compile(r"[0-9a-f]{32}")

# A Todoist link carries the task's name, percent-encoded.
MAX_REF = 4000

SOURCE_PATTERN = r"^[a-z][a-z0-9_]{0,39}$"

StatusCategory = Literal["new", "indeterminate", "done"]


def task_ref(source: str, key: str) -> str:
    """What identifies a task: two trackers may use the same key."""
    return f"{source}:{key}"


def split_ref(ref: str) -> tuple[str, str]:
    source, _, key = ref.partition(":")
    return source, key


def tracker_day(value: object) -> date | None:
    """The day of a tracker's date or date-time as the tracker writes it; None if unreadable."""
    # The written day is the one people saw in the tracker, whatever the offset after it.
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


class TaskLabel(BaseModel):
    name: str
    # Six hex digits without "#", or empty when the tracker gives none.
    color: str = ""


class TaskRow(BaseModel):
    label: str
    value: str


class Task(BaseModel):
    # The tracker the task comes from, a provider's `source_id`.
    source: str
    key: str
    # What people call the task when the key is an id of no meaning to them: `TIKO-12`.
    number: str | None = None
    # not_found also covers a task the person's own token may not see: Jira hides both alike.
    # private: a guest of a public board sees the key only.
    # not_connected: this instance does not read the task's tracker, as on a board from elsewhere.
    state: Literal["ok", "not_found", "no_token", "private", "not_connected"] = "ok"
    summary: str = ""
    status_name: str = ""
    status_category: StatusCategory = "new"
    type_name: str = ""
    assignee_name: str | None = None
    priority_name: str | None = None
    updated: str | None = None
    url: str
    fetched_at: str
    # What only some trackers have, shown in the mini-card: chips and extra rows.
    labels: list[TaskLabel] = []
    rows: list[TaskRow] = []
    # Days as the tracker shows them, and the tracker's own field each came from, such as
    # "duedate" or "DTSTART": a write-back goes to the field the date was read from.
    start: date | None = None
    due: date | None = None
    start_field: str | None = None
    due_field: str | None = None
    # Tracker fields a workspace shows as Gantt columns (spec 061), by the tracker's field id:
    # each value as text, several for a multi-value field. A missing id means not read yet.
    fields: dict[str, list[str]] = {}

    @model_validator(mode="after")
    def _start_before_due(self) -> "Task":
        # A start after the due is a typo in the tracker; the due is the date people promised.
        if self.start and self.due and self.start > self.due:
            self.start = self.start_field = None
        if self.start is None:
            self.start_field = None
        if self.due is None:
            self.due_field = None
        return self

    @property
    def ref(self) -> str:
        return task_ref(self.source, self.key)


def own_key(ref: str) -> str | None:
    """The ref when it is the id of one of tiko's own tasks."""
    return ref if _OWN_KEY_RE.fullmatch(ref) else None


def valid_uid(uid: str) -> bool:
    """A CalDAV task's UID: any printable text without spaces, as the clients make them."""
    return 0 < len(uid) <= 255 and uid.isprintable() and not any(c.isspace() for c in uid)


def github_key(ref: str) -> str | None:
    """The key in a GitHub link or a typed `owner/repo#number`; None for anything else."""
    text = ref.strip()
    if match := _GITHUB_LINK_RE.match(text):
        return f"{match.group(1)}#{match.group(2)}"
    return text if GITHUB_KEY_RE.match(text) else None


def github_url(key: str) -> str:
    """The issue page of a key; GitHub sends a pull request's number on to the pull request."""
    repo, _, number = key.rpartition("#")
    return f"https://github.com/{repo}/issues/{number}"


def linear_key(ref: str) -> str | None:
    """The key in a Linear issue link or a typed `workspace/ENG-12`; None for anything else."""
    text = ref.strip()
    if match := _LINEAR_LINK_RE.match(text):
        return f"{match.group(1).lower()}/{match.group(2).upper()}"
    return text if LINEAR_KEY_RE.match(text) else None


def linear_url(key: str) -> str:
    workspace, _, identifier = key.partition("/")
    return f"https://linear.app/{workspace}/issue/{identifier}"


def valid_todoist_id(key: str) -> bool:
    return re.fullmatch(_TODOIST_ID, key) is not None


def todoist_key(ref: str) -> str | None:
    """The id in a link to a Todoist task; None for anything else."""
    match = _TODOIST_LINK_RE.match(ref.strip())
    return match.group(1) if match else None


def todoist_url(key: str) -> str:
    return f"https://app.todoist.com/app/task/{key}"


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def parse_ref(ref: str, base_host: str) -> str:
    """Returns the issue key from a bare key, a `.../browse/KEY` URL or a board URL with
    `selectedIssue=KEY`, on the configured host."""
    text = ref.strip()
    if text.startswith(("http://", "https://")):
        url = urlparse(text)
        match = _BROWSE_RE.search(url.path)
        selected = parse_qs(url.query).get("selectedIssue")
        if not match and not selected:
            raise InvalidRef("link is not a Jira issue URL")
        if url.hostname != base_host:
            raise HostMismatch(f"link host {url.hostname} does not match {base_host}")
        text = match.group(1) if match else selected[0]
    key = text.upper()
    if not KEY_RE.match(key):
        raise InvalidRef("expected an issue key like ABC-123 or an issue link")
    return key


class MyTasks(NamedTuple):
    """A person's own open tasks: those with a due date first, the soonest first."""

    tasks: list[Task]
    # The tracker has tasks beyond these, and some of them have a due date or may have one.
    more: bool
    more_dated: bool


def nearest(tasks: list[Task], limit: int, unread: bool = False) -> MyTasks:
    """The first `limit` of a person's tasks by due date. `unread`: the tracker has more than
    `tasks`, with due dates nobody has seen."""
    dated = sorted((t for t in tasks if t.due), key=lambda t: t.due)
    ordered = dated + [t for t in tasks if not t.due]
    return MyTasks(ordered[:limit], unread or len(tasks) > limit, unread or len(dated) > limit)


MAX_SEARCH = 100


class TrackerField(BaseModel):
    """A short field a tracker offers for a Gantt column (spec 061)."""

    id: str
    name: str
    # How its values read: option, options, cascade, user, number, date, text, sprint, team.
    type: str
    # The one project a field belongs to, as team-managed projects in Jira Cloud have.
    project: str | None = None


class SearchResult(NamedTuple):
    tasks: list[Task]
    # None when the tracker gives no count, as Linear does; `more` then says whether more match.
    total: int | None
    # Jira Cloud only estimates a count past the first page.
    estimated: bool = False
    more: bool = False


def search_tasks(
    jql: str, limit: int, provider: TaskProvider, snapshots: SnapshotRepo
) -> SearchResult:
    found = provider.search(jql.strip(), min(limit, MAX_SEARCH))
    snapshots.put_many(found.tasks)
    return found


class NotConnected:
    """Stands in for a tracker the person has not connected, or cannot read with what they
    stored.

    Cards keep their key and say how to connect; nothing is fetched with anyone else's token.
    """

    source_note = None

    def __init__(
        self,
        source_id: str,
        source_name: str,
        reason: DomainError,
        link: Callable[[str], str] = lambda key: "",
        base_host: str = "",
    ) -> None:
        self.source_id = source_id
        self.source_name = source_name
        self.base_host = base_host
        self._reason = reason
        self._link = link

    def poll(self, keys: list[str]) -> list[Task]:
        return [
            Task(
                source=self.source_id,
                key=key,
                state="no_token",
                url=self._link(key),
                fetched_at=now_iso(),
            )
            for key in keys
        ]

    def _refuse(self, *_: object) -> NoReturn:
        raise self._reason

    resolve = check = search = jql_vocabulary = jql_values = _refuse
