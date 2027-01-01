"""A closed workspace is gone for everyone, comes back as it was, and is erased in the end."""

import threading

import pytest
from fastapi.testclient import TestClient

from app.adapters.storage import postgres as pg
from app.api.workspace import kind_of
from app.config import Settings
from app.domain.live import ACCESS_CHANGED
from app.domain.workspaces import in_workspace
from app.extensions import WorkspaceEvent
from app.main import create_app
from tests.conftest import PASSWORD, Inside, add_account, add_workspace, run_sql, signed_in
from tests.extensions.limits import Limits
from tests.test_create_workspace import create, me, refusal, together
from tests.test_live import Tab, closed_with
from tests.test_two_workspaces import Two, address, routes, sent, valid
from tests.test_workspace_walk import ok, workspace_rows


@pytest.fixture
def limits() -> Limits:
    return Limits()


def made_app(*limits: Limits):
    settings = Settings(db_path=":memory:", tiko_secret_key="test-secret-key-of-thirty-two-ch")
    return create_app(settings, extensions=[limit.found() for limit in limits])


@pytest.fixture
def app(limits):
    return made_app(limits)


@pytest.fixture
def two(app) -> Two:
    """Bob owns Birch; Mira is an admin of Acme and a member of Birch."""
    return Two(app)


def close(client: TestClient, workspace: str, name: str = "Birch"):
    return Inside(client, workspace).post("/api/workspace/close", json={"name": name})


def reopen(client: TestClient, workspace: str):
    return client.post(f"/api/workspaces/{workspace}/reopen")


@pytest.fixture
def server(app):
    """The app with its loop running, for sockets and MCP; signed in as nobody."""
    with TestClient(app) as client:
        yield client


def as_person(client: TestClient) -> dict:
    return {"cookie": "; ".join(f"{name}={value}" for name, value in client.cookies.items())}


def done(response) -> None:
    assert response.status_code == 204, response.text


def closed_for(app, workspace: str, hours: float) -> None:
    """As if it had been closed that long ago."""
    run_sql(
        app,
        f"UPDATE workspaces SET closed_at = now() - interval '{hours} hours' WHERE id = ?",
        (workspace,),
    )


def rows(app, workspace: str) -> list[str]:
    return [row for row in workspace_rows(app, workspace) if not row.startswith("attempts")]


@pytest.fixture
def filled(two) -> tuple[Two, dict]:
    birch = two.fill(two.birch, "birch", "2027-04-04", two.bob)
    hook = ok(two.bob.post("/api/webhooks", json={"name": "hook-birch"}))
    birch["hook_id"], birch["secret"] = hook["webhook"]["id"], hook["secret"]
    public = two.bob.put(f"/api/boards/{birch['board_id']}/public", json={"public": True})
    if public.status_code == 409:
        # The board is Mira's: its public link is hers to make.
        public = two.mira.put(f"/api/boards/{birch['board_id']}/public", json={"public": True})
    birch["public"] = ok(public)["public_token"]
    return two, birch


def test_closed_it_is_like_one_that_does_not_exist(filled):
    two, birch = filled
    before = rows(two.app, two.birch)
    assert close(two.bob, two.birch).status_code == 204
    asked = valid(birch) | {"file": b""}
    wrong = []
    for method, path in routes(two.app, "workspace", "board"):
        inside_route = kind_of(method, path) == "workspace"
        for who, client in (("owner", two.bob), ("member", two.mira)):
            url = address(path, birch)
            if inside_route:
                url = f"/api/w/{two.birch}{url.removeprefix('/api')}"
            answer = client.request(method, url, **sent(method, path, asked))
            want = (404, "workspace_not_found" if inside_route else "not_found")
            if refusal(answer) != want:
                wrong.append(f"{who} {method} {path}: {answer.status_code} {answer.text[:80]}")
    assert wrong == []
    assert rows(two.app, two.birch) == before


def test_no_other_way_in_finds_it(filled, server):
    two, birch = filled
    invite = ok(two.bob.post("/api/invites", json={"role": "member"}))
    token = invite["url"].split("=", 1)[1]
    guest, key = server, {"authorization": f"Bearer {birch['token']}"}
    hook = {"authorization": f"Bearer {birch['secret']}"}
    link = birch["public"]
    asked = {
        "key": lambda: guest.get("/api/v1/boards", headers=key),
        "mcp": lambda: guest.post("/api/mcp/", headers=key, json={}),
        "hook": lambda: guest.post(f"/api/hooks/{birch['hook_id']}", headers=hook, json={}),
        "link": lambda: guest.get(f"/api/public/{link}"),
        "by link": lambda: two.mira.get(f"/api/boards/by-public/{link}"),
        "invite": lambda: guest.get(f"/api/invites/{token}"),
        "join": lambda: two.ann.post(f"/api/invites/{token}/join"),
        "accept": lambda: guest.post(
            f"/api/invites/{token}/accept",
            json={"username": "new", "name": "New", "password": PASSWORD},
        ),
    }
    open_answers = {who: asked[who]().status_code for who in list(asked)[:6]}
    assert all(code not in (401, 404, 410) for code in open_answers.values()), open_answers
    done(close(two.bob, two.birch))
    assert {who: refusal(ask()) for who, ask in asked.items()} == {
        "key": (401, "token_revoked"),
        "mcp": (401, "token_revoked"),
        "hook": (401, "auth_required"),
        "link": (404, "not_found"),
        "by link": (404, "not_found"),
        "invite": (410, "invite_expired"),
        "join": (410, "invite_expired"),
        "accept": (410, "invite_expired"),
    }


def test_who_sees_it_while_it_waits(two, limits):
    bob = me(two.bob)["id"]
    assert ok(two.bob.get(f"/api/w/{two.birch}/workspace/closing")) == {
        "allowed": True,
        "boards": 0,
        "trashed": 0,
        "people": 1,
    }
    done(close(two.bob, two.birch))
    [waiting] = me(two.bob)["closed_workspaces"]
    assert (waiting["id"], waiting["name"]) == (two.birch, "Birch")
    assert me(two.bob)["workspaces"] == []
    # Mira was only a member of it: nobody offers it to her.
    assert me(two.mira)["closed_workspaces"] == []
    assert [place["name"] for place in me(two.mira)["workspaces"]] == ["Acme"]
    assert refusal(reopen(two.mira, two.birch)) == (404, "workspace_not_found")
    assert reopen(two.bob, two.birch).status_code == 204
    assert refusal(reopen(two.bob, two.birch)) == (404, "workspace_not_found")
    assert [event for event in limits.events if event.workspace_id == two.birch] == [
        WorkspaceEvent(action=action, workspace_id=two.birch, user_id=bob)
        for action in ("created", "closed", "reopened")
    ]


def test_it_comes_back_as_it_was(filled):
    two, birch = filled
    before = rows(two.app, two.birch)
    done(close(two.bob, two.birch))
    closed_for(two.app, two.birch, 47.9)
    assert reopen(two.bob, two.birch).status_code == 204
    assert rows(two.app, two.birch) == before
    key = {"authorization": f"Bearer {birch['token']}"}
    assert TestClient(two.app).get("/api/v1/boards", headers=key).status_code == 200
    assert two.mira.get(f"/api/boards/{birch['board_id']}").status_code == 200


def test_only_its_owner_closes_it_and_by_its_name(app, two):
    assert refusal(close(two.mira, two.birch)) == (403, "forbidden")
    assert refusal(Inside(two.mira, two.birch).get("/api/workspace/closing")) == (403, "forbidden")
    for name in ("birch", "", "Acme"):
        assert refusal(close(two.bob, two.birch, name)) == (422, "validation_failed")
    admin = signed_in(app)
    told = ok(Inside(admin, two.default).get("/api/workspace/closing"))
    assert told["allowed"] is False
    assert refusal(close(admin, two.default, "Default")) == (403, "forbidden")
    assert refusal(two.ann.post(f"/api/w/{two.birch}/workspace/close", json={"name": "Birch"})) == (
        404,
        "workspace_not_found",
    )
    assert close(two.bob, two.birch, " Birch ").status_code == 204
    assert refusal(close(two.bob, two.birch)) == (404, "workspace_not_found")


def tables_of(app) -> list[str]:
    with app.state.boards._db.jobs() as conn:
        return [
            row["table_name"]
            for row in conn.execute(
                "SELECT table_name FROM information_schema.columns"
                " WHERE table_schema = 'public' AND column_name = 'workspace_id'"
            )
        ]


def test_after_48_hours_nothing_of_it_is_left(filled, limits):
    two, _ = filled
    two.fill(two.acme, "acme", "2027-03-03", two.ann)
    done(close(two.bob, two.birch))
    neighbours = two.rows(two.acme, two.default)
    closed_for(two.app, two.birch, 47.9)
    assert two.app.state.ownership.erase() == 0
    closed_for(two.app, two.birch, 48.1)
    # Its time is over: the rows are still there and nobody gets them back.
    assert rows(two.app, two.birch) != []
    assert me(two.bob)["closed_workspaces"] == []
    assert refusal(reopen(two.bob, two.birch)) == (404, "workspace_not_found")
    assert two.app.state.ownership.erase() == 1
    assert len(tables_of(two.app)) > 30
    assert workspace_rows(two.app, two.birch) == []
    with two.app.state.boards._db.jobs() as conn:
        left = conn.execute("SELECT 1 FROM workspaces WHERE id = %s", (two.birch,)).fetchall()
    assert left == []
    assert two.rows(two.acme, two.default) == neighbours
    assert limits.events[-1] == WorkspaceEvent(
        action="erased", workspace_id=two.birch, user_id=None
    )
    assert two.app.state.ownership.erase() == 0


def test_without_rules_a_closed_one_waits(app, two):
    done(close(two.bob, two.birch))
    closed_for(app, two.birch, 100)
    app.state.ownership.rules = None
    assert app.state.ownership.erase() == 0
    assert "closed_workspaces" not in me(two.bob)
    assert refusal(reopen(two.bob, two.birch)) == (404, "not_found")
    assert refusal(two.bob.get(f"/api/w/{two.birch}/people")) == (404, "workspace_not_found")


def test_closed_ones_free_a_place_but_come_back_within_the_limit(app, limits):
    limits.limit = 1
    mira = add_account(app, "mira", {})
    birch = ok(create(mira))["id"]
    done(close(mira, birch))
    cedar = ok(create(mira, "Cedar"))["id"]
    answer = reopen(mira, birch)
    assert refusal(answer) == (409, "workspace_limit")
    assert answer.json()["error"]["action"]["label"] == "Contact us"
    done(close(mira, cedar, "Cedar"))
    assert reopen(mira, birch).status_code == 204


def test_a_restore_that_waited_for_the_erasing_says_so(app, two):
    done(close(two.bob, two.birch))
    answers = []
    asking = threading.Thread(target=lambda: answers.append(reopen(two.bob, two.birch)))
    with app.state.boards._db.jobs() as erasing:
        erasing.execute("DELETE FROM workspaces WHERE id = %s", (two.birch,))
        asking.start()
        # It reaches the row and waits for it there.
        asking.join(0.5)
        assert asking.is_alive()
    asking.join()
    assert refusal(answers[0]) == (404, "workspace_not_found")


def test_making_and_closing_in_turns_ends(app, limits):
    mira = add_account(app, "mira", {})
    made = []
    for _ in range(3):
        made.append(ok(create(mira))["id"])
        done(close(mira, made[-1]))
    assert refusal(create(mira)) == (409, "workspaces_closing")
    acme = add_workspace(app, "Acme")
    dan = add_account(app, "dan", {acme: "admin"})
    run_sql(
        app, "INSERT INTO memberships VALUES (?, ?, 'member')", (acme, mira_id := me(mira)["id"])
    )
    given = Inside(dan, acme).put("/api/workspace/owner", json={"user_id": mira_id})
    assert refusal(given) == (409, "workspaces_closing")
    # Taking one back is always possible, and so is the next one after it.
    assert reopen(mira, made[0]).status_code == 204
    assert create(mira).status_code == 201


def test_with_its_owner_disabled_another_admin_takes_it_back(app, two):
    admin = signed_in(app)
    eve = add_account(app, "eve", {two.birch: "admin"})
    done(close(two.bob, two.birch))
    bob = me(two.bob)["id"]
    assert admin.patch(f"/api/accounts/{bob}", json={"disabled": True}).status_code == 200
    assert [w["name"] for w in me(eve)["closed_workspaces"]] == ["Birch"]
    assert reopen(eve, two.birch).status_code == 204
    assert [(p["name"], p["owner"]) for p in me(eve)["workspaces"]] == [("Birch", True)]


def test_its_last_admin_can_be_disabled_while_it_is_closed(app, two):
    admin = signed_in(app)
    bob = me(two.bob)["id"]
    disable = lambda: admin.patch(f"/api/accounts/{bob}", json={"disabled": True})  # noqa: E731
    assert refusal(disable()) == (409, "last_admin")
    done(close(two.bob, two.birch))
    account = next(a for a in ok(admin.get("/api/accounts"))["accounts"] if a["id"] == bob)
    assert account["in_workspace"] is False
    assert disable().status_code == 200


@pytest.mark.parametrize("change", ["role", "remove", "leave", "hand over", "join", "add"])
def test_people_do_not_change_in_one_closed_a_moment_ago(app, two, change):
    """What a request that found it open would still try."""
    users, bob, mira = app.state.accounts._users, me(two.bob)["id"], me(two.mira)["id"]
    ann = me(two.ann)["id"]
    person = users.find("ann")[0].model_copy(
        update={"id": "new", "username": "new", "role": "member"}
    )
    before = rows(app, two.birch)
    done(close(two.bob, two.birch))
    calls = {
        "role": lambda: users.set_role(mira, "admin"),
        "remove": lambda: users.remove_member(mira, bob),
        "leave": lambda: users.remove_member(mira, None),
        "hand over": lambda: users.hand_over(bob, mira),
        "join": lambda: users.join(ann, two.birch, "member"),
        "add": lambda: users.add(person, "hash"),
    }
    with in_workspace(two.birch), pytest.raises(pg.WorkspaceGone):
        calls[change]()
    assert rows(app, two.birch) == before


def test_reopening_and_creating_at_once_stay_within_the_limit(app, limits):
    mira = add_account(app, "mira", {})
    birch = ok(create(mira))["id"]
    done(close(mira, birch))
    limits.limit = 1
    codes = [r.status_code for r in together(lambda: reopen(mira, birch), lambda: create(mira))]
    assert codes in ([204, 409], [409, 201])
    assert len(me(mira)["workspaces"]) == 1


def test_open_boards_of_people_and_guests_are_closed_and_keep_the_last_edit(filled, server):
    two, birch = filled
    board, token = birch["board_id"], birch["public"]
    room = ok(server.get(f"/api/public/{token}"))["room"]
    mira = as_person(two.mira)
    with (
        server.websocket_connect(f"/api/boards/{board}/live?shape=2", headers=mira) as socket,
        server.websocket_connect(f"/api/public/{token}/live/{room}?shape=2") as guest_socket,
    ):
        tab, guest = Tab(socket), Tab(guest_socket)
        note = {
            "id": "last",
            "type": "sticky",
            "position": {"x": 0, "y": 0},
            "data": {"text": "last words", "color": "yellow"},
        }
        tab.add(note)
        tab.sync()
        done(close(two.bob, two.birch))
        assert closed_with(tab) == ACCESS_CHANGED
        assert closed_with(guest) == ACCESS_CHANGED
    done(reopen(two.bob, two.birch))
    assert "last words" in str(ok(two.mira.get(f"/api/boards/{board}"))["doc"])


@pytest.mark.parametrize("who", ["person", "guest"])
def test_a_socket_that_missed_the_word_closes_at_its_own_check(filled, server, monkeypatch, who):
    two, birch = filled
    monkeypatch.setattr("app.api.live.SESSION_CHECK_S", 0.2)
    board, token = birch["board_id"], birch["public"]
    room = ok(server.get(f"/api/public/{token}"))["room"]
    url, headers = {
        "person": (f"/api/boards/{board}/live?shape=2", as_person(two.mira)),
        "guest": (f"/api/public/{token}/live/{room}?shape=2", {}),
    }[who]
    with server.websocket_connect(url, headers=headers) as socket:
        tab = Tab(socket)
        # Only the mark: nobody tells the rooms.
        closed_for(two.app, two.birch, 0)
        assert closed_with(tab) == ACCESS_CHANGED


def test_a_failed_check_is_asked_again(filled, server, monkeypatch):
    two, birch = filled
    monkeypatch.setattr("app.api.live.SESSION_CHECK_S", 0.2)
    lookup, asked = two.app.state.workspaces, []
    is_open = lookup.is_open

    def down_once(workspace):
        asked.append(workspace)
        if len(asked) == 1:
            raise RuntimeError("the database is away")
        return is_open(workspace)

    monkeypatch.setattr(lookup, "is_open", down_once)
    url = f"/api/boards/{birch['board_id']}/live?shape=2"
    with server.websocket_connect(url, headers=as_person(two.mira)) as socket:
        tab = Tab(socket)
        closed_for(two.app, two.birch, 0)
        assert closed_with(tab) == ACCESS_CHANGED
    assert len(asked) >= 2


@pytest.mark.parametrize("way", ["join", "accept"])
def test_an_invite_caught_by_the_closing_works_after_it_is_restored(two, monkeypatch, way):
    url = ok(two.bob.post("/api/invites", json={"role": "member"}))["url"]
    token = url.split("=", 1)[1]
    invites = two.app.state.invites
    consume = invites._repo.consume

    def closes_right_after(*args):
        used = consume(*args)
        done(close(two.bob, two.birch))
        return used

    def use():
        if way == "join":
            return two.ann.post(f"/api/invites/{token}/join")
        body = {"username": "new", "name": "New", "password": PASSWORD}
        return TestClient(two.app).post(f"/api/invites/{token}/accept", json=body)

    with monkeypatch.context() as patched:
        patched.setattr(invites._repo, "consume", closes_right_after)
        assert refusal(use()) == (404, "workspace_not_found")
    done(reopen(two.bob, two.birch))
    assert use().is_success
