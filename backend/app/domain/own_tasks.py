"""tiko's own tasks: what they hold and the rules of changing them.

The module knows nothing of boards, plans or trackers: those read it through the provider in
`adapters/tasks/own.py`, as they read any tracker.
"""

import re
import uuid
from collections.abc import Callable
from datetime import date
from typing import NamedTuple, Protocol

from pydantic import BaseModel

from app.domain.errors import DescriptionChanged, TaskNotFound, ValidationFailed
from app.domain.task_changes import ParentTask, Priority, Status, TaskChange

PREFIX = "TIKO"
MAX_TASKS = 20_000
MAX_VISITOR_TASKS = 200
_NUMBER = re.compile(rf"(?:{PREFIX}-)?([1-9]\d{{0,8}})", re.IGNORECASE)


class OwnTask(BaseModel):
    id: str
    # What people see, as `TIKO-12`; the board keeps the id, which means the same everywhere.
    number: int
    title: str
    description: str = ""
    description_version: int = 1
    status: Status = "todo"
    priority: Priority | None = None
    start: date | None = None
    due: date | None = None
    assignee_id: str | None = None
    assignee_name: str | None = None
    assignee_here: bool = False
    parent: ParentTask | None = None
    author_name: str | None = None
    created_at: str
    updated_at: str
    done_at: str | None = None


class Found(NamedTuple):
    tasks: list[OwnTask]
    # How many match, the ones past the limit too.
    total: int


class Mine(NamedTuple):
    tasks: list[OwnTask]
    total: int
    dated: int


# A task's id and those above it, from the nearest; empty when there is no such task.
Line = Callable[[str], list[str]]


class OwnTaskRepo(Protocol):
    def get_many(self, ids: list[str], words: bool = False) -> dict[str, OwnTask]:
        """Without `words` the descriptions are left out: a board never shows them."""
        ...

    def id_of(self, number: int) -> str | None: ...

    def any(self) -> bool:
        """Whether a number was ever given out in the workspace."""
        ...

    def find(self, words: list[str], number: int | None, done: bool, limit: int) -> Found:
        """Tasks whose title holds every word, or the one with the number; changed last first."""
        ...

    def open_of(self, user_id: str, limit: int) -> Mine:
        """A person's open tasks, the soonest due first, those without a date last."""
        ...

    def under(self, ids: list[str]) -> list[OwnTask]:
        """Tasks right under these, in the order they were made."""
        ...

    def add(
        self, task_id: str, author_id: str, limit: int, check: Callable[[Line], TaskChange]
    ) -> OwnTask:
        """A task with the next number; raises TaskLimit when the workspace keeps `limit`."""
        ...

    def change(self, task_id: str, check: Callable[[OwnTask, Line], TaskChange]) -> OwnTask:
        """Stores the fields set in what `check` returns; two changes at once wait for each
        other, so the rules see what they change. Answers the task as this change left it, never
        as a later one did. TaskNotFound when it is gone."""
        ...


def number_in(text: str) -> int | None:
    """The number in `TIKO-12`, `tiko-12` or `12`."""
    found = _NUMBER.fullmatch(text.strip())
    return int(found.group(1)) if found else None


class OwnTasks:
    def __init__(self, repo: OwnTaskRepo, is_here: Callable[[str], bool]) -> None:
        self.repo = repo
        # Whether this person is in the workspace.
        self._is_here = is_here

    def get(self, task_id: str) -> OwnTask:
        task = self.repo.get_many([task_id], words=True).get(task_id)
        if task is None:
            raise TaskNotFound("This task is not in tiko any more.")
        return task

    def create(self, author_id: str, change: TaskChange, limit: int = MAX_TASKS) -> OwnTask:
        if "title" not in change.model_fields_set:
            raise ValidationFailed("title: a task needs a title")
        self._check_assignee(change)
        task_id = uuid.uuid4().hex

        def check(line: Line) -> TaskChange:
            _check_days(change.start, change.due)
            _check_parent(task_id, change, line)
            return change

        return self.repo.add(task_id, author_id, limit, check)

    def change(
        self, task_id: str, change: TaskChange, description_version: int | None = None
    ) -> OwnTask:
        self._check_assignee(change)
        sent = change.model_fields_set

        def check(task: OwnTask, line: Line) -> TaskChange:
            stale = description_version not in (None, task.description_version)
            if "description" in sent and stale and change.description != task.description:
                raise DescriptionChanged(task.description, task.description_version)
            _check_days(
                change.start if "start" in sent else task.start,
                change.due if "due" in sent else task.due,
            )
            _check_parent(task_id, change, line)
            return change

        return self.repo.change(task_id, check)

    def _check_assignee(self, change: TaskChange) -> None:
        if change.assignee_id is not None and not self._is_here(change.assignee_id):
            raise ValidationFailed("assignee_id: this person is not in the workspace")


def _check_days(start: date | None, due: date | None) -> None:
    if start and due and start > due:
        raise ValidationFailed("start: a task cannot start after it is due")


def _check_parent(task_id: str, change: TaskChange, line: Line) -> None:
    if change.parent is None:
        return
    above = line(change.parent)
    if not above:
        raise ValidationFailed("parent: there is no such task in tiko")
    if task_id in above:
        raise ValidationFailed("parent: a task cannot sit under itself")
