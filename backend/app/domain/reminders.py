"""A person's own reminders on every board they can edit (spec 074)."""

import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Literal, NamedTuple

from pydantic import AwareDatetime, BaseModel

from app.domain.accounts import Person
from app.domain.batch import Batch, ReminderFire, ReminderMark
from app.domain.boards import BoardDoc, TimerNode, TimerWatch
from app.domain.errors import DomainError
from app.domain.members import role_on
from app.domain.ports import LiveBoards, MemberRepo, ReminderRepo
from app.domain.tasks import Task, task_ref

log = logging.getLogger(__name__)

# What a reminder attaches to; a frame only contains it (`attach.ts`).
HOLDERS = {"task_card", "sticky", "shape", "text", "code", "image", "module"}
_NAMES = ("key", "source", "kind", "title")


class IndexedReminder(NamedTuple):
    id: str
    note: str
    due_at: datetime | None
    snoozed_until: datetime | None
    repeat: str | None
    done: bool
    watch: dict[str, Any] | None
    holder: dict[str, Any] | None


class WaitingReminder(NamedTuple):
    board_id: str
    id: str
    watch: TimerWatch


class ReminderBoard(BaseModel):
    id: str
    name: str


class ReminderHolder(BaseModel):
    type: str
    # Only what names it: the key and tracker of a card, the kind and title of a
    # module.
    data: dict[str, str]


class MyReminder(BaseModel):
    board: ReminderBoard
    id: str
    note: str
    at: AwareDatetime
    # Empty for one that is only put off to a moment.
    due_at: AwareDatetime | None
    snoozed_until: AwareDatetime | None
    repeat: str | None
    watch: TimerWatch | None
    holder: ReminderHolder | None


class MarkedReminders(BaseModel):
    changed: list[str]
    # Left as they are: deleted meanwhile, or changed by somebody.
    skipped: dict[str, Literal["gone", "changed"]]


class MyReminders(BaseModel):
    # Whose list it is: a tab may outlive its account.
    person: str
    # The latest first.
    fired: list[MyReminder]
    fired_total: int
    # The soonest first.
    today: list[MyReminder]
    today_total: int
    # How many still wait for a status.
    watching: int


def board_reminders(doc: BoardDoc) -> list[IndexedReminder]:
    timers = [node for node in doc.nodes if isinstance(node, TimerNode)]
    if not timers:
        return []
    by_id = {node.id: node for node in doc.nodes}
    out = []
    for node in timers:
        parent = by_id.get(node.parentId) if node.parentId else None
        holder = None
        if parent is not None and parent.type in HOLDERS:
            named = {name: getattr(parent.data, name, None) for name in _NAMES}
            holder = {"type": parent.type, "data": {k: v for k, v in named.items() if v}}
        data = node.data
        out.append(
            IndexedReminder(
                id=node.id,
                note=data.note,
                due_at=data.dueAt,
                snoozed_until=data.snoozedUntil,
                repeat=data.repeat,
                done=data.done,
                watch=data.watch.model_dump(exclude_none=True) if data.watch else None,
                holder=holder,
            )
        )
    return out


def moved_to(waited: str, task: Task | None) -> str | None:
    """The status a task went to from the one waited on, as `movedTo` in the web app says it."""
    if task is None or task.state != "ok" or not task.status_name:
        return None
    return task.status_name if task.status_name != waited else None


class Reminders:
    def __init__(self, repo: ReminderRepo, members: MemberRepo, live: LiveBoards) -> None:
        self._repo = repo
        self._members = members
        self._live = live

    def mark(self, person: Person, board_id: str, marks: list[ReminderMark]) -> MarkedReminders:
        applied = self._live.apply(board_id, Batch(marks=marks, by=person.id))
        return MarkedReminders(changed=applied.marked, skipped=applied.skipped)

    def check(
        self, person: Person, default_source: str, read: Callable[[list[str]], dict[str, Task]]
    ) -> int:
        """Sets off the person's reminders whose task left the status they wait on; `read` gives
        tasks by ref as this person sees them. Answers how many went off."""
        waiting = [
            (r, task_ref(r.watch.source or default_source, r.watch.key))
            for r in self._repo.waiting(person)
        ]
        if not waiting:
            return 0
        tasks = read(list(dict.fromkeys(ref for _, ref in waiting)))
        now = datetime.now(UTC)
        by_board: dict[str, list[ReminderFire]] = {}
        for reminder, ref in waiting:
            watch = reminder.watch
            changed_to = moved_to(watch.status, tasks.get(ref))
            if changed_to is None:
                continue
            by_board.setdefault(reminder.board_id, []).append(
                ReminderFire(
                    id=reminder.id,
                    key=watch.key,
                    source=watch.source,
                    status=watch.status,
                    changed_to=changed_to[:200],
                    at=now,
                )
            )
        fired = 0
        for board_id, fires in by_board.items():
            # The trackers took their time to answer: the right to edit may be gone by now.
            if role_on(self._members, person, board_id) not in ("owner", "editor"):
                continue
            try:
                applied = self._live.apply(board_id, Batch(fires=fires, by=person.id))
            except DomainError as error:
                # The board went or moved on under it; the next check tries again.
                log.info("reminders of board %s did not go off: %s", board_id, error.code)
                continue
            fired += len(applied.marked)
        return fired

    def mine(
        self, person: Person, until: datetime, limit: int, left: str | None = None
    ) -> MyReminders:
        """`left` is the board the person comes from: what it holds unsaved is saved first."""
        if left and role_on(self._members, person, left):
            self._live.settle(left)
        return self._repo.for_person(person, datetime.now(UTC), until, limit)
