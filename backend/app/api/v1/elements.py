import re
import uuid
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.api import deps
from app.api.v1 import planning
from app.api.v1.boards import Board, boards_of, editable, shape
from app.api.v1.deps import (
    Key,
    KeyPerson,
    Writable,
    full,
    full_budget,
    search_budget,
    write_budget,
)
from app.api.v1.errors import (
    AMBIGUOUS,
    CONFLICT,
    LOCKED,
    NOT_YOURS,
    RELOAD,
    SAVING,
    TIMERS,
    VOTING,
    refuses,
)
from app.domain.api_gantt import Names, RowOut, gantt_view, tracker_span
from app.domain.api_view import BoardShape, Element
from app.domain.batch import (
    MAX_CARDS,
    MAX_ELEMENTS,
    Applied,
    Arrange,
    Batch,
    CardRef,
    Change,
    GanttCall,
    NewElement,
    NewGantt,
    Watch,
)
from app.domain.boards import (
    BoardDoc,
    BoardName,
    ModuleNode,
    create_board,
    rename_board,
    task_refs,
)
from app.domain.copies import Reason
from app.domain.demo import board_limit
from app.domain.errors import InvalidRef, NotApiElement, NotFound, TaskNotFound, ValidationFailed
from app.domain.gantt_move import GanttMove
from app.domain.gantt_steps import (
    MAX_STEPS,
    BroughtOut,
    BroughtTask,
    Context,
    FieldRule,
    Resolved,
    Step,
)
from app.domain.ports import KnowsRelations, TaskProvider
from app.domain.related_tasks import find_related
from app.domain.sources import SOURCES, route_ref, valid_key
from app.domain.tasks import Task, task_ref

router = APIRouter(prefix="/boards", tags=["writing"], dependencies=[Depends(write_budget)])

# A card named by its tracker outright: CalDAV tasks have neither a short key nor a link, and a
# Todoist id means nothing by itself.
_EXPLICIT = re.compile(rf"^({'|'.join(SOURCES)}):(.+)$")
_RANK = {"new": 0, "indeterminate": 1, "done": 2}


class NewBoard(BaseModel):
    name: BoardName


class AddIn(BaseModel):
    elements: list[NewElement] = Field(min_length=1, max_length=MAX_ELEMENTS)
    # Planned and answered as the real call would be, never written (spec 057).
    dry_run: bool = False


class ChangeIn(BaseModel):
    changes: list[Change] = Field(min_length=1, max_length=MAX_ELEMENTS)
    # Planned and answered as the real call would be, never written (spec 057).
    dry_run: bool = False


class RemoveIn(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=MAX_ELEMENTS)
    # Planned and answered as the real call would be, never written (spec 057).
    dry_run: bool = False


class FrameRef(BaseModel):
    """An existing frame by `id`, or a new one below the board by `title`."""

    id: str | None = Field(default=None, max_length=100)
    title: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def _one(self) -> "FrameRef":
        if (self.id is None) == (self.title is None):
            raise ValueError("give the frame's id or a title for a new one")
        return self


class ArrangeIn(BaseModel):
    cards: list[str] = Field(min_length=1, max_length=MAX_ELEMENTS)
    layout: Literal["grid", "status"] = "grid"
    frame: FrameRef | None = None
    # Cards a row; left out, as many as fit an existing frame's width, or 4.
    columns: int | None = Field(default=None, ge=1, le=20)
    order: Literal["given", "key", "status"] = "given"
    # The frame takes the size of what it holds, smaller or larger.
    fit: bool = False
    # Planned and answered as the real call would be, never written (spec 057).
    dry_run: bool = False


class CopyOut(BaseModel):
    id: str
    saved_at: str
    # Whose call it came before: the person's name, or null once they are gone.
    by: str | None
    # `key`: before an API key changed people's work; `restore`: before a restore.
    reason: Reason
    elements: int


class CopyList(BaseModel):
    copies: list[CopyOut]


class GanttIn(BaseModel):
    id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9-]{1,64}$")
    title: str = Field(default="", max_length=200)
    start: date
    end: date
    scale: Literal["day", "week", "month", "quarter"] = "week"
    x: float | None = Field(default=None, ge=-1_000_000, le=1_000_000)
    y: float | None = Field(default=None, ge=-1_000_000, le=1_000_000)

    @model_validator(mode="after")
    def _placed(self) -> "GanttIn":
        if (self.x is None) != (self.y is None):
            raise ValueError("give x and y together, or neither")
        return self


class StepsIn(BaseModel):
    steps: list[Step] = Field(min_length=1, max_length=MAX_STEPS)
    # Planned and answered as the real call would be, never written (spec 057).
    dry_run: bool = False


class Made(BaseModel):
    step: int
    id: str


class BroughtStep(BroughtOut):
    step: int


class GanttWritten(BaseModel):
    # The rows the steps touched, as read_gantt reads them, in plan order.
    rows: list[RowOut]
    created: list[Made]
    # Rows that follow their task and stayed on its dates when their branch shifted.
    kept: list[str]
    # Rows moved later because they wait for a row the steps moved; they are in `rows` too.
    pushed: list[str] = []
    # What each add_row with bring brought; those rows are in `rows` too.
    brought: list[BroughtStep] = []
    # People's work the call changes or removes; a saved copy holds it.
    overwrote: list[str] = []
    dry_run: bool = False


class MoveIn(BaseModel):
    # Rows to take along, each with everything under it.
    rows: list[str] = Field(min_length=1, max_length=MAX_ELEMENTS)
    # The other Gantt on this board.
    to: str = Field(max_length=100)
    # A row there to put them under; left out, the top level.
    parent: str | None = Field(default=None, max_length=40)
    # A sibling's id there; null for first, left out for last.
    after: str | None = Field(default=None, max_length=40)
    # Planned and answered as the real call would be, never written (spec 057).
    dry_run: bool = False


class LinkOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from")
    to: str


class RowsMoved(BaseModel):
    # The moved rows as the target plan has them, in plan order.
    rows: list[RowOut]
    # Rows that took a new id because the target already had theirs: old id to new.
    renamed: dict[str, str] = {}
    # Links to rows that stayed; they are gone, as two plans share no lines.
    unlinked: list[LinkOut] = []
    overwrote: list[str] = []
    dry_run: bool = False


class Written(BaseModel):
    elements: list[Element]
    # Ids among them that this call made; the others were there already.
    created: list[str]
    # People's elements, arrows and reminders the call changes the words of or removes; when
    # there are any, the real call leaves them in a saved copy.
    overwrote: list[str] = []
    # A dry run: nothing was written, and ids the caller did not give are new on every call.
    dry_run: bool = False


class Removed(BaseModel):
    # What goes, arrows that go with removed elements included; ids gone already are left out.
    removed: list[str]
    overwrote: list[str] = []
    dry_run: bool = False


@router.post(
    "",
    status_code=201,
    responses=refuses("`board_limit`, the person or the workspace holds as many as allowed"),
)
def make_board(body: NewBoard, person: KeyPerson, key: Key, request: Request) -> Board:
    """A new empty board owned by the key's person. A retry after a lost answer may make a
    second board."""
    made = create_board(
        person,
        body.name,
        request.app.state.boards,
        board_limit(
            person.model_copy(update={"role": request.state.workspace_role}),
            request.app.state.board_limit,
        ),
    )
    key = request.app.state.api_keys.add_board(key, made.id)
    return boards_of(person, key, request, made.id)[0]


@router.patch("/{board_id}")
def rename(
    board_id: str, body: NewBoard, _: Writable, person: KeyPerson, key: Key, request: Request
) -> Board:
    """Renames a board the key may change; an editor may, as in the web app."""
    state = request.app.state
    rename_board(person, board_id, body.name, state.boards, state.live)
    return boards_of(person, key, request, board_id)[0]


@router.post("/{board_id}/elements", responses=refuses(CONFLICT, AMBIGUOUS, TIMERS, LOCKED, RELOAD))
def add_elements(board_id: str, body: AddIn, _: Writable, request: Request) -> Written:
    """Adds notes, text, shapes, frames, cards and arrows, all of them or none."""
    adds = [e if e.id else e.model_copy(update={"id": uuid.uuid4().hex}) for e in body.elements]
    cards = _cards(adds, request)
    adds, watches = _reminders(board_id, adds, cards, request)
    batch = Batch(adds=adds, cards=cards, watches=watches, dry=body.dry_run)
    return _write(board_id, batch, request)


@router.patch(
    "/{board_id}/elements", responses=refuses(NOT_YOURS, VOTING, LOCKED, TIMERS, SAVING, RELOAD)
)
def change_elements(board_id: str, body: ChangeIn, _: Writable, request: Request) -> Written:
    """Moves, resizes, restyles, locks and unlocks any element; changes text and reminders the API
    added. A locked element takes no change until `locked: false`, alone or in the same change."""
    _not_past([c.at for c in body.changes])
    return _write(board_id, Batch(changes=body.changes, dry=body.dry_run), request)


@router.post(
    "/{board_id}/elements/remove",
    status_code=204,
    responses={
        200: {"model": Removed, "description": "A dry run: what the call would remove"},
        **refuses(
            NOT_YOURS,
            "`keeps_people_work`, a person's arrow or reminder would go too",
            VOTING,
            LOCKED,
            SAVING,
            RELOAD,
        ),
    },
)
def remove_elements(board_id: str, body: RemoveIn, _: Writable, request: Request) -> Response:
    """Removes elements the API added. One that is gone already counts as removed. A dry run
    answers what would go instead."""
    found = removal(board_id, body, request)
    if body.dry_run:
        return JSONResponse(found.model_dump())
    return Response(status_code=204)


def removal(board_id: str, body: RemoveIn, request: Request) -> Removed:
    applied = _applied(board_id, Batch(removes=body.ids, dry=body.dry_run), request)
    return Removed(removed=applied.removed, overwrote=applied.overwrote, dry_run=body.dry_run)


@router.post("/{board_id}/arrange", responses=refuses(LOCKED, RELOAD))
def arrange(board_id: str, body: ArrangeIn, _: Writable, request: Request) -> Written:
    """Lays the named cards out as a grid or in columns by status, below what is on the board
    or in a frame that grows to hold them, or takes their size with `fit`. Nothing else
    moves."""
    frame_id = body.frame.id if body.frame else None
    new_frame = (uuid.uuid4().hex, body.frame.title) if body.frame and body.frame.title else None
    plan = Arrange(
        cards=body.cards,
        layout=body.layout,
        frame_id=frame_id,
        new_frame=new_frame,
        columns=body.columns,
        order=body.order,
        fit=body.fit,
        statuses=(
            _statuses(board_id, body.cards, request)
            if "status" in (body.layout, body.order)
            else {}
        ),
    )
    return _write(board_id, Batch(arrange=plan, dry=body.dry_run), request)


@router.get("/{board_id}/copies")
def list_copies(board_id: str, _: Writable, request: Request) -> CopyList:
    """Copies of the board tiko saved before a key with full access changed people's work, and
    before each restore, newest first."""
    return copy_list(board_id, request)


@router.post(
    "/{board_id}/copies/{copy_id}/restore",
    status_code=204,
    dependencies=[Depends(full_budget)],
    responses=refuses(VOTING, SAVING, RELOAD),
)
def restore_copy(board_id: str, copy_id: str, _: Writable, request: Request) -> Response:
    """Puts the board back as the copy has it, for everyone at once. The board as it is now is
    saved first, so a restore can be undone the same way. Needs a key with full access."""
    restore(board_id, copy_id, request)
    return Response(status_code=204)


@router.post("/{board_id}/modules", status_code=201, responses=refuses(CONFLICT, RELOAD))
def add_gantt(board_id: str, body: GanttIn, _: Writable, request: Request) -> Written:
    """An empty Gantt on the board, at x/y or below what is there, as the web app adds one."""
    new = NewGantt(id=body.id or uuid.uuid4().hex, **body.model_dump(exclude={"id"}))
    return _write(board_id, Batch(new_gantt=new), request)


@router.patch(
    "/{board_id}/modules/{module_id}", responses=refuses(NOT_YOURS, AMBIGUOUS, SAVING, RELOAD)
)
def change_gantt(
    board_id: str,
    module_id: str,
    body: StepsIn,
    _: Writable,
    person: KeyPerson,
    key: Key,
    request: Request,
) -> GanttWritten:
    """Steps on a Gantt, applied one after another and all or none. A Gantt a key added is its
    own; a person's needs full access. tiko saves the board before every change to a plan."""
    for step in body.steps:
        if step.op in ("add_row", "add_stage", "add_milestone", "link") and step.id is None:
            step.id = uuid.uuid4().hex
    asked = [(i, s.task) for i, s in enumerate(body.steps) if s.task is not None]
    labels = [f"step {i} ({body.steps[i].op}): " for i, _ in asked]
    found = _tasks([ref for _, ref in asked], request, labels) if asked else []
    tasks = {
        index: Resolved(
            key=card.key, source=card.source, span=_span(task), number=task and task.number
        )
        for (index, _), (card, task) in zip(asked, found, strict=True)
    }
    plan = planning.read(person, key, request)

    def usable(items) -> set[str] | None:
        return {i.id for i in items if not i.archived} if plan.enabled else None

    context = Context(
        today=date.today(),
        tasks=tasks,
        fields={
            f.id: FieldRule(type=f.type, options=f.options, tracker=f.kind == "tracker")
            for f in plan.fields
            if not f.archived
        }
        if plan.enabled
        else None,
        types=usable(plan.types),
        people=usable(plan.people),
        brought=_brought(body.steps, tasks, request),
        tracked=_tracked(board_id, module_id, request),
    )
    call = GanttCall(module=module_id, steps=body.steps, context=context)
    batch = Batch(gantt=call, dry=body.dry_run)
    applied = _applied(board_id, batch, request)
    result = applied.gantt
    assert result is not None
    return GanttWritten(
        rows=_rows(result.content, result.touched, request),
        created=[Made(step=i, id=made) for i, made in sorted(result.created.items())],
        kept=result.kept,
        pushed=result.pushed,
        brought=[
            BroughtStep(step=i, **out.model_dump()) for i, out in sorted(result.brought.items())
        ],
        overwrote=applied.overwrote,
        dry_run=body.dry_run,
    )


@router.post("/{board_id}/modules/{module_id}/move", responses=refuses(NOT_YOURS, SAVING, RELOAD))
def move_gantt_rows(
    board_id: str, module_id: str, body: MoveIn, _: Writable, request: Request
) -> RowsMoved:
    """Moves rows to another Gantt on the board, all or none, with stages, values, dates and the
    links among them. Dates stay; the target's range widens to show them, unless it would pass 3
    years. A key changes Gantts it added; a person's need full access. tiko saves the board
    before."""
    placed = {"after": body.after} if "after" in body.model_fields_set else {}
    move = GanttMove(
        module=module_id,
        to=body.to,
        rows=body.rows,
        parent=body.parent,
        tracked=_tracked(board_id, module_id, request),
        tracked_to=_tracked(board_id, body.to, request),
        today=date.today(),
        **placed,
    )
    applied = _applied(board_id, Batch(move=move, dry=body.dry_run), request)
    result = applied.move
    assert result is not None
    return RowsMoved(
        rows=_rows(result.target, result.rows, request),
        renamed=result.renamed,
        unlinked=[LinkOut(from_=u.from_, to=u.to) for u in result.unlinked],
        overwrote=applied.overwrote,
        dry_run=body.dry_run,
    )


def _tracked(board_id: str, module_id: str, request: Request) -> dict[str, tuple[date, date]]:
    """Following rows' tracker dates from the snapshots the board keeps, by row id."""
    record = request.app.state.boards.get(board_id)
    node = next((n for n in (record.doc.nodes if record else []) if n.id == module_id), None)
    if not isinstance(node, ModuleNode) or node.data.kind != "gantt":
        return {}
    tracker = deps.tracker(request)
    rows = [r for r in node.data.content.get("rows", []) if r.get("follow") and r.get("key")]
    refs = {r["id"]: task_ref(r.get("source") or tracker, r["key"]) for r in rows}
    tasks = deps.snapshots(request).get_many(list(set(refs.values())))
    spans = {row_id: _span(tasks[ref]) for row_id, ref in refs.items() if ref in tasks}
    return {row_id: span for row_id, span in spans.items() if span}


def _brought(
    steps: list[Step], tasks: dict[int, Resolved], request: Request
) -> dict[int, list[BroughtTask]]:
    """Each bringing step's related tasks, in landing order: children, the level under them,
    then linked, so a task both under a child and linked lands in its branch. The tracker is
    asked once per tracker and level for all steps."""
    asked = [(i, s, tasks[i]) for i, s in enumerate(steps) if s.bring is not None]
    if not asked:
        return {}
    providers = deps.providers(request)
    for i, _, task in asked:
        if not isinstance(providers.get(task.source), KnowsRelations):
            name = SOURCES[task.source].name
            raise ValidationFailed(f"step {i} (add_row): {name} brings nothing along here")
    search_budget(request)
    links: dict[tuple[str, str], bool] = {}
    for _, step, task in asked:
        wants = any(g.startswith("link:") for g in step.bring or [])
        links[(task.source, task.key)] = links.get((task.source, task.key), False) or wants
    first = find_related(links, providers, deps.snapshots(request))
    out: dict[int, list[BroughtTask]] = {}
    later: dict[int, list[BroughtTask]] = {}
    below: dict[int, list[tuple[str, str]]] = {}
    for i, step, task in asked:
        under: list[BroughtTask] = []
        linked: list[BroughtTask] = []
        for g in first.get((task.source, task.key), []):
            if g.id not in (step.bring or []):
                continue
            for found in g.tasks:
                if g.kind == "under":
                    under.append(_brought_task(found, task.key))
                    continue
                way = "in" if g.id.endswith((":in", "blocked_by")) else "out"
                linked.append(_brought_task(found, task.key, way, g.blocking))
        out[i] = under
        later[i] = linked
        if step.deeper:
            below[i] = [(b.source, b.key) for b in under]
    if below:
        wanted = {ref: False for refs in below.values() for ref in refs}
        second = find_related(wanted, providers, deps.snapshots(request))
        for i, refs in below.items():
            out[i] += [
                _brought_task(found, key)
                for source, key in refs
                for g in second.get((source, key), [])
                if g.kind == "under"
                for found in g.tasks
            ]
    return {i: items + later[i] for i, items in out.items()}


def _brought_task(
    task: Task, of: str, link: Literal["out", "in"] | None = None, line: bool = False
) -> BroughtTask:
    return BroughtTask(
        key=task.key,
        source=task.source,
        of=of,
        link=link,
        line=line,
        id=uuid.uuid4().hex,
        line_id=uuid.uuid4().hex,
        span=_span(task),
    )


def _span(task: Task) -> tuple[date, date] | None:
    tracked = tracker_span(task)
    return (tracked.start, tracked.end) if tracked else None


def _rows(content: dict, touched: list[str], request: Request) -> list[RowOut]:
    tracker = deps.tracker(request)
    refs = [task_ref(r.get("source") or tracker, r["key"]) for r in content["rows"] if r.get("key")]
    tasks = deps.snapshots(request).get_many(refs)
    view = request.app.state.planning.view()
    names = None
    if view.enabled:
        names = Names(
            types={t.id: t.name for t in view.types},
            people={p.id: p.name for p in view.people},
            fields={f.id: f.name for f in view.fields},
            tracker={
                f.id: (f.tracker_field, f.site)
                for f in view.fields
                if f.kind == "tracker" and f.tracker_field
            },
        )
    wanted = set(touched)
    return [r for r in gantt_view(content, tasks, tracker, names).rows if r.id in wanted]


def copy_list(board_id: str, request: Request) -> CopyList:
    found = request.app.state.copies.list(board_id)
    return CopyList(
        copies=[
            CopyOut(
                id=c.id, saved_at=c.saved_at, by=c.by_name, reason=c.reason, elements=c.elements
            )
            for c in found
        ]
    )


def restore(board_id: str, copy_id: str, request: Request) -> None:
    if request.app.state.copies.get(board_id, copy_id) is None:
        raise NotFound("copy not found")
    person = deps.current_person(request)
    request.app.state.live.apply(board_id, Batch(restore=copy_id, by=person.id))


def _write(board_id: str, batch: Batch, request: Request, answer: bool = True) -> Written:
    applied = _applied(board_id, batch, request)
    if not answer:
        return Written(elements=[], created=[])
    return _answer(board_id, applied, request)


def _applied(board_id: str, batch: Batch, request: Request) -> Applied:
    state = request.app.state
    person = deps.current_person(request)
    elements = state.api_elements
    made = elements.of_board(board_id)
    batch.mine = [element_id for element_id, owner in made.items() if owner == person.id]
    batch.full, batch.by = full(request), person.id
    try:
        applied = state.live.apply(board_id, batch)
    except NotApiElement as error:
        if deps_key_full(request):
            raise NotApiElement(
                f"{error.message} Your admin does not let keys change everyone's work now."
            ) from error
        raise
    if batch.dry:
        return applied
    # Rows only for what the board took: a row written ahead would make an element the caller's
    # for a moment, even a person's. A crash between leaves an element counted as a person's.
    now = datetime.now(UTC).isoformat(timespec="seconds")
    elements.add(board_id, applied.created, person.id, now)
    elements.remove(board_id, applied.removed)
    return applied


def deps_key_full(request: Request) -> bool:
    """A key made with full access that the workspace no longer allows."""
    return request.state.api_key.scope == "full" and not full(request)


def _answer(board_id: str, applied: Applied, request: Request) -> Written:
    if applied.planned is None:
        board = shape(board_id, request, refresh=False)
    else:
        # A dry run answers from the board it planned; its new elements read as the caller's.
        doc = BoardDoc.model_validate(applied.planned)
        tracker = deps.tracker(request)
        tasks = deps.snapshots(request).get_many(task_refs(doc, tracker))
        mine = editable(board_id, request, doc) | set(applied.created)
        board = BoardShape(doc, tasks, tracker, mine)
    found = {e.id: e for e in board.elements()}
    ids = list(dict.fromkeys(applied.ids))
    return Written(
        elements=[found[i] for i in ids if i in found],
        created=applied.created,
        overwrote=applied.overwrote,
        dry_run=applied.planned is not None,
    )


def _cards(adds: list[NewElement], request: Request) -> dict[str, CardRef]:
    """Each card's task, asked of its tracker once per tracker; a task that is not there
    stops the whole call."""
    wanted = [(e.id, e.ref) for e in adds if e.kind == "card"]
    if not wanted:
        return {}
    found = _tasks([ref or "" for _, ref in wanted], request)
    return {element_id: card for (element_id, _), (card, _) in zip(wanted, found, strict=True)}


def _tasks(
    refs: list[str], request: Request, labels: list[str] | None = None
) -> list[tuple[CardRef, Task]]:
    """Each ref's task, asked of its tracker once per tracker and kept as a snapshot; a task
    that is not there stops the whole call, named by its label when one is given."""
    if len(refs) > MAX_CARDS:
        raise ValidationFailed(f"At most {MAX_CARDS} tasks a call.")
    search_budget(request)
    providers = deps.providers(request)
    tracker = deps.tracker(request)
    cards = [
        CardRef(source=source, key=key)
        for source, key in (
            _parse(ref, providers, tracker, deps.prefix_choice(request)) for ref in refs
        )
    ]
    snapshots = deps.snapshots(request)
    polled: dict[tuple[str, str], Task] = {}
    for source in {card.source for card in cards}:
        keys = sorted({c.key for c in cards if c.source == source})
        tasks = _read(providers[source], keys)
        missing = [k for k in keys if k not in tasks or tasks[k].state == "not_found"]
        if missing:
            where = ""
            if labels:
                where = next(
                    label
                    for label, card in zip(labels, cards, strict=True)
                    if (card.source, card.key) == (source, missing[0])
                )
            raise TaskNotFound(f"{where}{source} has no task {missing[0]} that you can see.")
        snapshots.put_many(list(tasks.values()))
        polled |= {(source, k): t for k, t in tasks.items()}
    return [(card, polled[(card.source, card.key)]) for card in cards]


def _read(provider: TaskProvider, keys: list[str]) -> dict[str, Task]:
    """The tasks by key. A tracker that paces itself leaves out what it has not read yet: that is
    not a missing task, so it is asked for by itself; a missing one stays out."""
    tasks = {task.key: task for task in provider.poll(keys)}
    for key in keys:
        if key not in tasks:
            with suppress(TaskNotFound):
                # Under the key asked for, whatever the tracker calls it now.
                tasks[key] = provider.resolve(key).model_copy(update={"key": key})
    return tasks


def _not_past(moments: list[datetime | None]) -> None:
    now = datetime.now(UTC)
    if any(at is not None and at <= now for at in moments):
        raise ValidationFailed("A reminder cannot go off in the past.")


def _reminders(
    board_id: str, adds: list[NewElement], cards: dict[str, CardRef], request: Request
) -> tuple[list[NewElement], dict[str, Watch]]:
    """Status reminders find their card, on the board or added in this call, and the status
    to wait on: given, or the task's status now."""
    timers = [e for e in adds if e.kind == "timer"]
    _not_past([e.at for e in timers])
    watching = [e for e in timers if e.at is None]
    if not watching:
        return adds, {}
    tracker = deps.tracker(request)
    record = request.app.state.boards.get(board_id)
    shown = {
        node.id: (node.data.source, node.data.key)
        for node in (record.doc.nodes if record else [])
        if node.type == "task_card"
    }
    shown |= {element_id: (card.source, card.key) for element_id, card in cards.items()}
    placed: dict[str, NewElement] = {}
    watches: dict[str, Watch] = {}
    for element in watching:
        card_id = element.on
        if card_id is None:
            source, key = _parse(
                element.ref or "", deps.providers(request), tracker, deps.prefix_choice(request)
            )
            matches = [i for i, (s, k) in shown.items() if (s or tracker, k) == (source, key)]
            if len(matches) != 1:
                which = "no card" if not matches else "several cards"
                raise ValidationFailed(f"{element.id}: {which} of {key} on the board; give on.")
            card_id = matches[0]
        if card_id not in shown:
            raise ValidationFailed(f"{element.id}: a status reminder sits on a task card.")
        source, key = shown[card_id]
        if element.ref and element.on is not None:
            wanted = _parse(
                element.ref, deps.providers(request), tracker, deps.prefix_choice(request)
            )
            if wanted != (source or tracker, key):
                raise ValidationFailed(f"{element.id}: card {card_id} does not show {element.ref}.")
        status = element.status or _status_now(source or tracker, key, request)
        watches[element.id or ""] = Watch(key=key, source=source, status=status)
        placed[element.id or ""] = element.model_copy(update={"on": card_id})
    return [placed.get(e.id or "", e) for e in adds], watches


def _status_now(source: str, key: str, request: Request) -> str:
    search_budget(request)
    provider = deps.providers(request).get(source)
    if provider is None:
        raise InvalidRef(f"This tiko does not read {source}; give status.")
    found = [t for t in _read(provider, [key]).values() if t.state == "ok"]
    if not found:
        raise TaskNotFound(f"{source} has no task {key} that you can read.")
    deps.snapshots(request).put_many(found)
    return found[0].status_name


def parse_refs(refs: list[str], request: Request) -> list[tuple[str, str]]:
    """Each ref as (tracker, key), as a card's ref is read."""
    providers, tracker = deps.providers(request), deps.tracker(request)
    return [_parse(ref, providers, tracker, deps.prefix_choice(request)) for ref in refs]


def _parse(
    ref: str,
    providers: dict,
    tracker: str,
    chosen: Callable[[str], str | None] | None = None,
) -> tuple[str, str]:
    if match := _EXPLICIT.match(ref.strip()):
        source, key = match.group(1), match.group(2)
        # `linear:ENG-12` names the tracker of a bare key; the workspace is the person's own.
        if source in providers and not valid_key(source, key):
            source, key = route_ref(key, providers, tracker, source=source)
    else:
        source, key = route_ref(ref, providers, tracker, chosen)
    if source not in providers:
        raise InvalidRef(f"This tiko does not read {source}.")
    if not valid_key(source, key):
        raise InvalidRef(f"{ref} is not a {source} task.")
    return source, key


def _statuses(board_id: str, cards: list[str], request: Request) -> dict[str, tuple[int, str]]:
    record = request.app.state.boards.get(board_id)
    if record is None:
        return {}
    tracker = deps.tracker(request)
    refs = {
        node.id: task_ref(node.data.source or tracker, node.data.key)
        for node in record.doc.nodes
        if node.id in cards and node.type == "task_card"
    }
    tasks = deps.snapshots(request).get_many(list(refs.values()))
    return {
        card_id: (_RANK.get(tasks[ref].status_category, 9), tasks[ref].status_name)
        for card_id, ref in refs.items()
        if ref in tasks
    }
