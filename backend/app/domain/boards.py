import re
from datetime import date, datetime, timedelta
from typing import Annotated, Any, Literal, NamedTuple

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.domain.accounts import Person
from app.domain.errors import BoardLimit, Forbidden, NotFound, ValidationFailed
from app.domain.members import BoardRole, ShareRole, effective_role, granted_role
from app.domain.modules import KIND_PATTERN, module_keys, validate_module
from app.domain.ports import BoardRepo, LiveBoards, SnapshotRepo
from app.domain.sources import valid_key
from app.domain.tasks import SOURCE_PATTERN, Task, task_ref
from app.domain.welcome import WELCOME_NAME, welcome_doc

MAX_NODES = 2000
CARD = "task_card"
# What a card was called before trackers could be mixed. A tab left open over the upgrade and
# a script written for the old API still send it.
LEGACY_CARD = "jira_card"

# How long a deleted board waits in the trash before it is gone for good.
TRASH_DAYS = 30

BOARD_NAME_MAX = 100
BoardName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=BOARD_NAME_MAX)
]


class _Strict(BaseModel):
    # xyflow adds transient fields (selected, dragging, measured); they are not part of the doc.
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)


REACTIONS = ("like", "love", "party", "laugh", "think", "dislike")
REACTION_KEY = "reaction:"
MAX_REACTING = 1000


def _not_null(value: Any) -> Any:
    # A default is not validated, so only an explicit null lands here.
    if value is None:
        raise ValueError("leave the field out instead of sending null")
    return value


def absent_or(kind: Any) -> Any:
    """A field a doc may leave out, never null: a board saved before the field stays as it was."""
    return Annotated[kind | None, BeforeValidator(_not_null, json_schema_input_type=kind)]


LOCK_KEY = "lock"
GROUP_KEY = "group"
GroupId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9-]{1,64}$")]

# The same words as the element's `text`, with marks (spec 068); shown only while they agree.
MARKDOWN_MAX = 10_000


class _Lockable(_Strict):
    # The id of the person who locked the element in place; anyone who may edit unlocks it.
    lock: absent_or(Annotated[str, Field(min_length=1, max_length=100)]) = None


class _Groupable(_Strict):
    # Elements with the same id are selected and moved together; what can live in a frame.
    group: absent_or(GroupId) = None


class _Reactable(_Lockable):
    """An element people react to: `reaction:<person id>` holds that person's emoji.

    A key per person, so two people reacting at once never write the same key of the live doc.
    """

    model_config = ConfigDict(extra="allow", allow_inf_nan=False)

    @model_validator(mode="after")
    def _reactions(self) -> "_Reactable":
        extra = self.__pydantic_extra__ or {}
        for key in list(extra):
            if not key.startswith(REACTION_KEY):
                # Unknown fields are ignored here as on every other element.
                del extra[key]
                continue
            emoji = extra[key]
            person = key.removeprefix(REACTION_KEY)
            if not (
                re.fullmatch(r"[A-Za-z0-9_-]{1,64}", person)
                and isinstance(emoji, list)
                and emoji
                # Strings first: a list or an object inside would break the set below.
                and all(isinstance(e, str) for e in emoji)
                and len(set(emoji)) == len(emoji)
                and all(e in REACTIONS for e in emoji)
            ):
                raise ValueError("invalid reaction")
        if len(extra) > MAX_REACTING:
            raise ValueError("too many reactions")
        return self


class Position(_Strict):
    x: float
    y: float


class TaskCardData(_Groupable, _Reactable):
    key: str
    # The tracker of `key`; absent on cards saved before trackers could be mixed.
    source: str | None = Field(default=None, pattern=SOURCE_PATTERN)
    collapsed: bool = False

    @model_validator(mode="after")
    def _key(self) -> "TaskCardData":
        if not valid_key(self.source, self.key):
            raise ValueError("invalid issue key")
        return self


FrameFill = Literal["none", "yellow", "orange", "pink", "violet", "blue", "green"]
Opacity = Annotated[int, Field(ge=10, le=100, multiple_of=5)]
TextSize = Literal["small", "medium", "large"]
# Pixels at 100% zoom; it wins over `size`. A sticky note shrinks below it to fit its text.
FontSize = Annotated[int, Field(ge=8, le=144)]
TextAlign = Literal["left", "center", "right"]
TextValign = Literal["top", "middle", "bottom"]
# Degrees clockwise; a turned element is drawn around its center.
Rotation = Annotated[int, Field(ge=-180, le=180)]


class FrameData(_Lockable):
    title: str = Field(default="", max_length=200)
    color: absent_or(FrameFill) = None
    opacity: absent_or(Opacity) = None
    # What is inside is not drawn, for anyone; it is still in the document.
    hidden: absent_or(bool) = None


Markdown = Annotated[str, Field(max_length=MARKDOWN_MAX)]


class StickyData(_Groupable, _Reactable):
    text: str = Field(default="", max_length=5000)
    markdown: absent_or(Markdown) = None
    color: str = Field(default="yellow", max_length=20)
    opacity: absent_or(Opacity) = None
    bold: absent_or(bool) = None
    font: absent_or(FontSize) = None
    align: absent_or(TextAlign) = None
    valign: absent_or(TextValign) = None
    rotation: absent_or(Rotation) = None
    # A pile: a drag takes a new empty note off it.
    stack: absent_or(bool) = None


ShapeKind = Literal[
    "rectangle",
    "rounded",
    "ellipse",
    "rhombus",
    "triangle",
    "parallelogram",
    "hexagon",
    "cylinder",
]


class ShapeData(_Groupable, _Lockable):
    shape: ShapeKind
    text: str = Field(default="", max_length=500)
    markdown: absent_or(Markdown) = None
    color: Literal["none", "surface", "yellow", "orange", "pink", "violet", "blue", "green"] = (
        "none"
    )
    opacity: absent_or(Opacity) = None
    stroke: absent_or(Literal[1, 1.5, 3]) = None
    dash: absent_or(bool) = None
    bold: absent_or(bool) = None
    size: absent_or(TextSize) = None
    font: absent_or(FontSize) = None
    align: absent_or(TextAlign) = None
    valign: absent_or(TextValign) = None
    rotation: absent_or(Rotation) = None


class TextData(_Groupable, _Lockable):
    text: str = Field(default="", max_length=5000)
    markdown: absent_or(Markdown) = None
    opacity: absent_or(Opacity) = None
    bold: absent_or(bool) = None
    size: absent_or(TextSize) = None
    font: absent_or(FontSize) = None
    align: absent_or(TextAlign) = None
    valign: absent_or(TextValign) = None
    rotation: absent_or(Rotation) = None


CodeLanguage = Literal[
    "plain",
    "bash",
    "c",
    "csharp",
    "cpp",
    "css",
    "dockerfile",
    "go",
    "graphql",
    "hcl",
    "html",
    "java",
    "javascript",
    "json",
    "kotlin",
    "markdown",
    "php",
    "powershell",
    "python",
    "ruby",
    "rust",
    "sql",
    "swift",
    "toml",
    "tsx",
    "typescript",
    "xml",
    "yaml",
]


class CodeData(_Groupable, _Lockable):
    # Shown in place of the first line when the block is folded.
    title: absent_or(Annotated[str, Field(max_length=200)]) = None
    text: str = Field(default="", max_length=10_000)
    language: CodeLanguage = "plain"
    collapsed: absent_or(bool) = None
    # Line numbers shown in the gutter.
    numbered: absent_or(bool) = None
    # Marked lines, counted from 1; the web app moves them with their lines on an edit.
    marked: absent_or(
        Annotated[list[Annotated[int, Field(ge=1, le=10_000)]], Field(max_length=500)]
    ) = None


FileId = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]
PictureSide = Annotated[int, Field(ge=1, le=100_000)]


class ImageData(_Groupable, _Lockable):
    # Absent while the picture uploads: the board shows a placeholder of its size until then.
    file: absent_or(FileId) = None
    # The picture's own size and average colour, known before its bytes arrive.
    w: PictureSide
    h: PictureSide
    color: str = Field(pattern=r"^#[0-9a-f]{6}$")
    rotation: absent_or(Rotation) = None
    # A GIF or animated WebP, which plays where it may.
    moving: absent_or(bool) = None
    # When an upload started, so others can tell one that never finished from one on its way.
    since: absent_or(AwareDatetime) = None
    # The built-in sticker it is, by emoji code: it is in the panel already, so it is not saved.
    sticker: absent_or(Annotated[str, Field(pattern=r"^[0-9a-f_]{1,40}$")]) = None


class ModuleData(_Lockable):
    kind: str = Field(pattern=KIND_PATTERN)
    title: str | None = Field(default=None, max_length=200)
    content: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _content(self) -> "ModuleData":
        self.content = validate_module(self.kind, self.content)
        return self


class _NodeBase(_Strict):
    id: str = Field(min_length=1, max_length=100)
    position: Position
    width: float | None = None
    height: float | None = None
    parentId: str | None = Field(default=None, max_length=100)  # noqa: N815 - mirrors xyflow


class TaskCardNode(_NodeBase):
    type: Literal["task_card"]
    data: TaskCardData


class FrameNode(_NodeBase):
    type: Literal["frame"]
    data: FrameData


class StickyNode(_NodeBase):
    type: Literal["sticky"]
    data: StickyData


class ShapeNode(_NodeBase):
    type: Literal["shape"]
    data: ShapeData


class TextNode(_NodeBase):
    type: Literal["text"]
    data: TextData


class CodeNode(_NodeBase):
    type: Literal["code"]
    data: CodeData


class ImageNode(_NodeBase):
    type: Literal["image"]
    data: ImageData


class ModuleNode(_NodeBase):
    type: Literal["module"]
    data: ModuleData


class AnchorData(_Strict):
    pass


class AnchorNode(_NodeBase):
    """The free end of an arrow that points somewhere instead of at an element."""

    type: Literal["anchor"]
    data: AnchorData = Field(default_factory=AnchorData)


class TimerWatch(_Strict):
    key: str
    source: str | None = Field(default=None, pattern=SOURCE_PATTERN)
    status: str = Field(max_length=200)
    changedTo: str | None = Field(default=None, max_length=200)  # noqa: N815

    @model_validator(mode="after")
    def _key(self) -> "TimerWatch":
        if not valid_key(self.source, self.key):
            raise ValueError("invalid issue key")
        return self


class TimerData(_Strict):
    note: str = Field(default="", max_length=500)
    dueAt: AwareDatetime | None = None  # noqa: N815 - mirrors the frontend
    snoozedUntil: AwareDatetime | None = None  # noqa: N815
    repeat: Literal["daily", "weekdays", "weekly"] | None = None
    watch: TimerWatch | None = None
    done: bool = False


class TimerNode(_NodeBase):
    """A reminder; its parent, when set, is the element it is attached to."""

    type: Literal["timer"]
    data: TimerData


Node = Annotated[
    TaskCardNode
    | FrameNode
    | StickyNode
    | ShapeNode
    | TextNode
    | CodeNode
    | ImageNode
    | ModuleNode
    | AnchorNode
    | TimerNode,
    Field(discriminator="type"),
]


def image_files(doc: "BoardDoc") -> set[str]:
    """Ids of the stored pictures the board shows."""
    return {n.data.file for n in doc.nodes if isinstance(n, ImageNode) and n.data.file}


LABEL_MAX = 500
ShapeFill = Literal["surface", "yellow", "orange", "pink", "violet", "blue", "green"]


class EdgeLabel(_Strict):
    text: Annotated[str, StringConstraints(min_length=1, max_length=LABEL_MAX)]
    # A share of the arrow's length from its start; absent is the middle.
    at: absent_or(Annotated[float, Field(ge=0, le=1)]) = None
    color: absent_or(ShapeFill) = None
    size: absent_or(TextSize) = None

    @model_validator(mode="after")
    def _words(self) -> "EdgeLabel":
        if not self.text.strip():
            raise ValueError("an arrow label needs text")
        return self


class EdgeData(_Strict):
    label: absent_or(EdgeLabel) = None


class Edge(_Strict):
    id: str = Field(min_length=1, max_length=100)
    source: str = Field(max_length=100)
    target: str = Field(max_length=100)
    sourceHandle: str | None = Field(default=None, max_length=100)  # noqa: N815
    targetHandle: str | None = Field(default=None, max_length=100)  # noqa: N815
    data: absent_or(EdgeData) = None


class Viewport(_Strict):
    x: float = 0
    y: float = 0
    zoom: float = 1


class BoardDoc(_Strict):
    nodes: list[Node] = Field(default_factory=list, max_length=MAX_NODES)
    edges: list[Edge] = Field(default_factory=list, max_length=MAX_NODES * 2)
    viewport: Viewport = Field(default_factory=Viewport)

    @model_validator(mode="before")
    @classmethod
    def _legacy_cards(cls, value: Any) -> Any:
        if not isinstance(value, dict) or not isinstance(value.get("nodes"), list):
            return value
        nodes = [
            {**node, "type": CARD}
            if isinstance(node, dict) and node.get("type") == LEGACY_CARD
            else node
            for node in value["nodes"]
        ]
        return {**value, "nodes": nodes}


class BoardOwner(BaseModel):
    id: str
    name: str


class BoardSummary(BaseModel):
    id: str
    name: str
    created_at: str
    updated_at: str
    my_role: BoardRole
    owner: BoardOwner | None
    # Anyone with the board's public link can view it.
    public: bool = False
    # The board version its preview follows; None for a board with nothing on it.
    preview: int | None = None
    # The person's own star and folder.
    starred: bool = False
    folder_id: str | None = None


class BoardRow(BaseModel):
    """A board as storage sees it for one person, before roles are worked out."""

    id: str
    name: str
    created_at: str
    updated_at: str
    member_role: BoardRole | None
    everyone_role: ShareRole | None
    owner_id: str | None
    owner_name: str | None
    public: bool = False
    preview: int | None = None
    starred: bool = False
    folder_id: str | None = None


class TrashRow(BaseModel):
    id: str
    name: str
    deleted_at: str
    owner_id: str | None
    owner_name: str | None
    deleted_by_id: str | None
    deleted_by_name: str | None


class TrashedBoard(BaseModel):
    id: str
    name: str
    owner: BoardOwner | None
    deleted_at: str
    # None once the person who deleted it has no account any more.
    deleted_by: BoardOwner | None
    purge_at: str


class BoardRecord(BaseModel):
    id: str
    name: str
    updated_at: str
    version: int
    doc: BoardDoc


class BoardView(BoardSummary):
    version: int
    # Plain dict so optional xyflow fields stay absent instead of coming back as null.
    doc: dict[str, Any]
    # By ref, `source:key`.
    tasks: dict[str, Task]
    # The tracker of a card that names none.
    default_source: str


def check_doc(doc: BoardDoc) -> None:
    """Rules the schema cannot express: references and xyflow's parent-before-child order."""
    seen: dict[str, str] = {}
    for node in doc.nodes:
        if node.id in seen:
            raise ValidationFailed(f"duplicate node id {node.id}")
        if node.parentId is not None and node.type == "timer":
            if seen.get(node.parentId) in (None, "anchor", "timer"):
                raise ValidationFailed(f"timer {node.id} must follow the element it is attached to")
        elif node.parentId is not None:
            if node.type in ("frame", "module"):
                raise ValidationFailed(f"{node.type}s cannot be nested")
            if seen.get(node.parentId) != "frame":
                raise ValidationFailed(f"node {node.id} must follow its parent frame")
        seen[node.id] = node.type
    edge_ids: set[str] = set()
    for edge in doc.edges:
        if edge.id in edge_ids:
            raise ValidationFailed(f"duplicate edge id {edge.id}")
        edge_ids.add(edge.id)
        if edge.source not in seen or edge.target not in seen:
            raise ValidationFailed(f"edge {edge.id} points at a missing node")


def task_refs(doc: BoardDoc, default_source: str) -> list[str]:
    """Refs of every live task on the board: cards and tasks inside modules. A task that
    names no source belongs to `default_source`, the tracker the instance is set to."""
    tasks: set[tuple[str | None, str]] = set()
    for node in doc.nodes:
        if isinstance(node, TaskCardNode):
            tasks.add((node.data.source, node.data.key))
        elif isinstance(node, ModuleNode):
            tasks |= module_keys(node.data.kind, node.data.content)
    return sorted({task_ref(source or default_source, key) for source, key in tasks})


def stage_refs(doc: BoardDoc) -> tuple[set[str], set[str], set[str]]:
    """Stage type, person and field ids the board's Gantts use in stages, columns and filters."""
    types: set[str] = set()
    people: set[str] = set()
    fields: set[str] = set()
    for node in doc.nodes:
        if isinstance(node, ModuleNode) and node.data.kind == "gantt":
            content = node.data.content
            fields.update(content.get("columns") or [])
            # A guest sees the names in the filter chips too.
            for key, values in (content.get("filters") or {}).items():
                if key == "person":
                    people.update(values)
                elif key != "status":
                    fields.add(key)
            for row in node.data.content.get("rows", []):
                for stage in row.get("stages") or []:
                    # An empty type is "No stage", not a type Planning should know.
                    if stage["type"]:
                        types.add(stage["type"])
                    people.update(stage.get("people", []))
    return types, people, fields


def drawn_refs(doc: BoardDoc) -> tuple[set[str], set[str], set[str]]:
    """Stage type and person ids of the stages the board's Gantts draw, and the field ids they
    show as columns: what a reader of the plan sees, without saved filters."""
    types: set[str] = set()
    people: set[str] = set()
    fields: set[str] = set()
    for node in doc.nodes:
        if not (isinstance(node, ModuleNode) and node.data.kind == "gantt"):
            continue
        fields.update(node.data.content.get("columns") or [])
        rows = node.data.content.get("rows", [])
        # A parent keeps stages from before it had children; they are not drawn.
        parents = {row.get("parent") for row in rows}
        for row in rows:
            if row.get("id") in parents:
                continue
            for stage in row.get("stages") or []:
                types.add(stage["type"])
                people.update(stage.get("people", []))
    return types, people, fields


class PlannedStage(NamedTuple):
    person: str
    row: str
    type: str
    start: str
    end: str


def planned_stages(doc: BoardDoc) -> list[PlannedStage]:
    """One entry per person on each drawn stage of the board's Gantts, for the workload index."""
    out: list[PlannedStage] = []
    for node in doc.nodes:
        if not (isinstance(node, ModuleNode) and node.data.kind == "gantt"):
            continue
        rows = node.data.content.get("rows", [])
        # A parent keeps stages from before it had children; they are not drawn.
        parents = {row.get("parent") for row in rows}
        for row in rows:
            if row.get("id") in parents:
                continue
            title = row.get("title") or row.get("key") or ""
            for stage in row.get("stages") or []:
                # Work that is over keeps nobody busy.
                if stage.get("done"):
                    continue
                for person in stage.get("people", []):
                    out.append(
                        PlannedStage(person, title, stage["type"], stage["start"], stage["end"])
                    )
    return out


def working_ranges(doc: BoardDoc) -> tuple[tuple[date, date], ...]:
    """Date ranges of the board's Gantts that count working days, for the days off a guest needs."""
    return tuple(
        (
            date.fromisoformat(node.data.content["start"]),
            date.fromisoformat(node.data.content["end"]),
        )
        for node in doc.nodes
        if isinstance(node, ModuleNode)
        and node.data.kind == "gantt"
        and node.data.content.get("workingDays")
    )


def _summary(row: BoardRow, role: BoardRole) -> BoardSummary:
    owner = BoardOwner(id=row.owner_id, name=row.owner_name or "") if row.owner_id else None
    return BoardSummary(
        id=row.id,
        name=row.name,
        created_at=row.created_at,
        updated_at=row.updated_at,
        my_role=role,
        owner=owner,
        public=row.public,
        preview=row.preview,
        starred=row.starred,
        folder_id=row.folder_id,
    )


def list_boards(
    person: Person, boards: BoardRepo, now: datetime
) -> tuple[list[BoardSummary], list[BoardSummary]]:
    """The person's boards by last change, and for admins every other board.

    A person gets their own welcome board on their first read.
    """
    doc = BoardDoc.model_validate(welcome_doc(now, person.demo_expires_at is not None))
    boards.create_welcome(person.id, WELCOME_NAME, doc)
    mine: list[BoardSummary] = []
    others: list[BoardSummary] = []
    for row in boards.listing(person.id, others=person.role == "admin"):
        role = effective_role(person, row.member_role, row.everyone_role)
        if role is None:
            continue
        # Admins act as owner everywhere; boards nobody shared with them sit apart.
        shared = granted_role(row.member_role, row.everyone_role) is not None
        (mine if shared else others).append(_summary(row, role))
    return mine, others


def summary(person: Person, board_id: str, boards: BoardRepo) -> BoardSummary:
    rows = boards.listing(person.id, board_id)
    if not rows:
        raise NotFound("board not found")
    row = rows[0]
    role = effective_role(person, row.member_role, row.everyone_role)
    if role is None:
        raise NotFound("board not found")
    return _summary(row, role)


def create_board(
    person: Person, name: str, boards: BoardRepo, limit: int | None = None
) -> BoardSummary:
    """Raises BoardLimit when the person already owns `limit` boards."""
    board_id = boards.create(name, BoardDoc(), person.id, limit)
    if board_id is None:
        raise BoardLimit(f"An account here holds {limit} boards. Delete one to make another.")
    return summary(person, board_id, boards)


def duplicate_board(
    person: Person, board_id: str, boards: BoardRepo, limit: int | None = None
) -> BoardSummary:
    """A copy of the board's content owned by the person, with no members or public link."""
    record = boards.get(board_id)
    if record is None:
        raise NotFound("board not found")
    name = f"Copy of {record.name}"[:BOARD_NAME_MAX].rstrip()
    copy_id = boards.create(name, record.doc, person.id, limit)
    if copy_id is None:
        raise BoardLimit(f"An account here holds {limit} boards. Delete one to make another.")
    return summary(person, copy_id, boards)


def get_board(
    person: Person,
    role: BoardRole,
    board_id: str,
    boards: BoardRepo,
    snapshots: SnapshotRepo,
    default_source: str,
) -> BoardView:
    record = boards.get(board_id)
    if record is None:
        raise NotFound("board not found")
    tasks = snapshots.get_many(task_refs(record.doc, default_source))
    info = summary(person, board_id, boards)
    return BoardView(
        **info.model_dump(exclude={"my_role"}),
        my_role=role,
        version=record.version,
        doc=record.doc.model_dump(exclude_none=True),
        tasks=tasks,
        default_source=default_source,
    )


def rename_board(
    person: Person, board_id: str, name: str, boards: BoardRepo, live: LiveBoards
) -> BoardSummary:
    boards.rename(board_id, name)
    # The name is not in the live document: guests read it again when their socket closes.
    live.end_public(board_id)
    return summary(person, board_id, boards)


def delete_board(person: Person, board_id: str, boards: BoardRepo, live: LiveBoards) -> None:
    """Moves the board to the trash; it is closed for everyone until restored."""
    boards.delete(board_id, person.id)
    live.recheck_board(board_id)
    live.end_public(board_id)


def _person(person_id: str | None, name: str | None) -> BoardOwner | None:
    return BoardOwner(id=person_id, name=name or "") if person_id else None


def _trashed(row: TrashRow) -> TrashedBoard:
    purge = datetime.fromisoformat(row.deleted_at) + timedelta(days=TRASH_DAYS)
    return TrashedBoard(
        id=row.id,
        name=row.name,
        owner=_person(row.owner_id, row.owner_name),
        deleted_at=row.deleted_at,
        deleted_by=_person(row.deleted_by_id, row.deleted_by_name),
        purge_at=purge.isoformat(timespec="seconds"),
    )


def list_trash(person: Person, boards: BoardRepo) -> list[TrashedBoard]:
    """The person's trashed boards; a workspace admin sees the whole workspace's trash."""
    rows = boards.trash(None if person.role == "admin" else person.id)
    return [_trashed(row) for row in rows]


def _in_trash(person: Person, board_id: str, boards: BoardRepo) -> TrashRow:
    rows = boards.trash(None if person.role == "admin" else person.id, board_id)
    if not rows:
        raise NotFound("board not found")
    return rows[0]


def restore_board(person: Person, board_id: str, boards: BoardRepo) -> None:
    _in_trash(person, board_id, boards)
    if not boards.restore(board_id):
        raise NotFound("board not found")


def delete_forever(person: Person, board_id: str, boards: BoardRepo) -> None:
    if _in_trash(person, board_id, boards).owner_id != person.id:
        raise Forbidden("Only the board's owner can delete it for good.")
    if not boards.purge(board_id):
        raise NotFound("board not found")


def purge_trash(boards: BoardRepo, now: datetime) -> int:
    """Deletes for good every board in the trash for TRASH_DAYS or longer."""
    return boards.purge_trashed((now - timedelta(days=TRASH_DAYS)).isoformat())


def save_board(board_id: str, version: int, doc: BoardDoc, live: LiveBoards) -> int:
    check_doc(doc)
    return live.put(board_id, version, doc)
