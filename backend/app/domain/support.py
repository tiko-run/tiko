"""What tiko does with a tracker's tasks, answered once per tracker (spec 073).

A new capability is a field of `Support` without a default, so every tracker has to answer it
before the app starts.
"""

from dataclasses import dataclass, fields
from typing import Literal


@dataclass(frozen=True)
class Works:
    # A limit worth knowing, such as "from the milestone"; shown in the guide.
    note: str = ""


@dataclass(frozen=True)
class Search(Works):
    """Many tasks at once: by a query in the tracker's terms, or by words of the title."""

    by: Literal["query", "titles"] = "query"


@dataclass(frozen=True)
class NotYet:
    """The tracker allows it, tiko does not do it yet."""

    issue: int

    def __post_init__(self) -> None:
        if self.issue < 1:
            raise ValueError("NotYet needs the number of a public issue")


@dataclass(frozen=True)
class No:
    """The tracker has no such thing, or tiko decided against it. Work nobody got to is a
    `NotYet`."""

    # Shown in the guide.
    reason: str

    def __post_init__(self) -> None:
        if not self.reason.strip():
            raise ValueError("No needs a reason people can read")


Answer = Works | NotYet | No


@dataclass(frozen=True, kw_only=True)
class Support:
    # Many tasks at once.
    search: Search | NotYet | No
    # A bare key like `ENG-12` finds its tracker by its project or team.
    prefixes: Answer
    assignee: Answer
    # The person's own open tasks, for My day.
    mine: Answer
    priority: Answer
    # Chips in the mini-card.
    labels: Answer
    # Dates for the Gantt and the calendar.
    start: Answer
    due: Answer
    # Tasks under a task, and tasks linked to it, brought into a Gantt.
    children: Answer
    links: Answer
    # The tracker's own fields as Gantt columns.
    fields: Answer
    # A guest of a public link sees the task in full, not only its key.
    guests: Answer
    # A new task from tiko, and changes of one, each written back at once.
    create: Answer
    write_text: Answer
    write_status: Answer
    write_dates: Answer
    write_priority: Answer
    write_assignee: Answer
    write_parent: Answer

    def __post_init__(self) -> None:
        for field in fields(self):
            answer = getattr(self, field.name)
            if not isinstance(answer, Answer):
                raise TypeError(f"{field.name}: answer with Works, NotYet or No")
            if isinstance(answer, Works) and isinstance(answer, Search) != (field.name == "search"):
                raise TypeError(f"{field.name}: Search is the answer of `search` and only of it")
