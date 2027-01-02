"""tiko's own tasks: numbers, rules of a change, who sees what."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app.adapters.storage import postgres as pg
from app.config import Settings
from app.domain.errors import TaskLimit, ValidationFailed
from app.domain.own_tasks import OwnTasks, number_in
from app.domain.task_changes import TaskChange
from app.main import create_app
from tests.conftest import signed_in
from tests.test_people import invite, join


@pytest.fixture
def app():
    return create_app(Settings(db_path=":memory:"))


@pytest.fixture
def ann(app):
    return signed_in(app)


def make(client: TestClient, title: str = "Call the venue", **fields) -> dict:
    made = client.post("/api/tasks/create", json={"source": "tiko", "title": title})
    assert made.status_code == 201, made.json()
    task = made.json()["task"]
    return change(client, task["key"], **fields).json()["task"] if fields else task


def change(client: TestClient, key: str, version: int | None = None, **fields):
    body = {"source": "tiko", "key": key, "change": fields, "description_version": version}
    return client.patch("/api/tasks/change", json=body)


def details(client: TestClient, key: str) -> dict:
    return client.post("/api/tasks/details", json={"source": "tiko", "key": key}).json()


def find(client: TestClient, query: str = "", **more) -> list[str]:
    found = client.post("/api/tasks/find", json={"source": "tiko", "query": query} | more)
    return [t["summary"] for t in found.json()["tasks"]]


def my_id(client: TestClient) -> str:
    return client.get("/api/auth/status").json()["me"]["id"]


def test_a_new_task_has_a_number_and_waits_to_be_done(ann):
    first, second = make(ann), make(ann, "  Two \n lines ")
    assert (first["number"], second["number"]) == ("TIKO-1", "TIKO-2")
    assert (first["status_name"], first["status_category"]) == ("To do", "new")
    assert second["summary"] == "Two lines"
    refused = ann.post("/api/tasks/create", json={"source": "tiko", "title": "  "})
    assert refused.status_code == 422


@pytest.mark.parametrize(
    "typed, number", [("TIKO-12", 12), ("tiko-12", 12), (" 12 ", 12), ("DEV-12", None), ("0", None)]
)
def test_a_number_is_read_however_it_is_typed(typed, number):
    assert number_in(typed) == number


def test_only_what_was_sent_changes(ann):
    key = make(ann, priority="high", due="2027-02-01")["key"]
    after = change(ann, key, status="doing").json()
    assert (after["status"], after["priority"], after["task"]["due"]) == (
        "doing",
        "high",
        "2027-02-01",
    )
    assert change(ann, key, due=None).json()["task"]["due"] is None


def test_done_keeps_the_time_it_was_done(ann):
    key = make(ann, status="done")["key"]
    done_at = details(ann, key)["done_at"]
    assert done_at
    assert change(ann, key, status="done").json()["done_at"] == done_at
    assert change(ann, key, status="todo").json()["done_at"] is None


def test_a_start_after_the_due_day_is_refused_against_what_is_kept(ann):
    key = make(ann, due="2027-02-01")["key"]
    assert change(ann, key, start="2027-02-02").status_code == 422
    assert change(ann, key, start="2027-02-02", due="2027-02-03").status_code == 200


@pytest.mark.parametrize(
    "fields",
    [{"status": "blocked"}, {"status": None}, {"title": ""}, {"points": 3}, {"due": "soon"}],
)
def test_a_wrong_field_changes_nothing(ann, fields):
    key = make(ann)["key"]
    before = details(ann, key)
    assert change(ann, key, **fields).status_code == 422
    after = details(ann, key)
    assert {**after, "task": None} == {**before, "task": None}


def test_a_description_is_not_written_over_words_nobody_saw(ann):
    key = make(ann)["key"]
    version = details(ann, key)["description_version"]
    assert change(ann, key, version, description="From Ann").status_code == 200
    late = change(ann, key, version, description="From Bob")
    assert late.status_code == 409
    error = late.json()["error"]
    assert (error["code"], error["description"]) == ("description_changed", "From Ann")
    again = change(ann, key, error["description_version"], description="Both")
    assert again.json()["description"] == "Both"
    # Another field does not care who wrote the description.
    assert change(ann, key, version, status="done").status_code == 200


def test_parents_never_make_a_ring(ann):
    top, middle, low = (make(ann, title)["key"] for title in ("top", "middle", "low"))
    assert change(ann, middle, parent=top).json()["parent"]["number"] == "TIKO-1"
    assert change(ann, low, parent=middle).status_code == 200
    for parent in (top, low):
        assert change(ann, top, parent=parent).status_code == 422
    assert change(ann, top, parent="f" * 32).status_code == 422


def test_an_assignee_is_somebody_of_the_workspace(app, ann):
    bob = join(app, invite(ann), "bob")
    key = make(ann, assignee_id=my_id(bob))["key"]
    mine = bob.get("/api/me/tasks/tiko").json()
    assert [t["key"] for t in mine["tasks"]] == [key]
    assert ann.get("/api/me/tasks/tiko").json()["tasks"] == []
    assert change(ann, key, assignee_id="nobody").status_code == 422
    assert ann.delete(f"/api/people/{my_id(bob)}").is_success
    left = details(ann, key)
    assert (left["task"]["assignee_name"], left["assignee_here"]) == ("Ann Lee", False)


def test_tasks_are_found_by_words_and_by_number(ann):
    for title in ("Call the venue", "Write to Zoë", "Позвонить в зал"):
        make(ann, title)
    make(ann, "Call the band", status="done")
    assert find(ann) == ["Позвонить в зал", "Write to Zoë", "Call the venue"]
    assert find(ann, "venue CALL") == ["Call the venue"]
    assert find(ann, "ПОЗВОНИТЬ") == ["Позвонить в зал"]
    assert find(ann, "call", done=True) == ["Call the band", "Call the venue"]
    # A number names one task, done or not.
    assert find(ann, "tiko-4") == ["Call the band"]
    assert find(ann, "100%") == []


def test_a_number_is_taken_where_a_key_is(ann):
    unknown = ann.post("/api/tasks/resolve", json={"ref": "TIKO-1"})
    assert unknown.json()["error"]["code"] == "task_not_found"
    key = make(ann)["key"]
    for ref in ("TIKO-1", "tiko-1", key):
        found = ann.post("/api/tasks/resolve", json={"ref": ref})
        assert found.json()["task"]["key"] == key, found.json()
    assert ann.post("/api/tasks/resolve", json={"ref": "TIKO-9"}).status_code == 404
    assert ann.post("/api/tasks/resolve", json={"ref": "DEMO-1"}).json()["task"]["source"] == "demo"


def test_a_board_opens_with_the_task_as_it_is_now(ann):
    key = make(ann)["key"]
    card = {"id": "a", "type": "task_card", "position": {"x": 0, "y": 0}}
    doc = {"nodes": [card | {"data": {"key": key, "source": "tiko"}}], "edges": []}
    board = ann.post("/api/boards", json={"name": "b"}).json()["id"]
    assert ann.put(f"/api/boards/{board}", json={"version": 1, "doc": doc}).is_success
    change(ann, key, title="Renamed")
    opened = ann.get(f"/api/boards/{board}").json()["tasks"][f"tiko:{key}"]
    assert (opened["summary"], opened["number"]) == ("Renamed", "TIKO-1")


def test_a_guest_never_gets_the_description(ann):
    key = make(ann, description="The code is 4471")["key"]
    card = {"id": "a", "type": "task_card", "position": {"x": 0, "y": 0}}
    doc = {"nodes": [card | {"data": {"key": key, "source": "tiko"}}], "edges": []}
    board = ann.post("/api/boards", json={"name": "b"}).json()["id"]
    ann.put(f"/api/boards/{board}", json={"version": 1, "doc": doc})
    link = ann.put(f"/api/boards/{board}/public", json={"public": True}).json()["public_token"]
    guest = TestClient(ann.app)
    for answer in (
        guest.get(f"/api/public/{link}"),
        guest.post(f"/api/public/{link}/refresh"),
        ann.get(f"/api/boards/{board}"),
    ):
        assert answer.json()["tasks"][f"tiko:{key}"]["summary"] == "Call the venue"
        assert "4471" not in answer.text
    body = {"source": "tiko", "key": key}
    assert guest.post("/api/tasks/details", json=body).status_code == 401


def test_a_demo_visitor_has_tasks_of_their_own():
    app = create_app(Settings(db_path=":memory:", tiko_demo=True))
    visitors = [TestClient(app) for _ in range(2)]
    for i, visitor in enumerate(visitors):
        entered = visitor.post("/api/auth/demo", headers={"x-real-ip": f"203.0.113.{i}"})
        assert entered.is_success
    # Numbers start anew in each workspace.
    made = [make(visitor) for visitor in visitors]
    assert [t["number"] for t in made] == ["TIKO-1", "TIKO-1"]
    body = {"source": "tiko", "key": made[0]["key"]}
    assert visitors[1].post("/api/tasks/details", json=body).status_code == 404
    sources = {s["id"]: s["state"] for s in visitors[0].get("/api/me/tasks").json()["sources"]}
    assert sources["tiko"] == "ready"


@pytest.fixture
def own(app, ann, in_default):
    return OwnTasks(pg.OwnTaskRepo(app.state.boards._db), lambda _: True), my_id(ann)


def test_a_workspace_keeps_a_limited_number(own):
    tasks, me = own
    tasks.create(me, TaskChange(title="One"), limit=1)
    with pytest.raises(TaskLimit):
        tasks.create(me, TaskChange(title="Two"), limit=1)


def in_threads(jobs: list) -> list:
    """Runs the calls together in the workspace of the test; an error is a result too."""
    import contextvars

    def run(job):
        try:
            return job()
        except ValidationFailed as exc:
            return exc

    with ThreadPoolExecutor(len(jobs)) as pool:
        sent = [pool.submit(contextvars.copy_context().run, run, job) for job in jobs]
        return [s.result() for s in sent]


def test_numbers_have_no_gaps_and_no_twins(own):
    tasks, me = own
    made = in_threads([lambda: tasks.create(me, TaskChange(title="t"))] * 50)
    assert sorted(t.number for t in made) == list(range(1, 51))


def test_two_changes_at_once_close_no_ring(own):
    tasks, me = own
    for _ in range(10):
        a, b = (tasks.create(me, TaskChange(title=t)).id for t in "ab")
        ends = in_threads(
            [
                lambda a=a, b=b: tasks.change(a, TaskChange(parent=b)),
                lambda a=a, b=b: tasks.change(b, TaskChange(parent=a)),
            ]
        )
        assert sum(isinstance(e, ValidationFailed) for e in ends) == 1


def test_two_fields_changed_at_once_both_stay(own):
    tasks, me = own
    task = tasks.create(me, TaskChange(title="t")).id
    in_threads(
        [
            lambda: tasks.change(task, TaskChange(status="doing")),
            lambda: tasks.change(task, TaskChange(priority="high")),
        ]
    )
    kept = tasks.get(task)
    assert (kept.status, kept.priority) == ("doing", "high")


def test_the_public_api_finds_own_tasks_by_words(app, ann):
    from tests.test_api_keys import make_key, with_key

    make(ann, "Call the venue")
    make(ann, "Call the band", status="done")
    key = with_key(app, make_key(ann)["token"])
    body = {"source": "tiko", "query": "call"}
    found = key.post("/api/v1/tasks/search", json=body).json()
    assert [(t["number"], t["title"]) for t in found["tasks"]] == [("TIKO-1", "Call the venue")]
    both = key.post("/api/v1/tasks/search", json=body | {"done": True}).json()
    assert both["total"] == 2


@pytest.mark.parametrize("text", ["a\0b", "half \ud83d"])
def test_what_cannot_be_stored_is_refused(ann, text):
    import json

    key = make(ann)["key"]
    for path, body in (
        ("create", {"source": "tiko", "title": text}),
        ("find", {"source": "tiko", "query": text}),
        ("details", {"source": "tiko", "key": text}),
    ):
        sent = ann.post(f"/api/tasks/{path}", content=json.dumps(body))
        assert sent.status_code == 422, path
    body = {"source": "tiko", "key": key, "change": {"description": text}}
    assert ann.patch("/api/tasks/change", content=json.dumps(body)).status_code == 422


def test_a_vote_never_shows_the_id_of_a_task(ann):
    key = make(ann)["key"]
    card = {"id": "a", "type": "task_card", "position": {"x": 0, "y": 0}}
    doc = {"nodes": [card | {"data": {"key": key, "source": "tiko"}}], "edges": []}
    board = ann.post("/api/boards", json={"name": "b"}).json()["id"]
    ann.put(f"/api/boards/{board}", json={"version": 1, "doc": doc})
    vote = ann.post(f"/api/boards/{board}/votes", json={"name": "v", "elements": ["a"]}).json()
    path = f"/api/boards/{board}/votes/{vote['id']}"
    ann.post(f"{path}/ballot", json={"element": "a", "delta": 1})
    assert ann.post(f"{path}/end").is_success
    results = ann.get(path)
    assert results.json()["results"][0]["count"] == 1
    assert key not in results.text


def test_a_change_answers_what_it_left_and_not_what_came_after(own, monkeypatch):
    tasks, me = own
    task = tasks.create(me, TaskChange(title="t"))
    stored = tasks.repo.change

    def then_bob(*args):
        mine = stored(*args)
        monkeypatch.setattr(tasks.repo, "change", stored)
        tasks.change(task.id, TaskChange(description="From Bob"), 2)
        return mine

    monkeypatch.setattr(tasks.repo, "change", then_bob)
    mine = tasks.change(task.id, TaskChange(description="From Ann"), 1)
    # Bob's version here would pass for Ann's own, and her next words would replace his.
    assert (mine.description, mine.description_version) == ("From Ann", 2)
    assert tasks.get(task.id).description == "From Bob"


def test_a_board_from_another_tiko_keeps_what_its_file_said(app, ann):
    key = make(ann, due="2027-02-01")["key"]
    card = {"id": "a", "type": "task_card", "position": {"x": 0, "y": 0}}
    doc = {"nodes": [card | {"data": {"key": key, "source": "tiko"}}], "edges": []}
    board = ann.post("/api/boards", json={"name": "b"}).json()["id"]
    ann.put(f"/api/boards/{board}", json={"version": 1, "doc": doc})
    file = ann.get(f"/api/boards/{board}/export").content
    # Another tiko has no such task.
    with app.state.boards._db.jobs() as conn:
        conn.execute("DELETE FROM own_tasks")
    brought = ann.post("/api/boards/import", content=file)
    assert brought.is_success, brought.text
    board = brought.json()["board"]["id"]
    for answer in (ann.get(f"/api/boards/{board}"), ann.post(f"/api/boards/{board}/refresh")):
        kept = answer.json()["tasks"][f"tiko:{key}"]
        assert (kept["state"], kept["summary"]) == ("not_found", "Call the venue")
        assert (kept["number"], kept["due"]) == ("TIKO-1", "2027-02-01")
