"""FR-006 of spec 076: a workspace has one owner, an active admin of it, always."""

import threading
from contextlib import suppress

import pytest
from fastapi.testclient import TestClient

from app.adapters.storage import postgres as pg
from app.config import Settings
from app.domain.accounts import Person
from app.domain.errors import DomainError
from app.domain.live import ACCESS_CHANGED
from app.domain.workspaces import in_workspace
from app.main import create_app
from tests.conftest import PASSWORD, Inside, add_account, add_workspace, run_sql, signed_in
from tests.test_demo import visitor
from tests.test_live import Tab, closed_with
from tests.test_workspace_walk import ok


@pytest.fixture
def app():
    return create_app(
        Settings(db_path=":memory:", tiko_secret_key="test-secret-key-of-thirty-two-ch")
    )


class Team:
    """Dan owns Birch, Eve is its second admin, Fay a member; Dan and Fay are in Acme too."""

    def __init__(self, app) -> None:
        self.app = app
        self.server = signed_in(app)
        self.acme, self.birch = add_workspace(app, "Acme"), add_workspace(app, "Birch")
        self.dan = add_account(app, "dan", {self.birch: "admin", self.acme: "member"})
        self.eve = add_account(app, "eve", {self.birch: "admin", self.acme: "admin"})
        self.fay = add_account(app, "fay", {self.birch: "member", self.acme: "member"})
        self.users = app.state.accounts._users
        # Read once: a disabled account has no session to ask.
        self.ids = {account.username: account.id for account in self.users.accounts()}

    def inside(self, name: str) -> Inside:
        return Inside(getattr(self, name), self.birch)

    def id(self, name: str) -> str:
        return self.ids[name]

    def owners(self, workspace: str | None = None) -> list[str]:
        with in_workspace(workspace or self.birch):
            return [p.username for p in self.users.list() if p.owner]

    def disable(self, name: str, disabled: bool = True):
        return self.server.patch(f"/api/accounts/{self.id(name)}", json={"disabled": disabled})


@pytest.fixture
def team(app) -> Team:
    return Team(app)


def refusal(response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def test_the_start_gives_every_workspace_an_owner(team):
    default = team.app.state.boards._db.default_workspace
    # The server admin is newer than another admin and still answers for the default workspace.
    add_account(team.app, "gil", {default: "admin"})
    run_sql(team.app, "UPDATE users SET created_at = '2020-01-01' WHERE username = 'gil'")
    run_sql(team.app, "UPDATE users SET created_at = '2021-01-01' WHERE username = 'eve'")
    run_sql(team.app, "UPDATE workspaces SET owner_id = NULL")
    team.users.settle_owners()
    assert team.owners(default) == ["admin"]
    assert team.owners() == ["eve"]
    # Who has one keeps it, and one who is no admin any more does not.
    ok(team.server.get("/api/accounts"))
    run_sql(team.app, "UPDATE workspaces SET owner_id = ? WHERE name = 'Birch'", (team.id("dan"),))
    team.users.settle_owners()
    assert team.owners() == ["dan"]
    run_sql(team.app, "UPDATE memberships SET role = 'member' WHERE user_id = ?", (team.id("dan"),))
    team.users.settle_owners()
    assert team.owners() == ["eve"]


def test_another_admin_cannot_touch_the_owner(team):
    eve, dan = team.inside("eve"), team.id("dan")
    assert refusal(eve.patch(f"/api/people/{dan}", json={"role": "member"})) == (
        409,
        "owner_must_stay",
    )
    assert refusal(eve.delete(f"/api/people/{dan}")) == (409, "owner_must_stay")
    shown = {p["username"]: (p["owner"], p["role"]) for p in ok(eve.get("/api/people"))["people"]}
    assert shown == {"dan": (True, "admin"), "eve": (False, "admin"), "fay": (False, "member")}


def test_the_owner_hands_the_workspace_over(team):
    dan, fay = team.inside("dan"), {"user_id": team.id("fay")}
    for name in ("eve", "fay"):
        assert refusal(team.inside(name).put("/api/workspace/owner", json=fay)) == (
            403,
            "forbidden",
        )
    assert dan.put("/api/workspace/owner", json=fay).status_code == 204
    assert team.owners() == ["fay"]
    place = next(
        p for p in ok(team.fay.get("/api/auth/status"))["me"]["workspaces"] if p["id"] == team.birch
    )
    assert (place["role"], place["owner"]) == ("admin", True)
    # The old owner stays an admin and owns nothing to hand over any more.
    assert dan.get("/api/people").status_code == 200
    assert refusal(dan.put("/api/workspace/owner", json=fay)) == (403, "forbidden")


def test_only_an_active_member_can_become_the_owner(team):
    dan = team.inside("dan")
    stranger = {"user_id": team.id("admin")}
    assert dan.put("/api/workspace/owner", json=stranger).status_code == 404
    fay = {"user_id": team.id("fay")}
    ok(team.disable("fay"))
    assert dan.put("/api/workspace/owner", json=fay).status_code == 422
    assert team.owners() == ["dan"]


def test_a_member_leaves_and_the_owner_gets_their_boards(team):
    fay, acme = team.inside("fay"), Inside(team.fay, team.acme)
    ok(team.inside("dan").put("/api/settings", json={"api_keys": True}))
    boards = [ok(fay.post("/api/boards", json={"name": name}))["id"] for name in ("Plan", "Old")]
    assert fay.delete(f"/api/boards/{boards[1]}").is_success
    there = ok(acme.post("/api/boards", json={"name": "Elsewhere"}))["id"]
    key = ok(fay.post("/api/me/api-keys", json={"name": "agent", "password": PASSWORD}))["token"]
    told = ok(fay.get("/api/me/workspace"))
    assert told == {
        "boards": 2,
        "owner_id": team.id("dan"),
        "owner_name": "Dan Example",
        "alone": False,
    }
    headers = {"cookie": f"tiko_session={team.fay.cookies.get('tiko_session')}"}
    sockets = TestClient(team.app)
    with (
        sockets,
        sockets.websocket_connect(f"/api/boards/{boards[0]}/live?shape=2", headers=headers) as a,
        sockets.websocket_connect(f"/api/boards/{there}/live?shape=2", headers=headers) as b,
    ):
        left, kept = Tab(a), Tab(b)
        left.sync()
        kept.sync()
        assert fay.delete("/api/me/workspace").status_code == 204
        assert closed_with(left) == ACCESS_CHANGED
        kept.sync()
    assert fay.get("/api/boards").status_code == 404
    places = ok(team.fay.get("/api/auth/status"))["me"]["workspaces"]
    assert [place["name"] for place in places] == ["Acme"]
    bearer = TestClient(team.app, headers={"authorization": f"Bearer {key}"})
    assert bearer.get("/api/v1/me").status_code == 401
    dan = team.inside("dan")
    assert ok(team.dan.get(f"/api/boards/{boards[0]}"))["my_role"] == "owner"
    assert [b["id"] for b in ok(dan.get("/api/trash"))["boards"]] == [boards[1]]


def test_the_owner_hands_it_over_before_leaving(team):
    dan = team.inside("dan")
    assert refusal(dan.delete("/api/me/workspace")) == (409, "owner_must_stay")
    assert dan.put("/api/workspace/owner", json={"user_id": team.id("eve")}).is_success
    assert dan.delete("/api/me/workspace").status_code == 204
    assert team.owners() == ["eve"]
    for name in ("fay", "eve"):
        ok(team.inside(name).get("/api/me/workspace"))
    assert team.inside("fay").delete("/api/me/workspace").is_success
    assert ok(team.inside("eve").get("/api/me/workspace"))["alone"] is True


def test_disabling_the_owner_passes_the_workspace_on(team):
    def passes_on(name: str) -> list[dict]:
        accounts = ok(team.server.get("/api/accounts"))["accounts"]
        return next(a for a in accounts if a["username"] == name)["passes_on"]

    assert passes_on("dan") == [{"workspace": "Birch", "to": "Eve Example"}]
    assert passes_on("fay") == []
    assert ok(team.disable("dan"))["passes_on"] == []
    assert team.owners() == ["eve"]
    # Eve is the only active admin of Birch now, and Acme never had another.
    assert passes_on("eve") == []
    assert refusal(team.disable("eve")) == (409, "last_admin")
    ok(team.disable("dan", False))
    assert team.owners() == ["eve"]


def test_nothing_passes_on_when_one_workspace_would_lose_its_last_admin(team):
    dan = team.inside("dan")
    assert dan.put("/api/workspace/owner", json={"user_id": team.id("eve")}).is_success
    # Dan could take Birch, nobody could take Acme.
    assert refusal(team.disable("eve")) == (409, "last_admin")
    assert (team.owners(), team.owners(team.acme)) == (["eve"], ["eve"])


def test_an_admin_removed_a_moment_ago_gets_no_boards(team):
    eve, fay = team.id("eve"), team.id("fay")
    with in_workspace(team.birch):
        team.users.remove_member(eve, team.id("dan"))
        with pytest.raises(DomainError):
            team.users.remove_member(fay, eve)
        assert team.users.get(fay) is not None


NEWCOMER = Person(id="hal", username="hal", name="Hal Example", role="admin")
CHANGES = {
    "add": lambda team: team.users.add(NEWCOMER, "no password"),
    "join": lambda team: team.users.join(team.id("admin"), team.birch, "admin"),
    "hand over": lambda team: team.users.hand_over(team.id("dan"), team.id("eve")),
    "leave": lambda team: team.users.remove_member(team.id("eve"), None),
    "remove": lambda team: team.users.remove_member(team.id("fay"), team.id("dan")),
    "role": lambda team: team.users.set_role(team.id("eve"), "member"),
    "disable": lambda team: team.users.set_disabled(team.id("dan"), True),
    "start": lambda team: team.users.settle_owners(),
}


@pytest.mark.parametrize("change", CHANGES)
def test_every_change_waits_for_the_one_before_it(team, change):
    done = threading.Event()

    def run() -> None:
        with in_workspace(team.birch):
            CHANGES[change](team)
        done.set()

    thread = threading.Thread(target=run)
    with team.app.state.boards._db.transaction(None) as conn:
        pg._lock_people(conn)
        thread.start()
        assert not done.wait(0.3)
    thread.join()
    assert done.is_set()


@pytest.mark.parametrize("round_", range(3))
def test_changes_at_once_leave_one_owner_who_is_an_active_admin(team, round_):
    dan, eve, fay = team.id("dan"), team.id("eve"), team.id("fay")
    changes = [
        lambda: team.users.hand_over(dan, eve),
        lambda: team.users.remove_member(eve, None),
        lambda: team.users.set_role(eve, "member"),
        lambda: team.users.set_disabled(dan, True),
        lambda: team.users.hand_over(dan, fay),
        lambda: team.users.remove_member(fay, dan),
        lambda: team.users.join(fay, team.birch, "admin"),
    ]
    start, broken = threading.Barrier(len(changes)), []

    def run(change) -> None:
        start.wait()
        try:
            with in_workspace(team.birch), suppress(DomainError):
                change()
        except Exception as error:
            broken.append(error)

    threads = [threading.Thread(target=run, args=(change,)) for change in changes]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert broken == []
    with in_workspace(team.birch):
        owners = [p for p in team.users.list() if p.owner]
    assert [(p.role, p.disabled) for p in owners] == [("admin", False)]


def test_a_demo_workspace_has_no_owner_to_hand_it_over():
    app = create_app(Settings(db_path=":memory:", tiko_demo=True))
    ann = visitor(app)
    [place] = ok(ann.get("/api/auth/status"))["me"]["workspaces"]
    assert place["owner"] is False
    inside = Inside(ann, place["id"])
    me = ok(ann.get("/api/auth/status"))["me"]["id"]
    assert ok(inside.get("/api/me/workspace"))["owner_id"] is None
    for answer in (
        inside.delete("/api/me/workspace"),
        inside.put("/api/workspace/owner", json={"user_id": me}),
    ):
        assert refusal(answer) == (403, "forbidden")
