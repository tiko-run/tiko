"""Keys that keep a Gantt plan (spec 056): REST, with rights and saved copies."""

import pytest
from fastapi.testclient import TestClient

from app.api.v1 import deps as v1_deps
from app.config import Settings
from app.domain.modules import GANTT_BYTES, content_bytes
from app.main import create_app
from tests.conftest import signed_in
from tests.test_api_keys import make_key, with_key
from tests.test_api_v1_read import board
from tests.test_mcp import gantt_node

ROW = {"id": "p", "title": "Payments", "start": "2026-10-05", "end": "2026-10-09"}
PEOPLE = {"nodes": [gantt_node("g1", [ROW, {**ROW, "id": "c", "title": "Checkout"}])], "edges": []}


@pytest.fixture
def app():
    return create_app(Settings(db_path=":memory:"))


@pytest.fixture
def admin(app) -> TestClient:
    return signed_in(app)


def code(response) -> str:
    return response.json()["error"]["code"]


def steps(key, board_id, module, *items):
    return key.patch(f"/api/v1/boards/{board_id}/modules/{module}", json={"steps": list(items)})


def copies(key, board_id) -> list[dict]:
    return key.get(f"/api/v1/boards/{board_id}/copies").json()["copies"]


def plan(key, board_id, module) -> dict:
    return key.get(f"/api/v1/boards/{board_id}/modules/{module}").json()["gantt"]


def test_a_key_adds_a_gantt_and_keeps_it(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    made = key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "title": "Q1", "start": "2026-10-01", "end": "2026-12-31"},
    )
    assert made.status_code == 201, made.json()
    assert made.json()["created"] == ["q1"]
    answer = steps(
        key,
        board_id,
        "q1",
        {
            "op": "add_row",
            "id": "p",
            "title": "Payments",
            "start": "2026-10-05",
            "end": "2026-10-30",
        },
        {"op": "add_row", "title": "Checkout", "parent": "p"},
        {"op": "add_row", "task": "DEMO-1", "parent": "p"},
    )
    assert answer.status_code == 200, answer.json()
    body = answer.json()
    assert [m["step"] for m in body["created"]] == [0, 1, 2]
    rows = {r["id"]: r for r in body["rows"]}
    task_row = rows[body["created"][2]["id"]]
    assert task_row["key"] == "DEMO-1" and task_row["parent"] == "p"
    assert [r["id"] for r in plan(key, board_id, "q1")["rows"]][0] == "p"
    # A plan is people's work too: the first change saves the board, the next one need not.
    assert len(copies(key, board_id)) == 1
    again = steps(key, board_id, "q1", {"op": "update_row", "id": "p", "shift": 7})
    assert again.status_code == 200, again.json()
    assert len(copies(key, board_id)) == 1


def test_a_write_key_keeps_off_a_persons_gantt(app, admin):
    board_id = board(admin, "Plan", PEOPLE)
    key = with_key(app, make_key(admin, scope="write")["token"])
    refused = steps(key, board_id, "g1", {"op": "remove_row", "id": "c"})
    assert code(refused) == "not_api_element"
    assert len(plan(key, board_id, "g1")["rows"]) == 2


def test_a_full_key_changes_a_persons_gantt_after_a_copy(app, admin):
    assert admin.put("/api/settings", json={"full_keys": True}).status_code == 200
    board_id = board(admin, "Plan", PEOPLE)
    key = with_key(app, make_key(admin, scope="full")["token"])
    moved = steps(
        key,
        board_id,
        "g1",
        {"op": "move_row", "id": "c", "parent": "p"},
        {"op": "update_row", "id": "p", "title": "Payments v2"},
    )
    assert moved.status_code == 200, moved.json()
    rows = plan(key, board_id, "g1")["rows"]
    assert [(r["id"], r.get("parent")) for r in rows] == [("p", None), ("c", "p")]
    (saved,) = copies(key, board_id)
    assert saved["reason"] == "key"
    # A second call with nobody else's edit between shares that copy.
    again = steps(key, board_id, "g1", {"op": "update_row", "id": "c", "shift": 7})
    assert again.status_code == 200, again.json()
    assert [c["id"] for c in copies(key, board_id)] == [saved["id"]]


def test_a_failing_step_names_itself_and_changes_nothing(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "start": "2026-10-01", "end": "2026-12-31"},
    )
    failed = steps(
        key,
        board_id,
        "q1",
        {"op": "add_row", "id": "a", "title": "A"},
        {"op": "move_row", "id": "nope", "parent": "a"},
    )
    assert failed.status_code == 422
    assert failed.json()["error"]["message"] == "step 1 (move_row): row nope not found"
    assert plan(key, board_id, "q1")["rows"] == []
    missing = steps(key, board_id, "nope", {"op": "set_range", "scale": "month"})
    assert missing.status_code == 404


def test_a_gantt_open_in_a_tab_takes_steps_and_the_tab_sees_them(app, admin):
    from tests.test_live import Tab

    assert admin.put("/api/settings", json={"full_keys": True}).status_code == 200
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="full")["token"])
    headers = {"cookie": f"tiko_session={admin.cookies.get('tiko_session')}"}
    sockets = TestClient(app)
    sockets.__enter__()
    try:
        with sockets.websocket_connect(
            f"/api/boards/{board_id}/live?shape=2", headers=headers
        ) as socket:
            tab = Tab(socket)
            # As the web app writes it: rows without `collapsed`.
            tab.add(gantt_node("g1", [ROW]) | {"width": 960, "height": 320}, order=5)
            assert "g1" in tab.ids()
            answer = steps(key, board_id, "g1", {"op": "add_row", "id": "n", "title": "New"})
            assert answer.status_code == 200, answer.json()
            tab.sync()
            content = tab.live.read()[0]["g1"]["data"]["content"]
            assert [r["id"] for r in content["rows"]] == ["p", "n"]
            (saved,) = copies(key, board_id)
            again = steps(key, board_id, "g1", {"op": "update_row", "id": "n", "shift": 7})
            assert again.status_code == 200, again.json()
            assert [c["id"] for c in copies(key, board_id)] == [saved["id"]]
    finally:
        sockets.__exit__(None, None, None)


def test_milestones_and_links_through_rest(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "start": "2026-10-01", "end": "2026-12-31"},
    )
    answer = steps(
        key,
        board_id,
        "q1",
        {"op": "add_row", "id": "a", "title": "API"},
        {"op": "add_row", "id": "b", "title": "Client"},
        {"op": "link", "from": "a", "to": "b"},
        {"op": "add_milestone", "date": "2026-12-01", "title": "Beta"},
    )
    assert answer.status_code == 200, answer.json()
    assert [m["step"] for m in answer.json()["created"]] == [0, 1, 2, 3]
    read = plan(key, board_id, "q1")
    assert read["links"] == [{"from": "a", "to": "b"}]
    assert read["milestones"][0]["title"] == "Beta"
    stage = {"op": "add_stage", "row": "a", "type": "t", "start": "2026-10-05", "end": "2026-10-09"}
    unknown = steps(key, board_id, "q1", stage)
    assert unknown.json()["error"]["message"] == "step 0 (add_stage): stage type t not found"
    types = key.get("/api/v1/planning").json()["types"]
    staged = steps(key, board_id, "q1", stage | {"type": types[0]["id"]})
    assert staged.status_code == 200, staged.json()
    (row,) = staged.json()["rows"]
    assert row["stages"][0]["type"]["id"] == types[0]["id"]


def test_a_missing_task_names_its_step_and_a_gantt_takes_x_and_y_together(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    half = key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "start": "2026-10-01", "end": "2026-12-31", "y": 500},
    )
    assert half.status_code == 422
    key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "start": "2026-10-01", "end": "2026-12-31"},
    )
    missing = steps(
        key,
        board_id,
        "q1",
        {"op": "add_row", "id": "a", "title": "A"},
        {"op": "add_row", "task": "DEMO-9999"},
    )
    assert missing.json()["error"]["message"].startswith("step 1 (add_row): ")


def test_a_shift_pushes_the_rows_waiting_for_it(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    made = key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "title": "Q1", "start": "2026-10-01", "end": "2026-12-31"},
    )
    assert made.status_code == 201, made.json()
    setup = steps(
        key,
        board_id,
        "q1",
        {"op": "add_row", "id": "a", "title": "Design", "start": "2026-10-05", "end": "2026-10-09"},
        {"op": "add_row", "id": "b", "title": "Build", "start": "2026-10-12", "end": "2026-10-16"},
        {"op": "link", "id": "l1", "from": "a", "to": "b"},
    )
    assert setup.status_code == 200, setup.json()
    answer = steps(key, board_id, "q1", {"op": "update_row", "id": "a", "shift": 7})
    assert answer.status_code == 200, answer.json()
    assert answer.json()["pushed"] == ["b"]
    rows = {r["id"]: r for r in plan(key, board_id, "q1")["rows"]}
    assert (rows["b"]["start"], rows["b"]["end"]) == ("2026-10-17", "2026-10-21")


def _q1(key, board_id):
    made = key.post(
        f"/api/v1/boards/{board_id}/modules",
        json={"id": "q1", "title": "Q1", "start": "2026-10-01", "end": "2026-12-31"},
    )
    assert made.status_code == 201, made.json()


def test_a_key_reads_relations_by_group(app, admin):
    key = with_key(app, make_key(admin, scope="read")["token"])
    answer = key.post("/api/v1/tasks/relations", json={"tasks": ["DEMO-4", "DEMO-3"]})
    assert answer.status_code == 200, answer.json()
    found = answer.json()["tasks"]
    assert [(t["key"], t["source"]) for t in found] == [("DEMO-4", "demo"), ("DEMO-3", "demo")]
    groups = {g["id"]: g for g in found[0]["groups"]}
    assert [t["key"] for t in groups["children"]["tasks"]] == ["DEMO-1", "DEMO-5", "DEMO-9"]
    assert groups["link:10000:in"]["blocking"] and groups["link:10000:in"]["kind"] == "link"
    assert found[1]["groups"] == []


def test_add_row_brings_children_deeper_and_a_blocking_line(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    _q1(key, board_id)
    answer = steps(
        key,
        board_id,
        "q1",
        {"op": "add_row", "id": "e", "task": "DEMO-4", "bring": ["children", "link:10000:in"]},
        {"op": "add_row", "id": "f", "task": "DEMO-7"},
    )
    assert answer.status_code == 200, answer.json()
    body = answer.json()
    (brought,) = body["brought"]
    assert brought["step"] == 0 and len(brought["rows"]) == 4 and brought["lines"] == 1
    assert {r["id"] for r in body["rows"]} >= set(brought["rows"]) | {"e", "f"}
    gantt = plan(key, board_id, "q1")
    rows = {r["key"]: r for r in gantt["rows"]}
    assert [r["key"] for r in gantt["rows"]][:5] == [
        "DEMO-4",
        "DEMO-1",
        "DEMO-5",
        "DEMO-9",
        "DEMO-2",
    ]
    assert {rows[k]["parent"] for k in ("DEMO-1", "DEMO-5", "DEMO-9")} == {"e"}
    assert rows["DEMO-2"].get("parent") is None
    # DEMO-4 is blocked by DEMO-2: the line runs from DEMO-2 to it.
    assert [(link["from"], link["to"]) for link in gantt["links"]] == [(rows["DEMO-2"]["id"], "e")]
    deeper = steps(
        key,
        board_id,
        "q1",
        {"op": "remove_row", "id": "e", "branch": True},
        {"op": "add_row", "id": "e2", "task": "DEMO-4", "bring": ["children"], "deeper": True},
    )
    assert deeper.status_code == 200, deeper.json()
    rows = {r["key"]: r for r in plan(key, board_id, "q1")["rows"]}
    assert rows["DEMO-8"]["parent"] == rows["DEMO-1"]["id"]
    assert deeper.json()["brought"][0]["already"] == 0


def test_a_dry_run_brings_without_writing_and_bring_needs_a_task(app, admin):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    _q1(key, board_id)
    url = f"/api/v1/boards/{board_id}/modules/q1"
    step = {"op": "add_row", "task": "DEMO-4", "bring": ["children"]}
    dry = key.patch(url, json={"steps": [step], "dry_run": True})
    assert dry.status_code == 200, dry.json()
    assert len(dry.json()["brought"][0]["rows"]) == 3
    assert plan(key, board_id, "q1")["rows"] == []
    plain = {"op": "add_row", "title": "X", "bring": ["children"]}
    refused = key.patch(url, json={"steps": [plain]})
    assert refused.status_code == 422, refused.json()


def test_bringing_spends_one_more_search(app, admin, monkeypatch):
    board_id = board(admin, "Plan", {"nodes": [], "edges": []})
    key = with_key(app, make_key(admin, scope="write")["token"])
    _q1(key, board_id)
    monkeypatch.setattr(v1_deps, "SEARCHES", 2)
    plain = steps(key, board_id, "q1", {"op": "add_row", "task": "DEMO-3"})
    assert plain.status_code == 200, plain.json()
    # The task costs the last search; asking for what it brings is one past the budget.
    bring = {"op": "add_row", "task": "DEMO-4", "bring": ["children"]}
    refused = steps(key, board_id, "q1", bring)
    assert code(refused) == "rate_limited"
    assert [r["key"] for r in plan(key, board_id, "q1")["rows"]] == ["DEMO-3"]


def near_full_plan() -> list[dict]:
    """Rows that leave the plan a few hundred bytes short of GANTT_BYTES once normalized."""
    target = GANTT_BYTES - 300
    stage = {"type": "t", "start": "2026-10-05", "end": "2026-10-09"}
    people = [f"person-with-a-long-id-{k:03}" for k in range(10)]
    rows: list[dict] = []

    def size() -> int:
        return content_bytes(
            {"start": "2026-10-01", "end": "2026-12-31", "scale": "week", "labelWidth": 160}
            | {"rows": rows, "milestones": [], "links": []}
        )

    def row(i: int, title: str, stages: bool) -> dict:
        made = {"id": f"r{i}", "title": title, "start": "2026-10-05", "end": "2026-10-09"}
        made["collapsed"] = False
        return made | ({"stages": [{**stage, "id": f"s{i}", "people": people}]} if stages else {})

    while True:
        rows.append(row(len(rows), "п" * 199, True))
        if size() > target:
            rows.pop()
            break
    while True:
        rows.append(row(len(rows), "", False))
        bare = size()
        if bare > target:
            rows.pop()
            return rows
        rows[-1]["title"] = "п" * min(199, (target - bare) // 2)


def test_rest_refuses_a_step_past_1000_rows_or_768_kb(app, admin):
    assert admin.put("/api/settings", json={"full_keys": True}).status_code == 200
    key = with_key(app, make_key(admin, scope="full")["token"])
    thousand = [{**ROW, "id": f"r{i}"} for i in range(1000)]
    rows_board = board(admin, "Rows", {"nodes": [gantt_node("g1", thousand)], "edges": []})
    one_more = steps(key, rows_board, "g1", {"op": "add_row", "title": "One more"})
    assert (one_more.status_code, code(one_more)) == (422, "validation_failed")
    assert "at most 1000 rows" in one_more.json()["error"]["message"]

    heavy = near_full_plan()
    bytes_board = board(admin, "Bytes", {"nodes": [gantt_node("g1", heavy)], "edges": []})
    small = steps(key, bytes_board, "g1", {"op": "add_row", "title": "A"})
    assert small.status_code == 200, small.json()
    big = steps(key, bytes_board, "g1", {"op": "add_row", "title": "п" * 199})
    assert (big.status_code, code(big)) == (422, "validation_failed")
    assert "over 768 KB" in big.json()["error"]["message"]
    assert len(plan(key, bytes_board, "g1")["rows"]) == len(heavy) + 1


def test_rows_move_to_another_gantt_and_a_copy_comes_first(app, admin):
    assert admin.put("/api/settings", json={"full_keys": True}).status_code == 200
    rows = [ROW, {**ROW, "id": "c", "title": "Checkout", "parent": "p"}, {**ROW, "id": "z"}]
    here = gantt_node("g1", rows)
    here["data"]["content"]["links"] = [{"id": "l", "from": "c", "to": "z"}]
    there = gantt_node("g2", [{**ROW, "id": "x"}])
    board_id = board(admin, "Plan", {"nodes": [here, there], "edges": []})
    url = f"/api/v1/boards/{board_id}/modules/g1/move"
    writer = with_key(app, make_key(admin, scope="write", name="w")["token"])
    refused = writer.post(url, json={"rows": ["p"], "to": "g2"})
    assert (refused.status_code, code(refused)) == (409, "not_api_element")

    key = with_key(app, make_key(admin, scope="full")["token"])
    dry = key.post(url, json={"rows": ["p"], "to": "g2", "dry_run": True}).json()
    assert dry["dry_run"] is True and copies(key, board_id) == []
    moved = key.post(url, json={"rows": ["p"], "to": "g2", "parent": "x"})
    assert moved.status_code == 200, moved.json()
    body = moved.json()
    assert [(r["id"], r.get("parent")) for r in body["rows"]] == [("p", "x"), ("c", "p")]
    assert body["unlinked"] == [{"from": "c", "to": "z"}] and body["renamed"] == {}
    assert [r["id"] for r in plan(key, board_id, "g1")["rows"]] == ["z"]
    assert [r["id"] for r in plan(key, board_id, "g2")["rows"]] == ["x", "p", "c"]
    assert len(copies(key, board_id)) == 1
    again = key.post(url, json={"rows": ["p"], "to": "g2"})
    assert (again.status_code, code(again)) == (422, "validation_failed")
    assert key.post(url, json={"rows": ["z"], "to": "nope"}).status_code == 404
