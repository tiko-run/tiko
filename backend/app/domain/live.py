"""The shared document of a live board: its shape, its JSON projection and the repair of merges.

A node is stored as {type, place: {x, y, parentId?}, size: {width?, height?}, order, data: {...}},
an edge as {source, target, sourceHandle?, targetHandle?}. Every leaf is one value, so the last
writer wins per key (specs/009-realtime/data-model.md). A Gantt keeps its content as parts
instead, a row per entry (`gantt_shape`, spec 063); everything outside this module and the
binding of the web app reads it joined, as `content`.
"""

from collections.abc import Collection
from typing import Any

from pycrdt import Doc, Map
from pydantic import TypeAdapter, ValidationError

from app.domain import gantt_shape
from app.domain.boards import (
    CARD,
    GROUP_KEY,
    LEGACY_CARD,
    LOCK_KEY,
    MAX_NODES,
    REACTION_KEY,
    BoardDoc,
    Edge,
    Node,
    check_doc,
)
from app.domain.modules.gantt_mend import mend, restore_bad

# Origin of the server's own writes (repairs, REST saves); never in anyone's undo history.
SERVER = "server"
MAX_EDGES = MAX_NODES * 2
MAX_CONNECTIONS = 30
# Guests of a public link have places of their own and never take a person's.
MAX_GUESTS = 200
MAX_MESSAGE_BYTES = 1024 * 1024


# Close codes of the live socket (specs/009-realtime/contracts/live.md).
def room_key(board_id: str) -> str:
    """What the proxy reads to pick the process of a board's room: the end of its id."""
    return board_id[-2:]


POLICY = 1008
TOO_BIG = 1009
GOING_AWAY = 1012
TOO_SLOW = 1013
SESSION_ENDED = 4401
ACCESS_CHANGED = 4403
ROOM_FULL = 4429
# The tab runs a release that keeps the board in another shape: it reloads for the new one.
UPGRADE = 4426

# The shape of the shared document a tab must speak, sent as `?shape=` when it joins. A tab
# without it predates spec 063; it is closed with TOO_BIG, which those tabs answer by reloading.
SHAPE = "2"

# A message type of our own next to y-protocols' 0–3: the instance's planning lists changed.
PLANNING_CHANGED = 100
# The board's votes changed: read them again (spec 043).
VOTES_CHANGED = 101
# Rows of a Gantt that two people added at once did not all fit: sent to the editors of the burst
# with the count as ASCII digits (spec 063).
GANTT_TRIMMED = 102

Stored = dict[str, dict[str, Any]]

_NODE = TypeAdapter(Node)
_EDGE = TypeAdapter(Edge)


_PARTS = ("plan", *gantt_shape.LISTS)


def _gantt(data: Any) -> bool:
    return isinstance(data, dict) and data.get("kind") == "gantt"


def _joined(data: dict[str, Any]) -> dict[str, Any]:
    """A Gantt's data with its parts joined into `content`; any other data as it is."""
    if not _gantt(data) or "plan" not in data:
        return data
    rest = {k: v for k, v in data.items() if k not in _PARTS}
    return {**rest, "content": gantt_shape.join({k: data.get(k) for k in _PARTS})}


def stored_node(node: dict[str, Any], order: float) -> dict[str, Any]:
    """A node of the JSON doc in the shape the shared document keeps."""
    place = {"x": node["position"]["x"], "y": node["position"]["y"]}
    if node.get("parentId") is not None:
        place["parentId"] = node["parentId"]
    size = {key: node[key] for key in ("width", "height") if node.get(key) is not None}
    return {
        "type": node["type"],
        "place": place,
        "size": size,
        "order": order,
        "data": dict(node.get("data") or {}),
    }


def json_node(node_id: str, node: dict[str, Any]) -> dict[str, Any]:
    place = node["place"]
    out: dict[str, Any] = {
        "id": node_id,
        "type": node["type"],
        "position": {"x": place.get("x"), "y": place.get("y")},
        "data": node["data"],
    }
    if place.get("parentId") is not None:
        out["parentId"] = place["parentId"]
    out.update({key: node["size"][key] for key in ("width", "height") if key in node["size"]})
    return out


def from_board(board: BoardDoc) -> tuple[Stored, Stored]:
    doc = board.model_dump(mode="json", exclude_none=True)
    nodes = {node["id"]: stored_node(node, index) for index, node in enumerate(doc["nodes"])}
    edges = {edge["id"]: {k: v for k, v in edge.items() if k != "id"} for edge in doc["edges"]}
    return nodes, edges


def _well_formed(node: Any) -> bool:
    return (
        isinstance(node, dict)
        and isinstance(node.get("type"), str)
        and isinstance(node.get("place"), dict)
        and isinstance(node.get("size"), dict)
        and isinstance(node.get("order"), int | float)
        and isinstance(node.get("data"), dict)
    )


def _ordered(nodes: Stored) -> list[str]:
    children: dict[str | None, list[str]] = {}
    for node_id, node in nodes.items():
        children.setdefault(node["place"].get("parentId"), []).append(node_id)
    for ids in children.values():
        ids.sort(key=lambda node_id: (nodes[node_id]["order"], node_id))
    out: list[str] = []
    # A stack, not recursion: a forged chain of parents must not hit the recursion limit.
    stack = list(reversed(children.get(None, [])))
    while stack:
        node_id = stack.pop()
        out.append(node_id)
        stack.extend(reversed(children.get(node_id, [])))
    return out


def to_json(nodes: Stored, edges: Stored) -> dict[str, Any]:
    """Nodes by stacking order with every child right after its parent, as xyflow needs.

    A node whose parent is missing is left out; the repair brings it back as a top-level node.
    """
    return {
        "nodes": [json_node(node_id, nodes[node_id]) for node_id in _ordered(nodes)],
        "edges": [{"id": edge_id, **edges[edge_id]} for edge_id in sorted(edges)],
    }


def _valid(adapter: TypeAdapter, value: dict[str, Any]) -> bool:
    return _model(adapter, value) is not None


def _model(adapter: TypeAdapter, value: dict[str, Any]) -> Any:
    try:
        return adapter.validate_python(value)
    except (ValidationError, ValueError):
        return None


def _origin(node_id: str | None, *sources: Stored) -> tuple[float, float]:
    """Absolute position of a node, read from the first source that still has it."""
    x = y = 0.0
    for _ in range(4):
        node = next((source[node_id] for source in sources if node_id in source), None)
        if node is None:
            break
        x, y = x + node["place"]["x"], y + node["place"]["y"]
        node_id = node["place"].get("parentId")
    return x, y


def repaired(
    nodes: dict[str, Any],
    edges: dict[str, Any],
    previous: Stored,
    changed: tuple[set[str], set[str]] | None = None,
    locked: frozenset[str] = frozenset(),
    made: dict[str, tuple[Any, Any]] | None = None,
    hold: bool = True,
    relocked: frozenset[str] = frozenset(),
) -> tuple[Stored, Stored, list[str]]:
    """The same board with every rule of `BoardDoc` and `check_doc` holding again.

    `previous` is the last valid state: where a broken node is restored from and where the
    place of an already deleted parent is read from. `hold` false lets locked elements change, as
    a restored copy does. `relocked` names those whose lock was written since: unlocked, edited
    and locked again between two checks, they keep the edit.
    """
    notes: list[str] = []
    good: Stored = {}
    # `changed` names the nodes and the edges that may differ from `previous`. The others are
    # valid on their own: only the rules that span elements are checked for them.
    for node_id, node in nodes.items():
        if changed is not None and node_id not in changed[0]:
            good[node_id] = node
            continue
        if _well_formed(node) and node["type"] == LEGACY_CARD:
            node = {**node, "type": CARD}
        was = previous.get(node_id)
        if _well_formed(node) and _plan_of(node) is not None:
            node, fixes = _mended(node, was, mend)
            notes.extend(fixes)
        model = _model(_NODE, json_node(node_id, node)) if _well_formed(node) else None
        if model is None and _well_formed(node) and _plan_of(node) is not None:
            # A Gantt keeps the rows that are fine and loses only the broken ones; lines to a
            # dropped row go with it.
            fewer, fixes = _mended(node, was, restore_bad)
            fewer, more = _mended(fewer, was, mend)
            fixes = fixes + more
            model = _model(_NODE, json_node(node_id, fewer))
            if model is not None:
                node = fewer
                notes.extend(fixes)
        if model is not None:
            good[node_id] = node
            # The model is made once: the board built after the repair takes it as it is.
            if made is not None:
                made[node_id] = (node, model)
        elif node_id in previous:
            order = node.get("order") if isinstance(node, dict) else None
            keep = order if isinstance(order, int | float) else previous[node_id]["order"]
            good[node_id] = {**previous[node_id], "order": keep}
            notes.append("node_restored")
        else:
            notes.append("node_dropped")

    # Elements in a running vote keep what they say and look like; they may still move.
    for node_id in locked & previous.keys():
        kept = _locked(previous[node_id], good.get(node_id))
        if kept is not good.get(node_id):
            good[node_id] = kept
            notes.append("locked_restored")
    holders = {previous[n]["place"].get("parentId") for n in locked & previous.keys()}
    for node_id in (holders - {None}) & previous.keys():
        frame, was = good.get(node_id), previous[node_id]
        if frame is None:
            good[node_id] = was
            notes.append("locked_restored")
        elif frame["data"].get("hidden") and not was["data"].get("hidden"):
            # People cannot vote on what they do not see.
            shown = {k: v for k, v in frame["data"].items() if k != "hidden"}
            good[node_id] = {**frame, "data": shown}
            notes.append("locked_restored")
    for node_id in out_of_sight(good, previous, locked):
        good[node_id] = {**good[node_id], "place": previous[node_id]["place"]}
        notes.append("locked_restored")

    # Elements people locked in place stay as they were until an update takes the lock off.
    if hold:
        fixed = [
            (node_id, node)
            for node_id, node in previous.items()
            if LOCK_KEY in node["data"] and node_id not in relocked
        ]
        # Frames first: what is inside is placed against the frame as it ends up.
        for node_id, before in sorted(fixed, key=lambda item: "parentId" in item[1]["place"]):
            now = good.get(node_id)
            kept = held(before, now, _stays_put(before, now, previous, good))
            if kept is not now:
                good[node_id] = kept
                notes.append("lock_restored")
            holder = before["place"].get("parentId")
            if LOCK_KEY in kept["data"] and holder in previous and holder not in good:
                good[holder] = previous[holder]
                notes.append("lock_restored")

    if len(good) > MAX_NODES:
        # What the update added goes first, the topmost of it before the rest.
        newest = sorted(good, key=lambda n: (n not in previous, good[n]["order"]), reverse=True)
        for node_id in newest[: len(good) - MAX_NODES]:
            del good[node_id]
            notes.append("over_node_limit")

    def detach(node_id: str) -> None:
        node = good[node_id]
        parent_x, parent_y = _origin(node["place"]["parentId"], placed, previous)
        place = {"x": node["place"]["x"] + parent_x, "y": node["place"]["y"] + parent_y}
        good[node_id] = {**node, "place": place}
        notes.append("node_detached")

    def parent_type(node_id: str) -> str | None:
        parent = good.get(good[node_id]["place"].get("parentId"))
        return parent["type"] if parent else None

    # Places are read from the board as it was before a pass moved anything: a forged ring of
    # parents then gives the same board whatever the order of the elements.
    placed = dict(good)
    # Frames and modules first: a card inside a frame that was itself nested stays in it.
    for node_id in [n for n, node in good.items() if node["type"] in ("frame", "module")]:
        if good[node_id]["place"].get("parentId") is not None:
            detach(node_id)
    placed = dict(good)
    for node_id in [n for n, node in good.items() if node["type"] not in ("frame", "module")]:
        node = good[node_id]
        if node["place"].get("parentId") is None:
            continue
        if node["type"] == "timer":
            if parent_type(node_id) in (None, "anchor", "timer"):
                del good[node_id]
                notes.append("timer_dropped")
        elif parent_type(node_id) != "frame":
            detach(node_id)

    kept: Stored = {}
    for edge_id, edge in edges.items():
        ok = (changed is not None and edge_id not in changed[1]) or (
            isinstance(edge, dict) and _valid(_EDGE, {"id": edge_id, **edge})
        )
        if ok and edge["source"] in good and edge["target"] in good and len(kept) < MAX_EDGES:
            kept[edge_id] = edge
        else:
            notes.append("edge_dropped")

    ends = {end for edge in kept.values() for end in (edge["source"], edge["target"])}
    for node_id in [n for n, node in good.items() if node["type"] == "anchor" and n not in ends]:
        del good[node_id]
        notes.append("anchor_dropped")
    return good, kept, notes


def _plan_of(node: dict[str, Any] | None) -> dict[str, Any] | None:
    data = node.get("data") if isinstance(node, dict) else None
    content = data.get("content") if _gantt(data) else None
    return content if isinstance(content, dict) else None


def _mended(node: dict[str, Any], was: dict[str, Any] | None, fix: Any) -> tuple[Any, list[str]]:
    content, notes = fix(_plan_of(node), _plan_of(was))
    if not notes:
        return node, notes
    return {**node, "data": {**node["data"], "content": content}}, notes


def out_of_sight(nodes: Stored, previous: Stored, locked: Collection[str]) -> list[str]:
    """Elements of a running vote that were moved into a frame that hides what it holds."""
    moved = []
    for node_id in locked:
        if node_id not in nodes or node_id not in previous:
            continue
        parent = nodes[node_id]["place"].get("parentId")
        if parent == previous[node_id]["place"].get("parentId") or parent not in nodes:
            continue
        if nodes[parent]["data"].get("hidden"):
            moved.append(node_id)
    return sorted(moved)


def _locked(before: dict[str, Any], now: dict[str, Any] | None) -> dict[str, Any]:
    """A locked node as it may be: moved and reacted to, otherwise as it was."""
    if now is None:
        return before
    # Locking in place and grouping change neither, so a vote does not stand in their way.
    reactions = {k: v for k, v in now["data"].items() if _aside(k)}
    data = {k: v for k, v in before["data"].items() if not _aside(k)}
    allowed = {
        **before,
        "place": now["place"],
        "order": now["order"],
        "data": {**data, **reactions},
    }
    return now if now == allowed else allowed


def _aside(key: str) -> bool:
    return key in (LOCK_KEY, GROUP_KEY) or key.startswith(REACTION_KEY)


def _stays_put(
    before: dict[str, Any], now: dict[str, Any] | None, previous: Stored, good: Stored
) -> bool:
    """Whether a new place in the same frame is the old one on the board: a frame resized from
    its left or top edge moves its corner and shifts what is inside back by as much."""
    frame_id = before["place"].get("parentId")
    if now is None or frame_id is None or now["place"].get("parentId") != frame_id:
        return False
    if frame_id not in previous or frame_id not in good:
        return False
    was, is_now = previous[frame_id]["place"], good[frame_id]["place"]
    return all(
        abs(was[axis] + before["place"][axis] - is_now[axis] - now["place"][axis]) < 0.01
        for axis in ("x", "y")
    )


def held(
    before: dict[str, Any], now: dict[str, Any] | None, stays_put: bool = False
) -> dict[str, Any]:
    """An element locked in place as it may be: reacted to, a module worked in, what a frame
    holds hidden or shown, or unlocked;
    `now` itself when it already is."""
    if now is None:
        return before
    if LOCK_KEY not in now["data"]:
        return now
    # Content fits the kind it was made for: under a swapped one the element comes back whole.
    same = now["type"] == before["type"] and now["data"].get("kind") == before["data"].get("kind")
    module = same and before["type"] == "module"

    def free(key: str) -> bool:
        if key == "hidden":
            return same and before["type"] == "frame"
        return same and (key.startswith(REACTION_KEY) or (module and key == "content"))

    size = before["size"]
    if module and size.get("width") == now["size"].get("width"):
        # New rows make the block taller, locked or not.
        size = max(size, now["size"], key=lambda s: s.get("height") or 0)
    allowed = {
        **before,
        "place": now["place"] if stays_put else before["place"],
        "size": size,
        "order": now["order"],
        "data": {k: v for k, v in before["data"].items() if not free(k)}
        | {k: v for k, v in now["data"].items() if free(k)},
    }
    return now if now == allowed else allowed


def _parts_map(content: dict[str, Any]) -> dict[str, Any]:
    parts = gantt_shape.split(content)
    return {
        "plan": parts["plan"],
        "rows": Map({row_id: Map(entry) for row_id, entry in parts["rows"].items()}),
        "milestones": Map(parts["milestones"]),
        "links": Map(parts["links"]),
    }


class LiveDoc:
    """One board as a CRDT document."""

    def __init__(self, state: bytes | None = None) -> None:
        self.doc = Doc()
        if state:
            self.doc.apply_update(state)
        self.doc["nodes"] = self._nodes = Map()
        self.doc["edges"] = self._edges = Map()
        # What the last repair left, valid: stored nodes, stored edges and the board. The
        # document equals it until an update arrives, so the next repair starts from it.
        self._checked: tuple[Stored, Stored, BoardDoc] | None = None
        # Ids of the nodes and the edges touched since; watched from the first repair on.
        self._touched: tuple[set[str], set[str]] = (set(), set())
        self._watch: Any = None
        # A Gantt's rows as plain values, and which of them changed since the last repair (None:
        # all of them), so a one-row edit reads one row out of the document.
        self._row_cache: dict[str, dict[str, Any]] = {}
        self._touched_rows: dict[str, set[str] | None] = {}
        # Elements whose lock was written since the last repair.
        self._relocked: set[str] = set()
        # From the start: a tab back from offline may write before a new room's first check.
        self._lock_watch = self._watch_locks()
        # Elements added since the last `take_added`.
        self._added: set[str] = set()
        self._added_watch = self._watch_added()
        # Validated models by id, each next to the stored value it was made from.
        self._node_models: dict[str, tuple[Any, Any]] = {}
        self._edge_models: dict[str, tuple[Any, Any]] = {}

    def state(self) -> bytes:
        return self.doc.get_update()

    def node_count(self) -> int:
        return len(self._nodes)

    @staticmethod
    def _plain_node(node: Any) -> Any:
        if not (isinstance(node, Map) and isinstance(node.get("data"), Map)):
            return None
        plain = node.to_py()
        plain["data"] = _joined(plain["data"])
        return plain

    def _read_node(self, node_id: str, node: Any) -> Any:
        """`_plain_node`, with a Gantt's untouched rows taken from the last read."""
        data = node.get("data") if isinstance(node, Map) else None
        rows = data.get("rows") if isinstance(data, Map) else None
        if not isinstance(rows, Map) or data.get("kind") != "gantt":
            self._row_cache.pop(node_id, None)
            return self._plain_node(node)
        cache = self._row_cache.get(node_id)
        touched = self._touched_rows.get(node_id)

        def plain(value: Any) -> Any:
            return value.to_py() if hasattr(value, "to_py") else value

        if cache is None or touched is None:
            cache = {row_id: plain(row) for row_id, row in rows.items()}
        else:
            for row_id in touched:
                if row_id in rows:
                    cache[row_id] = plain(rows[row_id])
                else:
                    cache.pop(row_id, None)
        self._row_cache[node_id] = cache
        out = {key: plain(value) for key, value in node.items() if key != "data"}
        parts = {key: plain(value) for key, value in data.items() if key != "rows"}
        out["data"] = _joined({**parts, "rows": dict(cache)})
        return out

    def checked(self) -> tuple[Stored, Stored] | None:
        """The document as the last repair left it, while nothing has touched it since."""
        if self._checked is None or any(self._touched):
            return None
        return dict(self._checked[0]), dict(self._checked[1])

    def read(self) -> tuple[dict[str, Any], dict[str, Any]]:
        """Nodes and edges as plain values; a node that is not a map of the right shape is None."""
        nodes = {node_id: self._plain_node(node) for node_id, node in self._nodes.items()}
        return nodes, self._edges.to_py() or {}

    def write(
        self,
        nodes: Stored,
        edges: Stored,
        origin: Any = SERVER,
        current: tuple[dict[str, Any], dict[str, Any]] | None = None,
    ) -> bool:
        """Makes the document equal to the given state, touching only what differs."""
        # `current`: the document as plain values, when the caller has already read it.
        current, current_edges = current or self.read()
        ops: list[Any] = []
        for node_id in current.keys() - nodes.keys():
            ops.append(lambda node_id=node_id: self._nodes.pop(node_id))
        for node_id, node in nodes.items():
            have = current.get(node_id)
            if have is node:
                continue
            if have is None:
                ops.append(lambda node_id=node_id, node=node: self._put_node(node_id, node))
                continue
            for key in ("type", "place", "size", "order"):
                if have.get(key) != node[key]:
                    ops.append(lambda n=node_id, k=key, v=node[key]: self._nodes[n].update({k: v}))
            for key in have["data"].keys() - node["data"].keys():
                ops.append(lambda n=node_id, k=key: self._pop_data(n, k))
            for key, value in node["data"].items():
                if key not in have["data"] or have["data"][key] != value:
                    ops.append(lambda n=node_id, k=key, v=value: self._set_data(n, k, v))
        for edge_id in current_edges.keys() - edges.keys():
            ops.append(lambda edge_id=edge_id: self._edges.pop(edge_id))
        for edge_id, edge in edges.items():
            if current_edges.get(edge_id) != edge:
                ops.append(lambda edge_id=edge_id, edge=edge: self._edges.update({edge_id: edge}))
        if not ops:
            return False
        with self.doc.transaction(origin=origin):
            for op in ops:
                op()
        return True

    def _put_node(self, node_id: str, node: dict[str, Any]) -> None:
        data = node["data"]
        content = data.get("content") if _gantt(data) else None
        if not isinstance(content, dict):
            self._nodes[node_id] = Map({**node, "data": Map(data)})
            return
        rest = {k: v for k, v in data.items() if k != "content"}
        self._nodes[node_id] = Map({**node, "data": Map({**rest, **_parts_map(content)})})

    def _set_data(self, node_id: str, key: str, value: Any) -> None:
        data = self._nodes[node_id]["data"]
        if key == "content" and _gantt(data.to_py()) and isinstance(value, dict):
            self._write_plan(data, value)
        else:
            data.update({key: value})

    def _pop_data(self, node_id: str, key: str) -> None:
        data = self._nodes[node_id]["data"]
        for k in _PARTS if key == "content" and "plan" in data else (key,):
            if k in data:
                data.pop(k)

    @staticmethod
    def _write_plan(data: Map, content: dict[str, Any]) -> None:
        """Writes a Gantt's content as parts, touching only the entries that differ."""
        rows = data.get("rows")
        if "plan" not in data or not all(isinstance(data.get(k), Map) for k in gantt_shape.LISTS):
            if "content" in data:
                data.pop("content")
            data.update(_parts_map(content))
            return
        parts = gantt_shape.split(content, rows.to_py())
        if data.get("plan") != parts["plan"]:
            data["plan"] = parts["plan"]
        for name in ("milestones", "links"):
            have = data[name]
            for item_id in set(have.keys()) - parts[name].keys():
                have.pop(item_id)
            for item_id, item in parts[name].items():
                if have.get(item_id) != item:
                    have[item_id] = item
        for row_id in set(rows.keys()) - parts["rows"].keys():
            rows.pop(row_id)
        for row_id, entry in parts["rows"].items():
            row = rows.get(row_id)
            if not isinstance(row, Map):
                rows[row_id] = Map(entry)
                continue
            for key in ("place", "body"):
                if row.get(key) != entry[key]:
                    row[key] = entry[key]

    def split_gantts(self) -> bool:
        """Turns every Gantt still keeping one `content` into parts; whatever brought it here."""
        old = [
            node["data"]
            for node in self._nodes.values()
            if isinstance(node, Map)
            and isinstance(node.get("data"), Map)
            and node["data"].get("kind") == "gantt"
            and isinstance(node["data"].get("content"), dict)
        ]
        if old:
            with self.doc.transaction(origin=SERVER):
                for data in old:
                    self._write_plan(data, data.get("content"))
        return bool(old)

    def rename_type(self, old: str, new: str) -> bool:
        """Gives every node of the type `old` the type `new`, whatever else the node holds."""
        stale = [n for n in self._nodes.values() if isinstance(n, Map) and n.get("type") == old]
        if stale:
            with self.doc.transaction(origin=SERVER):
                for node in stale:
                    node.update({"type": new})
        return bool(stale)

    def apply_json(self, board: BoardDoc, origin: Any = SERVER) -> None:
        self.write(*from_board(board), origin=origin)

    def relocked(self) -> frozenset[str]:
        """Elements whose lock was written since the last repair."""
        return frozenset(self._relocked)

    def take_added(self) -> set[str]:
        added = set(self._added)
        self._added.clear()
        return added

    def _watch_added(self) -> Any:
        added = self._added

        def note(event: Any) -> None:
            added.update(k for k, change in event.keys.items() if change["action"] == "add")

        return self._nodes.observe(note)

    def _watch_locks(self) -> Any:
        # Holds the set and not the document, as the watchers below do.
        relocked = self._relocked

        def note(events: list[Any]) -> None:
            for event in events:
                path = list(event.path)
                if len(path) == 2 and path[1] == "data" and LOCK_KEY in event.keys:
                    relocked.add(path[0])

        return self._nodes.observe_deep(note)

    def _watch_changes(self) -> Any:
        # The callbacks hold the sets and not the document: pycrdt objects must be freed on the
        # thread that made them, and a cycle would leave that to the collector.
        def watch(touched: set[str]) -> Any:
            def note(events: list[Any]) -> None:
                for event in events:
                    path = event.path
                    touched.update([path[0]] if path else event.keys)

            return note

        def watch_rows(rows: dict[str, set[str] | None]) -> Any:
            # Which rows of each Gantt changed; None when the node or its rows changed whole.
            def note(events: list[Any]) -> None:
                for event in events:
                    path = list(event.path)
                    if not path:
                        rows.update(dict.fromkeys(event.keys))
                        continue
                    node_id, tail = path[0], path[1:]
                    if node_id in rows and rows[node_id] is None:
                        continue
                    whole = (
                        (not tail and "data" in event.keys)
                        or (tail == ["data"] and "rows" in event.keys)
                        or (tail[:2] != ["data", "rows"] and len(tail) > 1)
                    )
                    if whole:
                        rows[node_id] = None
                        continue
                    seen = rows.setdefault(node_id, set())
                    if tail[:2] == ["data", "rows"]:
                        seen.update([tail[2]] if len(tail) > 2 else event.keys)

            return note

        nodes, edges = self._touched
        return (
            self._nodes.observe_deep(watch(nodes)),
            self._edges.observe_deep(watch(edges)),
            self._nodes.observe_deep(watch_rows(self._touched_rows)),
        )

    def _changed(
        self, nodes: Stored, edges: Stored
    ) -> tuple[dict[str, Any], dict[str, Any], tuple[set[str], set[str]]]:
        # The document as plain values, read only where it was touched since the last repair.
        changed = (set(self._touched[0]), set(self._touched[1]))
        now, now_edges = dict(nodes), dict(edges)
        for node_id in changed[0]:
            if node_id in self._nodes:
                now[node_id] = self._read_node(node_id, self._nodes[node_id])
            else:
                now.pop(node_id, None)
        for edge_id in changed[1]:
            if edge_id in self._edges:
                edge = self._edges[edge_id]
                now_edges[edge_id] = edge.to_py() if hasattr(edge, "to_py") else edge
            else:
                now_edges.pop(edge_id, None)
        return now, now_edges, changed

    def _board(self, nodes: Stored, edges: Stored, last: BoardDoc) -> BoardDoc:
        # An element becomes a model once, not on every check: unchanged ones are taken as made.
        def models(
            cache: dict[str, tuple[Any, Any]],
            ids: list[str],
            stored: Stored,
            adapter: TypeAdapter,
            as_json: Any,
        ) -> list[Any]:
            out = []
            for item_id in ids:
                have = cache.get(item_id)
                if have is None or have[0] is not stored[item_id]:
                    model = adapter.validate_python(as_json(item_id, stored[item_id]))
                    have = cache[item_id] = (stored[item_id], model)
                out.append(have[1])
            for item_id in cache.keys() - stored.keys():
                del cache[item_id]
            return out

        return BoardDoc.model_construct(
            nodes=models(self._node_models, _ordered(nodes), nodes, _NODE, json_node),
            edges=models(
                self._edge_models,
                sorted(edges),
                edges,
                _EDGE,
                lambda edge_id, edge: {"id": edge_id, **edge},
            ),
            viewport=last.viewport,
        )

    def repair(
        self, last: BoardDoc, locked: frozenset[str] = frozenset(), hold: bool = True
    ) -> tuple[BoardDoc, list[str]]:
        """Fixes what a merge broke and returns the board as it now stands, valid."""
        # Given the board the previous repair returned (its viewport may differ), only what
        # changed since is read and validated. Any other `last` means a check of everything.
        if self._watch is None:
            self._watch = self._watch_changes()
        checked, self._checked = self._checked, None
        changed: tuple[set[str], set[str]] | None = None
        done = False
        try:
            if checked and last.nodes is checked[2].nodes and last.edges is checked[2].edges:
                previous = checked[0]
                nodes, edges, changed = self._changed(checked[0], checked[1])
            else:
                previous = from_board(last)[0]
                nodes, edges = self.read()
            good, kept, notes = repaired(
                nodes,
                edges,
                previous,
                changed,
                locked,
                made=self._node_models,
                hold=hold,
                relocked=self.relocked(),
            )
            self.write(good, kept, current=(nodes, edges))
            # Rows the repair itself rewrote are read again next time.
            for node_id in [
                n for n in self._row_cache if n not in good or good.get(n) is not nodes.get(n)
            ]:
                del self._row_cache[node_id]
            board = self._board(good, kept, last)
            check_doc(board)
            done = True
        finally:
            # A repair that failed leaves nothing to start from: the next one checks everything.
            for touched in self._touched:
                touched.clear()
            self._touched_rows.clear()
            self._relocked.clear()
            if changed is None or not done:
                self._row_cache.clear()
        self._checked = (good, kept, board)
        return board, notes
