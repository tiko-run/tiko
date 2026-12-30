"""A person's own reminders on every board they can edit (spec 074)."""

from datetime import UTC, datetime
from typing import Any, Literal, NamedTuple

from pydantic import AwareDatetime, BaseModel

from app.domain.accounts import Person
from app.domain.batch import Batch, ReminderMark
from app.domain.boards import BoardDoc, TimerNode, TimerWatch
from app.domain.members import role_on
from app.domain.ports import LiveBoards, MemberRepo, ReminderRepo

# What a reminder attaches to; a frame only contains it (`attach.ts`).
HOLDERS = {"task_card", "sticky", "shape", "text", "code", "image", "module"}
_NAMES = ("key", "kind", "title")


class IndexedReminder(NamedTuple):
    id: str
    note: str
    due_at: datetime | None
    snoozed_until: datetime | None
    repeat: str | None
    done: bool
    watch: dict[str, Any] | None
    holder: dict[str, Any] | None


class ReminderBoard(BaseModel):
    id: str
    name: str


class ReminderHolder(BaseModel):
    type: str
    # Only what names it: the key of a card, the kind and title of a module.
    data: dict[str, str]


class MyReminder(BaseModel):
    board: ReminderBoard
    id: str
    note: str
    at: AwareDatetime
    due_at: AwareDatetime
    snoozed_until: AwareDatetime | None
    repeat: str | None
    watch: TimerWatch | None
    holder: ReminderHolder | None


class MarkedReminders(BaseModel):
    changed: list[str]
    # Left as they are: deleted meanwhile, or changed by somebody.
    skipped: dict[str, Literal["gone", "changed"]]


class MyReminders(BaseModel):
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


class Reminders:
    def __init__(self, repo: ReminderRepo, members: MemberRepo, live: LiveBoards) -> None:
        self._repo = repo
        self._members = members
        self._live = live

    def mark(self, person: Person, board_id: str, marks: list[ReminderMark]) -> MarkedReminders:
        applied = self._live.apply(board_id, Batch(marks=marks, by=person.id))
        return MarkedReminders(changed=applied.marked, skipped=applied.skipped)

    def mine(
        self, person: Person, until: datetime, limit: int, left: str | None = None
    ) -> MyReminders:
        """`left` is the board the person comes from: what it holds unsaved is saved first."""
        if left and role_on(self._members, person, left):
            self._live.settle(left)
        return self._repo.for_person(person, datetime.now(UTC), until, limit)
