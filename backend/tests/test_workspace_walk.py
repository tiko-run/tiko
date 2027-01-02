"""SC-002 of spec 032: no route answers with a row of another workspace or changes one.
SC-003 of spec 033: nothing of a trashed board, a star or a folder reaches anyone else."""

import re

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.config import Settings
from app.domain.workspaces import current_workspace
from app.main import create_app
from tests.conftest import signed_in
from tests.extensions.notes import NOTES
from tests.test_files import picture
from tests.test_folders import join

# Reached by a secret in the address, from anywhere by design: an invite or a public link.
BY_TOKEN = ("/api/invites/{token}", "/api/public/{token}")
# The server admin's: accounts of every workspace are theirs to run, and a visitor gets 403.
SERVER = ("/api/accounts",)
SKIPPED = {
    # They end the session the walk goes on with.
    ("POST", "/api/auth/logout"),
    ("POST", "/api/auth/logout-all"),
    # They reach outside the server and hold no workspace rows.
    ("POST", "/api/version/check"),
    ("POST", "/api/privacy/errors"),
}
STICKY = {
    "id": "note",
    "type": "sticky",
    "position": {"x": 1, "y": 2},
    "width": 200,
    "height": 200,
    "data": {"text": "", "color": "yellow"},
}


def bodies(own: dict, other: dict) -> dict[tuple[str, str], dict]:
    """Bodies that pass validation, so a request reaches the lookup of the row it names."""
    return {
        ("PUT", "/api/boards/{board_id}"): {"version": 1, "doc": {"nodes": [], "edges": []}},
        ("PATCH", "/api/boards/{board_id}"): {"name": "Taken"},
        ("POST", "/api/boards/{board_id}/votes"): {"name": "Taken", "elements": ["note"]},
        ("POST", "/api/boards/{board_id}/votes/{round_id}/ballot"): {"element": "note", "delta": 1},
        ("POST", "/api/boards/{board_id}/votes/{round_id}/done"): {"done": True},
        ("PATCH", "/api/boards/{board_id}/votes/{round_id}"): {"name": "Taken"},
        ("PUT", "/api/boards/{board_id}/everyone"): {"role": None},
        ("PUT", "/api/boards/{board_id}/members/{user_id}"): {"role": "viewer"},
        ("PUT", "/api/boards/{board_id}/public"): {"public": True},
        ("POST", "/api/boards/{board_id}/transfer"): {"user_id": own["user_id"]},
        ("PATCH", "/api/people/{user_id}"): {"role": "admin"},
        ("PATCH", "/api/planning/types/{type_id}"): {"name": "Taken"},
        ("PATCH", "/api/planning/people/{person_id}"): {"name": "Taken"},
        ("POST", "/api/planning/people/{person_id}/off"): {
            "start": "2027-05-03",
            "end": "2027-05-04",
        },
        ("PATCH", "/api/planning/fields/{field_id}"): {"name": "Taken"},
        ("PUT", "/api/demo/tasks/{key}/status"): {"status": "Done"},
        ("POST", "/api/tasks/resolve"): {"ref": "DEMO-1"},
        ("POST", "/api/tasks/create"): {"source": "tiko", "title": "Taken"},
        ("POST", "/api/tasks/find"): {"source": "tiko", "done": True},
        # The other workspace's task, by its id.
        ("POST", "/api/tasks/details"): {"source": "tiko", "key": other.get("task", "f" * 32)},
        ("PATCH", "/api/tasks/change"): {
            "source": "tiko",
            "key": other.get("task", "f" * 32),
            "change": {"title": "Taken"},
        },
        ("PATCH", "/api/folders/{folder_id}"): {"name": "Taken"},
        ("PUT", "/api/boards/{board_id}/folder"): {"folder_id": own["folder_id"]},
        ("PUT", "/api/ext/notes/{workspace_id}"): {"text": "Taken"},
        ("POST", "/api/stickers/pack"): {"file": own.get("file_id", "nope")},
    }


def ok(response) -> dict:
    assert response.is_success, response.text
    return response.json()


def fill(client: TestClient, tag: str, day: str) -> dict:
    """Rows of every kind in the client's workspace, named by `tag`; returns their ids."""
    me = client.get("/api/auth/status").json()["me"]
    here = getattr(client, "workspace", None) or me["workspace"]["id"]
    if {place["id"]: place["role"] for place in me["workspaces"]}[here] == "admin":
        client.patch("/api/planning", json={"enabled": True})
        board_id = ok(client.post("/api/boards", json={"name": f"board-{tag}"}))["id"]
        invite = ok(client.post("/api/invites", json={"role": "member"}))["invite"]["id"]
    else:
        boards = ok(client.get("/api/boards"))["boards"]
        board_id = (boards or [ok(client.post("/api/boards", json={"name": "b"}))])[0]["id"]
        ok(client.patch(f"/api/boards/{board_id}", json={"name": f"board-{tag}"}))
        invite = "none"
    sticky = STICKY | {"data": {"text": f"note-{tag}", "color": "yellow"}}
    doc = {"nodes": [sticky], "edges": []}
    ok(client.put(f"/api/boards/{board_id}", json={"version": 1, "doc": doc}))
    person = ok(client.post("/api/planning/people", json={"name": f"person-{tag}"}))["id"]
    off = ok(client.post(f"/api/planning/people/{person}/off", json={"start": day, "end": day}))
    type_id = ok(client.post("/api/planning/types", json={"name": f"type-{tag}", "hue": 25}))
    field = ok(client.post("/api/planning/fields", json={"name": f"field-{tag}"}))["id"]
    view = {"name": f"view-{tag}", "filters": {"team": [tag]}}
    view = ok(client.post("/api/planning/views", json=view))["id"]
    ok(client.put("/api/planning/days-off", json={"dates": [day]}))
    ok(client.put("/api/demo/tasks/DEMO-1/status", json={"status": "Done"}))
    folder = ok(client.post("/api/folders", json={"name": f"folder-{tag}"}))["id"]
    assert client.put(f"/api/boards/{board_id}/star").is_success
    assert client.put(f"/api/boards/{board_id}/folder", json={"folder_id": folder}).is_success
    link = client.put(f"/api/boards/{board_id}/public", json={"public": True})
    token = link.json()["public_token"] if link.is_success else "none"
    print("WALKTOKEN", tag, link.status_code)
    file_id = ok(
        client.post(
            f"/api/boards/{board_id}/files",
            content=picture(color=(len(tag), 9, 9)),
            headers={"content-type": "image/png"},
        )
    )["id"]
    sticker = ok(
        client.post("/api/stickers/pack", json={"file": file_id, "name": f"sticker-{tag}"})
    )
    vote = {"name": f"vote-{tag}", "elements": ["note"]}
    round_id = ok(client.post(f"/api/boards/{board_id}/votes", json=vote))["id"]
    ok(
        client.post(
            f"/api/boards/{board_id}/votes/{round_id}/ballot", json={"element": "note", "delta": 1}
        )
    )
    # Copies come from a key with full access, which a demo instance offers none of.
    token_ws = current_workspace.set(here)
    try:
        copies = client.app.state.copies
        copy_id = copies.add(board_id, client.app.state.boards.get(board_id).doc, None, "key")
    finally:
        current_workspace.reset(token_ws)
    task = ok(client.post("/api/tasks/create", json={"source": "tiko", "title": f"task-{tag}"}))
    # 404 where the app runs without the extension.
    note = client.put(f"/api/ext/notes/{here}", json={"text": f"note-{tag}"})
    assert note.status_code in (200, 404)
    trashed = ok(client.post("/api/boards", json={"name": f"trashed-{tag}"}))["id"]
    assert client.delete(f"/api/boards/{trashed}").is_success
    return {
        "board_id": board_id,
        "user_id": me["id"],
        "task": task["task"]["key"],
        "person_id": person,
        "off_id": off["off"][0]["id"],
        "type_id": type_id["id"],
        "field_id": field,
        "view_id": view,
        "invite_id": invite,
        "folder_id": folder,
        "key": "DEMO-1",
        "file_id": file_id,
        "sticker_id": sticker["id"],
        "round_id": round_id,
        "copy_id": copy_id,
        # A demo instance offers no API keys or webhooks, so there is none to aim at.
        "key_id": "none",
        "hook_id": "none",
        "code": "1f525",
        "prefix": "CORE",
        # Task sources are the instance's, not a workspace's: any one walks its routes.
        "source": "demo",
        # A wait for a code and a service to sign in with are nobody's workspace either.
        "flow_id": "none",
        "name": "google",
        "token": token,
        "workspace": here,
        "workspace_id": here,
        "markers": [
            f"board-{tag}",
            f"note-{tag}",
            f"task-{tag}",
            f"person-{tag}",
            f"type-{tag}",
            f"field-{tag}",
            f"view-{tag}",
            f"folder-{tag}",
            folder,
            f"trashed-{tag}",
            f"sticker-{tag}",
            sticker["id"],
            f"vote-{tag}",
            round_id,
            trashed,
            day,
            me["id"],
            board_id,
        ],
    }


def workspace_rows(app, workspace: str) -> list[str]:
    db = app.state.boards._db
    with db.jobs() as conn:
        tables = [
            row["table_name"]
            for row in conn.execute(
                "SELECT table_name FROM information_schema.columns"
                " WHERE table_schema = 'public' AND column_name = 'workspace_id'"
            )
        ]
        return sorted(
            f"{table}:{tuple(row.values())}"
            for table in tables
            for row in conn.execute(f"SELECT * FROM {table} WHERE workspace_id = %s", (workspace,))
        )


def walk(app, client: TestClient, own: dict, other: dict, only=None) -> list[str]:
    """Every route with the other workspace's ids; returns what went wrong."""
    wrong = []
    sent = bodies(own, other)
    for path, methods in app.openapi()["paths"].items():
        if path.startswith(BY_TOKEN) or (path.startswith(SERVER) and own["server"]):
            continue
        for method in (m.upper() for m in methods):
            if (method, path) in SKIPPED or (only and not only(method, path)):
                continue
            url = re.sub(r"\{(\w+)\}", lambda m: str(other[m.group(1)]), path)
            body = sent.get((method, path), {}) if method != "GET" else None
            response = client.request(method, url, json=body)
            # An id the request carried may come back in an error; anything else may not.
            leaked = [m for m in other["markers"] if m in response.text and m not in url]
            if leaked:
                wrong.append(f"{method} {path} {response.status_code}: {leaked}")
    return wrong


@pytest.fixture(params=[(), (NOTES,)], ids=["alone", "with-notes"])
def app(request):
    return create_app(Settings(db_path=":memory:", tiko_demo=True), extensions=request.param)


def test_no_route_reaches_another_workspace(app, request):
    admin = signed_in(app)
    visitor = TestClient(app)
    assert visitor.post("/api/auth/demo", headers={"x-real-ip": "203.0.113.9"}).is_success
    default = fill(admin, "default", "2099-03-03") | {"server": True}
    theirs = fill(visitor, "visitor", "2099-04-04") | {"server": False}
    assert default["workspace"] != theirs["workspace"]

    wrong = []
    for client, own, other in [(admin, default, theirs), (visitor, theirs, default)]:
        # A walk changes its own workspace as it likes, never the other one.
        before = workspace_rows(app, other["workspace"])
        wrong += walk(app, client, own, other)
        assert workspace_rows(app, other["workspace"]) == before
    assert wrong == []
    for client, own, tag in [(admin, default, "default"), (visitor, theirs, "visitor")]:
        note = client.get(f"/api/ext/notes/{own['workspace']}")
        if "with-notes" in request.node.name:
            assert note.json() == {"text": f"note-{tag}"}
        else:
            assert note.status_code == 404


def board_rows(app, workspace: str, *ids: str) -> list[str]:
    return [row for row in workspace_rows(app, workspace) if any(i in row for i in ids)]


# The trash routes show a trashed board to its owner and an admin, as FR-009 lets them.
TRASH_ROUTES = {("GET", "/api/trash"), ("POST", "/api/boards/{board_id}/restore")}


def test_nothing_of_a_trashed_board_reaches_anyone(app):
    admin = signed_in(app)
    ann, bob, carl = (join(app, admin, name) for name in ("ann", "bob", "carl"))
    ids = {c: c.get("/api/auth/status").json()["me"]["id"] for c in (admin, ann, bob, carl)}
    board = ok(ann.post("/api/boards", json={"name": "trashed-board"}))["id"]
    doc = {"nodes": [STICKY | {"data": {"text": "note-trashed", "color": "yellow"}}], "edges": []}
    ok(ann.put(f"/api/boards/{board}", json={"version": 1, "doc": doc}))
    assert ann.put(f"/api/boards/{board}/members/{ids[bob]}", json={"role": "editor"}).is_success
    token = ok(ann.put(f"/api/boards/{board}/public", json={"public": True}))["public_token"]
    folder = ok(bob.post("/api/folders", json={"name": "folder-bob"}))["id"]
    assert bob.put(f"/api/boards/{board}/star").is_success
    assert bob.put(f"/api/boards/{board}/folder", json={"folder_id": folder}).is_success
    assert ann.delete(f"/api/boards/{board}").status_code == 204
    workspace = admin.get("/api/auth/status").json()["me"]["workspace"]["id"]

    wrong = []
    for client in (ann, bob, admin, carl):
        own = {"board_id": board, "user_id": ids[client], "folder_id": folder}
        own["server"] = client is admin
        target = {name: "nope" for name in ("person_id", "off_id", "type_id", "field_id")}
        target |= {"view_id": "nope", "invite_id": "nope", "key": "DEMO-1", "file_id": "nope"}
        target |= {"sticker_id": "nope", "round_id": "nope", "copy_id": "nope", "code": "1f525"}
        target |= {"hook_id": "nope"}
        target |= own | {"markers": ["trashed-board", "note-trashed", board, token]}
        owner_like = client in (ann, admin)

        def only(method, path, owner_like=owner_like):
            if owner_like and (method, path) in TRASH_ROUTES:
                return False
            # Routes that name the board, and lists that might show it.
            return "{board_id}" in path or (method == "GET" and "{" not in path)

        # A first list makes a welcome board; only rows of the trashed board must stay as they are.
        before = board_rows(app, workspace, board, folder)
        wrong += [f"{ids[client]}: {w}" for w in walk(app, client, own, target, only)]
        assert board_rows(app, workspace, board, folder) == before
        cookie = client.cookies.get("tiko_session")
        with (
            pytest.raises(WebSocketDisconnect),
            TestClient(app).websocket_connect(
                f"/api/boards/{board}/live?shape=2", headers={"cookie": f"tiko_session={cookie}"}
            ) as socket,
        ):
            socket.receive_bytes()
    assert wrong == []
    assert TestClient(app).get(f"/api/public/{token}").status_code == 404
    assert [b["id"] for b in ok(ann.get("/api/trash"))["boards"]] == [board]
    assert [b["id"] for b in ok(admin.get("/api/trash"))["boards"]] == [board]
    assert ok(bob.get("/api/trash"))["boards"] == ok(carl.get("/api/trash"))["boards"] == []
