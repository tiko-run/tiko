from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator, BaseModel, Field

from app.api import deps
from app.domain.caldav import MAX_LIST_TASKS, PICKER_TASKS, CalDavSource, FindTasksIn, ListTasks
from app.domain.errors import ValidationFailed
from app.domain.ports import SnapshotRepo, TaskProvider
from app.domain.related_tasks import find_related
from app.domain.relations import MAX_CALL, TaskGroups
from app.domain.sources import SOURCES, resolve_task
from app.domain.support import Works
from app.domain.task_changes import NEEDS, TaskChange, TaskDetails, Title, storable
from app.domain.tasks import MAX_REF, MAX_SEARCH, SOURCE_PATTERN, Task, search_tasks

router = APIRouter(prefix="/tasks", tags=["tasks"])

Snapshots = Annotated[SnapshotRepo, Depends(deps.snapshots)]


class ResolveIn(BaseModel):
    ref: str = Field(max_length=MAX_REF)
    # The tracker a bare key belongs to, picked when two trackers know its prefix.
    source: str | None = Field(default=None, pattern=SOURCE_PATTERN)


class ResolveOut(BaseModel):
    task: Task


class SearchIn(BaseModel):
    jql: str = Field(min_length=1, max_length=2000)
    # 0 asks only for the match count, which also validates the query.
    limit: int = Field(default=50, ge=0, le=MAX_SEARCH)
    # The tracker to ask, when not the instance's: a Linear query or a saved view link.
    source: str | None = Field(default=None, pattern=SOURCE_PATTERN)


class SearchOut(BaseModel):
    tasks: list[Task]
    # None when the tracker gives no count; `more` then says whether more match.
    total: int | None
    # True when `total` is the tracker's estimate, not an exact count.
    estimated: bool = False
    more: bool = False


@router.post("/search")
def search(
    body: SearchIn,
    request: Request,
    snapshots: Annotated[SnapshotRepo, Depends(deps.snapshots)],
) -> SearchOut:
    provider = deps.query_provider(request, body.source)
    found = search_tasks(body.jql, body.limit, provider, snapshots)
    return SearchOut(
        tasks=found.tasks, total=found.total, estimated=found.estimated, more=found.more
    )


class TaskRef(BaseModel):
    key: str = Field(max_length=100)
    source: str = Field(pattern=SOURCE_PATTERN)


class RelationsIn(BaseModel):
    # Tasks as a board names them: a key and the tracker it is from.
    tasks: list[TaskRef] = Field(min_length=1, max_length=MAX_CALL)
    links: bool = False


class RelationsOut(BaseModel):
    # Per tracker, the tasks that have related ones, with their groups.
    sources: dict[str, list[TaskGroups]]


@router.post("/relations")
def relations(
    body: RelationsIn,
    providers: Annotated[dict[str, TaskProvider], Depends(deps.providers)],
    snapshots: Annotated[SnapshotRepo, Depends(deps.snapshots)],
) -> RelationsOut:
    """Tasks one level away from the given ones, grouped (spec 059); a tracker that knows no
    relations answers none. The tasks join the snapshots, so brought rows refresh with the poll."""
    asked = {(ref.source, ref.key): body.links for ref in body.tasks}
    out: dict[str, list[TaskGroups]] = {}
    for (source, key), groups in find_related(asked, providers, snapshots).items():
        out.setdefault(source, []).append(TaskGroups(of=key, groups=groups))
    return RelationsOut(sources=out)


@router.post("/resolve")
def resolve(
    body: ResolveIn,
    providers: Annotated[dict[str, TaskProvider], Depends(deps.providers)],
    tracker: Annotated[str, Depends(deps.tracker)],
    snapshots: Annotated[SnapshotRepo, Depends(deps.snapshots)],
    chosen: Annotated[Callable[[str], str | None], Depends(deps.prefix_choice)],
) -> ResolveOut:
    task = resolve_task(body.ref, providers, tracker, snapshots, chosen, body.source)
    return ResolveOut(task=task)


@router.post("/caldav")
def caldav_tasks(
    body: FindTasksIn,
    caldav: Annotated[CalDavSource, Depends(deps.caldav_source)],
    snapshots: Annotated[SnapshotRepo, Depends(deps.snapshots)],
) -> ListTasks:
    """The person's tasks matching a search, to pick cards from."""
    found = caldav.find_tasks(body.query, body.list_id, body.done, body.limit)
    snapshots.put_many(found.tasks)
    return found


class FindIn(BaseModel):
    source: str = Field(pattern=SOURCE_PATTERN)
    # Words of the title, or a number such as TIKO-12; empty: the ones changed last.
    query: Annotated[str, AfterValidator(storable)] = Field(default="", max_length=200)
    done: bool = False
    limit: int = Field(default=PICKER_TASKS, ge=1, le=MAX_LIST_TASKS)


@router.post("/find")
def find_tasks(body: FindIn, request: Request, snapshots: Snapshots) -> ListTasks:
    """Tasks by words of the title, to pick cards from."""
    finder = deps.title_finder(request, body.source)
    found = finder.find_tasks(body.query, None, body.done, body.limit)
    snapshots.put_many(found.tasks)
    return found


class CreateIn(BaseModel):
    source: str = Field(pattern=SOURCE_PATTERN)
    title: Title


class NamedTask(BaseModel):
    source: str = Field(pattern=SOURCE_PATTERN)
    key: Annotated[str, AfterValidator(storable)] = Field(max_length=100)


class ChangeIn(NamedTask):
    change: TaskChange
    # The version of the description the person had before them.
    description_version: int | None = None


def _may(source: str, *capabilities: str) -> None:
    """The sheet decides what is written where, so a page asks for nothing it was not offered."""
    found = SOURCES.get(source)
    for name in capabilities:
        if found is None or not isinstance(getattr(found.support, name), Works):
            raise ValidationFailed(f"source: tiko does not write this to {source}")


@router.post("/create", status_code=201)
def create_task(body: CreateIn, request: Request) -> ResolveOut:
    _may(body.source, "create")
    return ResolveOut(task=deps.writer(request, body.source).create(TaskChange(title=body.title)))


@router.post("/details")
def task_details(body: NamedTask, request: Request) -> TaskDetails:
    """The task with its description, for the card that edits it."""
    return deps.writer(request, body.source).details(body.key)


@router.patch("/change")
def change_task(body: ChangeIn, request: Request) -> TaskDetails:
    _may(body.source, *{NEEDS[name] for name in body.change.model_fields_set})
    writer = deps.writer(request, body.source)
    return writer.change(body.key, body.change, body.description_version)
