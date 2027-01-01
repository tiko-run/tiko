"""Incoming webhooks (spec 060): the core and the People and teams kind, through HTTP."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.adapters.storage import postgres as pg
from app.config import Settings
from app.domain import webhooks as webhooks_domain
from app.domain.planning import PlanningPerson, TimeOff
from app.domain.webhooks import HookIn
from app.domain.workspaces import in_workspace
from app.main import create_app
from tests.conftest import signed_in
from tests.test_api_keys import make_key, with_key
from tests.test_membership import add_workspace
from tests.test_people import invite, join

ANN = {"name": "Ann Lee", "key": "ann@example.com", "teams": ["Payments"]}
BOB = {"name": "Bob Stone", "teams": ["Core"]}


@pytest.fixture
def app():
    return create_app(Settings(db_path=":memory:"))


@pytest.fixture
def admin(app) -> TestClient:
    return signed_in(app)


def make(admin: TestClient, name: str = "Unit list") -> tuple[str, str]:
    made = admin.post("/api/webhooks", json={"name": name, "kind": "people"})
    assert made.status_code == 201, made.json()
    return made.json()["webhook"]["id"], made.json()["secret"]


def deliver(app, hook_id: str, secret: str, body, **more):
    # A fresh client: a delivery carries no session.
    return TestClient(app).post(
        f"/api/hooks/{hook_id}", headers={"authorization": f"Bearer {secret}"}, json=body, **more
    )


def people(admin: TestClient) -> dict[str, dict]:
    return {p["name"]: p for p in admin.get("/api/planning").json()["people"]}


def log(admin: TestClient, hook_id: str) -> list[dict]:
    return admin.get(f"/api/webhooks/{hook_id}/deliveries").json()


def test_a_delivery_adds_people_owned_by_the_webhook(app, admin):
    hook_id, secret = make(admin)
    answer = deliver(app, hook_id, secret, {"people": [ANN, BOB]})
    assert answer.status_code == 200, answer.json()
    assert answer.json() == {
        "added": 2,
        "changed": 0,
        "archived": 0,
        "unarchived": 0,
        "owned_elsewhere": 0,
    }
    found = people(admin)
    assert found["Ann Lee"]["teams"] == ["Payments"]
    assert found["Ann Lee"]["from_hook"] == "Unit list"
    # The sender's key and the owner stay on the server.
    assert "key" not in found["Ann Lee"] and "hook_id" not in found["Ann Lee"]
    assert "ann@example.com" not in admin.get("/api/planning").text
    assert log(admin, hook_id)[0]["code"] == 200


def test_every_wrong_way_in_answers_the_same_and_is_not_logged(app, admin):
    hook_id, secret = make(admin)
    other_id, _ = make(admin, "Other")
    wrong = [
        deliver(app, hook_id, "tikohook_wrong", {"people": []}),
        deliver(app, other_id, secret, {"people": []}),
        TestClient(app).post(f"/api/hooks/{hook_id}", json={"people": []}),
        # A session is never a way in, even the admin's own.
        admin.post(f"/api/hooks/{hook_id}", json={"people": []}),
    ]
    assert admin.patch(f"/api/webhooks/{hook_id}", json={"paused": True}).status_code == 200
    wrong.append(deliver(app, hook_id, secret, {"people": []}))
    assert admin.patch(f"/api/webhooks/{hook_id}", json={"paused": False}).status_code == 200
    new = admin.post(f"/api/webhooks/{hook_id}/secret").json()["secret"]
    wrong.append(deliver(app, hook_id, secret, {"people": []}))
    assert {(r.status_code, r.json()["error"]["code"]) for r in wrong} == {(401, "auth_required")}
    assert log(admin, hook_id) == []
    assert deliver(app, hook_id, new, {"people": []}).status_code == 200
    assert admin.delete(f"/api/webhooks/{hook_id}").status_code == 204
    assert deliver(app, hook_id, new, {"people": []}).status_code == 401


def test_wrong_secrets_spend_a_budget_per_address(app, admin, monkeypatch):
    monkeypatch.setattr("app.api.gate.WRONG_SECRETS", 2)
    hook_id, secret = make(admin)
    codes = [deliver(app, hook_id, "tikohook_x", {}).status_code for _ in range(3)]
    assert codes == [401, 401, 429]
    # Guessing does not use up the real webhook's own budget.
    assert deliver(app, hook_id, secret, {"people": []}).status_code == 200


def test_a_webhook_takes_its_deliveries_an_hour(app, admin, monkeypatch):
    monkeypatch.setattr(webhooks_domain, "PER_HOUR", 1)
    hook_id, secret = make(admin)
    assert deliver(app, hook_id, secret, {"people": []}).status_code == 200
    late = deliver(app, hook_id, secret, {"people": []})
    assert late.status_code == 429 and int(late.headers["retry-after"]) > 0


@pytest.mark.usefixtures("in_default")
def test_a_delivery_lands_only_in_its_webhooks_workspace(app, admin):
    other = add_workspace(app.state.boards._db)
    with in_workspace(other):
        app.state.planning.set_enabled(True)
    me = next(p.id for p in pg.PgUserRepo(app.state.boards._db).list() if p.role == "admin")
    hook, secret = app.state.webhooks.make(other, HookIn(name="B"), by=me)
    # The admin's own session rides along and changes nothing.
    sent = admin.post(
        f"/api/hooks/{hook.id}",
        headers={"authorization": f"Bearer {secret}"},
        json={"people": [BOB]},
    )
    assert sent.status_code == 200, sent.json()
    assert people(admin) == {}
    with in_workspace(other):
        assert [p.name for p in app.state.planning.view().people] == ["Bob Stone"]
    # Its webhooks are not this workspace's either.
    assert admin.get("/api/webhooks").json() == []
    assert admin.get(f"/api/webhooks/{hook.id}/deliveries").status_code == 404


def test_bad_bodies_change_nothing_and_name_no_one(app, admin):
    hook_id, secret = make(admin)
    twice = deliver(app, hook_id, secret, {"people": [ANN, {**BOB, "key": ANN["key"]}]})
    assert twice.status_code == 422
    assert "people[1].key" in twice.json()["error"]["message"]
    long = deliver(app, hook_id, secret, {"people": [{"name": "x" * 81}]})
    assert long.status_code == 422 and "people[0].name" in long.json()["error"]["message"]
    not_json = deliver(app, hook_id, secret, None, content=b"{nope")
    assert not_json.status_code == 422
    not_text = deliver(app, hook_id, secret, None, content=b"\xff")
    assert not_text.status_code == 422
    too_long = deliver(app, hook_id, secret, None, content=b'{"people":' + b"9" * 5000 + b"}")
    assert too_long.status_code == 422
    big = deliver(app, hook_id, secret, None, content=b" " * (1024 * 1024 + 1))
    assert big.status_code == 413
    assert people(admin) == {}
    entries = log(admin, hook_id)
    assert [e["code"] for e in entries] == [413, 422, 422, 422, 422, 422]
    assert "Ann" not in str(entries) and "ann@example.com" not in str(entries)


def test_name_and_teams_belong_to_the_webhook(app, admin):
    hook_id, secret = make(admin)
    deliver(app, hook_id, secret, {"people": [ANN]})
    ann = people(admin)["Ann Lee"]
    refused = admin.patch(f"/api/planning/people/{ann['id']}", json={"teams": ["Loans"]})
    assert refused.status_code == 409 and "Unit list" in refused.json()["error"]["message"]
    off = admin.post(
        f"/api/planning/people/{ann['id']}/off", json={"start": "2026-12-01", "end": "2026-12-05"}
    )
    assert off.status_code == 200
    # Archiving by hand lasts until the list says otherwise.
    archived = admin.patch(f"/api/planning/people/{ann['id']}", json={"archived": True})
    assert archived.status_code == 200 and people(admin)["Ann Lee"]["archived"]
    again = deliver(app, hook_id, secret, {"people": [ANN]})
    assert again.json()["unarchived"] == 1 and not people(admin)["Ann Lee"]["archived"]
    # A removed webhook leaves its people hand-kept.
    assert admin.delete(f"/api/webhooks/{hook_id}").status_code == 204
    freed = admin.patch(f"/api/planning/people/{ann['id']}", json={"teams": ["Loans"]})
    assert freed.status_code == 200 and people(admin)["Ann Lee"]["from_hook"] is None


@pytest.mark.usefixtures("in_default")
def test_a_hand_edit_read_before_a_delivery_claimed_the_person_is_refused(app, admin):
    assert admin.post("/api/planning/people", json={"name": "Ann Lee"}).status_code == 200
    ann = people(admin)["Ann Lee"]
    planning = app.state.planning
    read = planning._person
    stale = read(ann["id"])
    hook_id, secret = make(admin)
    deliver(app, hook_id, secret, {"people": [{**ANN, "key": None}]})
    reads = iter([stale])
    planning._person = lambda pid: next(reads, None) or read(pid)
    refused = admin.patch(f"/api/planning/people/{ann['id']}", json={"teams": ["Loans"]})
    assert refused.status_code == 409
    assert people(admin)["Ann Lee"]["teams"] == ["Payments"]


def test_the_list_decides_who_is_archived(app, admin):
    hook_id, secret = make(admin)
    deliver(app, hook_id, secret, {"people": [ANN, BOB]})
    hand = admin.post("/api/planning/people", json={"name": "Cid", "teams": []})
    assert hand.status_code == 200
    gone = deliver(app, hook_id, secret, {"people": [ANN]})
    assert gone.json()["archived"] == 1
    found = people(admin)
    assert found["Bob Stone"]["archived"] and not found["Cid"]["archived"]
    kept = deliver(app, hook_id, secret, {"people": [], "missing": "keep"})
    assert kept.json()["archived"] == 0 and not people(admin)["Ann Lee"]["archived"]


def test_planning_off_answers_409_and_is_logged(app, admin):
    hook_id, secret = make(admin)
    assert admin.patch("/api/planning", json={"enabled": False}).status_code == 200
    answer = deliver(app, hook_id, secret, {"people": [ANN]})
    assert answer.status_code == 409
    assert log(admin, hook_id)[0]["code"] == 409


def test_only_an_admin_keeps_webhooks(app, admin):
    member = join(app, invite(admin))
    assert member.get("/api/webhooks").status_code == 403
    assert member.post("/api/webhooks", json={"name": "Mine"}).status_code == 403


def test_a_workspace_has_at_most_its_webhooks(app, admin, monkeypatch):
    monkeypatch.setattr(webhooks_domain, "MAX_HOOKS", 1)
    make(admin)
    assert admin.post("/api/webhooks", json={"name": "Two"}).status_code == 422


def test_no_webhooks_on_the_demo():
    demo = create_app(Settings(db_path=":memory:", tiko_demo=True))
    admin = signed_in(demo)
    assert admin.post("/api/webhooks", json={"name": "X"}).status_code == 403
    assert TestClient(demo).post(f"/api/hooks/{uuid.uuid4().hex}", json={}).status_code == 401


def test_a_board_file_adds_time_off_to_a_webhooks_person_and_nothing_else(app, admin):
    hook_id, secret = make(admin)
    deliver(app, hook_id, secret, {"people": [ANN]})
    sent = PlanningPerson(
        id="elsewhere",
        name="ann lee",
        teams=["Loans"],
        source="manual",
        off=[TimeOff(id="o1", start=date(2026, 12, 1), end=date(2026, 12, 5))],
    )
    workspace = admin.get("/api/auth/status").json()["me"]["workspace"]["id"]
    with in_workspace(workspace):
        app.state.planning.adopt([], [sent], [])
    ann = people(admin)["Ann Lee"]
    assert (ann["name"], ann["teams"], ann["from_hook"]) == ("Ann Lee", ["Payments"], "Unit list")
    assert [o["start"] for o in ann["off"]] == ["2026-12-01"]


def test_an_import_previews_then_applies_the_same(app, admin):
    admin.post("/api/planning/people", json={"name": "Cid", "teams": []})
    admin.post("/api/planning/people", json={"name": "Old", "teams": []})
    body = {"people": [{"name": "cid", "teams": ["Core"]}, BOB], "archive_missing": True}
    preview = admin.post("/api/planning/people/import", json={**body, "dry_run": True})
    assert preview.status_code == 200, preview.json()
    seen = preview.json()
    assert (seen["added"], seen["changed"], seen["archived"]) == (["Bob Stone"], ["cid"], ["Old"])
    assert "Bob Stone" not in people(admin)
    applied = admin.post("/api/planning/people/import", json=body).json()
    assert applied["counts"] == seen["counts"]
    found = people(admin)
    assert found["cid"]["teams"] == ["Core"] and found["Old"]["archived"]
    assert found["Bob Stone"]["from_hook"] is None


def test_an_import_leaves_a_webhooks_people_and_only_an_admin_archives(app, admin):
    hook_id, secret = make(admin)
    deliver(app, hook_id, secret, {"people": [ANN]})
    body = {"people": [{"name": "Ann Lee", "teams": ["Loans"]}], "archive_missing": True}
    out = admin.post("/api/planning/people/import", json=body).json()
    assert out["counts"]["owned_elsewhere"] == 1 and out["archived"] == []
    assert people(admin)["Ann Lee"]["teams"] == ["Payments"]
    member = join(app, invite(admin))
    assert member.post("/api/planning/people/import", json=body).status_code == 403
    kept = {"people": [{"name": "Dee", "teams": []}]}
    assert member.post("/api/planning/people/import", json=kept).status_code == 200
    assert "Dee" in people(admin)


def test_read_planning_says_where_a_person_comes_from(app, admin):
    hook_id, secret = make(admin)
    deliver(app, hook_id, secret, {"people": [ANN]})
    key = with_key(app, make_key(admin, scope="read")["token"])
    (ann,) = key.get("/api/v1/planning").json()["people"]
    assert ann["from_hook"] == "Unit list" and "key" not in ann
