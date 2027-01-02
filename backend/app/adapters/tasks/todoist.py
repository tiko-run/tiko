"""Todoist tasks read over its REST API with a person's own token. Read-only: only GET is sent,
since the token itself may do everything."""

import math
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime
from typing import NoReturn
from zoneinfo import ZoneInfo

import httpx

from app.adapters.network import still_time, took_it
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
from app.domain.places import asks
from app.domain.tasks import (
    MAX_SEARCH,
    TODOIST,
    MyTasks,
    SearchResult,
    Task,
    TaskLabel,
    TaskRow,
    nearest,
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
# Those already answered are asked again in a share of their own, so they hold nothing back.
RECHECKS = 5
# "Done" and "gone" hold this long outside the list.
RECHECK_S = 3600
# "Open" outside the list means an archived project, or a list that is ahead of the task: it is
# asked again after RETRY_S, then in ever longer pauses up to this one. So is a failed request.
OPEN_RECHECK_S = 600
RETRY_S = 60
# Single requests of one refresh stop after this long: other people's refreshes wait for it.
TURN_S = 5
# A task nobody asked about for this long is forgotten.
IDLE_S = 3600
NAMES_S = 3600
# Requests a refused list may cost while the refused id is looked for.
MAX_SPLIT = 40
MAX_FILTER = 1024
# A task in a project of one's own has no assignee; one nobody took in a shared project is not mine.
_MINE = "(assigned to: me | !shared)"
# Pages of tasks with a date read at most to find the soonest ones.
DATED_PAGES = 3
DEFAULT_RETRY_AFTER_S = 60
REJECTED = "Todoist rejected your token. Enter a new one in Settings → Connections."
UNREADABLE_FILTER = "Todoist could not read this filter. To look for words, write search: word."

# The API counts the other way round: its 4 is the P1 people see. Its 1 is the default.
_PRIORITY = {4: "P1", 3: "P2", 2: "P3"}
# An address may have parentheses of its own, as `/wiki/A_(b)`.
_LINK = re.compile(r"\[([^\]]+)\]\((?:[^()\s]|\([^()\s]*\))+\)")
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

    def get(
        self, path: str, params: dict | None = None, refusals: tuple[int, ...] = ()
    ) -> dict | None:
        """The answer, or None for a status among `refusals`: what was asked is at fault."""
        now = self._clock()
        if now < self._blocked_until:
            self._limited(self._blocked_until - now)
        try:
            still_time()
            response = self._client.get(
                f"{API_URL}{path}",
                params=params,
                headers={"Authorization": f"Bearer {self._token}", "User-Agent": "tiko"},
            )
        except httpx.TimeoutException as exc:
            raise TrackerUnreachable("Todoist did not answer in time.", took_it(exc)) from exc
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
            extra = body.get("error_extra") if isinstance(body, dict) else None
            extra = extra if isinstance(extra, dict) else {}
            wait = int(told) if told.isdigit() else extra.get("retry_after")
            wait = wait if isinstance(wait, int) and wait > 0 else DEFAULT_RETRY_AFTER_S
            # From the answer on: the request itself may have taken a while.
            self._blocked_until = self._clock() + wait
            self._limited(wait)
        if status in refusals:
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


# What a card is made of; the rest of a task, its description included, is not kept.
_KEPT = (
    "id",
    "project_id",
    "section_id",
    "content",
    "checked",
    "labels",
    "priority",
    "due",
    "deadline",
    "updated_at",
)


def _checked(item: dict) -> dict:
    """What a card needs of a task, once it is known to be readable."""
    kept = {name: item.get(name) for name in _KEPT}
    try:
        to_task(kept)
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise TrackerUnavailable("Todoist returned a task in an unexpected format.") from exc
    return kept


@dataclass
class _Known:
    """What is known of one id."""

    # When a card last asked for it.
    used: float
    item: dict | None = None
    # When `item` was read, as an ISO time.
    read_at: str = ""
    # When a list was last asked for it, and whether the list named it.
    asked: float = float("-inf")
    listed: bool = False
    # Whether a single request answered since the task left the list, and when to ask again.
    answered: bool = False
    again: float = float("-inf")
    pause: float = 0.0
    gone: bool = False
    # Todoist refused a whole list because of it.
    refused: bool = False

    def left_list(self, now: float) -> None:
        self.asked = now
        if self.listed:
            self.listed = self.answered = False
            self.again, self.pause = float("-inf"), 0.0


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
        # One person's boards and searches ask at once; each finds the answers of the other.
        self._lock = threading.Lock()
        self._known: dict[str, _Known] = {}
        # Since when, and how many single requests were spent: first ones and repeated ones.
        self._turn = (float("-inf"), 0, 0)
        self._waiting = 0
        self._names: dict[str, str] = {}
        self._nameless: set[str] = set()
        self._names_until = 0.0
        self._names_failed = float("-inf")

    @property
    def source_note(self) -> str | None:
        if not self._waiting:
            return None
        what = "1 task is" if self._waiting == 1 else f"{self._waiting} tasks are"
        return f"{what} still being checked"

    @asks("setup")
    def check(self) -> str:
        # The answer also holds the account's token: nothing but the name is taken from it.
        name = (self._api.get("/user") or {}).get("full_name")
        return name if isinstance(name, str) and name else "your account"

    # Names of projects and sections.

    def _read_names(self) -> dict[str, str]:
        names: dict[str, str] = {}
        for path in ("/projects", "/sections"):
            cursor = None
            for _ in range(NAME_PAGES):
                page = {"limit": PAGE} | ({"cursor": cursor} if cursor else {})
                body = self._api.get(path, page) or {}
                names |= {i["id"]: str(i.get("name") or "") for i in _items(body)}
                cursor = body.get("next_cursor")
                if not cursor:
                    break
        return names

    def _unnamed(self, items: list[dict]) -> set[str]:
        """The projects and sections of these tasks when their names are to be read now."""
        ids = {i.get(field) for i in items for field in ("project_id", "section_id")} - {None}
        now = self._clock()
        if now >= self._names_until:
            self._nameless.clear()
        elif ids <= self._names.keys() | self._nameless:
            return set()
        return set() if now < self._names_failed + RETRY_S else ids

    def _name(self, ids: set[str], names: dict[str, str] | None) -> None:
        """Keeps what a read of the names answered; None when it failed."""
        now = self._clock()
        if names is None:
            # The names known so far stay: a card without its project is better than no card.
            self._names_failed = now
            return
        self._names, self._names_until = names, now + NAMES_S
        # Added to: another board of the person may have nameless projects of its own.
        self._nameless |= ids - self._names.keys()

    def _try_names(self) -> dict[str, str] | None:
        try:
            return self._read_names()
        except DomainError:
            return None

    def _learn_names(self, items: list[dict]) -> None:
        if ids := self._unnamed(items):
            self._name(ids, self._try_names())

    def _task(self, key: str, known: _Known) -> Task:
        item = known.item or {}
        project = self._names.get(item.get("project_id") or "", "")
        section = self._names.get(item.get("section_id") or "", "")
        return to_task(item | {"id": key}, project, section, known.read_at)

    # Tasks.

    def _of(self, key: str) -> _Known:
        now = self._clock()
        known = self._known.setdefault(key, _Known(used=now))
        known.used = now
        return known

    def _keep(self, item: dict) -> _Known:
        kept = _checked(item)
        known = self._of(item["id"])
        known.item, known.read_at = kept, now_iso()
        known.gone = known.refused = False
        return known

    def _listed(self, item: dict) -> None:
        known = self._keep(item)
        known.asked, known.listed, known.answered = self._clock(), True, False

    def _list(self, ids: list[str]) -> None:
        """Asks for up to PAGE tasks; a refused list is halved until the refused id is found."""
        present: set[str] = set()
        refused: list[str] = []
        waiting, requests = [ids], 0
        while waiting:
            part = waiting.pop()
            requests += 1
            if requests > MAX_SPLIT:
                raise TrackerUnavailable("Todoist refused the list of tasks.")
            body = self._api.get("/tasks", {"ids": ",".join(part), "limit": PAGE}, (400,))
            if body is not None:
                for item in _items(body):
                    if item["id"] in part and item.get("is_deleted") is not True:
                        self._listed(item)
                        present.add(item["id"])
            elif len(part) == 1:
                refused += part
            else:
                half = len(part) // 2
                waiting += [part[:half], part[half:]]
        if len(refused) == len(ids) > 1:
            # Then it is not about the ids.
            raise TrackerUnavailable("Todoist refused the list of tasks.")
        now = self._clock()
        for key in ids:
            if key not in present:
                self._known[key].left_list(now)
        for key in refused:
            known = self._known[key]
            known.refused = known.gone = known.answered = True
            known.again = now + RECHECK_S

    def _single(self, key: str) -> _Known:
        """Asks for one task by itself and notes when to ask again."""
        item = self._api.get(f"/tasks/{key}", refusals=(400, 403, 404))
        known = self._of(key)
        # An answer about another task is none.
        if item is None or item.get("id") != key or item.get("is_deleted") is True:
            known.item, known.gone = None, True
        else:
            known = self._keep(item)
        known.answered = True
        open_task = known.item is not None and known.item.get("checked") is not True
        known.pause = min(OPEN_RECHECK_S, known.pause * 2 or RETRY_S) if open_task else RECHECK_S
        known.again = self._clock() + known.pause
        return known

    def _check_missing(self, missing: list[str], now: float) -> None:
        due = [k for k in missing if now >= self._known[k].again]
        # Tasks that just left the list first, then those never read.
        first = sorted(
            (k for k in due if not self._known[k].answered),
            key=lambda k: self._known[k].item is None,
        )
        again = sorted(
            (k for k in due if self._known[k].answered), key=lambda k: self._known[k].again
        )
        since, spent, repeated = self._turn
        if now - since >= FRESH_S:
            since, spent, repeated = now, 0, 0
        for keys, repeat in ((first[: SINGLES - spent], 0), (again[: RECHECKS - repeated], 1)):
            for key in keys:
                if self._clock() - now >= TURN_S:
                    break
                spent, repeated = spent + 1 - repeat, repeated + repeat
                self._turn = (since, spent, repeated)
                try:
                    self._single(key)
                except (TodoistRejected, TrackerUnreachable):
                    raise
                except TrackerUnavailable:
                    # This one alone: the other cards go on.
                    self._known[key].again = now + RETRY_S

    @asks("poll")
    def poll(self, keys: list[str]) -> list[Task]:
        """Tasks from memory while they are fresh; one not read yet comes with a later poll."""
        with self._lock:
            now = self._clock()
            for idle in [k for k, known in self._known.items() if now - known.used > IDLE_S]:
                del self._known[idle]
            wanted = {k: self._of(k) for k in keys if valid_todoist_id(k)}
            stale = [k for k, known in wanted.items() if now - known.asked >= FRESH_S]
            asked = [k for k in stale if not wanted[k].refused]
            for start in range(0, len(asked), PAGE):
                self._list(asked[start : start + PAGE])
            if stale:
                # Their time starts here: a slow list must not use it up.
                self._check_missing([k for k in stale if not wanted[k].listed], self._clock())
                self._learn_names([known.item for known in wanted.values() if known.item])
            self._waiting = sum(not (k.listed or k.answered) for k in wanted.values())
            return [task for key in keys if (task := self._answer(key))]

    def _answer(self, key: str) -> Task | None:
        known = self._known.get(key)
        if known and known.item and not known.gone:
            return self._task(key, known)
        if known and not known.gone:
            return None
        return Task(
            source=TODOIST,
            key=key,
            state="not_found",
            url=todoist_url(key),
            fetched_at=now_iso(),
        )

    @asks("ask")
    def resolve(self, key: str) -> Task:
        with self._lock:
            known = self._single(key) if valid_todoist_id(key) else None
            if known is None or known.item is None:
                raise TaskNotFound("Todoist has no task at this link that you can read.")
            if known.item.get("checked") is not True:
                # The list speaks for an open task from here on.
                known.answered, known.again, known.pause = False, float("-inf"), 0.0
            self._learn_names([known.item])
            return self._task(key, known)

    @asks("ask")
    def search(self, jql: str, limit: int) -> SearchResult:
        """Open tasks a Todoist filter finds; Todoist gives no count."""
        query = jql.strip()
        if not query or len(query) > MAX_FILTER:
            raise InvalidJql(f"Enter a Todoist filter of up to {MAX_FILTER} characters.")
        if re.search(r"(?<!\\),", query):
            # The API takes several filters and answers with nothing.
            raise InvalidJql("One filter at a time: write | instead of a comma.")
        first = limit or MAX_SEARCH
        page = {"query": query, "limit": min(first + 1, PAGE)}
        with self._lock:
            body = self._api.get("/tasks/filter", page, (400,))
            if body is None:
                raise InvalidJql(UNREADABLE_FILTER)
            items = _items(body)
            more = len(items) > first or bool(body.get("next_cursor"))
            items = items[:first]
            for item in items:
                self._listed(item)
            self._learn_names(items)
            tasks = [self._task(i["id"], self._known[i["id"]]) for i in items[:limit]]
        return SearchResult(tasks, None if more else len(items), more=more)

    def _filtered(self, query: str, limit: int) -> tuple[list[dict], bool]:
        """Up to `limit` tasks of a filter, and whether Todoist has more."""
        found: list[dict] = []
        cursor = None
        while True:
            page = {"query": query, "limit": min(PAGE, limit - len(found))}
            body = self._api.get("/tasks/filter", page | ({"cursor": cursor} if cursor else {}))
            got = _items(body or {})
            found += [_checked(i) for i in got]
            cursor = (body or {}).get("next_cursor")
            if not cursor or not got or len(found) >= limit:
                return found, bool(cursor)

    @asks("ask")
    def my_tasks(self, limit: int) -> MyTasks:
        """Those with a date first: Todoist does not say in what order a filter answers."""
        # Without the lock of the cards: they must not wait for these requests.
        items, unread = self._filtered(f"{_MINE} & (!no date | !no deadline)", DATED_PAGES * PAGE)
        if len(items) <= limit:
            room = limit + 1 - len(items)
            rest, _ = self._filtered(f"{_MINE} & no date & no deadline", room)
            items += rest
        with self._lock:
            ids = self._unnamed(items)
        if ids:
            names = self._try_names()
            with self._lock:
                self._name(ids, names)
        known, read_at = self._names, now_iso()
        tasks = [
            to_task(
                item,
                known.get(item.get("project_id") or "", ""),
                known.get(item.get("section_id") or "", ""),
                read_at,
            )
            for item in items
        ]
        return nearest(tasks, limit, unread=unread)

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
