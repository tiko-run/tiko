"""What a person writes into a task, for any tracker that takes changes."""

from datetime import date
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.domain.tasks import Task

MAX_TITLE = 500
MAX_DESCRIPTION = 20_000

Status = Literal["todo", "doing", "done"]
Priority = Literal["high", "medium", "low"]


def storable(text: str) -> str:
    """Refuses what the database cannot keep: a NUL and half of a surrogate pair."""
    if "\0" in text or not text.isprintable() and any("\ud800" <= c <= "\udfff" for c in text):
        raise ValueError("holds characters that cannot be stored")
    return text


def _one_line(text: str) -> str:
    return " ".join(storable(text).split())


Title = Annotated[
    str,
    AfterValidator(_one_line),
    StringConstraints(min_length=1, max_length=MAX_TITLE),
]


class TaskChange(BaseModel):
    """Only the fields that were sent change; null empties one that may be empty."""

    model_config = ConfigDict(extra="forbid")

    title: Title = ""
    description: Annotated[str, AfterValidator(storable)] = Field(
        default="", max_length=MAX_DESCRIPTION
    )
    status: Status = "todo"
    priority: Priority | None = None
    start: date | None = None
    due: date | None = None
    assignee_id: str | None = Field(default=None, pattern=r"^[\w-]{1,64}$")
    # The key of a task of the same tracker.
    parent: str | None = Field(default=None, pattern=r"^[\w-]{1,64}$")


# The capability of the support sheet each field needs.
NEEDS = {
    "title": "write_text",
    "description": "write_text",
    "status": "write_status",
    "priority": "write_priority",
    "start": "write_dates",
    "due": "write_dates",
    "assignee_id": "write_assignee",
    "parent": "write_parent",
}


class ParentTask(BaseModel):
    key: str
    number: str
    title: str


class TaskDetails(BaseModel):
    """A task with what only its editor shows; a guest never gets this."""

    task: Task
    description: str
    # Sent back with a new description, so nobody writes over words they have not seen.
    description_version: int
    status: Status
    priority: Priority | None
    assignee_id: str | None
    # False once the assignee left the workspace.
    assignee_here: bool
    parent: ParentTask | None
    author_name: str | None
    created_at: str
    done_at: str | None
