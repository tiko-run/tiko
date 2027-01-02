"""The MCP server at /api/mcp, driven by the SDK's own client over HTTP (spec 046)."""

import asyncio
import socket
import threading
import time
import uuid

import httpx2
import pytest
import uvicorn
from fastapi.testclient import TestClient
from mcp.client import Client
from mcp.client.streamable_http import streamable_http_client

from app.adapters.storage import postgres as pg
from app.api.v1 import deps as v1_deps
from app.config import Settings
from app.domain.accounts import Person, hash_password
from app.main import create_app
from tests.conftest import PASSWORD, signed_in
from tests.test_api_keys import make_key
from tests.test_api_v1_read import DOC, board
from tests.test_membership import add_workspace
from tests.test_people import invite, join

READ_TOOLS = [
    "list_boards",
    "read_board",
    "read_gantt",
    "read_planning",
    "read_relations",
    "read_workload",
    "search_tasks",
]


@pytest.fixture
def served():
    """The whole app on a real port, its lifespan running, and a signed-in admin."""
    app = create_app(Settings(db_path=":memory:"))
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.02)
    yield app, f"http://127.0.0.1:{port}", signed_in(app)
    server.should_exit = True
    thread.join(5)


def call(url: str, token: str, steps, mode: str = "auto", host: str | None = None):
    """Runs `steps(client)` in an MCP session signed in with `token`."""

    async def run():
        headers = {"authorization": f"Bearer {token}"} | ({"host": host} if host else {})
        http = httpx2.AsyncClient(headers=headers, timeout=30)
        transport = streamable_http_client(f"{url}/api/mcp", http_client=http)
        async with Client(transport, mode=mode) as client:
            return await steps(client)

    return asyncio.run(run())


async def tool_names(client) -> list[str]:
    return sorted(tool.name for tool in (await client.list_tools()).tools)


@pytest.mark.parametrize("mode", ["auto", "legacy"])
def test_a_read_key_reads_boards_on_either_protocol(served, mode):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin)["token"]

    async def steps(client):
        names = await tool_names(client)
        listed = await client.call_tool("list_boards", {})
        outline = await client.call_tool("read_board", {"board": board_id})
        page = await client.call_tool("read_board", {"board": board_id, "all": True})
        return names, listed, outline, page

    names, listed, outline, page = call(url, token, steps, mode)
    assert names == READ_TOOLS
    assert [b["id"] for b in listed.structured_content["boards"]] == [board_id]
    assert outline.structured_content["frames"][0]["title"] == "In review"
    elements = {e["id"]: e for e in page.structured_content["elements"]}
    assert elements["n1"]["text"] == "Ask legal"
    # No places unless asked: they only fill the agent's context.
    assert "x" not in elements["n1"]


def test_places_come_when_asked(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin)["token"]

    async def steps(client):
        args = {"board": board_id, "all": True, "coordinates": True}
        return await client.call_tool("read_board", args)

    elements = {e["id"]: e for e in call(url, token, steps).structured_content["elements"]}
    assert (elements["n1"]["x"], elements["n1"]["y"]) == (110, 220)


def test_search_reads_the_demo_tasks(served):
    app, url, admin = served
    token = make_key(admin)["token"]

    async def steps(client):
        return await client.call_tool("search_tasks", {"source": "demo", "query": '"login"'})

    assert call(url, token, steps).structured_content["tasks"]


def test_relations_read_the_demo_children(served):
    app, url, admin = served
    token = make_key(admin)["token"]

    async def steps(client):
        return await client.call_tool("read_relations", {"tasks": ["DEMO-4"]})

    (task,) = call(url, token, steps).structured_content["tasks"]
    assert [g["id"] for g in task["groups"]][0] == "children"


def test_a_board_out_of_reach_is_a_tool_error(served):
    app, url, admin = served
    member = join(app, invite(admin))
    private = board(member, "Private", DOC)
    token = make_key(admin)["token"]

    async def steps(client):
        return await client.call_tool("read_board", {"board": private})

    result = call(url, token, steps)
    assert result.is_error
    assert "not_found" in result.content[0].text


def test_budgets_answer_as_tool_errors(served, monkeypatch):
    monkeypatch.setattr(v1_deps, "READS", 1)
    app, url, admin = served
    token = make_key(admin)["token"]

    async def steps(client):
        await client.call_tool("list_boards", {})
        return await client.call_tool("list_boards", {})

    result = call(url, token, steps)
    assert result.is_error and "rate_limited" in result.content[0].text


def test_any_host_name_and_both_spellings_of_the_address_work(served):
    app, url, admin = served
    token = make_key(admin)["token"]
    names = call(url, token, tool_names, host="tiko.example.com:3000")
    assert names == READ_TOOLS
    raw = httpx2.post(
        f"{url}/api/mcp",
        headers={
            "authorization": f"Bearer {token}",
            "accept": "application/json, text/event-stream",
        },
        json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
        follow_redirects=False,
    )
    assert raw.status_code != 307


def test_mcp_takes_no_cookie_and_no_unknown_key(served):
    app, url, admin = served
    cookie = TestClient(app, cookies=admin.cookies).post("/api/mcp/", json={})
    assert cookie.status_code == 401
    unknown = httpx2.post(f"{url}/api/mcp/", headers={"authorization": "Bearer tiko_" + "z" * 40})
    assert unknown.status_code == 401
    assert unknown.headers["www-authenticate"].startswith("Bearer")


def test_a_removed_member_loses_mcp_too(served):
    app, url, admin = served
    member = join(app, invite(admin))
    token = make_key(member, password="long-enough-password")["token"]
    ann = member.get("/api/auth/status").json()["me"]["id"]
    assert admin.delete(f"/api/people/{ann}").status_code == 204
    refused = httpx2.post(f"{url}/api/mcp/", headers={"authorization": f"Bearer {token}"})
    assert refused.status_code == 401
    assert refused.json()["error"]["code"] == "token_revoked"


WRITE_TOOLS = [
    "add_cards",
    "add_code",
    "add_frame",
    "add_gantt",
    "add_notes",
    "add_reminder",
    "arrange",
    "change_gantt",
    "move_gantt_rows",
    "connect",
    "create_board",
    "list_copies",
    "remove_elements",
    "rename_board",
    "update_elements",
]


def test_a_write_key_lays_a_board_out(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin, scope="write")["token"]

    async def steps(client):
        names = await tool_names(client)
        frame = await client.call_tool("add_frame", {"board": board_id, "title": "Agent"})
        frame_id = frame.structured_content["created"][0]
        cards = await client.call_tool(
            "add_cards", {"board": board_id, "cards": [{"ref": "DEMO-2", "id": "agent-c"}]}
        )
        await client.call_tool(
            "add_notes", {"board": board_id, "notes": [{"text": "Check with QA", "id": "agent-n"}]}
        )
        arrow = await client.call_tool(
            "connect",
            {"board": board_id, "start": "agent-n", "end": "agent-c", "label": "blocks"},
        )
        laid = await client.call_tool(
            "arrange", {"board": board_id, "cards": ["agent-c"], "frame": frame_id}
        )
        gone = await client.call_tool("remove_elements", {"board": board_id, "ids": ["agent-n"]})
        human = await client.call_tool("remove_elements", {"board": board_id, "ids": ["n1"]})
        renamed = await client.call_tool("rename_board", {"board": board_id, "name": "Sprint 12"})
        styled = await client.call_tool(
            "add_notes",
            {
                "board": board_id,
                "notes": [{"text": "Heading", "kind": "text", "bold": True, "size": "large"}],
            },
        )
        tidied = await client.call_tool(
            "update_elements",
            {"board": board_id, "changes": [{"id": "n1", "color": "green", "bold": True}]},
        )
        sized = await client.call_tool(
            "add_notes", {"board": board_id, "notes": [{"text": "x", "size": "large"}]}
        )
        assert sized.is_error and "plain text" in sized.content[0].text
        block = await client.call_tool(
            "add_code",
            {
                "board": board_id,
                "code": "SELECT 1;",
                "language": "sql",
                "title": "Ping",
                "marked": [1],
            },
        )
        made = block.structured_content["elements"][0]
        assert (made["kind"], made["language"], made["numbered"], made["marked"]) == (
            "code",
            "sql",
            True,
            [1],
        )
        watched = await client.call_tool(
            "add_reminder", {"board": board_id, "note": "Tell me", "task": "DEMO-2"}
        )
        assert watched.structured_content["elements"][0]["attached_to"] == "agent-c"
        alone = await client.call_tool(
            "add_reminder", {"board": board_id, "at": "2099-01-01T09:00:00+00:00"}
        )
        assert alone.structured_content["elements"][0]["attached_to"] is None
        naive = await client.call_tool(
            "add_reminder", {"board": board_id, "at": "2099-01-01T09:00:00"}
        )
        assert naive.is_error
        return names, cards, arrow, laid, gone, human, renamed, styled, tidied

    names, cards, arrow, laid, gone, human, renamed, styled, tidied = call(url, token, steps)
    assert renamed.structured_content["name"] == "Sprint 12"
    heading = styled.structured_content["elements"][0]
    assert (heading["bold"], heading["size"]) == (True, "large")
    note = tidied.structured_content["elements"][0]
    assert (note["color"], note["bold"], note["text"]) == ("green", True, "Ask legal")
    assert names == sorted(READ_TOOLS + WRITE_TOOLS)
    assert cards.structured_content["created"] == ["agent-c"]
    assert not arrow.is_error
    assert laid.structured_content["elements"][0]["frame"]
    assert not gone.is_error
    assert human.is_error and "not_api_element" in human.content[0].text


def test_a_write_key_places_and_fits_what_it_adds(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin, scope="write")["token"]

    async def steps(client):
        frame = await client.call_tool(
            "add_frame",
            {"board": board_id, "title": "Done", "x": 2000, "y": 0, "w": 1000, "h": 900},
        )
        frame_id = frame.structured_content["created"][0]
        placed = await client.call_tool(
            "add_cards",
            {
                "board": board_id,
                "cards": [
                    {"ref": "DEMO-6", "id": "k6", "x": 3000, "y": 3000},
                    {"ref": "DEMO-5", "id": "k5"},
                    {"ref": "DEMO-3", "id": "k3"},
                ],
            },
        )
        laid = await client.call_tool(
            "arrange",
            {
                "board": board_id,
                "cards": ["k6", "k5", "k3"],
                "frame": frame_id,
                "order": "key",
                "fit": True,
            },
        )
        done = await client.call_tool(
            "read_board", {"board": board_id, "done": True, "compact": True, "coordinates": True}
        )
        return frame, placed, laid, done

    frame, placed, laid, done = call(url, token, steps)
    made = frame.structured_content["elements"][0]
    assert (made["x"], made["y"], made["w"], made["h"]) == (2000, 0, 1000, 900)
    k6 = next(e for e in placed.structured_content["elements"] if e["id"] == "k6")
    assert (k6["x"], k6["y"], k6["w"], k6["h"]) == (3000, 3000, 320, 50)
    by_id = {e["id"]: e for e in laid.structured_content["elements"]}
    assert by_id["k3"]["x"] < by_id["k5"]["x"] and by_id["k5"]["y"] < by_id["k6"]["y"]
    fitted = by_id[made["id"]]
    assert (fitted["w"], fitted["h"]) == (24 + 320 + 40 + 320 + 24, 56 + 50 + 40 + 50 + 24)
    (card,) = done.structured_content["elements"]
    assert (card["id"], card["status"], "task" in card) == ("k3", "Done", False)


def test_a_write_key_groups_what_it_adds(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin, scope="write")["token"]

    async def steps(client):
        cards = [{"ref": "DEMO-2", "id": "g-c", "group": "pair"}]
        notes = [{"text": "Check", "id": "g-n", "group": "pair"}]
        await client.call_tool("add_cards", {"board": board_id, "cards": cards})
        await client.call_tool("add_notes", {"board": board_id, "notes": notes})
        together = await client.call_tool("read_board", {"board": board_id, "all": True})
        out = {"board": board_id, "changes": [{"id": "g-n", "group": None}]}
        return together, await client.call_tool("update_elements", out)

    together, apart = call(url, token, steps)
    found = {e["id"]: e.get("group") for e in together.structured_content["elements"]}
    assert (found["g-c"], found["g-n"]) == ("pair", "pair")
    assert apart.structured_content["elements"][0]["group"] is None


def test_a_read_key_cannot_call_a_write_tool(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin)["token"]

    async def steps(client):
        return await client.call_tool("add_notes", {"board": board_id, "notes": [{"text": "x"}]})

    result = call(url, token, steps)
    assert result.is_error and "scope_required" in result.content[0].text


def gantt_node(node_id: str, rows: list[dict], y: int = 0) -> dict:
    content = {"start": "2026-10-01", "end": "2026-12-31", "rows": rows}
    return {
        "id": node_id,
        "type": "module",
        "position": {"x": 0, "y": y},
        "data": {"kind": "gantt", "title": f"Plan {node_id}", "content": content},
    }


def epics(count: int, under: int) -> list[dict]:
    rows = []
    for i in range(count):
        rows.append(
            {"id": f"e{i}", "title": f"Epic {i}", "start": "2026-10-05", "end": "2026-10-09"}
        )
        rows += [
            {
                "id": f"e{i}-{j}",
                "parent": f"e{i}",
                "title": "x",
                "start": "2026-11-02",
                "end": "2026-11-06",
            }
            for j in range(under)
        ]
    return rows


def test_read_gantt_finds_the_boards_gantt_and_narrows_a_big_one(served):
    app, url, admin = served
    one = board(admin, "One", {"nodes": [gantt_node("g", epics(3, 50))], "edges": []})
    two = board(
        admin,
        "Two",
        {"nodes": [gantt_node("a", epics(1, 1)), gantt_node("b", [], 900)], "edges": []},
    )
    none = board(admin, "None")
    token = make_key(admin)["token"]

    async def steps(client):
        whole = await client.call_tool("read_gantt", {"board": one})
        branch = await client.call_tool("read_gantt", {"board": one, "branch": "e1"})
        window = await client.call_tool(
            "read_gantt", {"board": one, "start": "2026-10-05", "end": "2026-10-09"}
        )
        pick = await client.call_tool("read_gantt", {"board": two})
        picked = await client.call_tool("read_gantt", {"board": two, "gantt": "a"})
        missing = await client.call_tool("read_gantt", {"board": none})
        return whole, branch, window, pick, picked, missing

    whole, branch, window, pick, picked, missing = call(url, token, steps)
    folded = whole.structured_content
    assert [(r["id"], r["holds"]) for r in folded["gantt"]["rows"]] == [
        ("e0", 50),
        ("e1", 50),
        ("e2", 50),
    ]
    assert "branch" in folded["note"] and folded["url"].endswith(f"?board={one}")
    assert len(branch.structured_content["gantt"]["rows"]) == 51
    assert "note" not in branch.structured_content
    # The children start in November: only the epics' own bars touch the window.
    assert [r["id"] for r in window.structured_content["gantt"]["rows"]] == ["e0", "e1", "e2"]
    assert [g["id"] for g in pick.structured_content["gantts"]] == ["a", "b"]
    assert [r["id"] for r in picked.structured_content["gantt"]["rows"]] == ["e0", "e0-0"]
    assert missing.is_error and "no gantt" in missing.content[0].text


def test_rows_moved_to_another_gantt_land_first_or_last(served):
    app, url, admin = served
    assert admin.put("/api/settings", json={"full_keys": True}).status_code == 200
    here, there = gantt_node("a", epics(2, 0)), gantt_node("b", [], 900)
    there["data"]["content"]["rows"] = [{**epics(1, 0)[0], "id": "x"}]
    one = board(admin, "Move", {"nodes": [here, there], "edges": []})
    token = make_key(admin, scope="full")["token"]

    async def steps(client):
        move = {"board": one, "gantt": "a", "to": "b"}
        await client.call_tool("move_gantt_rows", {**move, "rows": ["e0"], "after": None})
        await client.call_tool("move_gantt_rows", {**move, "rows": ["e1"]})
        return await client.call_tool("read_gantt", {"board": one, "gantt": "b"})

    rows = call(url, token, steps).structured_content["gantt"]["rows"]
    assert [r["id"] for r in rows] == ["e0", "x", "e1"]


def test_read_workload_asks_which_of_two_namesakes(served):
    app, url, admin = served
    first = admin.post("/api/planning/people", json={"name": "Ivan", "teams": ["Web"]}).json()
    admin.post("/api/planning/people", json={"name": "Ivan", "teams": ["Ops"]})
    token = make_key(admin)["token"]

    async def steps(client):
        plan = await client.call_tool("read_planning", {})
        both = await client.call_tool("read_workload", {"person": "ivan"})
        one = await client.call_tool("read_workload", {"person": first["id"], "weeks": 2})
        nobody = await client.call_tool("read_workload", {"person": "Nobody"})
        return plan, both, one, nobody

    plan, both, one, nobody = call(url, token, steps)
    assert [p["name"] for p in plan.structured_content["people"]].count("Ivan") == 2
    assert [m["teams"] for m in both.structured_content["matches"]] == [["Web"], ["Ops"]]
    assert one.structured_content["person"] == {"id": first["id"], "name": "Ivan"}
    assert len(one.structured_content["weeks"]) == 2
    assert nobody.is_error and "not_found" in nobody.content[0].text


def test_planning_tools_read_the_keys_own_workspace(served):
    # Planning names no board: a read in the wrong workspace would show another team's people.
    app, url, admin = served
    admin.post("/api/planning/people", json={"name": "Default Dora"})
    db = app.state.boards._db
    other = add_workspace(db)
    bob = Person(id=uuid.uuid4().hex, username="bob", name="Bob", role="admin")
    pg.PgUserRepo(db, other).add(bob, hash_password(PASSWORD))
    bob_client = signed_in(app, "bob")
    assert bob_client.put("/api/settings", json={"api_keys": True}).status_code == 200
    bob_client.patch("/api/planning", json={"enabled": True})
    bob_client.post("/api/planning/people", json={"name": "Other Olga"})
    token = make_key(bob_client)["token"]

    async def steps(client):
        return await client.call_tool("read_planning", {})

    people = [p["name"] for p in call(url, token, steps).structured_content["people"]]
    assert people == ["Other Olga"]


def test_a_full_key_tidies_people_work_and_restores_the_board(served):
    app, url, admin = served
    assert admin.put("/api/settings", json={"full_keys": True}).status_code == 200
    board_id = board(admin)
    token = make_key(admin, scope="full")["token"]
    writer = make_key(admin, scope="write")["token"]

    async def steps(client):
        names = await tool_names(client)
        renamed = await client.call_tool(
            "update_elements", {"board": board_id, "changes": [{"id": "n1", "text": "Asked"}]}
        )
        listed = await client.call_tool("list_copies", {"board": board_id})
        (saved,) = listed.structured_content["copies"]
        back = await client.call_tool("restore_copy", {"board": board_id, "copy": saved["id"]})
        return names, renamed, back

    names, renamed, back = call(url, token, steps)
    assert names == sorted([*READ_TOOLS, *WRITE_TOOLS, "restore_copy"])
    assert renamed.structured_content["elements"][0]["text"] == "Asked"
    assert not back.is_error
    assert "restore_copy" not in call(url, writer, tool_names)
    nodes = {n["id"]: n for n in admin.get(f"/api/boards/{board_id}").json()["doc"]["nodes"]}
    assert nodes["n1"]["data"]["text"] == "Ask legal"


def test_an_agent_makes_and_keeps_a_gantt_plan(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin, scope="write")["token"]

    async def steps(client):
        made = await client.call_tool(
            "add_gantt",
            {
                "board": board_id,
                "title": "Q1",
                "start": "2026-10-01",
                "end": "2026-12-31",
                "id": "q1",
            },
        )
        changed = await client.call_tool(
            "change_gantt",
            {
                "board": board_id,
                "gantt": "q1",
                "steps": [
                    {
                        "op": "add_row",
                        "id": "p",
                        "title": "Payments",
                        "start": "2026-10-05",
                        "end": "2026-10-09",
                    },
                    {"op": "add_row", "task": "DEMO-2", "parent": "p"},
                    {"op": "update_row", "id": "p", "shift": 7},
                ],
            },
        )
        broken = await client.call_tool(
            "change_gantt",
            {"board": board_id, "gantt": "q1", "steps": [{"op": "remove_row", "id": "nope"}]},
        )
        read = await client.call_tool("read_gantt", {"board": board_id, "gantt": "q1"})
        return made, changed, broken, read

    made, changed, broken, read = call(url, token, steps)
    assert not made.is_error, made.content
    assert made.structured_content["created"] == ["q1"]
    assert not changed.is_error, changed.content
    rows = changed.structured_content["rows"]
    assert [r["id"] for r in rows][0] == "p" and rows[1]["key"] == "DEMO-2"
    assert broken.is_error and "step 0 (remove_row): row nope not found" in broken.content[0].text
    payments = read.structured_content["gantt"]["rows"][0]
    assert payments["id"] == "p"
    assert (payments["start"], payments["end"]) == ("2026-10-12", "2026-10-16")


def test_an_agent_tries_a_change_before_making_it(served):
    app, url, admin = served
    board_id = board(admin)
    token = make_key(admin, scope="write")["token"]

    async def steps(client):
        await client.call_tool(
            "add_notes", {"board": board_id, "notes": [{"text": "Draft", "id": "agent-n"}]}
        )
        tried = await client.call_tool(
            "update_elements",
            {"board": board_id, "changes": [{"id": "agent-n", "text": "Final"}], "dry_run": True},
        )
        dry_gone = await client.call_tool(
            "remove_elements", {"board": board_id, "ids": ["agent-n"], "dry_run": True}
        )
        read = await client.call_tool("read_board", {"board": board_id, "all": True})
        gone = await client.call_tool("remove_elements", {"board": board_id, "ids": ["agent-n"]})
        return tried, dry_gone, read, gone

    tried, dry_gone, read, gone = call(url, token, steps)
    assert tried.structured_content["dry_run"] is True
    assert tried.structured_content["elements"][0]["text"] == "Final"
    assert dry_gone.structured_content["removed"] == ["agent-n"]
    texts = [e.get("text") for e in read.structured_content["elements"]]
    assert "Draft" in texts and "Final" not in texts
    assert gone.structured_content == {"removed": ["agent-n"], "overwrote": [], "dry_run": False}
