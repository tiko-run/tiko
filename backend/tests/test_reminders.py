"""A person's own reminders on every board (spec 074)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.adapters.storage import reminder_index
from app.domain.batch import Batch, NewElement
from tests.conftest import PASSWORD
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
    assert listed["fired"][0]["holder"] == {"type": "task_card", "data": {"key": "DEMO-1"}}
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
