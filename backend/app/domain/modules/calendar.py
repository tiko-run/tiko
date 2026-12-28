from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.domain.sources import valid_key
from app.domain.tasks import SOURCE_PATTERN

# A tracker, `jira`, or one of its projects, `jira:DEV`.
Group = Annotated[str, Field(min_length=1, max_length=300)]
TaskRef = Annotated[str, Field(min_length=1, max_length=400)]


class CalendarTask(BaseModel):
    key: str
    source: str = Field(pattern=SOURCE_PATTERN)

    @model_validator(mode="after")
    def _key(self) -> Self:
        if not valid_key(self.source, self.key):
            raise ValueError("invalid issue key")
        return self


class PlannedDays(BaseModel):
    start: date
    end: date

    @model_validator(mode="after")
    def _order(self) -> Self:
        if self.end < self.start:
            raise ValueError("ends before it starts")
        return self


class CalendarContent(BaseModel):
    """How the calendar shows the board's tasks, and the tasks added to it without a card.
    Mirrored in frontend/src/modules/calendar/schema.ts."""

    view: Literal["day", "week", "month"] = "month"
    dueOnly: bool = False
    hideDone: bool = False
    off: list[Group] = Field(default=[], max_length=200)
    tasks: list[CalendarTask] = Field(default=[], max_length=500)
    # Days set on the calendar, by task ref such as `jira:DEV-1`; they win over the tracker's
    # dates here and are never written to it.
    plan: dict[TaskRef, PlannedDays] = Field(default={}, max_length=500)


def task_keys(content: CalendarContent) -> set[tuple[str | None, str]]:
    """Only its own: the tasks of cards and Gantts are asked for with them."""
    return {(task.source, task.key) for task in content.tasks}
