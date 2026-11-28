"""Tasks related to others in their tracker (spec 059): a tracker returns them one level away,
tiko groups, counts and caps them here."""

from typing import Literal

from pydantic import BaseModel

from app.domain.tasks import Task

# A group shows this many tasks; a call brings at most MAX_CALL from the tracker.
MAX_GROUP = 100
MAX_CALL = 500
CHILDREN = "children"
SUBTASKS = "subtasks"
GroupKind = Literal["under", "link"]


class Related(BaseModel):
    """A task one level away from `of`, and how: under it, or by a link of the tracker's."""

    task: Task
    of: str
    group: str
    label: str
    kind: GroupKind
    # The tracker marks the link as one task waiting for the other.
    blocking: bool = False


class Group(BaseModel):
    id: str
    label: str
    kind: GroupKind
    blocking: bool = False
    count: int
    # Shown and brought; the first MAX_GROUP of `count`, in the tracker's order.
    tasks: list[Task]


class TaskGroups(BaseModel):
    of: str
    groups: list[Group]


def group(related: list[Related], keys: list[str]) -> list[TaskGroups]:
    """Groups per asked key, in the asked order; a task related twice the same way counts once."""
    by_key: dict[str, dict[str, Group]] = {key: {} for key in keys}
    seen: set[tuple[str, str, str]] = set()
    for item in related[:MAX_CALL]:
        groups = by_key.get(item.of)
        if groups is None or (item.of, item.group, item.task.key) in seen:
            continue
        seen.add((item.of, item.group, item.task.key))
        found = groups.get(item.group)
        if found is None:
            found = groups[item.group] = Group(
                id=item.group,
                label=item.label,
                kind=item.kind,
                blocking=item.blocking,
                count=0,
                tasks=[],
            )
        found.count += 1
        if len(found.tasks) < MAX_GROUP:
            found.tasks.append(item.task)
    return [
        TaskGroups(of=key, groups=sorted(groups.values(), key=_order))
        for key, groups in by_key.items()
        if groups
    ]


def _order(group: Group) -> tuple[int, str]:
    # Children first, then sub-tasks, then links as the tracker words them.
    rank = {CHILDREN: 0, SUBTASKS: 1}.get(group.id, 2)
    return rank, group.label.lower()
