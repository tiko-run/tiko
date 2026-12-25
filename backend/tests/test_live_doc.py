import json
import random
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.adapters.live.rooms import Room
from app.domain.boards import MAX_NODES, BoardDoc, check_doc
from app.domain.live import LiveDoc, from_board, repaired, stored_node, to_json
from app.domain.tasks import now_iso  # noqa: F401 - keeps the import graph as the app has it
from app.domain.welcome import welcome_doc

FIXTURES = json.loads(
    (Path(__file__).parents[2] / "frontend/src/live/projection.fixtures.json").read_text()
)


def board(nodes: list[dict], edges: list[dict] | None = None) -> BoardDoc:
    return BoardDoc.model_validate({"nodes": nodes, "edges": edges or []})


def sticky(node_id: str, **extra) -> dict:
    return {
        "id": node_id,
        "type": "sticky",
        "position": {"x": 10, "y": 20},
        "data": {"text": node_id, "color": "yellow"},
        **extra,
    }


def frame(node_id: str, x: float = 100, y: float = 200) -> dict:
    return {"id": node_id, "type": "frame", "position": {"x": x, "y": y}, "data": {"title": ""}}


EVERY_TYPE = board(
    [
        frame("frame"),
        {
            "id": "card",
            "type": "task_card",
            "parentId": "frame",
            "position": {"x": 1, "y": 2},
            "data": {"key": "DEV-1", "collapsed": True},
        },
        {
            "id": "timer",
            "type": "timer",
            "parentId": "card",
            "position": {"x": 3, "y": 4},
            "data": {"note": "ping", "dueAt": "2030-01-01T10:00:00Z", "repeat": "daily"},
        },
        sticky("sticky", width=200, height=120),
        {"id": "text", "type": "text", "position": {"x": 0, "y": 0}, "data": {"text": "hello"}},
        {
            "id": "gantt",
            "type": "module",
            "position": {"x": 5, "y": 5},
            "data": {"kind": "future_kind", "content": {"rows": [1, 2, {"a": None}]}},
        },
        {"id": "free", "type": "anchor", "position": {"x": 9, "y": 9}, "data": {}},
    ],
    [
        {
            "id": "e1",
            "source": "sticky",
            "target": "free",
            "sourceHandle": "right",
            "data": {"label": {"text": "then", "at": 0.75, "size": "small"}},
        }
    ],
)


def as_json(doc: BoardDoc) -> dict:
    """The board as REST returns it; edges by id, the one order the shared document keeps."""
    out = doc.model_dump(mode="json", exclude_none=True)
    out["edges"].sort(key=lambda edge: edge["id"])
    return out


@pytest.mark.parametrize("case", FIXTURES, ids=lambda case: case["name"])
def test_projection_fixtures(case):
    assert to_json(case["nodes"], case["edges"]) == case["json"]


@pytest.mark.parametrize(
    "doc",
    [EVERY_TYPE, BoardDoc.model_validate(welcome_doc(datetime.now(UTC)))],
    ids=["every type", "welcome board"],
)
def test_a_board_survives_the_shared_document_and_a_restart(doc):
    live = LiveDoc()
    live.apply_json(doc)
    again = LiveDoc(live.state())
    restored, notes = again.repair(doc)
    assert notes == []
    assert as_json(restored) == as_json(doc)


def test_apply_json_touches_only_what_differs():
    live = LiveDoc()
    live.apply_json(EVERY_TYPE)
    updates: list[bytes] = []
    live.doc.observe(lambda event: updates.append(event.update))
    live.apply_json(EVERY_TYPE)
    assert updates == []

    moved = as_json(EVERY_TYPE)
    moved["nodes"][3]["position"]["x"] = 500
    live.apply_json(BoardDoc.model_validate(moved))
    assert len(updates) == 1 and len(updates[0]) < 80
    assert live.read()[0]["sticky"]["place"]["x"] == 500


def test_apply_json_removes_what_is_gone():
    live = LiveDoc()
    live.apply_json(EVERY_TYPE)
    live.apply_json(board([sticky("sticky")]))
    nodes, edges = live.read()
    assert list(nodes) == ["sticky"] and edges == {}


def fix(nodes: dict, edges: dict | None = None, previous: BoardDoc | None = None):
    good, kept, notes = repaired(nodes, edges or {}, from_board(previous or board([]))[0])
    doc = BoardDoc.model_validate(to_json(good, kept))
    check_doc(doc)
    return good, kept, notes


def test_a_card_dropped_into_a_deleted_frame_stays_where_it_was_dropped():
    before = board([frame("frame", 100, 200), sticky("other")])
    nodes = {
        "other": stored_node(sticky("other"), 1),
        "card": stored_node({**sticky("card"), "parentId": "frame"}, 2),
    }
    good, _, notes = fix(nodes, previous=before)
    assert good["card"]["place"] == {"x": 110, "y": 220}
    assert notes == ["node_detached"]


def test_frames_and_modules_cannot_be_nested():
    nodes = {
        "outer": stored_node(frame("outer", 100, 100), 0),
        "inner": stored_node({**frame("inner", 5, 5), "parentId": "outer"}, 1),
        "card": stored_node({**sticky("card"), "parentId": "inner"}, 2),
    }
    good, _, _ = fix(nodes)
    assert good["inner"]["place"] == {"x": 105, "y": 105}
    assert good["card"]["place"]["parentId"] == "inner"


def test_a_child_of_a_non_frame_is_detached_and_a_parent_loop_is_broken():
    nodes = {
        "a": stored_node({**sticky("a"), "parentId": "b"}, 0),
        "b": stored_node({**sticky("b"), "parentId": "a"}, 1),
    }
    good, _, _ = fix(nodes)
    assert all("parentId" not in node["place"] for node in good.values())


def test_a_timer_goes_with_its_holder():
    timer = {"id": "t", "type": "timer", "position": {"x": 0, "y": 0}, "data": {}}
    nodes = {
        "kept": stored_node({**timer, "id": "kept", "parentId": "card"}, 0),
        "card": stored_node(sticky("card"), 1),
        "lost": stored_node({**timer, "id": "lost", "parentId": "gone"}, 2),
        "free": stored_node({**timer, "id": "free"}, 3),
    }
    good, _, notes = fix(nodes)
    assert set(good) == {"kept", "card", "free"} and notes == ["timer_dropped"]


def test_an_arrow_to_a_missing_node_disappears_with_its_anchor():
    nodes = {
        "a": stored_node(sticky("a"), 0),
        "free": stored_node({"id": "free", "type": "anchor", "position": {"x": 1, "y": 1}}, 1),
    }
    edges = {"e1": {"source": "gone", "target": "free"}, "e2": {"source": "a", "target": "a"}}
    good, kept, notes = fix(nodes, edges)
    assert set(good) == {"a"} and set(kept) == {"e2"}
    assert notes == ["edge_dropped", "anchor_dropped"]


def test_an_arrow_with_a_broken_label_is_dropped_like_any_broken_arrow():
    nodes = {"a": stored_node(sticky("a"), 0), "b": stored_node(sticky("b"), 1)}
    label = {"source": "a", "target": "b"}
    edges = {
        "good": {**label, "data": {"label": {"text": "ok"}}},
        "bad": {**label, "data": {"label": {"text": "x" * 501}}},
    }
    _, kept, notes = fix(nodes, edges)
    assert set(kept) == {"good"} and notes == ["edge_dropped"]


@pytest.mark.parametrize(
    "broken",
    [
        None,
        "text",
        {"type": "sticky"},
        {**stored_node(sticky("x"), 0), "data": {"text": "x" * 5001}},
        {**stored_node(sticky("x"), 0), "type": "hologram"},
        {**stored_node(sticky("x"), 0), "place": {"x": "left", "y": 0}},
        {**stored_node(sticky("x"), 0), "order": "top"},
        stored_node(
            {
                "id": "x",
                "type": "task_card",
                "position": {"x": 0, "y": 0},
                "data": {"key": "not a key"},
            },
            0,
        ),
    ],
)
def test_a_broken_node_is_restored_or_removed(broken):
    known = board([sticky("x")])
    good, _, notes = fix({"x": broken}, previous=known)
    assert good["x"]["data"] == {"text": "x", "color": "yellow"} and notes == ["node_restored"]
    good, _, notes = fix({"x": broken})
    assert good == {} and notes == ["node_dropped"]


def test_nodes_over_the_limit_are_the_ones_just_added():
    before = board([sticky(f"old{i}") for i in range(MAX_NODES - 1)])
    nodes = from_board(before)[0]
    nodes["new1"] = stored_node(sticky("new1"), -5)
    nodes["new2"] = stored_node(sticky("new2"), 9999)
    good, _, notes = fix(nodes, previous=before)
    assert len(good) == MAX_NODES and "new2" not in good and "new1" in good
    assert notes == ["over_node_limit"]


def test_concurrent_edits_always_merge_into_a_valid_board():
    """Two people edit offline in every way the canvas allows, then merge."""
    rng = random.Random(9)
    for _ in range(40):
        start = EVERY_TYPE
        server = LiveDoc()
        server.apply_json(start)
        tabs = [LiveDoc(server.state()), LiveDoc(server.state())]
        for tab in tabs:
            nodes, edges = tab.read()
            for _ in range(6):
                ids = list(nodes)
                move = rng.choice(["delete", "reparent", "add", "edge", "text"])
                if move == "delete" and ids:
                    nodes.pop(rng.choice(ids))
                elif move == "reparent" and ids:
                    nodes[rng.choice(ids)]["place"]["parentId"] = rng.choice(ids + ["nowhere"])
                elif move == "add":
                    new = f"n{rng.random()}"
                    nodes[new] = stored_node(sticky(new), rng.random() * 10)
                    if ids and rng.random() < 0.5:
                        nodes[new]["place"]["parentId"] = rng.choice(ids)
                elif move == "edge" and ids:
                    edges[f"e{rng.random()}"] = {"source": rng.choice(ids), "target": "free"}
                elif move == "text" and "sticky" in nodes:
                    nodes["sticky"]["data"]["text"] = "x" * rng.choice([3, 6000])
            tab.write(nodes, edges, origin="tab")
        for tab in tabs:
            server.doc.apply_update(tab.state())
        merged, _ = server.repair(start)
        check_doc(merged)
        again, notes = server.repair(merged)
        assert notes == [] and as_json(again) == as_json(merged)


def test_a_card_under_its_old_type_name_is_kept_and_renamed():
    old = {
        "id": "card",
        "type": "jira_card",
        "position": {"x": 1, "y": 2},
        "data": {"key": "DEMO-1"},
    }
    live = LiveDoc()
    live.write({"card": stored_node(old, 0)}, {})
    repaired_board, notes = live.repair(board([]))
    assert (repaired_board.nodes[0].type, notes) == ("task_card", [])
    assert live.read()[0]["card"]["type"] == "task_card"


def merge(server: LiveDoc, change: Callable[[LiveDoc], None]) -> None:
    """Someone's tab changes the board its own way and the server hears the update."""
    tab = LiveDoc(server.state())
    change(tab)
    server.doc.apply_update(tab.state())


def test_a_broken_element_among_a_thousand_is_repaired_and_the_rest_is_taken_as_it_was():
    start = board(
        [sticky(f"s{n}") for n in range(1000)], [{"id": "e", "source": "s1", "target": "s2"}]
    )
    server = LiveDoc()
    server.apply_json(start)
    last, _ = server.repair(start)

    def spoil(tab: LiveDoc) -> None:
        nodes, edges = tab.read()
        nodes["s500"]["data"]["text"] = "x" * 6000
        nodes["s7"]["place"]["x"] = 77
        tab.write(nodes, edges, origin="tab")

    merge(server, spoil)
    after, notes = server.repair(last)
    assert notes == ["node_restored"]
    check_doc(after)
    moved = {**as_json(last), "nodes": [dict(node) for node in as_json(last)["nodes"]]}
    moved["nodes"][7]["position"] = {"x": 77, "y": 20}
    assert as_json(after) == moved
    assert server.read()[0]["s500"]["data"]["text"] == "s500"
    # Only the two touched elements were made anew; the rest are the objects of the last check.
    remade = [new.id for old, new in zip(last.nodes, after.nodes, strict=True) if new is not old]
    assert remade == ["s7", "s500"] and after.edges[0] is last.edges[0]

    again, notes = server.repair(after)
    assert notes == [] and as_json(again) == as_json(after)
    assert all(new is old for old, new in zip(after.nodes, again.nodes, strict=True))


def test_after_a_repair_that_failed_the_next_one_checks_everything():
    server = LiveDoc()
    server.apply_json(EVERY_TYPE)
    last, _ = server.repair(EVERY_TYPE)

    def spoil(tab: LiveDoc) -> None:
        nodes, edges = tab.read()
        nodes["sticky"]["data"]["text"] = "x" * 6000
        nodes["text"]["place"]["x"] = 77
        nodes.pop("frame")
        tab.write(nodes, edges, origin="tab")

    merge(server, spoil)
    # A caller's mistake stands in for any failure: the repair ends before it has looked.
    with pytest.raises(AttributeError):
        server.repair(None)
    everything = LiveDoc(server.state())
    expected, expected_notes = everything.repair(last)
    after, notes = server.repair(last)
    assert sorted(notes) == sorted(expected_notes) and "node_restored" in notes
    assert as_json(after) == as_json(expected)
    assert server.read() == everything.read()
    # And what follows starts from that check again.
    again, notes = server.repair(after)
    assert notes == [] and all(
        new is old for old, new in zip(after.nodes, again.nodes, strict=True)
    )


def test_a_repair_of_what_changed_is_the_repair_of_everything():
    """Round after round on one document: the board, the notes and the document that a check
    of every element gives from the same last valid state."""
    rng = random.Random(19)
    server = LiveDoc()
    server.apply_json(EVERY_TYPE)
    last, _ = server.repair(EVERY_TYPE)
    seen_notes: set[str] = set()

    def anything(tab: LiveDoc) -> None:
        nodes, edges = tab.read()
        for _ in range(rng.randint(1, 4)):
            ids = list(nodes)
            move = rng.choice(
                [
                    "delete",
                    "reparent",
                    "add",
                    "frame",
                    "timer",
                    "edge",
                    "unedge",
                    "text",
                    "type",
                    "junk",
                ]
            )
            if move == "delete" and ids:
                nodes.pop(rng.choice(ids))
            elif move == "reparent" and ids:
                nodes[rng.choice(ids)]["place"]["parentId"] = rng.choice(ids + ["nowhere"])
            elif move in ("add", "frame"):
                new = f"n{rng.random()}"
                made = sticky(new) if move == "add" else frame(new)
                if rng.random() < 0.2:
                    # The end of an arrow that points at nothing; it lives while an edge holds it.
                    made = {**made, "type": "anchor", "data": {}}
                nodes[new] = stored_node(made, rng.random() * 10)
                if rng.random() < 0.2:
                    nodes[new]["data"]["text"] = "x" * 6000
                if ids and rng.random() < 0.5:
                    nodes[new]["place"]["parentId"] = rng.choice(ids)
            elif move == "timer" and ids:
                new = f"t{rng.random()}"
                made = {"id": new, "type": "timer", "position": {"x": 1, "y": 1}, "data": {}}
                nodes[new] = stored_node({**made, "parentId": rng.choice(ids)}, rng.random() * 10)
            elif move == "edge" and ids:
                ends = ids + ["nowhere"]
                edges[f"e{rng.random()}"] = {"source": rng.choice(ends), "target": rng.choice(ends)}
            elif move == "unedge" and edges:
                edges.pop(rng.choice(list(edges)))
            elif move == "text" and ids:
                node = nodes[rng.choice(ids)]
                node["data"]["text"] = "x" * rng.choice([3, 6000])
            elif move == "type" and ids:
                nodes[rng.choice(ids)]["type"] = rng.choice(["sticky", "frame", "bogus"])
        tab.write(nodes, edges, origin="tab")
        if move == "junk" and ids:
            # Not even a map where a node should be.
            tab.doc["nodes"][rng.choice(ids)] = 5

    for _ in range(300):
        before = server.read()[0]
        merge(server, anything)
        good, kept, expected_notes = repaired(*LiveDoc(server.state()).read(), before)
        last, notes = server.repair(last)
        check_doc(last)
        assert sorted(notes) == sorted(expected_notes)
        assert server.read() == (good, kept)
        assert as_json(last) == as_json(BoardDoc.model_validate(to_json(good, kept)))
        seen_notes.update(notes)
    # The run is worth something only if it broke the board in every way a repair knows.
    assert seen_notes >= {
        "node_restored",
        "node_dropped",
        "node_detached",
        "timer_dropped",
        "edge_dropped",
        "anchor_dropped",
    }


def test_a_ring_of_parents_is_repaired_the_same_in_any_order():
    a = stored_node(sticky("a", parentId="b"), 0)
    b = stored_node(sticky("b", parentId="a"), 1)
    one, _, notes = fix({"a": a, "b": b})
    other, _, _ = fix({"b": b, "a": a})
    assert one == other and notes == ["node_detached", "node_detached"]


def test_reactions_of_two_people_made_at_once_both_stay():
    start = board([sticky("s")])
    ann, bob = LiveDoc(), LiveDoc()
    ann.apply_json(start)
    bob.doc.apply_update(ann.state())
    for live, person in ((ann, "ann"), (bob, "bob")):
        with live.doc.transaction():
            live.read()  # the same shape as the app reads
            live.doc["nodes"]["s"]["data"][f"reaction:{person}"] = ["like"]
    ann.doc.apply_update(bob.state())
    merged, notes = ann.repair(start)
    assert notes == []
    data = as_json(merged)["nodes"][0]["data"]
    assert data["reaction:ann"] == data["reaction:bob"] == ["like"]


def test_an_element_in_a_vote_moves_and_takes_reactions_but_keeps_its_text():
    start = board([sticky("s"), sticky("t")])
    live = LiveDoc()
    live.apply_json(start)
    last, _ = live.repair(start, frozenset({"s"}))
    with live.doc.transaction():
        data = live.doc["nodes"]["s"]["data"]
        data["text"] = "changed"
        data["color"] = "pink"
        data["reaction:ann"] = ["like"]
        live.doc["nodes"]["s"]["size"] = {"width": 999, "height": 999}
        live.doc["nodes"]["s"]["place"] = {"x": 99, "y": 20}
        live.doc["nodes"]["t"]["data"]["text"] = "free"
    fixed, notes = live.repair(last, frozenset({"s"}))
    nodes = {n["id"]: n for n in as_json(fixed)["nodes"]}
    assert notes == ["locked_restored"]
    assert nodes["s"]["data"]["text"] == "s" and nodes["s"]["data"]["reaction:ann"] == ["like"]
    assert nodes["s"]["data"]["color"] == "yellow" and "width" not in nodes["s"]
    assert nodes["s"]["position"]["x"] == 99
    assert nodes["t"]["data"]["text"] == "free"


def test_a_deleted_element_in_a_vote_comes_back_with_its_frame():
    frame = {
        "id": "f",
        "type": "frame",
        "position": {"x": 0, "y": 0},
        "width": 300,
        "height": 300,
        "data": {"title": "F"},
    }
    start = board([frame, sticky("s", parentId="f")])
    live = LiveDoc()
    live.apply_json(start)
    last, _ = live.repair(start, frozenset({"s"}))
    with live.doc.transaction():
        del live.doc["nodes"]["s"]
        del live.doc["nodes"]["f"]
    fixed, notes = live.repair(last, frozenset({"s"}))
    assert {n["id"] for n in as_json(fixed)["nodes"]} == {"f", "s"}
    assert notes.count("locked_restored") == 2


def locked_board() -> tuple[LiveDoc, BoardDoc]:
    start = board(
        [
            frame("f"),
            sticky("s", parentId="f", data={"text": "s", "color": "yellow", "lock": "ann"}),
            {
                "id": "m",
                "type": "module",
                "position": {"x": 0, "y": 0},
                "width": 400,
                "height": 200,
                "data": {"kind": "future_kind", "content": {"rows": [1]}, "lock": "ann"},
            },
        ]
    )
    live = LiveDoc()
    live.apply_json(start)
    last, notes = live.repair(start)
    assert notes == []
    return live, last


def test_a_locked_element_stays_as_it_is_and_takes_reactions():
    live, last = locked_board()
    before = {n["id"]: n for n in as_json(last)["nodes"]}["s"]
    with live.doc.transaction():
        node = live.doc["nodes"]["s"]
        node["place"] = {"x": 99, "y": 20}
        node["size"] = {"width": 999, "height": 999}
        node["data"]["text"] = "changed"
        node["data"]["rotation"] = 45
        node["data"]["reaction:bob"] = ["like"]
    fixed, notes = live.repair(last)
    now = {n["id"]: n for n in as_json(fixed)["nodes"]}["s"]
    assert notes == ["lock_restored"]
    assert now["data"].pop("reaction:bob") == ["like"]
    assert now == before


def test_a_locked_element_comes_back_with_its_frame_when_deleted():
    live, last = locked_board()
    with live.doc.transaction():
        del live.doc["nodes"]["s"]
        del live.doc["nodes"]["f"]
    fixed, _ = live.repair(last)
    nodes = {n["id"]: n for n in as_json(fixed)["nodes"]}
    assert set(nodes) == {"f", "s", "m"} and nodes["s"]["parentId"] == "f"


def test_a_frame_moves_with_the_locked_element_in_it():
    live, last = locked_board()
    with live.doc.transaction():
        live.doc["nodes"]["f"]["place"] = {"x": 700, "y": 0}
    fixed, notes = live.repair(last)
    assert notes == [] and as_json(fixed)["nodes"][0]["position"]["x"] == 700


def test_an_update_that_unlocks_may_change_the_element_too():
    live, last = locked_board()
    with live.doc.transaction():
        node = live.doc["nodes"]["s"]
        del node["data"]["lock"]
        node["place"] = {"x": 99, "y": 20, "parentId": "f"}
    fixed, notes = live.repair(last)
    assert notes == []
    assert {n["id"]: n for n in as_json(fixed)["nodes"]}["s"]["position"]["x"] == 99


def test_a_locked_module_is_worked_in_and_grows_but_does_not_shrink():
    live, last = locked_board()
    with live.doc.transaction():
        node = live.doc["nodes"]["m"]
        node["data"]["content"] = {"rows": [1, 2]}
        node["size"] = {"width": 400, "height": 260}
    fixed, notes = live.repair(last)
    module = {n["id"]: n for n in as_json(fixed)["nodes"]}["m"]
    assert notes == [] and module["height"] == 260
    assert module["data"]["content"] == {"rows": [1, 2]}
    with live.doc.transaction():
        live.doc["nodes"]["m"]["size"] = {"width": 300, "height": 100}
    fixed, notes = live.repair(fixed)
    module = {n["id"]: n for n in as_json(fixed)["nodes"]}["m"]
    assert notes == ["lock_restored"] and (module["width"], module["height"]) == (400, 260)


def test_an_element_in_a_vote_can_be_locked_in_place():
    start = board([sticky("s")])
    live = LiveDoc()
    live.apply_json(start)
    last, _ = live.repair(start, frozenset({"s"}))
    with live.doc.transaction():
        live.doc["nodes"]["s"]["data"]["lock"] = "ann"
    fixed, notes = live.repair(last, frozenset({"s"}))
    assert notes == [] and as_json(fixed)["nodes"][0]["data"]["lock"] == "ann"


def test_a_group_changes_during_a_vote_and_not_under_a_lock():
    start = board([sticky("s"), sticky("k", data={"text": "k", "color": "pink", "lock": "ann"})])
    live = LiveDoc()
    live.apply_json(start)
    last, _ = live.repair(start, frozenset({"s"}))
    with live.doc.transaction():
        for node_id in ("s", "k"):
            live.doc["nodes"][node_id]["data"]["group"] = "g1"
    fixed, notes = live.repair(last, frozenset({"s"}))
    data = {n["id"]: n["data"] for n in as_json(fixed)["nodes"]}
    assert data["s"]["group"] == "g1" and "group" not in data["k"]
    assert notes == ["lock_restored"]


def test_a_restored_copy_moves_locked_elements_back():
    live, last = locked_board()
    copy = last.model_copy(deep=True)
    copy.nodes[1].position.x = 55
    live.apply_json(copy)
    fixed, notes = live.repair(last, hold=False)
    assert notes == []
    assert {n["id"]: n for n in as_json(fixed)["nodes"]}["s"]["position"]["x"] == 55


def test_a_frame_resized_from_its_corner_leaves_what_is_locked_in_place():
    live, last = locked_board()
    with live.doc.transaction():
        # The corner moves by 50 and the browser shifts what is inside back by as much.
        live.doc["nodes"]["f"]["place"] = {"x": 150, "y": 200}
        live.doc["nodes"]["s"]["place"] = {"x": -40, "y": 20, "parentId": "f"}
    fixed, notes = live.repair(last)
    nodes = {n["id"]: n for n in as_json(fixed)["nodes"]}
    assert notes == [] and nodes["s"]["position"]["x"] == -40


def test_an_element_unlocked_edited_and_locked_again_between_checks_keeps_the_edit():
    live, last = locked_board()
    with live.doc.transaction():
        node = live.doc["nodes"]["s"]
        del node["data"]["lock"]
        node["place"] = {"x": 99, "y": 20, "parentId": "f"}
        node["data"]["lock"] = "bob"
    fixed, notes = live.repair(last)
    assert notes == []
    # The next edit meets the lock again.
    with live.doc.transaction():
        live.doc["nodes"]["s"]["place"] = {"x": 5, "y": 5, "parentId": "f"}
    fixed, notes = live.repair(fixed)
    assert notes == ["lock_restored"]
    assert {n["id"]: n for n in as_json(fixed)["nodes"]}["s"]["position"]["x"] == 99


def test_an_edit_under_a_new_lock_is_kept_before_a_rooms_first_check():
    live, last = locked_board()
    fresh = LiveDoc(live.state())
    with fresh.doc.transaction():
        node = fresh.doc["nodes"]["s"]
        del node["data"]["lock"]
        node["place"] = {"x": 99, "y": 20, "parentId": "f"}
        node["data"]["lock"] = "ann"
    fixed, _ = fresh.repair(last)
    assert {n["id"]: n for n in as_json(fixed)["nodes"]}["s"]["position"]["x"] == 99


def test_a_locked_module_swapped_for_another_kind_comes_back_whole():
    plan = {"start": "2027-01-01", "end": "2027-02-01", "rows": []}
    node = {
        "id": "g",
        "type": "module",
        "position": {"x": 0, "y": 0},
        "width": 400,
        "height": 200,
        "data": {"kind": "gantt", "content": plan, "lock": "ann"},
    }
    live = LiveDoc()
    start = board([node])
    live.apply_json(start)
    last, _ = live.repair(start)
    swapped = {**node, "data": {"kind": "future_kind", "content": {}, "lock": "ann"}}
    live.apply_json(board([swapped]))
    fixed, notes = live.repair(last)
    assert notes == ["lock_restored"]
    assert as_json(fixed)["nodes"] == as_json(last)["nodes"]


def test_a_dry_run_sees_an_edit_made_between_unlocking_and_locking_again():
    live, last = locked_board()
    with live.doc.transaction():
        node = live.doc["nodes"]["s"]
        del node["data"]["lock"]
        node["place"] = {"x": 99, "y": 20, "parentId": "f"}
        node["data"]["lock"] = "bob"
    room = SimpleNamespace(live=live, last=last, locked=frozenset(), locked_until=None)
    seen, _ = Room._repaired_view(room)
    fixed, _ = live.repair(last)
    assert seen["s"]["place"]["x"] == 99
    assert seen == from_board(fixed)[0]


def test_an_element_of_a_vote_dragged_into_a_hidden_frame_comes_back():
    start = board([frame("f") | {"data": {"title": "", "hidden": True}}, sticky("s")])
    live = LiveDoc()
    live.apply_json(start)
    last, _ = live.repair(start)
    with live.doc.transaction():
        live.doc["nodes"]["s"]["place"] = {"x": 10, "y": 10, "parentId": "f"}
    fixed, notes = live.repair(last, frozenset({"s"}))
    assert notes == ["locked_restored"]
    assert "parentId" not in {n["id"]: n for n in as_json(fixed)["nodes"]}["s"]


def test_a_frame_holding_a_vote_comes_back_into_view():
    live, last = locked_board()
    with live.doc.transaction():
        live.doc["nodes"]["f"]["data"]["hidden"] = True
    held_back, notes = live.repair(last, frozenset({"s"}))
    assert notes == ["locked_restored"]
    assert "hidden" not in {n["id"]: n for n in as_json(held_back)["nodes"]}["f"]["data"]
    with live.doc.transaction():
        live.doc["nodes"]["f"]["data"]["hidden"] = True
    _, notes = live.repair(held_back)
    assert notes == []
