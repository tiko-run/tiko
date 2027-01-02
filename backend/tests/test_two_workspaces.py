"""SC-001 and SC-002 of spec 076: a person in two workspaces, and nothing passes between them."""

import json
import re
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.api.workspace import kind_of
from app.config import Settings
from app.domain.live import ACCESS_CHANGED
from app.domain.tasks import Task, now_iso
from app.domain.workspaces import in_workspace
from app.main import create_app
from tests.conftest import PASSWORD, Inside, add_account, add_workspace, signed_in
from tests.extensions.limits import Limits
from tests.test_live import Tab, closed_with
from tests.test_workspace_walk import bodies, fill, ok, workspace_rows

KINDS = json.loads(
    (Path(__file__).parents[2] / "frontend/src/lib/workspace.fixtures.json").read_text()
)
QUERY = {
    ("GET", "/api/me/reminders"): {"until": "2027-01-01T00:00:00Z"},
    ("GET", "/api/jql/values"): {"field": "status"},
}
# A request that passes validation and still cannot be served here.
REFUSED = {
    # Nobody here has a CalDAV account, and one tracker leaves no choice for a key prefix.
    ("PUT", "/api/me/caldav"),
    ("PUT", "/api/me/caldav/lists"),
    ("PUT", "/api/me/key-prefixes/{prefix}"),
    ("POST", "/api/tasks/caldav"),
}
REMINDER = {"due_at": None, "snoozed_until": None, "done": False}
# They change the workspace itself and have no form without it in the address.
ONLY_NAMED = {
    "/api/workspace",
    "/api/workspace/close",
    "/api/workspace/closing",
    "/api/workspace/owner",
    "/api/me/workspace",
}
# Last, as nothing on the board, or in the workspace, can be asked for after them.
LAST = [
    ("DELETE", "/api/boards/{board_id}"),
    ("POST", "/api/workspace/close"),
    ("DELETE", "/api/me/workspace"),
]


def valid(other: dict) -> dict:
    """A body for each route that takes one, naming the other workspace's rows where it can."""
    return bodies(other, other) | {
        ("POST", "/api/workspace/close"): {"name": "Renamed"},
        ("PATCH", "/api/me/day"): {"widgets": {"tasks": {"hidden": []}}},
        ("PUT", "/api/me/tracker"): {"token": "made-up", "source": "github"},
        ("PUT", "/api/me/caldav"): {
            "address": "https://dav.example.com",
            "username": "mira",
            "password": "made-up",
        },
        ("PUT", "/api/me/caldav/lists"): {"hidden": []},
        ("PUT", "/api/me/key-prefixes/{prefix}"): {"source": "github"},
        ("POST", "/api/me/api-keys"): {
            "name": "agent",
            "password": PASSWORD,
            "boards": [other["board_id"]],
        },
        ("PATCH", "/api/planning"): {"enabled": True},
        ("POST", "/api/planning/types"): {"name": "Made here", "hue": 25},
        ("POST", "/api/planning/people"): {"name": "Made here"},
        ("POST", "/api/planning/people/import"): {"people": [{"name": "From a file"}]},
        ("POST", "/api/planning/fields"): {"name": "Made here"},
        ("POST", "/api/planning/fields/tracker"): {"source": "jira", "field": "customfield_1"},
        ("POST", "/api/planning/views"): {"name": "Made here", "filters": {"team": ["Any"]}},
        ("PUT", "/api/planning/days-off"): {"dates": ["2027-01-01"]},
        ("POST", "/api/webhooks"): {"name": "Made here"},
        ("PATCH", "/api/webhooks/{hook_id}"): {"name": "Taken"},
        ("POST", "/api/boards"): {"name": "Made here"},
        ("PATCH", "/api/boards/{board_id}/reminders"): {
            "changes": [{"id": "none", "repeat": None, "expect": REMINDER, "to": REMINDER}],
        },
        ("POST", "/api/folders"): {"name": "Made here"},
        ("POST", "/api/tasks/search"): {"jql": "status = Done"},
        ("POST", "/api/tasks/relations"): {"tasks": [{"key": "DEMO-1", "source": "demo"}]},
        ("POST", "/api/tasks/caldav"): {"query": "a"},
        ("PUT", "/api/settings"): {"public_links": True},
        ("PATCH", "/api/workspace"): {"name": "Renamed"},
        ("PUT", "/api/workspace/owner"): {"user_id": other["user_id"]},
        ("POST", "/api/settings/jira/test"): {
            "base_url": "https://jira.example.com",
            "token": "made-up",
        },
    }


def routes(app, *kinds: str) -> list[tuple[str, str]]:
    found = [
        (method.upper(), path)
        for path, methods in app.openapi()["paths"].items()
        for method in methods
        if kind_of(method.upper(), path) in kinds
    ]
    return sorted(found, key=lambda route: LAST.index(route) if route in LAST else -1)


@pytest.fixture
def app(request):
    down = httpx.MockTransport(lambda _: httpx.Response(503))
    return create_app(
        Settings(db_path=":memory:", tiko_secret_key="test-secret-key-of-thirty-two-ch"),
        jira_transport=down,
        github_transport=down,
        caldav_transport=down,
        linear_transport=down,
        todoist_transport=down,
        resolver=lambda _host, _port: ["203.0.113.7"],
        extensions=getattr(request, "param", None),
    )


class Two:
    """Mira is an admin of Acme and a member of Birch; Bob is only in Birch, Ann only in Acme."""

    def __init__(self, app) -> None:
        self.app = app
        signed_in(app)
        self.default = app.state.boards._db.default_workspace
        self.acme = add_workspace(app, "Acme")
        if app.state.ownership.rules:
            self.bob = add_account(app, "bob", {})
            self.birch = ok(self.bob.post("/api/workspaces", json={"name": "Birch"}))["id"]
        else:
            self.birch = add_workspace(app, "Birch")
            self.bob = add_account(app, "bob", {self.birch: "admin"})
        self.mira = add_account(app, "mira", {self.acme: "admin", self.birch: "member"})
        self.ann = add_account(app, "ann", {self.acme: "member"})
        # What a member may not switch on; Mira fills both.
        ok(self.bob.put("/api/settings", json={"api_keys": True}))
        ok(self.bob.patch("/api/planning", json={"enabled": True}))
        ok(self.inside(self.acme).put("/api/settings", json={"api_keys": True}))

    def inside(self, workspace: str) -> Inside:
        return Inside(self.mira, workspace)

    def rows(self, *workspaces: str) -> list[list[str]]:
        return [workspace_rows(self.app, workspace) for workspace in workspaces]

    def fill(self, workspace: str, tag: str, day: str, native: TestClient) -> dict:
        inside = self.inside(workspace)
        found = fill(inside, tag, day)
        native_id = native.get("/api/auth/status").json()["me"]["id"]
        name = native.get("/api/auth/status").json()["me"]["name"]
        key = ok(inside.post("/api/me/api-keys", json={"name": f"key-{tag}", "password": PASSWORD}))
        # Mira is in both; what must not be reached is someone who is only in this one.
        mira = found["user_id"]
        markers = [m for m in found["markers"] if m != mira] + [native_id, name, f"key-{tag}"]
        return found | {
            "user_id": native_id,
            "key_id": key["key"]["id"],
            "token": key["token"],
            "server": False,
            "markers": markers,
        }


@pytest.fixture
def two(app) -> Two:
    return Two(app)


@pytest.fixture
def filled(two) -> tuple[Two, dict, dict]:
    # Dates far ahead: the demo tasks sit around today and would meet nearer ones one day.
    acme = two.fill(two.acme, "acme", "2099-03-03", two.ann)
    birch = two.fill(two.birch, "birch", "2099-04-04", two.bob)
    hook = {"name": "hook-birch"}
    birch["hook_id"] = ok(two.bob.post("/api/webhooks", json=hook))["webhook"]["id"]
    acme["hook_id"] = ok(two.inside(two.acme).post("/api/webhooks", json={"name": "hook-acme"}))[
        "webhook"
    ]["id"]
    invite = ok(two.bob.post("/api/invites", json={"role": "member"}))
    birch["invite_id"] = invite["invite"]["id"]
    birch["markers"] += ["hook-birch", birch["hook_id"], birch["invite_id"]]
    acme["markers"] += ["hook-acme", acme["hook_id"], acme["invite_id"]]
    return two, acme, birch


def address(path: str, ids: dict) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: str(ids[m[1]]), path)


def sent(method: str, path: str, valid_bodies: dict) -> dict:
    if (method, path) == ("POST", "/api/boards/import"):
        return {"content": valid_bodies["file"]}
    if method == "GET":
        return {"params": QUERY.get((method, path))}
    return {"json": valid_bodies.get((method, path), {})}


def test_every_route_says_which_workspace_it_works_in(app):
    known = [(m.upper(), path) for path, ms in app.openapi()["paths"].items() for m in ms]
    assert [route for route in known if kind_of(*route) is None] == []


def test_the_web_app_knows_the_same_kinds(app):
    """frontend/src/lib/workspace.ts decides by the same list; a new route goes to the file too."""
    known = [(m.upper(), path) for path, ms in app.openapi()["paths"].items() for m in ms]
    assert {f"{m} {path}": kind_of(m, path) for m, path in known} == KINDS


@pytest.mark.parametrize("app", [None, [Limits().found()]], ids=["", "created"], indirect=True)
@pytest.mark.parametrize("through", ["acme", "birch"])
def test_no_route_of_one_workspace_reaches_the_other(filled, through):
    two, acme, birch = filled
    own, other = (acme, birch) if through == "acme" else (birch, acme)
    inside = two.inside(own["workspace"])
    before = two.rows(other["workspace"], two.default)
    # A board file made here: one from the other workspace would rightly bring its content along.
    file = inside.get(f"/api/boards/{own['board_id']}/export").content
    asked = valid(other) | {"file": file}
    wrong, refused = [], set()
    for method, path in routes(two.app, "workspace", "board"):
        # The board is this workspace's, everything on it the other's: a board of the other one
        # is Mira's to open, and says so by itself.
        url = address(path, other | {"board_id": own["board_id"]})
        request = sent(method, path, asked)
        response = inside.request(method, url, **request)
        leaked = [m for m in other["markers"] if m in response.text and m not in f"{url}{request}"]
        if leaked:
            wrong.append(f"{method} {path} {response.status_code}: {leaked}")
        if response.status_code == 422:
            refused.add((method, path))
            if (method, path) not in REFUSED:
                wrong.append(f"{method} {path} needs a valid request here: {response.text}")
        if response.status_code >= 500 and response.status_code != 503:
            wrong.append(f"{method} {path} {response.status_code}")
        if two.rows(other["workspace"], two.default) != before:
            wrong.append(f"{method} {path} changed the other workspace")
            before = two.rows(other["workspace"], two.default)
    assert wrong == []
    assert refused >= REFUSED, "take what is served now off the list"


def test_each_workspace_shows_its_own(filled):
    two, acme, birch = filled
    for own in (acme, birch):
        inside = two.inside(own["workspace"])
        tag = own["markers"][0].removeprefix("board-")
        assert f"board-{tag}" in {b["name"] for b in ok(inside.get("/api/boards"))["boards"]}
        assert [f["name"] for f in ok(inside.get("/api/folders"))["folders"]] == [f"folder-{tag}"]
        assert f"person-{tag}" in inside.get("/api/planning").text
        keys = ok(inside.get("/api/me/api-keys"))["keys"]
        assert [key["name"] for key in keys] == [f"key-{tag}"]
        # The board says by itself where it is, whatever workspace the tab has open.
        assert ok(two.mira.get(f"/api/boards/{own['board_id']}"))["name"] == f"board-{tag}"


def test_the_role_is_the_one_of_the_workspace_asked_for(two):
    assert two.inside(two.acme).get("/api/people").status_code == 200
    assert two.inside(two.birch).get("/api/people").status_code == 403


def test_several_workspaces_and_none_named(filled):
    two, acme, birch = filled
    before = two.rows(two.acme, two.birch, two.default)
    asked = valid(birch) | {"file": b""}
    wrong = []
    for method, path in routes(two.app, "workspace"):
        url = address(path, birch | {"board_id": acme["board_id"]})
        response = two.mira.request(method, url, **sent(method, path, asked))
        want = (404, "not_found") if path in ONLY_NAMED else (409, "workspace_needed")
        if (response.status_code, response.json()["error"]["code"]) != want:
            wrong.append(f"{method} {path} {response.status_code}")
    assert wrong == []
    assert two.rows(two.acme, two.birch, two.default) == before


def test_a_workspace_that_is_not_theirs_looks_like_one_that_does_not_exist(filled):
    two, acme, birch = filled
    nobody = add_account(two.app, "carl", {})
    before = two.rows(two.acme, two.birch, two.default)
    asked = valid(birch) | {"file": b""}
    wrong = []
    for method, path in routes(two.app, "workspace"):
        url = address(path, birch)
        request = sent(method, path, asked)
        rest = url.removeprefix("/api")
        answers = {
            "signed out": TestClient(two.app).request(method, f"/api/w/{two.birch}{rest}"),
            "of Acme": two.ann.request(method, f"/api/w/{two.birch}{rest}", **request),
            "made up": two.ann.request(method, f"/api/w/{'0' * 32}{rest}", **request),
            "in none": nobody.request(method, url, **request),
            "in none, named": nobody.request(method, f"/api/w/{two.birch}{rest}", **request),
        }
        got = {
            who: (answer.status_code, answer.json()["error"]["code"])
            for who, answer in answers.items()
        }
        if got != {
            "signed out": (401, "auth_required"),
            "of Acme": (404, "workspace_not_found"),
            "made up": (404, "workspace_not_found"),
            "in none": (404, "not_found") if path in ONLY_NAMED else (403, "no_workspace"),
            "in none, named": (404, "workspace_not_found"),
        }:
            wrong.append(f"{method} {path}: {got}")
        assert answers["of Acme"].json() == answers["made up"].json()
    assert wrong == []
    assert two.rows(two.acme, two.birch, two.default) == before


def test_a_board_or_a_server_route_takes_no_workspace(filled):
    two, _, birch = filled
    asked = valid(birch) | {"file": b""}
    wrong = []
    for method, path in routes(two.app, "board", "server"):
        url = f"/api/w/{two.birch}{address(path, birch | {'token': 'x'}).removeprefix('/api')}"
        response = two.mira.request(method, url, **sent(method, path, asked))
        if (response.status_code, response.json()["error"]["code"]) != (404, "not_found"):
            wrong.append(f"{method} {path} {response.status_code}")
    # The public API and MCP too: a key names its workspace, and an address cannot name another.
    key = {"authorization": f"Bearer {birch['token']}"}
    for path in ("v1/boards", "mcp", "mcp/", f"hooks/{birch['hook_id']}"):
        for method in ("GET", "POST"):
            url = f"/api/w/{two.acme}/{path}"
            if TestClient(two.app).request(method, url, headers=key).status_code != 404:
                wrong.append(f"{method} {path}")
    assert wrong == []


def test_no_redirect_loses_the_workspace(two):
    # Ann is in one workspace: a redirect to the address without it would work in that one.
    for method, path in (("GET", "settings/"), ("POST", "boards/")):
        url = f"/api/w/{two.birch}/{path}"
        for client in (two.mira, two.ann):
            answer = client.request(method, url, json={"name": "Lost"}, follow_redirects=False)
            assert (answer.status_code, answer.json()["error"]["code"]) == (404, "not_found")


def test_a_key_works_in_its_workspace_only(filled):
    two, acme, birch = filled
    paths = TestClient(two.app).get("/api/v1/openapi.json").json()["paths"]
    for own, other in ((acme, birch), (birch, acme)):
        key = TestClient(two.app, headers={"authorization": f"Bearer {own['token']}"})
        assert ok(key.get("/api/v1/me"))["workspace"]["id"] == own["workspace"]
        before = two.rows(other["workspace"], two.default)
        for path, methods in paths.items():
            ids = {"board_id": other["board_id"], "gantt_id": "none", "copy_id": other["copy_id"]}
            url = "/api/v1" + re.sub(r"\{(\w+)\}", lambda m, i=ids: i.get(m[1], "none"), path)
            for method in methods:
                body = {"json": {"name": "Taken", "elements": []}} if method != "get" else {}
                answer = key.request(method.upper(), url, **body)
                leaked = [m for m in other["markers"] if m in answer.text and m not in url]
                assert not leaked, f"{method} {path}: {leaked}"
                if "{board_id}" in path:
                    assert not answer.is_success, f"{method} {path}"
        assert two.rows(other["workspace"], two.default) == before


def headers(client: TestClient) -> dict[str, str]:
    return {"cookie": f"tiko_session={client.cookies.get('tiko_session')}"}


def refused(app, client: TestClient, url: str) -> int:
    with (
        pytest.raises(WebSocketDisconnect) as closed,
        TestClient(app).websocket_connect(url, headers=headers(client)) as socket,
    ):
        socket.receive_bytes()
    return closed.value.code


def test_sockets_open_for_members_of_the_boards_workspace_only(filled):
    two, _, birch = filled
    url = f"/api/boards/{birch['board_id']}/live?shape=2"
    with TestClient(two.app).websocket_connect(url, headers=headers(two.mira)) as socket:
        assert socket.receive_bytes()
    gone = f"/api/boards/{'0' * 32}/live?shape=2"
    assert refused(two.app, two.ann, url) == refused(two.app, two.ann, gone) == ACCESS_CHANGED
    prefixed = f"/api/w/{two.birch}{url.removeprefix('/api')}"
    assert refused(two.app, two.mira, prefixed) == 1008
    assert refused(two.app, two.ann, f"/api/public/{'x' * 32}/live/00?shape=2") == ACCESS_CHANGED


def test_leaving_one_workspace_closes_the_tabs_of_that_one(filled):
    two, acme, birch = filled
    mira = two.mira.get("/api/auth/status").json()["me"]["id"]
    sockets = TestClient(two.app)
    with (
        sockets,
        sockets.websocket_connect(
            f"/api/boards/{acme['board_id']}/live?shape=2", headers=headers(two.mira)
        ) as here,
        sockets.websocket_connect(
            f"/api/boards/{birch['board_id']}/live?shape=2", headers=headers(two.mira)
        ) as there,
    ):
        kept, left = Tab(here), Tab(there)
        kept.sync()
        left.sync()
        assert two.bob.delete(f"/api/people/{mira}").status_code == 204
        assert closed_with(left) == ACCESS_CHANGED
        # Still carried: the server answers on it.
        kept.sync()
        assert kept.ids() == {"note"}
    # One workspace is left, so the old addresses mean it again; its key goes on, the other ended.
    assert ok(two.mira.get("/api/boards"))["boards"]
    with_key = {"authorization": f"Bearer {birch['token']}"}
    assert TestClient(two.app).get("/api/v1/me", headers=with_key).status_code == 401
    with_key = {"authorization": f"Bearer {acme['token']}"}
    assert TestClient(two.app).get("/api/v1/me", headers=with_key).status_code == 200


def test_me_lists_the_workspaces_by_name(two):
    me = two.mira.get("/api/auth/status").json()["me"]
    assert me["workspaces"] == [
        {"id": two.acme, "name": "Acme", "role": "admin", "owner": True},
        {"id": two.birch, "name": "Birch", "role": "member", "owner": False},
    ]
    assert (me["role"], me["workspace"]) == (None, None)
    ann = two.ann.get("/api/auth/status").json()["me"]
    assert (ann["role"], ann["workspace"]) == ("member", {"id": two.acme, "name": "Acme"})
    assert two.mira.patch("/api/me", json={"name": "Mira E"}).json()["workspaces"]


def test_a_tracker_that_is_down_is_left_alone_in_one_workspace_only(two):
    """The same person has another token in each, so a pause and a reader are not shared."""
    app = two.app
    readers, refresher = app.state.github_readers, app.state.refresher
    with in_workspace(two.acme):
        acme = readers.of("mira", "token")
        refresher.poll({"github": ["a/b#1"]}, 30, _Nowhere(), {"github": acme}, "mira")
        assert refresher.pause("github", "mira") is not None
    with in_workspace(two.birch):
        assert readers.of("mira", "token") is not acme
        assert refresher.pause("github", "mira") is None
    refresher.reset(two.birch)
    with in_workspace(two.acme):
        assert refresher.pause("github", "mira") is not None
        refresher.reset(two.acme)
        assert refresher.pause("github", "mira") is None


class _Nowhere:
    def put_many(self, tasks) -> None: ...

    def get_many(self, refs):
        return {}


def test_switching_public_links_off_leaves_the_guests_of_the_other_workspace(filled):
    two, acme, birch = filled
    urls = []
    for own in (acme, birch):
        public = f"/api/boards/{own['board_id']}/public"
        token = ok(two.mira.put(public, json={"public": True}))["public_token"]
        room = ok(TestClient(two.app).get(f"/api/public/{token}"))["room"]
        urls.append(f"/api/public/{token}/live/{room}?shape=2")
    sockets = TestClient(two.app)
    with (
        sockets,
        sockets.websocket_connect(urls[0]) as here,
        sockets.websocket_connect(urls[1]) as there,
    ):
        gone, kept = Tab(here), Tab(there)
        assert gone.ids() == kept.ids() == {"note"}
        ok(two.inside(two.acme).put("/api/settings", json={"public_links": False}))
        assert closed_with(gone) == ACCESS_CHANGED
        kept.sync()


def test_the_usage_report_reads_every_workspace(two):
    app = two.app
    for workspace, source, kind in (
        (two.acme, "jira", "dc"),
        (two.birch, "jira", "cloud"),
        (two.birch, "linear", None),
    ):
        with in_workspace(workspace):
            task = Task(source=source, key="A-1", url="https://a.example/1", fetched_at=now_iso())
            mira = two.mira.get("/api/auth/status").json()["me"]["id"]
            app.state.snapshots.scoped(mira).put_many([task])
            if kind:
                app.state.settings._repo.set_many({"jira_kind": kind})
    ping = app.state.privacy.ping().body()
    assert ping["trackers"] == ["jira_cloud", "jira_dc", "linear"]
    assert not {two.acme, two.birch, "Acme", "Birch"} & {str(value) for value in ping.values()}


def invite(inside, role: str = "member") -> str:
    url = ok(inside.post("/api/invites", json={"role": role}))["url"]
    return url.split("=", 1)[1]


def test_a_member_joins_a_second_workspace_with_the_same_account(two):
    ok(two.ann.patch("/api/me/onboarding", json={"tour_seen": True, "done": []}))
    token = invite(Inside(two.bob, two.birch), "admin")
    seen = ok(two.ann.get(f"/api/invites/{token}"))
    assert seen["workspace"] == {"id": two.birch, "name": "Birch"}
    joined = {"id": two.birch, "name": "Birch", "role": "admin", "owner": False}
    assert ok(two.ann.post(f"/api/invites/{token}/join")) == joined
    places = two.ann.get("/api/auth/status").json()["me"]["workspaces"]
    assert places == [{"id": two.acme, "name": "Acme", "role": "member", "owner": False}, joined]
    # The tour does not start again, and nothing else came along.
    birch = Inside(two.ann, two.birch)
    assert ok(birch.get("/api/me/onboarding"))["tour_seen"] is True
    assert ok(birch.get("/api/folders"))["folders"] == []
    assert Inside(two.ann, two.acme).get("/api/people").status_code == 403


def test_coming_back_keeps_the_marks_of_both_workspaces(two):
    bob = Inside(two.bob, two.birch)
    birch = Inside(two.ann, two.birch)
    ok(two.ann.post(f"/api/invites/{invite(bob)}/join"))
    ok(birch.patch("/api/me/onboarding", json={"done": ["focus"]}))
    ann = two.ann.get("/api/auth/status").json()["me"]["id"]
    assert bob.delete(f"/api/people/{ann}").status_code == 204
    ok(two.ann.patch("/api/me/onboarding", json={"tour_seen": True, "done": ["add_card"]}))
    ok(two.ann.post(f"/api/invites/{invite(bob)}/join"))
    marks = ok(birch.get("/api/me/onboarding"))
    assert marks["tour_seen"] is True
    assert set(marks["done"]) == {"focus", "add_card"}


def test_a_used_invite_says_where_it_led_only_to_people_there(two):
    token = invite(Inside(two.bob, two.birch))
    ok(two.ann.post(f"/api/invites/{token}/join"))
    carl = add_account(two.app, "carl", {two.acme: "member"})
    for client, place in ((two.ann, two.birch), (carl, None), (TestClient(two.app), None)):
        answer = client.get(f"/api/invites/{token}")
        assert answer.status_code == 410
        assert answer.json()["error"].get("workspace") == place


def test_an_invite_to_their_own_workspace_is_not_used_up(two):
    token = invite(Inside(two.bob, two.birch))
    refused = two.mira.post(f"/api/invites/{token}/join")
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "in_workspace")
    assert ok(two.ann.post(f"/api/invites/{token}/join"))["role"] == "member"


def test_an_unnamed_workspace_is_not_named_on_its_invite(two):
    admin = signed_in(two.app)
    inside = Inside(admin, two.default)
    token = invite(inside)
    assert ok(admin.get(f"/api/invites/{token}"))["workspace"] == {"id": two.default, "name": None}
    named = ok(inside.patch("/api/workspace", json={"name": "  Core team "}))
    assert named == {"id": two.default, "name": "Core team", "role": "admin", "owner": True}
    assert ok(TestClient(two.app).get(f"/api/invites/{token}"))["workspace"]["name"] == "Core team"
    for bad in ("", "   ", "x" * 65):
        assert inside.patch("/api/workspace", json={"name": bad}).status_code == 422


def test_only_an_admin_names_the_workspace(two):
    assert two.inside(two.birch).patch("/api/workspace", json={"name": "Mine"}).status_code == 403
    assert ok(two.mira.get("/api/auth/status"))["me"]["workspaces"][1]["name"] == "Birch"


def test_a_board_says_which_workspace_it_is_in(filled):
    two, acme, birch = filled
    for own in (acme, birch):
        url = f"/api/boards/{own['board_id']}"
        assert ok(two.mira.get(f"{url}/workspace")) == {"id": own["workspace"]}
        token = ok(two.mira.put(f"{url}/public", json={"public": True}))["public_token"]
        behind = ok(two.mira.get(f"/api/boards/by-public/{token}"))
        assert behind == {"id": own["board_id"], "workspace_id": own["workspace"]}
    hidden = two.ann.get(f"/api/boards/{birch['board_id']}/workspace")
    missing = two.ann.get(f"/api/boards/{'0' * 32}/workspace")
    assert hidden.status_code == missing.status_code == 404
    assert hidden.json() == missing.json()
