"""Landing brought tasks in a plan (spec 059), ported from frontend/src/modules/gantt/bring.ts
and checked against the same cases in bring.fixtures.json."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel

from app.domain.modules.gantt import MAX_DEPTH

MAX_ROWS = 200
MAX_LINKS = 400
Row = dict[str, Any]


class Brought(BaseModel):
    """A task to bring for one in the plan, `of` naming that one by key: under it, or linked to
    it ("of <out> key" or "of <in> key"), with a dependency line or not."""

    key: str
    source: str
    of: str
    link: Literal["out", "in"] | None = None
    line: bool = False


@dataclass
class Landed:
    content: dict[str, Any]
    added: list[str] = field(default_factory=list)
    moved: list[str] = field(default_factory=list)
    lines: int = 0
    already: int = 0
    deep: int = 0
    full: int = 0


@dataclass
class Make:
    """New rows and link ids come from outside, so landing stays pure."""

    row: Callable[[Brought], Row]
    link_id: Callable[[Brought], str]


def _depths(rows: list[Row]) -> dict[str, int]:
    out: dict[str, int] = {}
    for row in rows:
        parent = row.get("parent")
        out[row["id"]] = out.get(parent, 0) + 1 if parent else 0
    return out


def _subtree_end(rows: list[Row], index: int) -> int:
    depth = _depths(rows)
    base = depth[rows[index]["id"]]
    end = index + 1
    while end < len(rows) and depth[rows[end]["id"]] > base:
        end += 1
    return end


def _chain(rows: list[Row], index: int) -> list[str]:
    """Ancestor ids of rows[index], nearest first, the row itself included."""
    by_id = {r["id"]: r for r in rows}
    out: list[str] = []
    row: Row | None = rows[index]
    while row is not None:
        out.append(row["id"])
        row = by_id.get(row["parent"]) if row.get("parent") else None
    return out


def _insert_block(
    rows: list[Row], block: list[Row], before: str | None, depth: int
) -> list[Row] | None:
    at = len(rows) if before is None else next(i for i, r in enumerate(rows) if r["id"] == before)
    depth0 = _depths(rows)
    above = _chain(rows, at - 1) if at > 0 else []
    low = depth0[rows[at]["id"]] if at < len(rows) else 0
    top = min(max(depth, low), len(above))
    if top + max(_depths(block).values()) >= MAX_DEPTH:
        return None
    head = {k: v for k, v in block[0].items() if k != "parent"}
    if top:
        head["parent"] = above[len(above) - top]
    return [*rows[:at], head, *block[1:], *rows[at:]]


def _move_subtree(content: dict[str, Any], row_id: str, before: str | None, depth: int):
    rows = content["rows"]
    start = next((i for i, r in enumerate(rows) if r["id"] == row_id), -1)
    if start < 0 or row_id == before:
        return content
    end = _subtree_end(rows, start)
    block = rows[start:end]
    if before and any(r["id"] == before for r in block):
        return content
    placed = _insert_block([*rows[:start], *rows[end:]], block, before, depth)
    return {**content, "rows": placed} if placed else content


def _add_child(content: dict[str, Any], parent: str, row: Row) -> dict[str, Any]:
    rows = content["rows"]
    at = next((i for i, r in enumerate(rows) if r["id"] == parent), -1)
    if at < 0 or _depths(rows)[parent] + 1 >= MAX_DEPTH:
        return content
    end = _subtree_end(rows, at)
    out = [*rows[:end], {**row, "parent": parent}, *rows[end:]]
    out[at] = {**out[at], "collapsed": False}
    return {**content, "rows": out}


def _same(row: Row, key: str, source: str) -> bool:
    return row.get("key") == key and (not row.get("source") or row["source"] == source)


def _related(rows: list[Row], a: str, b: str) -> bool:
    by_id = {r["id"]: r for r in rows}

    def up(row_id: str, other: str) -> bool:
        at = by_id.get(row_id, {}).get("parent")
        while at:
            if at == other:
                return True
            at = by_id.get(at, {}).get("parent")
        return False

    return up(a, b) or up(b, a)


def _line(content: dict[str, Any], start: str, end: str, link_id: str) -> dict[str, Any] | None:
    """A line `end` waits for `start`, unless the pair has one, they share a branch, or it is
    full."""
    links = content["links"]
    if start == end or _related(content["rows"], start, end) or len(links) >= MAX_LINKS:
        return None
    if any(link["from"] == start and link["to"] == end for link in links):
        return None
    return {**content, "links": [*links, {"id": link_id, "from": start, "to": end}]}


def land(content: dict[str, Any], items: list[Brought], fresh: set[str], make: Make) -> Landed:
    """Puts brought tasks in the plan in the order given: a task under its task's row, a linked
    task right after its task's branch at the same level. A task already planned is not added
    again; a row from the same add (`fresh`), still at the top and childless, moves under its
    parent. Lines join a task and its linked one, wherever that one is."""
    out = Landed(content={**content, "links": list(content.get("links", []))})
    last_after: dict[str, str] = {}

    def draw(task: Row, other: Row, item: Brought) -> None:
        if not item.line:
            return
        start, end = (other, task) if item.link == "in" else (task, other)
        drawn = _line(out.content, start["id"], end["id"], make.link_id(item))
        if drawn:
            out.content = drawn
            out.lines += 1

    for item in items:
        rows = out.content["rows"]
        parent = next((r for r in rows if _same(r, item.of, item.source)), None)
        if parent is None:
            continue
        existing = next((r for r in rows if _same(r, item.key, item.source)), None)
        if item.link:
            if existing:
                if existing["id"] != parent["id"]:
                    out.already += 1
                draw(parent, existing, item)
                continue
            if len(rows) >= MAX_ROWS:
                out.full += 1
                continue
            anchor = next((r for r in rows if r["id"] == last_after.get(parent["id"])), parent)
            end = _subtree_end(rows, rows.index(anchor))
            row = make.row(item)
            before = rows[end]["id"] if end < len(rows) else None
            placed = _insert_block(rows, [row], before, _depths(rows)[parent["id"]])
            if placed is None:
                continue
            out.content = {**out.content, "rows": placed}
            out.added.append(row["id"])
            last_after[parent["id"]] = row["id"]
            draw(parent, row, item)
            continue
        depth = _depths(rows)[parent["id"]] + 1
        if existing:
            alone = not existing.get("parent") and not any(
                r.get("parent") == existing["id"] for r in rows
            )
            if existing["id"] not in fresh or not alone or existing["id"] == parent["id"]:
                out.already += 1
            elif depth >= MAX_DEPTH:
                out.deep += 1
            else:
                end = _subtree_end(rows, rows.index(parent))
                # The row may itself be the one right after the branch: land before the next.
                before = next((r["id"] for r in rows[end:] if r["id"] != existing["id"]), None)
                out.content = _move_subtree(out.content, existing["id"], before, depth)
                out.moved.append(existing["id"])
            continue
        if depth >= MAX_DEPTH:
            out.deep += 1
        elif len(rows) >= MAX_ROWS:
            out.full += 1
        else:
            row = make.row(item)
            out.content = _add_child(out.content, parent["id"], row)
            out.added.append(row["id"])
    return out
