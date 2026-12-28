from typing import Annotated, Literal

from pydantic import BaseModel, Field

# A tracker, `jira`, or one of its projects, `jira:DEV`.
Group = Annotated[str, Field(min_length=1, max_length=300)]


class CalendarContent(BaseModel):
    """How the calendar shows the board's tasks; the tasks themselves are never stored in it.
    Mirrored in frontend/src/modules/calendar/schema.ts."""

    view: Literal["day", "week", "month"] = "month"
    dueOnly: bool = False
    hideDone: bool = False
    off: list[Group] = Field(default=[], max_length=200)


def task_keys(_content: CalendarContent) -> set[tuple[str | None, str]]:
    """None: the board's cards and Gantts already ask for every task the calendar draws."""
    return set()
