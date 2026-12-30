"""Todoist tasks read over its REST API with a person's own token. Read-only: only GET is sent,
since the token itself may do everything."""

import math
import re
import time
from collections.abc import Callable
from datetime import date, datetime
from typing import NoReturn
from zoneinfo import ZoneInfo

import httpx

from app.adapters.tasks.readers import PersonalReaders
from app.domain.errors import (
    DomainError,
    InvalidJql,
    TaskNotFound,
    TodoistRejected,
    TrackerRateLimited,
    TrackerUnavailable,
    TrackerUnreachable,
    ValidationFailed,
)
from app.domain.jql import JqlValue, JqlVocabulary
from app.domain.tasks import (
    MAX_SEARCH,
    TODOIST,
    SearchResult,
    Task,
    TaskLabel,
    TaskRow,
    now_iso,
    todoist_url,
    tracker_day,
    valid_todoist_id,
)

API_URL = "https://api.todoist.com/api/v1"
# Todoist's own page cap; two hundred ids also fit the longest request line it takes.
PAGE = 200
# Pages of projects or sections read at most, so a broken cursor cannot loop.
NAME_PAGES = 20
# Cards on several open boards ask for the same tasks; one answer serves them for this long.
FRESH_S = 25
# Tasks missing from the list are asked one by one, this many a person in FRESH_S.
SINGLES = 20
# What a single request said of a task that is not in the list holds this long.
RECHECK_S = 3600
# A single request that failed is tried again after this long.
RETRY_S = 60
NAMES_S = 3600
# Requests a refused list may cost while the refused id is looked for.
MAX_SPLIT = 40
MAX_FILTER = 1024
DEFAULT_RETRY_AFTER_S = 60
REJECTED = "Todoist rejected your token. Enter a new one in Settings → Connections."
UNREADABLE_FILTER = "Todoist could not read this filter. To look for words, write search: word."

# The API counts the other way round: its 4 is the P1 people see. Its 1 is the default.
_PRIORITY = {4: "P1", 3: "P2", 2: "P3"}
_LINK = re.compile(r"\[([^\]]+)\]\([^)\s]+\)")
_MARKS = re.compile(r"(\*\*|__|~~|`)(?=\S)(.+?)(?<=\S)\1")
_EMPHASIS = re.compile(r"(?<![\w*])([*_])(?=\S)([^*_]+?)(?<=\S)\1(?![\w*])")


def plain(content: str) -> str:
    """A title without Todoist's Markdown; `* ` in front only hides the task's checkbox."""
    text = _LINK.sub(r"\1", content.strip().removeprefix("* "))
    return _EMPHASIS.sub(r"\2", _MARKS.sub(r"\2", text)).strip()


def _day(due: dict | None) -> date | None:
    """The day of a date: a time with a zone comes in UTC and is the day in that zone."""
    if not due:
        return None
    text, zone = due.get("date"), due.get("timezone")
    if zone and isinstance(text, str) and text.endswith("Z"):
        try:
            return datetime.fromisoformat(text).astimezone(ZoneInfo(zone)).date()
        except (ValueError, KeyError, OSError):
            pass
    return tracker_day(text)


def _shown(day: date) -> str:
    return f"{day.day} {day.strftime('%b %Y')}"


def to_task(item: dict, project: str = "", section: str = "", fetched_at: str = "") -> Task:
    due = item.get("due") or {}
    planned, deadline = _day(due), _day(item.get("deadline"))
    repeats = due.get("is_recurring") is True
    rows = [TaskRow(label="Section", value=section)] if section else []
    dates: dict = {}
    if deadline and not repeats:
        dates = {"due": deadline, "due_field": "deadline"}
        if planned and planned <= deadline:
            dates |= {"start": planned, "start_field": "due"}
        elif planned:
            rows.append(TaskRow(label="Date", value=_shown(planned)))
    elif planned:
        # A repeating task's date moves with every completion, past its deadline too.
        dates = {"due": planned, "due_field": "due"}
        if deadline:
            rows.append(TaskRow(label="Deadline", value=_shown(deadline)))
    if repeats:
        rows.append(TaskRow(label="Repeats", value="Yes"))
    done = item.get("checked") is True
    return Task(
        source=TODOIST,
        key=item["id"],
        summary=plain(item.get("content") or ""),
        status_name="Done" if done else "To do",
        status_category="done" if done else "new",
        # Stands on the card where other trackers show the key.
        type_name=project,
        priority_name=_PRIORITY.get(item.get("priority") or 1),
        updated=item.get("updated_at"),
        url=todoist_url(item["id"]),
        fetched_at=fetched_at or now_iso(),
        labels=[TaskLabel(name=name) for name in item.get("labels") or [] if name],
        rows=rows,
        **dates,
    )


class TodoistApi:
    """GET requests with one token."""

    def __init__(
        self, client: httpx.Client, token: str, clock: Callable[[], float] = time.time
    ) -> None:
        self._client = client
        self._token = token
        self._clock = clock
        self._blocked_until = 0.0

    def _limited(self, wait: float) -> NoReturn:
        raise TrackerRateLimited("Todoist asks to slow down.", math.ceil(wait))

    def get(self, path: str, params: dict | None = None) -> dict | None:
        """The answer, or None when Todoist refuses the request itself: 400, 403 or 404."""
        now = self._clock()
        if now < self._blocked_until:
            self._limited(self._blocked_until - now)
        try:
            response = self._client.get(
                f"{API_URL}{path}",
                params=params,
                headers={"Authorization": f"Bearer {self._token}", "User-Agent": "tiko"},
            )
        except httpx.TimeoutException as exc:
            raise TrackerUnreachable("Todoist did not answer in time.") from exc
        except httpx.TransportError as exc:
            raise TrackerUnreachable("Todoist is unreachable. Check your network.") from exc
        try:
            body = response.json()
        except ValueError:
            body = None
        status = response.status_code
        if status == 401:
            raise TodoistRejected(REJECTED)
        if status == 429:
            told = response.headers.get("retry-after", "")
            extra = (body.get("error_extra") or {}) if isinstance(body, dict) else {}
            wait = int(told) if told.isdigit() else extra.get("retry_after")
            wait = wait if isinstance(wait, int) and wait > 0 else DEFAULT_RETRY_AFTER_S
            self._blocked_until = now + wait
            self._limited(wait)
        if status in (400, 403, 404):
            return None
        if status != 200:
            raise TrackerUnavailable(f"Todoist returned {status}")
        if not isinstance(body, dict):
            raise TrackerUnavailable("Todoist returned an unexpected response.")
        return body


def _items(body: dict) -> list[dict]:
    """The tasks of a page tiko can use."""
    results = body.get("results")
    if not isinstance(results, list):
        raise TrackerUnavailable("Todoist returned an unexpected response.")
    return [i for i in results if isinstance(i, dict) and isinstance(i.get("id"), str)]


class TodoistProvider:
    """A person's Todoist, read with their own token."""

    # The list names open tasks only and says nothing of the rest, so a task missing from it is
    # asked for by itself: completed, in an archived project, or gone. Every id stays in the
    # list request, and the list wins over what a single request said.

    source_id = TODOIST
    source_name = "Todoist"
    base_host = "app.todoist.com"

    def __init__(self, api: TodoistApi, clock: Callable[[], float] = time.time) -> None:
        self._api = api
        self._clock = clock
        # By id: the last answer and when it was read (ISO).
        self._seen: dict[str, tuple[dict, str]] = {}
        # When a list was last asked for the id.
        self._asked: dict[str, float] = {}
        # When a single request answered for an id the list left out.
        self._checked: dict[str, float] = {}
        self._gone: set[str] = set()
        # Ids that made Todoist refuse a whole list.
        self._refused: set[str] = set()
        self._turn = (-float(FRESH_S), 0)
        self._waiting = 0
        self._names: dict[str, str] = {}
        self._nameless: set[str] = set()
        self._names_until = 0.0

    @property
    def source_note(self) -> str | None:
        if not self._waiting:
            return None
        what = "1 task is" if self._waiting == 1 else f"{self._waiting} tasks are"
        return f"{what} still being checked"

    def check(self) -> str:
        # The answer also holds the account's token: nothing but the name is taken from it.
        name = (self._api.get("/user") or {}).get("full_name")
        return name if isinstance(name, str) and name else "your account"

    # Names of projects and sections.

    def _read_names(self) -> None:
        names: dict[str, str] = {}
        for path in ("/projects", "/sections"):
            cursor = None
            for _ in range(NAME_PAGES):
                page = {"limit": PAGE} | ({"cursor": cursor} if cursor else {})
                body = self._api.get(path, page) or {"results": []}
                names |= {
                    i["id"]: i["name"] for i in _items(body) if isinstance(i.get("name"), str)
                }
                cursor = body.get("next_cursor")
                if not cursor:
                    break
        self._names = names

    def _learn_names(self, items: list[dict]) -> None:
        ids = {i.get(field) for i in items for field in ("project_id", "section_id")} - {None}
        now = self._clock()
        expired = now >= self._names_until
        if expired:
            self._nameless.clear()
        if not ids - (set() if expired else self._names.keys() | self._nameless):
            return
        try:
            self._read_names()
            self._names_until = now + NAMES_S
        except DomainError:
            # A card without its project is better than no card.
            self._names_until = max(self._names_until, now + RETRY_S)
        self._nameless |= ids - self._names.keys()

    def _task(self, key: str) -> Task:
        item, read_at = self._seen[key]
        project = self._names.get(item.get("project_id") or "", "")
        section = self._names.get(item.get("section_id") or "", "")
        return to_task(item, project, section, read_at)

    # Tasks.

    def _keep(self, item: dict) -> None:
        try:
            to_task(item)
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            raise TrackerUnavailable("Todoist returned a task in an unexpected format.") from exc
        self._seen[item["id"]] = (item, now_iso())
        self._gone.discard(item["id"])

    def _listed(self, item: dict) -> None:
        self._keep(item)
        self._asked[item["id"]] = self._clock()
        # Once it leaves the list again, it is asked for at once.
        self._checked.pop(item["id"], None)

    def _list(self, ids: list[str]) -> set[str]:
        """Asks for up to PAGE tasks and says which are listed; a refused list is halved until
        the refused id is found."""
        present: set[str] = set()
        waiting, requests = [ids], 0
        while waiting:
            part = waiting.pop()
            requests += 1
            if requests > MAX_SPLIT:
                raise TrackerUnavailable("Todoist refused the list of tasks.")
            body = self._api.get("/tasks", {"ids": ",".join(part), "limit": PAGE})
            if body is not None:
                for item in _items(body):
                    if item["id"] in part and item.get("is_deleted") is not True:
                        self._listed(item)
                        present.add(item["id"])
            elif len(part) == 1:
                self._refused.add(part[0])
            else:
                half = len(part) // 2
                waiting += [part[:half], part[half:]]
        return present

    def _single(self, key: str) -> bool:
        """Asks for one task by itself; whether it is there."""
        item = self._api.get(f"/tasks/{key}")
        self._checked[key] = self._clock()
        # An answer about another task is none.
        if item is None or item.get("id") != key or item.get("is_deleted") is True:
            self._seen.pop(key, None)
            self._gone.add(key)
            return False
        self._keep(item)
        return True

    def _check_missing(self, missing: list[str], now: float) -> None:
        due = [k for k in missing if now - self._checked.get(k, -RECHECK_S) >= RECHECK_S]
        # Tasks that just left the list first, then those never read, then the hourly ones.
        due.sort(key=lambda k: (k in self._checked, k not in self._seen, self._checked.get(k, 0)))
        started, used = self._turn
        if now - started >= FRESH_S:
            started, used = now, 0
        left = SINGLES - used
        self._turn = (started, used + min(left, len(due)))
        for key in due[:left]:
            try:
                self._single(key)
            except (TodoistRejected, TrackerUnreachable):
                raise
            except TrackerUnavailable:
                # This one alone: the other cards go on.
                self._checked[key] = now - RECHECK_S + RETRY_S
        self._waiting = sum(k not in self._checked for k in missing)

    def poll(self, keys: list[str]) -> list[Task]:
        """Tasks from memory while they are fresh; one not read yet comes with a later poll."""
        now = self._clock()
        wanted = [k for k in dict.fromkeys(keys) if valid_todoist_id(k)]
        stale = [k for k in wanted if now - self._asked.get(k, -FRESH_S) >= FRESH_S]
        asked = [k for k in stale if k not in self._refused]
        present: set[str] = set()
        for start in range(0, len(asked), PAGE):
            part = asked[start : start + PAGE]
            present |= self._list(part)
            self._asked |= dict.fromkeys(part, now)
        if stale:
            missing = [k for k in asked if k not in present and k not in self._refused]
            self._check_missing(missing, now)
            self._learn_names([self._seen[k][0] for k in wanted if k in self._seen])
        found = []
        for key in keys:
            if key in self._seen and key not in self._refused:
                found.append(self._task(key))
            elif key in self._gone or key in self._refused or not valid_todoist_id(key):
                found.append(
                    Task(
                        source=TODOIST,
                        key=key,
                        state="not_found",
                        url=todoist_url(key),
                        fetched_at=now_iso(),
                    )
                )
        return found

    def resolve(self, key: str) -> Task:
        if not valid_todoist_id(key) or not self._single(key):
            raise TaskNotFound("Todoist has no task at this link that you can read.")
        item = self._seen[key][0]
        if item.get("checked") is not True:
            # The list speaks for an open task from here on.
            self._checked.pop(key, None)
        self._learn_names([item])
        return self._task(key)

    def search(self, jql: str, limit: int) -> SearchResult:
        """Open tasks a Todoist filter finds; Todoist gives no count."""
        query = jql.strip()
        if not query or len(query) > MAX_FILTER:
            raise InvalidJql(f"Enter a Todoist filter of up to {MAX_FILTER} characters.")
        if re.search(r"(?<!\\),", query):
            # The API takes several filters and answers with nothing.
            raise InvalidJql("One filter at a time: write | instead of a comma.")
        first = limit or MAX_SEARCH
        body = self._api.get("/tasks/filter", {"query": query, "limit": min(first + 1, PAGE)})
        if body is None:
            raise InvalidJql(UNREADABLE_FILTER)
        items = _items(body)
        more = len(items) > first or bool(body.get("next_cursor"))
        items = items[:first]
        for item in items:
            self._listed(item)
        self._learn_names(items)
        tasks = [self._task(item["id"]) for item in items[:limit]]
        return SearchResult(tasks, None if more else len(items), more=more)

    def jql_vocabulary(self) -> JqlVocabulary:
        # Filters have a language of their own, and nothing is suggested for it.
        return JqlVocabulary(fields=[], functions=[])

    def jql_values(self, field: str, prefix: str) -> list[JqlValue]:
        return []


class TodoistReaders:
    """One provider per person, kept between requests so its answers and pace last."""

    def __init__(self, client: httpx.Client, clock: Callable[[], float] = time.time) -> None:
        self._client = client
        self._clock = clock
        self._own: PersonalReaders[TodoistProvider] = PersonalReaders(clock)

    def _provider(self, token: str) -> TodoistProvider:
        return TodoistProvider(TodoistApi(self._client, token, self._clock), self._clock)

    def of(self, user_id: str, token: str) -> TodoistProvider:
        return self._own.of(user_id, token, lambda: self._provider(token))

    def login(self, token: str) -> str:
        """Who the token signs in as, asked before it is saved."""
        try:
            return self._provider(token).check()
        except TodoistRejected as exc:
            raise ValidationFailed("token: Todoist did not accept this token") from exc
