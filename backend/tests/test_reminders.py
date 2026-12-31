"""A person's own reminders on every board (spec 074)."""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.adapters.storage import reminder_index
from app.domain.accounts import Person
from app.domain.batch import Batch, NewElement
from app.domain.boards import BoardDoc
from app.domain.reminders import moved_to
from app.domain.tasks import Task
from app.domain.workspaces import current_workspace, in_workspace
from tests.conftest import PASSWORD, run_sql
from tests.jira_fake import TOKEN, issue
from tests.test_live import World, eventually, sticky

pytestmark = pytest.mark.shared_rows

NOW = datetime.now(UTC)
UNTIL = NOW + timedelta(hours=20)


def timer(node_id: str, minutes: int = -5, parent: str | None = None, **data) -> dict:
    due = (NOW + timedelta(minutes=minutes)).isoformat()
    node = {
        "id": node_id,
        "type": "timer",
        "position": {"x": 0, "y": 0},
        "width": 40,
        "height": 40,
        "data": {"note": node_id, "dueAt": due, **data},
    }
    return {**node, "parentId": parent} if parent else node


@pytest.fixture(scope="module")
def world():
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("TIKO_PASSWORD", PASSWORD)
        patch.setenv("TIKO_STATS_URL", "http://127.0.0.1:9/")
        patch.setenv("TIKO_ERROR_REPORTS", "false")
        made = World()
        yield made
        made.sockets.__exit__(None, None, None)


def mine(world, who: str, left: str | None = None, **params) -> dict:
    query = {"until": UNTIL.isoformat(), **params, **({"left": left} if left else {})}
    answer = world.clients[who].get("/api/me/reminders", params=query)
    assert answer.status_code == 200, answer.text
    return answer.json()


def fired(world, who: str, board_id: str, **params) -> list[str]:
    return [r["id"] for r in mine(world, who, **params)["fired"] if r["board"]["id"] == board_id]


def share(world, board_id: str, who: str, role: str) -> None:
    url = f"/api/boards/{board_id}/members/{world.ids[who]}"
    assert world.clients["ann"].put(url, json={"role": role}).status_code in (200, 204)


def board(world, name: str = "Team board", nodes: list[dict] | None = None) -> str:
    board_id = world.clients["ann"].post("/api/boards", json={"name": name}).json()["id"]
    if nodes:
        body = {"version": 1, "doc": {"nodes": nodes, "edges": []}}
        assert world.clients["ann"].put(f"/api/boards/{board_id}", json=body).status_code == 200
    return board_id


def test_each_person_gets_only_the_reminders_they_set(world):
    board_id = board(world, nodes=[timer("before")])
    share(world, board_id, "bob", "editor")
    with world.tab("bob", board_id) as bob, world.tab("ann", board_id) as ann:
        bob.add(timer("by-bob"))
        ann.add(timer("by-ann"))
        # `left` makes the list wait for the save.
        eventually(lambda: fired(world, "bob", board_id, left=board_id) == ["by-bob"])
        eventually(
            lambda: sorted(fired(world, "ann", board_id, left=board_id)) == ["before", "by-ann"]
        )
        # Editing somebody's reminder does not take it over.
        ann.sync()
        ann.edit(lambda nodes, _: nodes["by-bob"]["data"].update(note="changed by ann"))
        eventually(
            lambda: (
                [r["note"] for r in mine(world, "bob", left=board_id)["fired"]]
                == ["changed by ann"]
            )
        )
    assert fired(world, "carl", board_id) == []


def test_a_reminder_deleted_and_brought_back_by_another_keeps_who_set_it(world):
    board_id = board(world)
    share(world, board_id, "bob", "editor")
    with world.tab("bob", board_id) as bob, world.tab("ann", board_id) as ann:
        bob.add(timer("back"))
        eventually(lambda: fired(world, "bob", board_id, left=board_id) == ["back"])
        eventually(lambda: "back" in ann.ids())
        ann.edit(lambda nodes, _: nodes.pop("back"))
        eventually(lambda: fired(world, "bob", board_id, left=board_id) == [])
        # An undo in a browser arrives as the same id added again.
        ann.add(timer("back"))
        eventually(lambda: fired(world, "bob", board_id, left=board_id) == ["back"])
        assert fired(world, "ann", board_id) == []


def test_a_viewer_and_a_board_in_the_trash_list_nothing_until_the_right_is_back(world):
    board_id = board(world)
    share(world, board_id, "bob", "editor")
    with world.tab("bob", board_id) as bob:
        bob.add(timer("mine"))
        eventually(lambda: fired(world, "bob", board_id, left=board_id) == ["mine"])
    ann = world.clients["ann"]
    share(world, board_id, "bob", "viewer")
    assert fired(world, "bob", board_id) == []
    ann.delete(f"/api/boards/{board_id}/members/{world.ids['bob']}")
    assert fired(world, "bob", board_id) == []
    ann.put(f"/api/boards/{board_id}/everyone", json={"role": "editor"})
    assert fired(world, "bob", board_id) == ["mine"]
    assert ann.delete(f"/api/boards/{board_id}").status_code == 204
    assert fired(world, "bob", board_id) == []
    assert ann.post(f"/api/boards/{board_id}/restore").status_code in (200, 204)
    assert fired(world, "bob", board_id) == ["mine"]


def test_what_is_listed_and_in_what_order(world):
    doc = [
        {
            "id": "card",
            "type": "task_card",
            "position": {"x": 0, "y": 0},
            "data": {"key": "DEMO-1", "source": "demo"},
        },
        timer("old", -500),
        timer("new", -5, parent="card"),
        timer("done", -5, done=True),
        timer("later", 90),
        timer("soon", 30),
        timer("next-week", 60 * 24 * 7),
        timer("put-off", -60, snoozedUntil=(NOW + timedelta(minutes=40)).isoformat()),
        timer("waits", dueAt=None, watch={"key": "DEMO-1", "source": "demo", "status": "Open"}),
    ]
    board_id = board(world, nodes=doc)
    # Dave owns nothing else, so the totals are this board's.
    share(world, board_id, "dave", "editor")
    given = world.clients["ann"].post(
        f"/api/boards/{board_id}/transfer", json={"user_id": world.ids["dave"]}
    )
    assert given.status_code == 204, given.text
    listed = mine(world, "dave")
    assert [r["id"] for r in listed["fired"]] == ["new", "old"]
    assert [r["id"] for r in listed["today"]] == ["soon", "put-off", "later"]
    assert (listed["fired_total"], listed["today_total"], listed["watching"]) == (2, 3, 1)
    assert listed["fired"][0]["holder"] == {
        "type": "task_card",
        "data": {"key": "DEMO-1", "source": "demo"},
    }
    assert listed["fired"][0]["board"] == {"id": board_id, "name": "Team board"}
    # To the fraction: an action names the moment it saw.
    at = datetime.fromisoformat(listed["fired"][0]["due_at"])
    assert at == NOW - timedelta(minutes=5)
    short = mine(world, "dave", limit=1)
    assert [r["id"] for r in short["fired"]] == ["new"] and short["fired_total"] == 2


def test_a_copy_of_a_board_belongs_to_who_made_it(world):
    board_id = board(world, nodes=[timer("t")])
    share(world, board_id, "bob", "viewer")
    copy = world.clients["bob"].post(f"/api/boards/{board_id}/duplicate").json()["id"]
    assert fired(world, "bob", copy) == ["t"]
    assert fired(world, "bob", board_id) == []


def test_boards_from_before_the_index_get_into_it_once(world):
    board_id = board(world, nodes=[timer("old")])
    db = world.app.state.boards._db
    with db.jobs() as conn:
        conn.execute("DELETE FROM board_reminders")
        conn.execute("DELETE FROM server_settings WHERE key = %s", (reminder_index.MARK,))
    assert fired(world, "ann", board_id) == []
    assert reminder_index.index_once(db) >= 1
    assert fired(world, "ann", board_id) == ["old"]
    assert reminder_index.index_once(db) == 0


def test_a_guest_never_learns_who_set_a_reminder(world):
    board_id = board(world, nodes=[sticky("n")])
    share(world, board_id, "bob", "editor")
    with world.tab("bob", board_id) as bob:
        bob.add(timer("t"))
        eventually(lambda: fired(world, "bob", board_id, left=board_id) == ["t"])
        token = world.publish(board_id)
        assert world.ids["bob"] not in world.sockets.get(f"/api/public/{token}").text
        with world.guest(token) as guest:
            assert "t" in guest.ids()
            assert not any(world.ids["bob"].encode() in data for data in guest.received)


def test_leaving_saves_the_board_while_others_stay(world, monkeypatch):
    monkeypatch.setattr(world.rooms, "save_idle_s", 60)
    monkeypatch.setattr(world.rooms, "save_max_s", 60)
    board_id = board(world)
    share(world, board_id, "bob", "editor")
    with world.tab("ann", board_id) as ann:
        with world.tab("bob", board_id) as bob:
            bob.add(timer("just-set"))
            eventually(lambda: "just-set" in ann.ids())
        eventually(lambda: fired(world, "bob", board_id) == ["just-set"])


def test_the_list_needs_a_session(world):
    answer = world.sockets.get("/api/me/reminders", params={"until": UNTIL.isoformat()})
    assert answer.status_code == 401


@pytest.mark.parametrize("opened", [False, True])
def test_a_reminder_set_with_a_key_belongs_to_the_person_of_the_key(world, opened):
    board_id = board(world)
    share(world, board_id, "bob", "editor")
    new = NewElement(id="k1", kind="timer", note="by key", at=NOW + timedelta(hours=1), x=0, y=0)
    wanted = Batch(adds=[new], by=world.ids["bob"])

    def today(who: str) -> list[str]:
        return [r["note"] for r in mine(world, who)["today"] if r["board"]["id"] == board_id]

    if opened:
        with world.tab("ann", board_id):
            world.app.state.live.apply(board_id, wanted)
    else:
        world.app.state.live.apply(board_id, wanted)
    assert today("bob") == ["by key"]
    assert today("ann") == []


def test_the_reminders_of_a_removed_person_go_to_the_owner(world):
    board_id = board(world)
    share(world, board_id, "carl", "editor")
    with world.tab("carl", board_id) as carl:
        carl.add(timer("left-behind"))
        eventually(lambda: fired(world, "carl", board_id, left=board_id) == ["left-behind"])
    assert world.clients["admin"].delete(f"/api/people/{world.ids['carl']}").is_success
    assert fired(world, "ann", board_id) == ["left-behind"]


def state(due: str | None, snoozed: str | None = None, done: bool = False) -> dict:
    return {"due_at": due, "snoozed_until": snoozed, "done": done}


def mark(world, who: str, board_id: str, *changes: tuple[str, dict, dict], repeat=None):
    body = {
        "changes": [{"id": i, "repeat": repeat, "expect": was, "to": to} for i, was, to in changes]
    }
    return world.clients[who].patch(f"/api/boards/{board_id}/reminders", json=body)


@pytest.mark.parametrize("opened", [False, True])
def test_done_and_undo_from_home_reach_the_board(world, opened):
    board_id = board(world, nodes=[timer("t")])
    was = state(next(r for r in mine(world, "ann")["fired"] if r["board"]["id"] == board_id)["at"])
    done = {**was, "done": True}

    def scenario(seen):
        answer = mark(world, "ann", board_id, ("t", was, done))
        assert answer.json() == {"changed": ["t"], "skipped": {}}
        assert fired(world, "ann", board_id) == []
        seen(True)
        assert mark(world, "ann", board_id, ("t", done, was)).json()["changed"] == ["t"]
        assert fired(world, "ann", board_id) == ["t"]
        seen(False)

    if opened:
        with world.tab("ann", board_id) as tab:

            def on_the_tab(value: bool) -> None:
                tab.sync()
                assert bool(tab.live.read()[0]["t"]["data"].get("done")) is value

            scenario(on_the_tab)
    else:
        scenario(lambda value: None)


def test_what_somebody_changed_meanwhile_stays(world):
    board_id = board(world, nodes=[timer("moved"), timer("fine")])
    listed = {r["id"]: r for r in mine(world, "ann")["fired"] if r["board"]["id"] == board_id}
    seen = {name: state(listed[name]["due_at"]) for name in listed}
    tomorrow = (NOW + timedelta(days=1)).isoformat()
    put_off = {**seen["moved"], "snoozed_until": tomorrow}
    assert mark(world, "ann", board_id, ("moved", seen["moved"], put_off)).is_success

    def version() -> int:
        return world.clients["ann"].get(f"/api/boards/{board_id}").json()["version"]

    before = version()
    late = [("moved", seen["moved"], {**seen["moved"], "done": True}), ("x", *[seen["fine"]] * 2)]
    answer = mark(world, "ann", board_id, *late).json()
    assert answer == {"changed": [], "skipped": {"moved": "changed", "x": "gone"}}
    assert version() == before
    # The others of the same call are done.
    both = [late[0], ("fine", seen["fine"], {**seen["fine"], "done": True})]
    assert mark(world, "ann", board_id, *both).json()["changed"] == ["fine"]


def test_a_repeating_reminder_moves_on_once(world):
    board_id = board(world, nodes=[timer("daily", repeat="daily")])
    listed = next(r for r in mine(world, "ann")["fired"] if r["board"]["id"] == board_id)
    was = state(listed["due_at"])
    to = state((datetime.fromisoformat(listed["due_at"]) + timedelta(days=1)).isoformat())
    for _ in range(2):
        done = mark(world, "ann", board_id, ("daily", was, to), repeat="daily")
        assert done.json()["changed"] == ["daily"]
    node = world.clients["ann"].get(f"/api/boards/{board_id}").json()["doc"]["nodes"][0]
    due = datetime.fromisoformat(node["data"]["dueAt"])
    assert abs(due - NOW - timedelta(days=1, minutes=-5)) < timedelta(milliseconds=2)
    assert node["data"]["repeat"] == "daily" and not node["data"].get("done")


def test_only_who_may_edit_the_board_marks_its_reminders(world):
    board_id = board(world, nodes=[timer("t")])
    was = state((NOW - timedelta(minutes=5)).isoformat())
    wanted = ("t", was, {**was, "done": True})
    assert mark(world, "bob", board_id, wanted).status_code == 404
    share(world, board_id, "bob", "viewer")
    assert mark(world, "bob", board_id, wanted).status_code == 403
    share(world, board_id, "bob", "editor")
    assert world.clients["ann"].delete(f"/api/boards/{board_id}").status_code == 204
    assert mark(world, "ann", board_id, wanted).status_code == 404


def test_undo_is_not_stopped_by_the_limit_of_waiting_reminders(world):
    board_id = board(world, nodes=[timer(f"t{i}", 60) for i in range(60)])
    due = state((NOW + timedelta(minutes=60)).isoformat())
    done = {**due, "done": True}
    every = [f"t{i}" for i in range(60)]
    assert mark(world, "ann", board_id, *[(i, due, done) for i in every]).is_success
    back = mark(world, "ann", board_id, *[(i, done, due) for i in every])
    assert len(back.json()["changed"]) == 60


def waits_for(node_id: str, key: str, status: str, source: str = "demo") -> dict:
    return timer(node_id, dueAt=None, watch={"key": key, "source": source, "status": status})


def check(client) -> int:
    answer = client.post("/api/me/reminders/check")
    assert answer.status_code == 200, answer.text
    return answer.json()["fired"]


def test_a_status_reminder_of_a_closed_board_goes_off_once_and_only_for_its_person(world):
    board_id = board(world, nodes=[waits_for("anns", "DEMO-3", "Nowhere")])
    share(world, board_id, "bob", "editor")
    assert check(world.clients["bob"]) == 0
    assert mine(world, "ann")["watching"] >= 1
    assert check(world.clients["ann"]) >= 1
    assert check(world.clients["ann"]) == 0
    assert fired(world, "ann", board_id) == ["anns"]
    node = world.clients["ann"].get(f"/api/boards/{board_id}").json()["doc"]["nodes"][0]
    assert node["data"]["watch"]["changedTo"] and node["data"]["dueAt"]


def test_a_status_reminder_goes_off_on_a_board_somebody_has_open(world):
    board_id = board(world, nodes=[waits_for("t", "DEMO-4", "Nowhere")])
    with world.tab("ann", board_id) as tab:
        assert check(world.clients["ann"]) == 1
        tab.sync()
        assert tab.live.read()[0]["t"]["data"]["dueAt"]


@pytest.mark.usefixtures("in_default")
def test_the_tracker_is_asked_once_and_spared_when_it_fails(jira_client, fake_jira):
    fake_jira.issues["DEV-1"] = issue("DEV-1", "In Progress")
    jira_client.put(
        "/api/settings",
        json={"provider": "jira", "jira": {"base_url": "https://jira.example.com", "token": TOKEN}},
    )
    board_id = jira_client.post("/api/boards", json={"name": "b"}).json()["id"]
    card = {
        "id": "c",
        "type": "task_card",
        "position": {"x": 0, "y": 0},
        "data": {"key": "DEV-1", "source": "jira"},
    }
    # Two reminders on one task, one of them named without its tracker.
    second = waits_for("u", "DEV-1", "In Progress")
    del second["data"]["watch"]["source"]
    nodes = [card, waits_for("t", "DEV-1", "In Progress", "jira"), second]
    body = {"version": 1, "doc": {"nodes": nodes, "edges": []}}
    assert jira_client.put(f"/api/boards/{board_id}", json=body).is_success

    def searches() -> int:
        return len([r for r in fake_jira.requests if r.url.path.endswith("/search")])

    def forget() -> None:
        old = "2026-01-01T00:00:00+00:00"
        sql = "UPDATE task_snapshots SET data = jsonb_set(data, '{fetched_at}', to_jsonb(?::text))"
        run_sql(jira_client.app, sql, (old,))

    jira_client.post(f"/api/boards/{board_id}/refresh")
    before = searches()
    # The board has just asked.
    assert check(jira_client) == 0 and searches() == before
    forget()
    fake_jira.fail = 503
    assert check(jira_client) == 0 and searches() == before + 1
    assert check(jira_client) == 0 and searches() == before + 1
    fake_jira.fail = None
    fake_jira.issues["DEV-1"] = issue("DEV-1", "Done", "done")
    jira_client.app.state.refresher.reset(current_workspace.get())
    assert check(jira_client) == 2 and searches() == before + 2


MOVES = json.loads(
    (Path(__file__).parents[2] / "frontend/src/timers/moved-to.fixtures.json").read_text()
)


def a_task(key: str = "DEMO-1", state: str = "ok", status_name: str = "Done") -> Task:
    return Task(source="demo", key=key, url="", fetched_at="", state=state, status_name=status_name)


@pytest.mark.parametrize("case", MOVES, ids=[case["name"] for case in MOVES])
def test_a_status_change_reads_as_in_the_web_app(case):
    task = a_task(**case["task"]) if case["task"] else None
    assert moved_to(case["waited"], task) == case["moved"]


def test_the_right_to_edit_is_asked_again_after_the_trackers_answered(world):
    board_id = board(world)
    share(world, board_id, "bob", "editor")
    with world.tab("bob", board_id) as bob:
        bob.add(waits_for("bobs", "DEMO-6", "Nowhere"))
        eventually(lambda: mine(world, "bob", left=board_id)["watching"] == 1)
    person = Person(id=world.ids["bob"], username="bob", name="Bob", role="member")

    def slow_tracker(refs: list[str]) -> dict[str, Task]:
        share(world, board_id, "bob", "viewer")
        return {ref: a_task("DEMO-6") for ref in refs}

    workspace = world.app.state.boards._db.default_workspace
    with in_workspace(workspace):
        assert world.app.state.reminders.check(person, "demo", slow_tracker) == 0
    doc = world.clients["ann"].get(f"/api/boards/{board_id}").json()["doc"]
    assert not doc["nodes"][0]["data"].get("dueAt")


def test_every_waiting_reminder_is_checked_however_many_there_are(world):
    waiting = [waits_for(f"w{i:03}", "DEMO-7", "Nowhere") for i in range(260)]
    board_id = board(world, nodes=waiting)
    assert check(world.clients["ann"]) >= 260
    assert len(fired(world, "ann", board_id, limit=500)) == 260


def test_one_put_off_without_a_set_time_is_listed_too(world):
    later = (NOW - timedelta(minutes=1)).isoformat()
    board_id = board(world, nodes=[timer("odd", dueAt=None, snoozedUntil=later)])
    listed = mine(world, "ann", limit=500)
    assert listed["person"] == world.ids["ann"]
    odd = next(r for r in listed["fired"] if r["board"]["id"] == board_id)
    assert odd["due_at"] is None
    was = state(None, odd["snoozed_until"])
    assert mark(world, "ann", board_id, ("odd", was, state(None, None, True))).json()["changed"]


def test_a_next_time_of_another_rule_is_not_written(world):
    board_id = board(world, nodes=[timer("t", repeat="weekly")])
    listed = next(r for r in mine(world, "ann", limit=500)["fired"] if r["board"]["id"] == board_id)
    was, tomorrow = state(listed["due_at"]), state((NOW + timedelta(days=1)).isoformat())
    answer = mark(world, "ann", board_id, ("t", was, tomorrow), repeat="daily").json()
    assert answer == {"changed": [], "skipped": {"t": "changed"}}


def test_who_left_before_the_save_sets_nothing(world):
    db = world.app.state.boards._db
    board_id = board(world)
    with in_workspace(db.default_workspace):
        doc = BoardDoc.model_validate({"nodes": [timer("late")], "edges": []})
        # Carl was removed from the workspace by an earlier test; the account is still there.
        world.app.state.boards.save(board_id, 1, doc, made={"late": world.ids["carl"]})
    assert fired(world, "ann", board_id, limit=500) == ["late"]
