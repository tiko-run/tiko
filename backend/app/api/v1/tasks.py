from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, model_validator

from app.api import deps
from app.api.v1.deps import read_budget, search_budget
from app.api.v1.elements import parse_refs
from app.api.v1.errors import AMBIGUOUS, refuses
from app.domain.batch import MAX_CARDS
from app.domain.caldav import MAX_LIST_TASKS, PICKER_TASKS
from app.domain.errors import JiraNotConfigured, ValidationFailed
from app.domain.related_tasks import find_related
from app.domain.sources import SOURCES
from app.domain.tasks import MAX_SEARCH, Task, search_tasks

router = APIRouter(
    prefix="/tasks", tags=["tasks"], dependencies=[Depends(read_budget), Depends(search_budget)]
)


class SearchIn(BaseModel):
    source: Literal[tuple(SOURCES)]
    # JQL for Jira and Linear (or a Linear view link); a Todoist filter; words of the title for
    # CalDAV and tiko's own tasks; quoted words for the demo tasks.
    query: str = Field(default="", max_length=2000)
    # CalDAV and tiko only: include done tasks.
    done: bool = False
    # 50 by default, 20 for CalDAV and tiko, as their task pickers show.
    limit: int | None = Field(default=None, ge=1, le=MAX_SEARCH)

    @model_validator(mode="after")
    def _limits(self) -> "SearchIn":
        titles = SOURCES[self.source].search_by == "titles"
        if self.limit is None:
            self.limit = PICKER_TASKS if titles else 50
        if titles and self.limit > MAX_LIST_TASKS:
            raise ValueError(
                f"{SOURCES[self.source].name} returns at most {MAX_LIST_TASKS} tasks a call"
            )
        return self


class FoundTask(BaseModel):
    source: str
    key: str
    # What people call one of tiko's own tasks, such as TIKO-12; its key is an id.
    number: str | None = None
    title: str
    status: str
    assignee: str | None
    due: date | None
    url: str
    fetched_at: str


class SearchOut(BaseModel):
    tasks: list[FoundTask]
    # Linear gives no count past a page: then `total` counts what came back and `more` is true.
    total: int
    # True when `total` is the tracker's estimate, not an exact count.
    estimated: bool = False
    more: bool = False


def _found(task: Task) -> FoundTask:
    return FoundTask(
        source=task.source,
        key=task.key,
        number=task.number,
        title=task.summary,
        status=task.status_name,
        assignee=task.assignee_name,
        due=task.due,
        url=task.url,
        fetched_at=task.fetched_at,
    )


@router.post("/search")
def search(body: SearchIn, request: Request) -> SearchOut:
    """Tasks of one tracker, with the person's own credentials."""
    snapshots = deps.snapshots(request)
    source = SOURCES[body.source]
    if source.search_by is None:
        raise ValidationFailed(f"{source.name} has no search here: add a card by its key or link.")
    if source.search_by == "titles":
        finder = deps.title_finder(request, body.source)
        found = finder.find_tasks(body.query, None, body.done, body.limit)
        snapshots.put_many(found.tasks)
        return SearchOut(tasks=[_found(t) for t in found.tasks], total=found.total)
    providers = deps.providers(request)
    if body.source not in providers:
        raise JiraNotConfigured("This tiko does not read Jira.")
    if not body.query.strip():
        raise ValidationFailed("query: enter a query")
    result = search_tasks(body.query, body.limit, providers[body.source], snapshots)
    return SearchOut(
        tasks=[_found(t) for t in result.tasks],
        total=len(result.tasks) if result.total is None else result.total,
        estimated=result.estimated,
        more=result.more,
    )


class RelationsIn(BaseModel):
    # Keys or links, as a card or an add_row names its task.
    tasks: list[str] = Field(min_length=1, max_length=MAX_CARDS)


class RelatedGroup(BaseModel):
    # Pass to add_row's bring: `children`, `subtasks`, `link:<type id>:out|in`, `link:blocks`.
    id: str
    label: str
    # `under`: lands under the task; `link`: right after it, at its level.
    kind: Literal["under", "link"]
    # Brought with a dependency line: the tracker marks one task waiting for the other.
    blocking: bool
    # All the tracker has in the group; `tasks` holds the first 100.
    count: int
    tasks: list[FoundTask]


class TaskRelations(BaseModel):
    source: str
    key: str
    groups: list[RelatedGroup]


class RelationsOut(BaseModel):
    tasks: list[TaskRelations]


@router.post("/relations", responses=refuses(AMBIGUOUS))
def relations(body: RelationsIn, request: Request) -> RelationsOut:
    """Tasks under and linked to the given ones in their tracker, by group, one level away; a
    tracker that knows no relations answers no groups."""
    asked = list(dict.fromkeys(parse_refs(body.tasks, request)))
    found = find_related(
        dict.fromkeys(asked, True), deps.providers(request), deps.snapshots(request)
    )
    return RelationsOut(
        tasks=[
            TaskRelations(
                source=source,
                key=key,
                groups=[
                    RelatedGroup(
                        id=g.id,
                        label=g.label,
                        kind=g.kind,
                        blocking=g.blocking,
                        count=g.count,
                        tasks=[_found(t) for t in g.tasks],
                    )
                    for g in found.get((source, key), [])
                ],
            )
            for source, key in asked
        ]
    )
