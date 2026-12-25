"""Rows moved from one Gantt of a board to another (spec 067).

The same move as frontend/src/modules/gantt/move.ts, checked by move.fixtures.json: each row goes
with everything under it, as it is; links to rows that stay are removed.
"""

from collections.abc import Callable
from datetime import date
from typing import Any

from pydantic import BaseModel, Field

from app.domain.errors import ValidationFailed
from app.domain.gantt_steps import Context, Failed, Plan
from app.domain.modules import validate_module
from app.domain.modules.gantt import MAX_DEPTH, MAX_RANGE_DAYS, MAX_ROWS

MAX_LINKS = 400


class GanttMove(BaseModel):
    """What one call moves, with the tracker dates the route found for following rows."""

    module: str
    to: str
    rows: list[str]
    parent: str | None = None
    # Left out: after the last row there; null: before the first.
    after: str | None = None
    tracked: dict[str, tuple[date, date]] = {}
    tracked_to: dict[str, tuple[date, date]] = {}
    today: date


class Unlinked(BaseModel):
    from_: str = Field(serialization_alias="from")
    to: str


class MoveResult(BaseModel):
    source: dict[str, Any]
    target: dict[str, Any]
    # The moved rows by their ids in the target, in plan order.
    rows: list[str]
    # Rows that took a new id because the target already had theirs, by the old one.
    renamed: dict[str, str]
    # Links to rows that stayed, by the ids the rows had.
    unlinked: list[Unlinked]


def move_rows(
    source: dict[str, Any], target: dict[str, Any], move: GanttMove, new_id: Callable[[], str]
) -> MoveResult:
    """Both plans after the move, or ValidationFailed with the reason and neither changed."""
    try:
        return _moved(source, target, move, new_id)
    except Failed as failed:
        raise ValidationFailed(str(failed)) from None
    except ValueError as invalid:
        raise ValidationFailed(str(invalid).removeprefix("gantt: ")) from None


def _moved(
    source: dict[str, Any], target: dict[str, Any], move: GanttMove, new_id: Callable[[], str]
) -> MoveResult:
    left = Plan(source, Context(today=move.today, tracked=move.tracked))
    into = Plan(target, Context(today=move.today, tracked=move.tracked_to))
    known = {r["id"] for r in left.rows}
    for row_id in move.rows:
        if row_id not in known:
            raise Failed(f"row {row_id} not found")
    picked = set(move.rows)
    tops = [
        r["id"] for r in left.rows if r["id"] in picked and not left.ancestors(r["id"]) & picked
    ]
    blocks = [left.block(top) for top in tops]
    leaving = [row for block in blocks for row in block]
    moving = {r["id"] for r in leaving}

    for row in leaving:
        there = into.planned(row["key"], row.get("source")) if row.get("key") else None
        if there:
            raise Failed(f"{row['key']} is already in that plan as row {there}")
    if len(into.rows) + len(leaving) > MAX_ROWS:
        raise Failed(f"a plan holds at most {MAX_ROWS} rows")
    links = left.content["links"]
    inside = [link for link in links if link["from"] in moving and link["to"] in moving]
    if len(into.content["links"]) + len(inside) > MAX_LINKS:
        raise Failed(f"a plan holds at most {MAX_LINKS} links")

    taken = {r["id"] for r in into.rows}
    renamed = {r["id"]: new_id() for r in leaving if r["id"] in taken}
    taken_stages = {s["id"] for r in into.rows for s in r.get("stages") or []}
    taken_links = {link["id"] for link in into.content["links"]}

    def there(row_id: str) -> str:
        return renamed.get(row_id, row_id)

    def arrived(row: dict[str, Any]) -> dict[str, Any]:
        row = {**row, "id": there(row["id"])}
        if row.get("parent"):
            row["parent"] = there(row["parent"])
        if row.get("stages"):
            row["stages"] = [
                {**s, "id": new_id()} if s["id"] in taken_stages else s for s in row["stages"]
            ]
        return row

    after: Any = move.after if "after" in move.model_fields_set else ...
    for block in blocks:
        here = [arrived(row) for row in block]
        into.place(here, move.parent, after)
        after = here[0]["id"]
    landed = {there(row_id) for row_id in moving}
    depths = into.depths()
    if max(depths[row_id] for row_id in landed) >= MAX_DEPTH:
        raise Failed(f"rows would be nested deeper than {MAX_DEPTH} levels")
    into.content["links"] = [
        *into.content["links"],
        *(
            {
                "id": new_id() if link["id"] in taken_links else link["id"],
                "from": there(link["from"]),
                "to": there(link["to"]),
            }
            for link in inside
        ),
    ]
    _widen(into.content, leaving)
    left.content["links"] = [
        link for link in links if link["from"] not in moving and link["to"] not in moving
    ]
    left.clean()
    into.clean()
    return MoveResult(
        source=validate_module("gantt", left.content),
        target=validate_module("gantt", into.content),
        rows=[r["id"] for r in into.rows if r["id"] in landed],
        renamed=renamed,
        unlinked=[
            Unlinked(from_=link["from"], to=link["to"])
            for link in links
            if (link["from"] in moving) != (link["to"] in moving)
        ],
    )


def _widen(content: dict[str, Any], rows: list[dict[str, Any]]) -> None:
    """The plan's dates stretched over the rows; as they were when a Gantt may not be so long."""
    parts = [part for row in rows for part in (row, *(row.get("stages") or []))]
    start = min(content["start"], *(part["start"] for part in parts))
    end = max(content["end"], *(part["end"] for part in parts))
    if (date.fromisoformat(end) - date.fromisoformat(start)).days <= MAX_RANGE_DAYS:
        content["start"], content["end"] = start, end
