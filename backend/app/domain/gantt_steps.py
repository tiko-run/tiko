"""Steps an API key takes on a Gantt plan (spec 056), applied to its content one by one.

`apply` is pure: given the plan and what the route resolved (tasks, Planning ids, today), it
returns the plan the steps leave, or raises naming the step. After every step it runs the clean-up
the web app runs on every change (`GanttModule.tsx`: detachEdited, fitLeaves, syncDone), and the
module's own validation.
"""

import re
from datetime import date, timedelta
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.domain.errors import ValidationFailed
from app.domain.gantt_bring import Brought, Make, land
from app.domain.modules import validate_module
from app.domain.modules.gantt import (
    MAX_REASON,
    MAX_ROWS,
    MAX_STAGE_PEOPLE,
    MAX_VALUES,
    FieldId,
    ItemId,
    Title,
    Value,
)
from app.domain.tasks import MAX_REF

# `date` is also a step's field: a milestone's day.
date_ = date
MAX_STEPS = 200
NEW_DAYS = 6
MAX_BRING = 10

Op = Literal[
    "add_row",
    "update_row",
    "move_row",
    "remove_row",
    "set_range",
    "add_stage",
    "update_stage",
    "remove_stage",
    "add_milestone",
    "update_milestone",
    "remove_milestone",
    "link",
    "unlink",
]
_FIELDS: dict[str, set[str]] = {
    "add_row": {
        "id",
        "title",
        "task",
        "parent",
        "after",
        "start",
        "end",
        "follow",
        "done",
        "bring",
        "deeper",
    },
    "update_row": {"id", "title", "task", "start", "end", "shift", "follow", "done", "values"},
    "move_row": {"id", "parent", "after"},
    "remove_row": {"id", "branch"},
    "set_range": {"start", "end", "scale"},
    "add_stage": {"id", "row", "type", "start", "end", "people"},
    "update_stage": {"id", "type", "start", "end", "people", "done", "flag"},
    "remove_stage": {"id"},
    "add_milestone": {"id", "date", "title"},
    "update_milestone": {"id", "date", "title"},
    "remove_milestone": {"id"},
    "link": {"id", "from_", "to"},
    "unlink": {"from_", "to"},
}
_NEEDS: dict[str, set[str]] = {
    "add_row": set(),
    "update_row": {"id"},
    "move_row": {"id"},
    "remove_row": {"id"},
    "set_range": set(),
    "add_stage": {"row", "type", "start", "end"},
    "update_stage": {"id"},
    "remove_stage": {"id"},
    "add_milestone": {"date"},
    "update_milestone": {"id"},
    "remove_milestone": {"id"},
    "link": {"from_", "to"},
    "unlink": {"from_", "to"},
}


# A cell of a number field: digits, an optional sign and decimal point, as typed.
_NUMBER = re.compile(r"^-?[0-9]+(\.[0-9]+)?$")


class FlagIn(BaseModel):
    """A stage's risk or blocker; the reason is trimmed, an empty one means none."""

    model_config = ConfigDict(extra="forbid")

    kind: Literal["risk", "blocker"]
    reason: str | None = None

    @model_validator(mode="after")
    def _trim(self) -> "FlagIn":
        self.reason = (self.reason or "").strip() or None
        if self.reason and len(self.reason) > MAX_REASON:
            raise ValueError(f"reason is over {MAX_REASON} characters")
        return self

    def stored(self) -> dict[str, str]:
        return {"kind": self.kind, **({"reason": self.reason} if self.reason else {})}


class Step(BaseModel):
    """One step: an `op` and the fields that op takes."""

    op: Op
    id: ItemId | None = None
    title: Title | None = None
    # A task by key or link; the route resolves it to `Resolved` before the plan.
    task: str | None = Field(default=None, max_length=MAX_REF)
    parent: str | None = Field(default=None, max_length=40)
    # A sibling to land after; null for first under the parent, left out for last.
    after: str | None = Field(default=None, max_length=40)
    start: date_ | None = None
    end: date_ | None = None
    shift: int | None = Field(default=None, ge=-1096, le=1096)
    follow: bool | None = None
    done: bool | None = None
    # A stage's risk or blocker; null clears it.
    flag: FlagIn | None = None
    # Field id to its value; null clears it.
    values: dict[FieldId, Value | None] | None = Field(default=None, max_length=MAX_VALUES)
    branch: bool | None = None
    scale: Literal["day", "week", "month", "quarter"] | None = None
    # A stage's row, type (from read_planning) and people.
    row: str | None = Field(default=None, max_length=40)
    type: str | None = Field(default=None, max_length=40)
    people: list[Annotated[str, Field(max_length=40)]] | None = Field(
        default=None, max_length=MAX_STAGE_PEOPLE
    )
    # A milestone's day.
    date: date_ | None = None
    # A link: `to` waits for `from`.
    from_: str | None = Field(default=None, alias="from", max_length=40)
    to: str | None = Field(default=None, max_length=40)
    # A task row's related tasks to bring along, by group id from read_relations (spec 059),
    # and one more level under the brought ones.
    bring: list[Annotated[str, Field(min_length=1, max_length=100)]] | None = Field(
        default=None, min_length=1, max_length=MAX_BRING
    )
    deeper: bool | None = None

    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)

    @model_validator(mode="after")
    def _fits(self) -> "Step":
        given = self.model_fields_set - {"op"}
        extra = given - _FIELDS[self.op]
        if extra:
            raise ValueError(f"{self.op} takes no {', '.join(sorted(extra))}")
        # A required field given as null is as good as missing.
        missing = {name for name in _NEEDS[self.op] if getattr(self, name) is None}
        if missing:
            raise ValueError(f"{self.op} needs {', '.join(sorted(missing))}")
        if self.op == "add_row" and (self.title is None) == (self.task is None):
            raise ValueError("add_row takes a title or a task")
        if self.bring is not None and self.task is None:
            raise ValueError("bring takes a task row")
        if self.deeper and self.bring is None:
            raise ValueError("deeper takes bring")
        if self.op == "set_range" and not given:
            raise ValueError("set_range needs start, end or scale")
        return self


class Resolved(BaseModel):
    """A step's task as the tracker answered: its key, tracker and dates, if it has any."""

    key: str
    source: str
    span: tuple[date, date] | None = None
    # What people call it, when the key is an id.
    number: str | None = None


class BroughtTask(Brought):
    """A related task the route found for a step, with the ids its row and line take, made by
    the route so a retry or a dry run gives the same rows."""

    id: str
    line_id: str
    span: tuple[date, date] | None = None


class BroughtOut(BaseModel):
    # Rows the step brought, and rows of this call it moved under their parent.
    rows: list[str]
    moved: list[str]
    lines: int
    # Left out: already planned elsewhere, too deep, or past the row limit.
    already: int
    deep: int
    full: int


class FieldRule(BaseModel):
    """What a cell of a field may hold, as Planning says (spec 061)."""

    type: str = "text"
    options: list[str] = []
    # A tracker field's cells show the tracker's value and take none from here.
    tracker: bool = False

    def fits(self, value: str) -> bool:
        """Whether a cell may take the value; board documents keep any string as it came."""
        if self.tracker:
            return False
        if self.type == "number":
            return bool(_NUMBER.match(value))
        return value in self.options if self.type == "list" else True

    def takes(self) -> str:
        if self.tracker:
            return "nothing: it shows what the tracker says"
        if self.type == "number":
            return "a number, such as 3 or 2.5"
        return "one of: " + ", ".join(self.options) if self.type == "list" else "text"


class Context(BaseModel):
    """What the route resolved for the steps; it crosses to the room's process with them."""

    today: date
    # By step index.
    tasks: dict[int, Resolved] = {}
    # Ids this key may use anew; None when Planning is off. A field id maps to its rule.
    fields: dict[str, FieldRule] | None = None
    types: set[str] | None = None
    people: set[str] | None = None
    # By step index, in landing order.
    brought: dict[int, list[BroughtTask]] = {}
    # By row id, the dates the tracker holds for a following row's task, as the web app draws
    # them; the plan takes them before the steps, so a push sees the bars people see.
    tracked: dict[str, tuple[date, date]] = {}


class Result(BaseModel):
    # Normalized as the board stores it.
    content: dict[str, Any]
    # Rows the steps touched, in plan order at the end.
    touched: list[str]
    # Step index to the id it made.
    created: dict[int, str]
    # Following rows a shift left on their tracker.
    kept: list[str]
    # Rows moved later because they wait for a row the steps moved, in plan order.
    pushed: list[str] = []
    # By step index, what an add_row with bring brought.
    brought: dict[int, BroughtOut] = {}


class Failed(Exception):
    """A plan refuses a change; the message says why."""


def _days(value: str) -> date:
    return date.fromisoformat(value)


def _iso(value: date) -> str:
    return value.isoformat()


def _branch_spans(rows: list[dict[str, Any]]) -> dict[str, tuple[date, date]]:
    """Every row's bar: its own dates and everything under it."""
    out = {r["id"]: (_days(r["start"]), _days(r["end"])) for r in rows}
    # A subtree follows its row, so walking back finishes a child before its parent takes it in.
    for r in reversed(rows):
        parent = r.get("parent")
        if parent in out:
            up, own = out[parent], out[r["id"]]
            out[parent] = (min(up[0], own[0]), max(up[1], own[1]))
    return out


class Plan:
    def __init__(self, content: dict[str, Any], context: Context):
        self.content = {**content, "rows": [dict(r) for r in content.get("rows", [])]}
        self.content["links"] = list(content.get("links", []))
        self.context = context
        self._follow()
        self.touched: set[str] = set()
        self.created: dict[int, str] = {}
        self.kept: list[str] = []
        self.pushed: set[str] = set()
        self.brought: dict[int, BroughtOut] = {}
        # Rows this call made, by add_row or a bring: a later bring may still nest them.
        self.made_rows: set[str] = set()

    def _follow(self) -> None:
        """The web app's followTracker: a following leaf without stages takes its task's dates."""
        parents = self._parents()
        for i, row in enumerate(self.rows):
            span = self.context.tracked.get(row["id"])
            if span and row.get("follow") and row["id"] not in parents and not row.get("stages"):
                self.rows[i] = {**row, "start": _iso(span[0]), "end": _iso(span[1])}

    @property
    def rows(self) -> list[dict[str, Any]]:
        return self.content["rows"]

    def _index(self, row_id: str, what: str = "row") -> int:
        for i, row in enumerate(self.rows):
            if row["id"] == row_id:
                return i
        raise Failed(f"{what} {row_id} not found")

    def depths(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for row in self.rows:
            parent = row.get("parent")
            out[row["id"]] = out.get(parent, -1) + 1 if parent else 0
        return out

    def _end(self, index: int) -> int:
        """Index just past the last descendant of rows[index]."""
        depth = self.depths()
        base = depth[self.rows[index]["id"]]
        end = index + 1
        while end < len(self.rows) and depth[self.rows[end]["id"]] > base:
            end += 1
        return end

    def _parents(self) -> set[str]:
        return {r["parent"] for r in self.rows if r.get("parent")}

    def place(self, block: list[dict[str, Any]], parent: str | None, after: Any) -> None:
        """Puts a block (a row and its subtree) under `parent`: after a sibling, first (None) or
        last (...); a collapsed parent opens, as in the web app."""
        head = dict(block[0])
        head.pop("parent", None)
        if parent is not None:
            head["parent"] = parent
            at_parent = self._index(parent, "parent")
            if self.rows[at_parent].get("collapsed"):
                self.rows[at_parent] = {**self.rows[at_parent], "collapsed": False}
        block = [head, *block[1:]]
        if after is ...:
            at = self._end(self._index(parent, "parent")) if parent else len(self.rows)
        elif after is None:
            at = self._index(parent, "parent") + 1 if parent else 0
        else:
            sibling = self._index(after, "sibling")
            if self.rows[sibling].get("parent") != parent:
                raise Failed(f"row {after} is not under {parent or 'the top level'}")
            at = self._end(sibling)
        self.rows[at:at] = block

    def block(self, row_id: str) -> list[dict[str, Any]]:
        start = self._index(row_id)
        end = self._end(start)
        block = self.rows[start:end]
        del self.rows[start:end]
        return block

    def planned(self, key: str, source: str | None) -> str | None:
        for row in self.rows:
            if row.get("key") != key:
                continue
            if not source or not row.get("source") or row["source"] == source:
                return row["id"]
        return None

    def _new_span(self) -> tuple[date, date]:
        start, end = _days(self.content["start"]), _days(self.content["end"])
        today = self.context.today
        first = today if start <= today <= end else start
        return first, first + timedelta(days=NEW_DAYS)

    def add_row(self, index: int, step: Step) -> None:
        if len(self.rows) >= MAX_ROWS:
            raise Failed(f"a plan holds at most {MAX_ROWS} rows")
        if step.id is None:
            raise Failed("add_row needs an id")
        if any(r["id"] == step.id for r in self.rows):
            raise Failed(f"row {step.id} already exists")
        row: dict[str, Any] = {"id": step.id, "title": step.title or ""}
        task = self.context.tasks.get(index) if step.task is not None else None
        if step.task is not None:
            if task is None:
                raise Failed(f"task {step.task} not found")
            existing = self.planned(task.key, task.source)
            if existing:
                raise Failed(f"{task.number or task.key} is already in this plan as row {existing}")
            if step.done is not None:
                raise Failed("a task row takes done from its tracker")
            row.update(key=task.key, source=task.source)
            follow = step.follow is not False
            if follow and (step.start or step.end):
                raise Failed("a task row follows its tracker's dates; set follow: false first")
            if follow:
                row["follow"] = True
        elif step.follow:
            raise Failed("only a task row follows a tracker")
        span = task.span if task and row.get("follow") and task.span else self._new_span()
        start, end = step.start or span[0], step.end or span[1]
        row.update(start=_iso(start), end=_iso(end))
        if step.done:
            row["done"] = True
        self.place([row], step.parent, step.after if "after" in step.model_fields_set else ...)
        self.created[index] = step.id
        self.made_rows.add(step.id)
        self.touched.add(step.id)
        if step.bring is not None:
            self._bring(index)

    def _bring(self, index: int) -> None:
        items = self.context.brought.get(index, [])

        def row(item: Brought) -> dict[str, Any]:
            assert isinstance(item, BroughtTask)
            start, end = item.span or self._new_span()
            return {
                "id": item.id,
                "title": "",
                "key": item.key,
                "source": item.source,
                "follow": True,
                "start": _iso(start),
                "end": _iso(end),
            }

        def line_id(item: Brought) -> str:
            assert isinstance(item, BroughtTask)
            return item.line_id

        out = land(self.content, list(items), self.made_rows, Make(row=row, link_id=line_id))
        self.content = out.content
        self.made_rows.update(out.added)
        self.touched.update(out.added + out.moved)
        self.brought[index] = BroughtOut(
            rows=out.added,
            moved=out.moved,
            lines=out.lines,
            already=out.already,
            deep=out.deep,
            full=out.full,
        )

    def update_row(self, index: int, step: Step) -> None:
        assert step.id is not None
        at = self._index(step.id)
        row = dict(self.rows[at])
        parent = row["id"] in self._parents()
        leaf_stages = bool(row.get("stages")) and not parent
        following = bool(row.get("follow")) and not parent
        given = step.model_fields_set
        if "title" in given:
            if row.get("key"):
                raise Failed("a task row reads its title from the tracker")
            row["title"] = step.title or ""
        if "task" in given:
            task = self.context.tasks.get(index)
            if row.get("key"):
                raise Failed(f"row {step.id} already plans {row['key']}")
            if task is None:
                raise Failed(f"task {step.task} not found")
            existing = self.planned(task.key, task.source)
            if existing:
                raise Failed(f"{task.number or task.key} is already in this plan as row {existing}")
            row.update(key=task.key, source=task.source, follow=True)
            row.pop("done", None)
            following = not parent
            if task.span and following and not row.get("stages"):
                row.update(start=_iso(task.span[0]), end=_iso(task.span[1]))
        if "follow" in given:
            if not row.get("key"):
                raise Failed("only a task row follows a tracker")
            if step.follow and row.get("stages"):
                raise Failed("a row cut into stages keeps its own dates")
            if step.follow:
                row["follow"] = True
            else:
                row.pop("follow", None)
            following = bool(step.follow) and not parent
        if "done" in given:
            if row.get("key"):
                raise Failed("a task row takes done from its tracker")
            if parent:
                raise Failed("a parent's progress comes from its rows; tick them instead")
            if row.get("stages"):
                raise Failed("a row with stages is done when its stages are")
            if step.done:
                row["done"] = True
            else:
                row.pop("done", None)
        if step.start is not None or step.end is not None:
            if following:
                raise Failed("this row follows its tracker's dates; set follow: false first")
            if leaf_stages:
                raise Failed("this row spans its stages; use shift or change the stages")
            start = step.start or _days(row["start"])
            end = step.end or _days(row["end"])
            if parent:
                inner = self.rows[at + 1 : self._end(at)]
                start = min([start, *(_days(r["start"]) for r in inner)])
                end = max([end, *(_days(r["end"]) for r in inner)])
            row.update(start=_iso(start), end=_iso(end))
        if "values" in given and step.values:
            self._values(row, step.values)
        self.rows[at] = row
        self.touched.add(row["id"])
        if step.shift:
            self._shift(at, step.shift)

    def _values(self, row: dict[str, Any], values: dict[str, str | None]) -> None:
        known = self.context.fields
        if known is None:
            raise Failed("Planning is off, so rows have no fields")
        shown = set(self.content.get("columns") or [])
        out = dict(row.get("values") or {})
        for field_id, value in values.items():
            if field_id not in known:
                raise Failed(f"field {field_id} not found")
            if field_id not in shown:
                raise Failed(f"field {field_id} is not a column of this plan")
            rule = known[field_id]
            if value is None:
                out.pop(field_id, None)
            elif not rule.fits(value):
                raise Failed(f"field {field_id} takes {rule.takes()}")
            else:
                out[field_id] = value
        if out:
            row["values"] = out
        else:
            row.pop("values", None)

    def _shift(self, at: int, days: int) -> None:
        parents = self._parents()
        moved = timedelta(days=days)
        for i in range(at, self._end(at)):
            row = dict(self.rows[i])
            if row.get("follow") and row["id"] not in parents:
                self.kept.append(row["id"])
                continue
            row["start"] = _iso(_days(row["start"]) + moved)
            row["end"] = _iso(_days(row["end"]) + moved)
            if row.get("stages"):
                row["stages"] = [
                    {
                        **s,
                        "start": _iso(_days(s["start"]) + moved),
                        "end": _iso(_days(s["end"]) + moved),
                    }
                    for s in row["stages"]
                ]
            self.rows[i] = row
            self.touched.add(row["id"])

    def move_row(self, _: int, step: Step) -> None:
        assert step.id is not None
        given = step.model_fields_set
        current = self.rows[self._index(step.id)].get("parent")
        parent = step.parent if "parent" in given else current
        block = self.block(step.id)
        if parent is not None and any(r["id"] == parent for r in block):
            raise Failed(f"row {step.id} cannot go under its own branch")
        if step.after is not None and any(r["id"] == step.after for r in block):
            raise Failed(f"row {step.id} cannot go after its own branch")
        self.place(block, parent, step.after if "after" in given else ...)
        self.touched.update(r["id"] for r in block)

    def remove_row(self, _: int, step: Step) -> None:
        assert step.id is not None
        at = self._index(step.id)
        row = self.rows[at]
        if step.branch:
            gone = {r["id"] for r in self.block(step.id)}
        else:
            gone = {row["id"]}
            del self.rows[at]
            for i, other in enumerate(self.rows):
                if other.get("parent") != row["id"]:
                    continue
                lifted = {k: v for k, v in other.items() if k != "parent"}
                if row.get("parent"):
                    lifted["parent"] = row["parent"]
                self.rows[i] = lifted
                self.touched.add(other["id"])
        self.content["links"] = [
            link
            for link in self.content["links"]
            if link["from"] not in gone and link["to"] not in gone
        ]
        self.touched -= gone

    def set_range(self, _: int, step: Step) -> None:
        if step.start is not None:
            self.content["start"] = _iso(step.start)
        if step.end is not None:
            self.content["end"] = _iso(step.end)
        if step.scale is not None:
            self.content["scale"] = step.scale

    def _stage(self, stage_id: str) -> tuple[int, int]:
        for i, row in enumerate(self.rows):
            for j, stage in enumerate(row.get("stages") or []):
                if stage["id"] == stage_id:
                    return i, j
        raise Failed(f"stage {stage_id} not found")

    def _planning_on(self) -> None:
        if self.context.types is None or self.context.people is None:
            raise Failed("Planning is off, so rows have no stages")

    def _planned_ids(self, step: Step, stage: dict[str, Any] | None = None) -> None:
        """New ids must be usable; the stage's own may stay as they are, archived or not."""
        self._planning_on()
        types, people = self.context.types or set(), self.context.people or set()
        kept = {stage["type"]} if stage else set()
        if step.type is not None and step.type not in types and step.type not in kept:
            raise Failed(f"stage type {step.type} not found")
        had = set(stage.get("people", [])) if stage else set()
        for person in step.people or []:
            if person not in people and person not in had:
                raise Failed(f"person {person} not found")

    def _sort_stages(self, at: int, stages: list[dict[str, Any]]) -> None:
        self.rows[at] = {**self.rows[at], "stages": sorted(stages, key=lambda s: s["start"])}
        self.touched.add(self.rows[at]["id"])

    def add_stage(self, index: int, step: Step) -> None:
        assert step.row is not None and step.start and step.end
        if step.id is None:
            raise Failed("add_stage needs an id")
        if any(s["id"] == step.id for r in self.rows for s in r.get("stages") or []):
            raise Failed(f"stage {step.id} already exists")
        at = self._index(step.row)
        if self.rows[at]["id"] in self._parents():
            raise Failed("a parent's stages are hidden; add them to its rows")
        self._planned_ids(step)
        stage = {
            "id": step.id,
            "type": step.type,
            "start": _iso(step.start),
            "end": _iso(step.end),
            "people": list(step.people or []),
        }
        self._sort_stages(at, [*(self.rows[at].get("stages") or []), stage])
        self.created[index] = step.id

    def update_stage(self, _: int, step: Step) -> None:
        assert step.id is not None
        at, j = self._stage(step.id)
        if self.rows[at]["id"] in self._parents():
            raise Failed("a parent's stages are hidden; change them on its rows")
        self._planned_ids(step, self.rows[at]["stages"][j])
        stages = [dict(s) for s in self.rows[at]["stages"]]
        stage = stages[j]
        given = step.model_fields_set
        if step.type is not None:
            stage["type"] = step.type
        if step.start is not None:
            stage["start"] = _iso(step.start)
        if step.end is not None:
            stage["end"] = _iso(step.end)
        if "people" in given:
            stage["people"] = list(step.people or [])
        if "done" in given:
            if step.done:
                stage["done"] = True
            else:
                stage.pop("done", None)
        if "flag" in given:
            if step.flag:
                stage["flag"] = step.flag.stored()
            else:
                stage.pop("flag", None)
        self._sort_stages(at, stages)

    def remove_stage(self, _: int, step: Step) -> None:
        assert step.id is not None
        self._planning_on()
        at, j = self._stage(step.id)
        if self.rows[at]["id"] in self._parents():
            raise Failed("a parent's stages are hidden; change them on its rows")
        stages = [s for k, s in enumerate(self.rows[at]["stages"]) if k != j]
        row = dict(self.rows[at])
        if stages:
            row["stages"] = stages
        else:
            row.pop("stages", None)
        self.rows[at] = row
        self.touched.add(row["id"])

    def _milestone(self, milestone_id: str) -> int:
        for i, milestone in enumerate(self.content.get("milestones", [])):
            if milestone["id"] == milestone_id:
                return i
        raise Failed(f"milestone {milestone_id} not found")

    def add_milestone(self, index: int, step: Step) -> None:
        assert step.date is not None
        if step.id is None:
            raise Failed("add_milestone needs an id")
        milestones = list(self.content.get("milestones", []))
        if any(m["id"] == step.id for m in milestones):
            raise Failed(f"milestone {step.id} already exists")
        milestones.append({"id": step.id, "date": _iso(step.date), "title": step.title or ""})
        self.content["milestones"] = milestones
        self.created[index] = step.id

    def update_milestone(self, _: int, step: Step) -> None:
        assert step.id is not None
        milestones = [dict(m) for m in self.content.get("milestones", [])]
        milestone = milestones[self._milestone(step.id)]
        if step.date is not None:
            milestone["date"] = _iso(step.date)
        if "title" in step.model_fields_set:
            milestone["title"] = step.title or ""
        self.content["milestones"] = milestones

    def remove_milestone(self, _: int, step: Step) -> None:
        assert step.id is not None
        at = self._milestone(step.id)
        self.content["milestones"] = [
            m for i, m in enumerate(self.content.get("milestones", [])) if i != at
        ]

    def link(self, index: int, step: Step) -> None:
        assert step.from_ is not None and step.to is not None
        if step.id is None:
            raise Failed("link needs an id")
        for end in (step.from_, step.to):
            self._index(end)
        if any(
            link["from"] == step.from_ and link["to"] == step.to for link in self.content["links"]
        ):
            raise Failed(f"{step.to} already waits for {step.from_}")
        self.content["links"] = [
            *self.content["links"],
            {"id": step.id, "from": step.from_, "to": step.to},
        ]
        self.created[index] = step.id
        self.touched.update((step.from_, step.to))

    def unlink(self, _: int, step: Step) -> None:
        links = self.content["links"]
        kept = [
            link for link in links if not (link["from"] == step.from_ and link["to"] == step.to)
        ]
        if len(kept) == len(links):
            raise Failed(f"{step.to} does not wait for {step.from_}")
        self.content["links"] = kept

    def push(self, before: list[dict[str, Any]]) -> None:
        """The web app's push (`push.ts`): a row waiting for one the step moved past its start
        starts the day after; never earlier. A branch the step changed, a branch with a row that
        follows its tracker, a link inside one branch and a line amber already stay."""
        links = self.content["links"]
        if not links:
            return
        was = _branch_spans(before)
        old = {r["id"]: r for r in before}
        edited = {
            r["id"]
            for r in self.rows
            if (o := old.get(r["id"])) is None
            or (o["start"], o["end"], o.get("stages") or [])
            != (r["start"], r["end"], r.get("stages") or [])
        }
        parents = self._parents()
        start_rows = list(self.rows)
        start_touched = set(self.touched)
        spans = _branch_spans(self.rows)
        pushed: set[str] = set()
        # A parent first: a row under it moves with it and then needs only what is left.
        depth = self.depths()
        links = sorted(links, key=lambda link: depth.get(link["to"], 0))
        for _ in range(len(self.rows) + 1):
            moved = False
            for link in links:
                came, goes = link["from"], link["to"]
                if came not in spans or goes not in spans or came not in was:
                    continue
                end, start = spans[came][1], spans[goes][0]
                if end <= was[came][1] or start > end:
                    continue
                # A line that was amber already stays so: people left that overlap on purpose.
                if goes in was and was[goes][0] <= was[came][1]:
                    continue
                if came in self.ancestors(goes) or goes in self.ancestors(came):
                    continue
                at = self._index(goes)
                branch = self.rows[at : self._end(at)]
                if any(
                    r["id"] in edited or (r.get("follow") and r["id"] not in parents)
                    for r in branch
                ):
                    continue
                self._shift(at, (end - start).days + 1)
                spans = _branch_spans(self.rows)
                pushed.add(goes)
                moved = True
            if not moved:
                self.pushed |= pushed
                return
        self.content["rows"] = start_rows
        self.touched = start_touched

    def ancestors(self, row_id: str) -> set[str]:
        by_id = {r["id"]: r for r in self.rows}
        out: set[str] = set()
        at = by_id.get(row_id, {}).get("parent")
        while at and at not in out:
            out.add(at)
            at = by_id.get(at, {}).get("parent")
        return out

    def clean(self) -> None:
        """The web app's clean-up after every change: a row cut into stages stops following,
        a leaf spans its stages, a plain leaf with stages is done when they all are."""
        parents = self._parents()
        for i, row in enumerate(self.rows):
            if not row.get("stages"):
                continue
            row = dict(row)
            if row.get("follow"):
                row.pop("follow")
            if row["id"] not in parents:
                stages = row["stages"]
                row["start"], row["end"] = stages[0]["start"], stages[-1]["end"]
                if not row.get("key"):
                    if all(s.get("done") for s in stages):
                        row["done"] = True
                    else:
                        row.pop("done", None)
            self.rows[i] = row


def apply(content: dict[str, Any], steps: list[Step], context: Context) -> Result:
    """The plan the steps leave, or ValidationFailed naming the first step that fails."""
    if len(steps) > MAX_STEPS:
        raise ValidationFailed(f"a call takes at most {MAX_STEPS} steps")
    plan = Plan(content, context)
    for index, step in enumerate(steps):
        try:
            before = list(plan.rows)
            getattr(plan, step.op)(index, step)
            plan.clean()
            plan.push(before)
            stored = validate_module("gantt", plan.content)
        except Failed as failed:
            raise ValidationFailed(f"step {index} ({step.op}): {failed}") from None
        except OverflowError:
            raise ValidationFailed(
                f"step {index} ({step.op}): a row would move past the last day there is"
            ) from None
        except ValueError as invalid:
            reason = str(invalid).removeprefix("gantt: ")
            raise ValidationFailed(f"step {index} ({step.op}): {reason}") from None
    if not steps:
        stored = validate_module("gantt", plan.content)
    order = [r["id"] for r in plan.rows if r["id"] in plan.touched]
    pushed = [r["id"] for r in plan.rows if r["id"] in plan.pushed]
    return Result(
        content=stored,
        touched=order,
        created=plan.created,
        kept=plan.kept,
        pushed=pushed,
        brought=plan.brought,
    )
