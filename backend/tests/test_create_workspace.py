"""People create workspaces when an extension lets them, as many as it says."""

import threading
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.extensions import Action, WorkspaceEvent
from app.main import create_app
from tests.conftest import Inside, add_account, add_workspace, run_sql, signed_in
from tests.extensions.limits import Limits
from tests.test_demo import visitor
from tests.test_workspace_walk import ok


def app_with(*limits: Limits, **settings):
    found = [limit.found() for limit in limits]
    return create_app(Settings(db_path=":memory:", **settings), extensions=found)


@pytest.fixture
def limits() -> Limits:
    return Limits()


@pytest.fixture
def app(limits):
    return app_with(limits)


def me(client: TestClient) -> dict:
    return ok(client.get("/api/auth/status"))["me"]


def create(client: TestClient, name: str = "Birch"):
    return client.post("/api/workspaces", json={"name": name})


def refusal(response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def together(*calls: Callable[[], object]) -> list:
    """Runs the calls at once; their results in order."""
    gate, results = threading.Barrier(len(calls)), [None] * len(calls)

    def go(i: int) -> None:
        gate.wait()
        results[i] = calls[i]()

    threads = [threading.Thread(target=go, args=(i,)) for i in range(len(calls))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return results


def test_without_an_extension_the_route_is_not_there():
    app = create_app(Settings(db_path=":memory:"))
    admin = signed_in(app)
    nowhere = admin.post("/api/no-such-route", json={"name": "Birch"})
    for body in ({"name": "Birch"}, {"name": 1}):
        answer = admin.post("/api/workspaces", json=body)
        assert (answer.status_code, answer.json()["error"]["code"]) == (404, "not_found")
    assert nowhere.status_code == 404
    assert "can_create_workspace" not in me(admin)
    assert TestClient(app).post("/api/workspaces", json={"name": "B"}).status_code == 401


def test_a_created_workspace_is_theirs_and_empty(app, limits):
    acme = add_workspace(app, "Acme")
    mira = add_account(app, "mira", {acme: "member"})
    assert me(mira)["can_create_workspace"] is True
    ok(Inside(mira, acme).patch("/api/me/onboarding", json={"tour_seen": True}))

    made = create(mira, "  Birch ")
    assert made.status_code == 201
    birch = made.json()["id"]
    assert made.json() == {"id": birch, "name": "Birch", "role": "admin", "owner": True}
    assert [place["name"] for place in me(mira)["workspaces"]] == ["Acme", "Birch"]

    inside = Inside(mira, birch)
    assert [person["username"] for person in ok(inside.get("/api/people"))["people"]] == ["mira"]
    assert ok(inside.get("/api/boards"))["boards"] == []
    ok(inside.patch("/api/planning", json={"enabled": True}))
    fields = [field["name"] for field in ok(inside.get("/api/planning"))["fields"]]
    assert fields == ["Priority", "Size", "Team"]
    assert ok(inside.get("/api/me/onboarding"))["tour_seen"] is True
    assert limits.events == [
        WorkspaceEvent(action="created", workspace_id=birch, user_id=me(mira)["id"])
    ]


def test_someone_in_no_workspace_creates_their_first(app):
    gil = add_account(app, "gil", {})
    assert me(gil)["workspaces"] == []
    birch = ok(create(gil))["id"]
    assert me(gil)["workspace"] == {"id": birch, "name": "Birch"}


@pytest.mark.parametrize("name", ["", "   ", "x" * 65])
def test_the_name_has_1_to_64_characters(app, name):
    assert refusal(create(signed_in(app), name)) == (422, "validation_failed")


def test_at_the_limit_the_answer_is_the_extensions(app, limits):
    admin = signed_in(app)
    # The default workspace counts: its owner has one.
    limits.limit = 1
    answer = create(admin)
    assert answer.status_code == 409
    assert answer.json()["error"] == {
        "code": "workspace_limit",
        "message": "One more needs a word with us.",
        "action": {"label": "Contact us", "url": "https://example.com/more"},
    }
    assert me(admin)["can_create_workspace"] is True
    limits.action, limits.message = None, ""
    assert create(admin).json()["error"] == {
        "code": "workspace_limit",
        "message": "You cannot own another workspace.",
    }
    limits.limit = 2
    assert create(admin).status_code == 201
    # A lower limit takes nothing away.
    limits.limit = 0
    assert len(me(admin)["workspaces"]) == 2
    assert refusal(create(admin)) == (409, "workspace_limit")
    assert len(limits.events) == 1


def test_a_workspace_of_someone_else_does_not_count(app, limits):
    limits.limit = 1
    acme, oak = add_workspace(app, "Acme"), add_workspace(app, "Oak")
    add_account(app, "dan", {acme: "admin", oak: "admin"})
    mira = add_account(app, "mira", {acme: "admin", oak: "member"})
    assert create(mira).status_code == 201
    assert refusal(create(mira)) == (409, "workspace_limit")


def test_at_once_they_stay_within_the_limit(app, limits):
    limits.limit = 2
    admin = signed_in(app)
    clients = [signed_in(app) for _ in range(8)]
    codes = [r.status_code for r in together(*(lambda c=c: create(c) for c in clients))]
    assert sorted(codes) == [201] + [409] * 7
    assert len(me(admin)["workspaces"]) == 2


def test_handing_over_stays_within_the_limit(app, limits):
    acme = add_workspace(app, "Acme")
    dan = add_account(app, "dan", {acme: "admin"})
    mira = add_account(app, "mira", {acme: "member"})
    mira_id = me(mira)["id"]
    limits.limit = 1
    ok(create(mira))
    answer = Inside(dan, acme).put("/api/workspace/owner", json={"user_id": mira_id})
    assert answer.status_code == 409
    assert answer.json()["error"] == {
        "code": "workspace_limit",
        "message": "Mira Example cannot own another workspace.",
    }
    assert [place["owner"] for place in me(dan)["workspaces"]] == [True]
    # Keeping it is not one more.
    himself = {"user_id": me(dan)["id"]}
    assert Inside(dan, acme).put("/api/workspace/owner", json=himself).status_code == 204
    limits.limit = 2
    given = Inside(dan, acme).put("/api/workspace/owner", json={"user_id": mira_id})
    assert given.status_code == 204
    nobody = Inside(mira, acme).put("/api/workspace/owner", json={"user_id": "nobody"})
    assert refusal(nobody) == (404, "not_found")
    assert "nobody" not in limits.asked


def test_someone_joining_during_the_transfer_gets_nothing_past_the_limit(app, limits, monkeypatch):
    acme, oak = add_workspace(app, "Acme"), add_workspace(app, "Oak")
    dan = add_account(app, "dan", {acme: "admin"})
    mira = add_account(app, "mira", {oak: "admin"})
    limits.limit, mira_id, users = 1, me(mira)["id"], app.state.memberships._users
    looked_up = users.get

    def joins_right_after(user_id):
        found = looked_up(user_id)
        if user_id == mira_id:
            users.join(mira_id, acme, "member")
        return found

    monkeypatch.setattr(users, "get", joins_right_after)
    answer = Inside(dan, acme).put("/api/workspace/owner", json={"user_id": mira_id})
    assert refusal(answer) == (404, "not_found")
    assert [place["name"] for place in me(mira)["workspaces"] if place["owner"]] == ["Oak"]


def test_creating_and_receiving_at_once(app, limits):
    limits.limit = 1
    acme = add_workspace(app, "Acme")
    dan = Inside(add_account(app, "dan", {acme: "admin"}), acme)
    mira = add_account(app, "mira", {acme: "member"})
    body = {"user_id": me(mira)["id"]}
    codes = [
        r.status_code
        for r in together(lambda: create(mira), lambda: dan.put("/api/workspace/owner", json=body))
    ]
    assert codes in ([201, 409], [409, 204])
    assert sum(place["owner"] for place in me(mira)["workspaces"]) == 1


def test_a_demo_visitor_signs_up_first(limits):
    app = app_with(limits, tiko_demo=True)
    guest = visitor(app)
    assert me(guest)["can_create_workspace"] is False
    assert refusal(create(guest)) == (409, "sign_up_first")
    account = {"name": "Mira", "username": "mira", "password": "a-made-up-password"}
    ok(guest.post("/api/auth/signup", json=account))
    # The demo workspace they keep is not one of those they own.
    limits.limit = 1
    assert create(guest).status_code == 201
    assert refusal(create(guest)) == (409, "workspace_limit")


def test_an_account_disabled_a_moment_ago_creates_nothing(app):
    acme = add_workspace(app, "Acme")
    mira = add_account(app, "mira", {acme: "member"})
    me(mira)
    run_sql(app, "UPDATE users SET disabled_at = now() WHERE username = 'mira'")
    assert refusal(create(mira)) == (403, "account_disabled")


def test_a_failing_extension_undoes_nothing(app, limits, caplog):
    limits.broken = True
    admin = signed_in(app)
    assert create(admin).status_code == 201
    assert "an extension failed on a workspace created" in caplog.text
    assert len(me(admin)["workspaces"]) == 2


@pytest.mark.parametrize(
    "url", ["http://example.com", "javascript:alert(1)", "//example.com", "/\\example.com", "more"]
)
def test_an_action_leads_to_a_safe_address(url):
    with pytest.raises(ValueError, match="an action leads to"):
        Action(label="Contact us", url=url)
    assert Action(label="Contact us", url="/help").url == "/help"
