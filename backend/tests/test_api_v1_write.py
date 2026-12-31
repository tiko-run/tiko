"""Writing to boards through API v1 (spec 046, slices api-write and api-arrange)."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.conftest import signed_in
from tests.test_api_keys import make_key, with_key
from tests.test_api_v1_read import board
from tests.test_planning import LONG, member

HUMAN = {
    "nodes": [
        {
            "id": "f1",
            "type": "frame",
            "position": {"x": 100, "y": 100},
            "width": 480,
            "height": 320,
            "data": {"title": "Sprint"},
        },
        {
            "id": "n1",
            "type": "sticky",
            "position": {"x": 900, "y": 0},
            "width": 200,
            "height": 200,
            "data": {"text": "Written by a person", "color": "yellow"},
        },
    ],
    "edges": [],
}


@pytest.fixture
def app():
    return create_app(Settings(db_path=":memory:"))


@pytest.fixture
def admin(app) -> TestClient:
    return signed_in(app)


@pytest.fixture
def setup(app, admin):
    board_id = board(admin, "Plan", HUMAN)
    key = with_key(app, make_key(admin, scope="write")["token"])
    return board_id, key


def code(response) -> str:
    return response.json()["error"]["code"]


def elements(key: TestClient, board_id: str) -> dict:
    found = key.get(f"/api/v1/boards/{board_id}?elements=all").json()["elements"]
    return {e["id"]: e for e in found}


def add(key, board_id, *items):
    return key.post(f"/api/v1/boards/{board_id}/elements", json={"elements": list(items)})


def test_a_read_key_cannot_write(app, admin):
    board_id = board(admin, "Plan", HUMAN)
    reader = with_key(app, make_key(admin)["token"])
    response = add(reader, board_id, {"kind": "note", "text": "hi"})
    assert (response.status_code, code(response)) == (403, "scope_required")


def test_elements_are_added_and_marked_as_the_callers(setup):
    board_id, key = setup
    response = add(
        key,
        board_id,
        {"id": "agent-n1", "kind": "note", "text": "Blocked on QA", "color": "pink", "frame": "f1"},
        {"id": "agent-c1", "kind": "card", "ref": "DEMO-1"},
        {"id": "agent-a1", "kind": "arrow", "from": "agent-n1", "to": "agent-c1"},
        {"kind": "text", "text": "Plain words", "x": 50, "y": 900},
    )
    assert response.status_code == 200, response.json()
    body = response.json()
    assert body["created"][:3] == ["agent-n1", "agent-c1", "agent-a1"]
    assert len(body["created"]) == 4
    now = elements(key, board_id)
    note = now["agent-n1"]
    assert (note["frame"], note["text"], note["color"], note["editable"]) == (
        "f1",
        "Blocked on QA",
        "pink",
        True,
    )
    # Placed inside the frame, below its title.
    assert note["x"] >= 100 and note["y"] >= 100 + 40
    assert now["agent-c1"]["task"]["title"]
    assert (now["agent-a1"]["from"], now["agent-a1"]["to"]) == ("agent-n1", "agent-c1")
    text = next(e for e in body["elements"] if e["kind"] == "text")
    assert (text["x"], text["y"]) == (50, 900)
    assert now["n1"]["editable"] is False


def test_a_retry_answers_with_what_is_there(setup):
    board_id, key = setup
    note = {"id": "agent-n1", "kind": "note", "text": "First"}
    assert add(key, board_id, note).json()["created"] == ["agent-n1"]
    again = add(key, board_id, note | {"text": "Second"})
    assert again.status_code == 200
    assert again.json()["created"] == []
    assert again.json()["elements"][0]["text"] == "First"


def test_an_id_a_person_holds_is_a_conflict(setup):
    board_id, key = setup
    response = add(key, board_id, {"id": "n1", "kind": "note", "text": "mine now"})
    assert (response.status_code, code(response)) == (409, "conflict")


def test_people_elements_move_but_keep_their_words(setup):
    board_id, key = setup
    patch = key.patch(
        f"/api/v1/boards/{board_id}/elements", json={"changes": [{"id": "n1", "text": "edited"}]}
    )
    assert (patch.status_code, code(patch)) == (409, "not_api_element")
    moved = key.patch(
        f"/api/v1/boards/{board_id}/elements",
        json={"changes": [{"id": "n1", "x": 10, "y": 20, "frame": "f1"}]},
    )
    assert moved.status_code == 200, moved.json()
    note = elements(key, board_id)["n1"]
    assert (note["x"], note["y"], note["frame"], note["text"]) == (
        10,
        20,
        "f1",
        "Written by a person",
    )


def test_any_element_takes_a_new_look_but_only_api_ones_new_words(setup):
    board_id, key = setup
    url = f"/api/v1/boards/{board_id}/elements"
    looks = key.patch(
        url,
        json={
            "changes": [
                {"id": "n1", "color": "blue", "bold": True, "opacity": 50, "rotation": 270},
                {"id": "f1", "color": "green", "opacity": 80},
            ]
        },
    )
    assert looks.status_code == 200, looks.json()
    now = elements(key, board_id)
    note, frame = now["n1"], now["f1"]
    assert (note["color"], note["bold"], note["opacity"], note["rotation"]) == (
        "blue",
        True,
        50,
        -90,
    )
    assert note["text"] == "Written by a person" and note["editable"] is False
    assert (frame["color"], frame["opacity"]) == ("green", 80)
    words = key.patch(url, json={"changes": [{"id": "n1", "bold": False, "text": "edited"}]})
    assert (words.status_code, code(words)) == (409, "not_api_element")
    assert elements(key, board_id)["n1"]["bold"] is True


@pytest.mark.parametrize(
    "change",
    [
        {"id": "n1", "size": "large"},
        {"id": "n1", "stroke": 3},
        {"id": "f1", "bold": True},
        {"id": "f1", "rotation": 10},
        {"id": "n1", "opacity": 33},
        {"id": "n1", "bold": None},
    ],
)
def test_a_look_an_element_does_not_have_is_refused(setup, change):
    board_id, key = setup
    response = key.patch(f"/api/v1/boards/{board_id}/elements", json={"changes": [change]})
    assert response.status_code == 422, response.json()


def test_new_elements_take_a_look(setup):
    board_id, key = setup
    made = add(
        key,
        board_id,
        {
            "id": "agent-s",
            "kind": "shape",
            "shape": "ellipse",
            "stroke": 3,
            "dash": True,
            "size": "small",
        },
        {"id": "agent-t", "kind": "text", "text": "Title", "bold": True, "rotation": -45.4},
    )
    assert made.status_code == 200, made.json()
    now = elements(key, board_id)
    assert (now["agent-s"]["stroke"], now["agent-s"]["dash"], now["agent-s"]["size"]) == (
        3,
        True,
        "small",
    )
    assert (now["agent-t"]["bold"], now["agent-t"]["rotation"]) == (True, -45)
    assert now["agent-t"]["opacity"] is None
    card = add(key, board_id, {"kind": "card", "ref": "DEMO-1", "bold": True})
    assert (card.status_code, code(card)) == (422, "validation_failed")
    for odd in (
        {"kind": "card", "ref": "DEMO-1", "color": "pink"},
        {"kind": "text", "color": "blue"},
    ):
        refused = add(key, board_id, odd)
        assert (refused.status_code, code(refused)) == (422, "validation_failed")


def test_an_editor_key_renames_a_board(app, admin, setup):
    board_id, key = setup
    renamed = key.patch(f"/api/v1/boards/{board_id}", json={"name": "Sprint 12"})
    assert renamed.status_code == 200, renamed.json()
    assert renamed.json()["name"] == "Sprint 12"
    assert admin.get(f"/api/boards/{board_id}").json()["name"] == "Sprint 12"
    reader = with_key(app, make_key(admin)["token"])
    refused = reader.patch(f"/api/v1/boards/{board_id}", json={"name": "Nope"})
    assert (refused.status_code, code(refused)) == (403, "scope_required")
    empty = key.patch(f"/api/v1/boards/{board_id}", json={"name": ""})
    assert empty.status_code == 422


def test_taking_an_element_out_of_its_frame_keeps_its_place(setup):
    board_id, key = setup
    add(key, board_id, {"id": "agent-n1", "kind": "note", "x": 150, "y": 200, "frame": "f1"})
    out = key.patch(
        f"/api/v1/boards/{board_id}/elements", json={"changes": [{"id": "agent-n1", "frame": None}]}
    )
    assert out.status_code == 200
    note = elements(key, board_id)["agent-n1"]
    assert (note["x"], note["y"], note["frame"]) == (150, 200, None)


def test_only_the_api_elements_go(setup):
    board_id, key = setup
    add(key, board_id, {"id": "agent-n1", "kind": "note", "text": "temp"})
    url = f"/api/v1/boards/{board_id}/elements/remove"
    assert key.post(url, json={"ids": ["agent-n1"]}).status_code == 204
    assert key.post(url, json={"ids": ["agent-n1"]}).status_code == 204
    person = key.post(url, json={"ids": ["n1"]})
    assert (person.status_code, code(person)) == (409, "not_api_element")
    assert "agent-n1" not in elements(key, board_id)


def test_a_removal_never_takes_a_persons_arrow(app, admin, setup):
    board_id, key = setup
    add(key, board_id, {"id": "agent-n1", "kind": "note", "text": "temp"})
    current = admin.get(f"/api/boards/{board_id}").json()
    doc = current["doc"] | {"edges": [{"id": "e1", "source": "n1", "target": "agent-n1"}]}
    saved = admin.put(f"/api/boards/{board_id}", json={"version": current["version"], "doc": doc})
    assert saved.status_code == 200
    response = key.post(f"/api/v1/boards/{board_id}/elements/remove", json={"ids": ["agent-n1"]})
    assert (response.status_code, code(response)) == (409, "keeps_people_work")


@pytest.mark.usefixtures("in_default")
def test_a_batch_is_all_or_nothing(app, setup):
    board_id, key = setup
    before = elements(key, board_id)
    rows = app.state.api_elements.of_board(board_id)
    missing = add(
        key,
        board_id,
        {"id": "agent-ok", "kind": "note", "text": "fine"},
        {"kind": "arrow", "from": "agent-ok", "to": "nowhere"},
    )
    assert missing.status_code == 404
    bad_colour = add(
        key,
        board_id,
        {"id": "agent-ok", "kind": "note", "text": "fine"},
        {"kind": "frame", "title": "Odd", "color": "purple"},
    )
    assert (bad_colour.status_code, code(bad_colour)) == (422, "validation_failed")
    assert elements(key, board_id) == before
    taken = add(key, board_id, {"id": "n1", "kind": "note", "text": "mine now"})
    assert code(taken) == "conflict"
    # No row was written for any of them, not even for a moment's claim on a person's note.
    assert app.state.api_elements.of_board(board_id) == rows


def test_a_public_board_needs_a_key_that_chose_it(app, admin, setup):
    board_id, key = setup
    assert admin.put(f"/api/boards/{board_id}/public", json={"public": True}).status_code == 200
    refused = add(key, board_id, {"kind": "note", "text": "leak"})
    assert (refused.status_code, code(refused)) == (403, "public_board")
    chosen = with_key(app, make_key(admin, scope="write", boards=[board_id])["token"])
    assert add(chosen, board_id, {"kind": "note", "text": "on purpose"}).status_code == 200


def test_a_new_board_joins_a_key_for_chosen_boards(app, admin):
    first = board(admin, "First", HUMAN)
    key = with_key(app, make_key(admin, scope="write", boards=[first])["token"])
    made = key.post("/api/v1/boards", json={"name": "Made by an agent"})
    assert made.status_code == 201
    new_id = made.json()["id"]
    assert {b["id"] for b in key.get("/api/v1/boards").json()["boards"]} == {first, new_id}
    assert add(key, new_id, {"kind": "note", "text": "hello"}).status_code == 200


def test_arrange_by_status_in_a_new_frame(setup):
    board_id, key = setup
    cards = [{"id": f"c{i}", "kind": "card", "ref": f"DEMO-{i}"} for i in (1, 2, 3, 4)]
    assert add(key, board_id, *cards).status_code == 200
    response = key.post(
        f"/api/v1/boards/{board_id}/arrange",
        json={
            "cards": ["c1", "c2", "c3", "c4"],
            "layout": "status",
            "frame": {"title": "By status"},
        },
    )
    assert response.status_code == 200, response.json()
    (frame_id,) = response.json()["created"]
    now = elements(key, board_id)
    assert now[frame_id]["title"] == "By status"
    assert {now[f"c{i}"]["frame"] for i in (1, 2, 3, 4)} == {frame_id}
    # One column per status: cards of one status share x.
    by_status: dict[str, set[float]] = {}
    for i in (1, 2, 3, 4):
        card = now[f"c{i}"]
        by_status.setdefault(card["task"]["status"], set()).add(card["x"])
    assert all(len(xs) == 1 for xs in by_status.values())
    frame = now[frame_id]
    for i in (1, 2, 3, 4):
        assert now[f"c{i}"]["y"] < frame["y"] + frame["h"]


def test_a_running_vote_keeps_words_but_lets_things_move(app, admin, setup):
    board_id, key = setup
    add(key, board_id, {"id": "agent-n1", "kind": "note", "text": "Option A"})
    vote = admin.post(
        f"/api/boards/{board_id}/votes", json={"name": "Pick", "elements": ["agent-n1"]}
    )
    assert vote.status_code == 201, vote.json()
    url = f"/api/v1/boards/{board_id}/elements"
    text = key.patch(url, json={"changes": [{"id": "agent-n1", "text": "Option B"}]})
    assert (text.status_code, code(text)) == (409, "vote_running")
    assert key.patch(url, json={"changes": [{"id": "agent-n1", "x": 5, "y": 5}]}).status_code == 200


def test_cards_must_exist(setup):
    board_id, key = setup
    response = add(key, board_id, {"kind": "card", "ref": "DEMO-99999"})
    assert (response.status_code, code(response)) == (404, "task_not_found")


def test_an_api_write_reaches_an_open_tab_and_keeps_a_persons_edit():
    from tests.test_live import LONG, World, sticky

    world = World()
    try:
        board_id = world.board([sticky("mine")])
        ann = world.clients["ann"]
        made = ann.post(
            "/api/me/api-keys",
            json={"name": "agent", "password": LONG, "scope": "write"},
        ).json()
        key = with_key(world.app, made["token"])
        with world.tab("ann", board_id) as tab:
            assert tab.ids() == {"mine"}
            # The person adds a note while the agent writes: neither loses the other's.
            tab.add(sticky("typed-by-ann"), order=2)
            response = add(key, board_id, {"id": "agent-n1", "kind": "note", "text": "from AI"})
            assert response.status_code == 200, response.json()
            assert tab.ids() == {"mine", "typed-by-ann", "agent-n1"}
        # Saved before the answer: a read right after it sees the note.
        assert "agent-n1" in elements(key, board_id)
    finally:
        world.sockets.__exit__(None, None, None)


def test_a_null_place_is_refused_in_words(setup):
    board_id, key = setup
    nulls = {"changes": [{"id": "n1", "x": None, "y": None}]}
    response = key.patch(f"/api/v1/boards/{board_id}/elements", json=nulls)
    assert (response.status_code, code(response)) == (422, "invalid_request")


def test_the_board_limit_follows_the_real_role():
    # A key acts as a member on boards, but an admin is held to no board limit.
    app = create_app(Settings(db_path=":memory:", tiko_board_limit=1))
    admin = signed_in(app)
    ann = member(admin)
    admin_key = with_key(app, make_key(admin, scope="write")["token"])
    ann_key = with_key(app, make_key(ann, LONG, scope="write")["token"])
    for name in ("One", "Two"):
        assert admin_key.post("/api/v1/boards", json={"name": name}).status_code == 201
    assert ann_key.post("/api/v1/boards", json={"name": "One"}).status_code == 201
    over = ann_key.post("/api/v1/boards", json={"name": "Two"})
    assert (over.status_code, code(over)) == (409, "board_limit")


def soon(minutes: int = 30) -> str:
    return (datetime.now(UTC) + timedelta(minutes=minutes)).isoformat()


def stored(admin, board_id: str) -> dict:
    return {n["id"]: n for n in admin.get(f"/api/boards/{board_id}").json()["doc"]["nodes"]}


def test_a_reminder_at_a_moment_sits_on_its_element_or_alone(admin, setup):
    board_id, key = setup
    made = add(
        key,
        board_id,
        {"id": "agent-r1", "kind": "timer", "note": "Call legal", "at": soon(), "on": "n1"},
        {"id": "agent-r2", "kind": "timer", "at": soon(60), "repeat": "weekdays"},
    )
    assert made.status_code == 200, made.json()
    now = elements(key, board_id)
    on, alone = now["agent-r1"], now["agent-r2"]
    assert (on["attached_to"], on["note"], on["repeat"], on["done"]) == (
        "n1",
        "Call legal",
        None,
        False,
    )
    assert (alone["attached_to"], alone["repeat"], alone["editable"]) == (None, "weekdays", True)
    node = stored(admin, board_id)["agent-r1"]
    assert (node["parentId"], node["position"], node["width"]) == ("n1", {"x": -46, "y": 0}, 40)
    assert node["data"]["dueAt"].endswith("Z") and "watch" not in node["data"]


@pytest.mark.parametrize(
    "timer",
    [
        {"kind": "timer", "at": "2020-01-01T09:00:00Z"},
        {"kind": "timer", "at": "2030-01-01T09:00:00"},
        {"kind": "timer"},
        {"kind": "timer", "at": "2030-01-01T09:00:00Z", "ref": "DEMO-1"},
        {"kind": "timer", "ref": "DEMO-1", "repeat": "daily"},
        {"kind": "timer", "at": "2030-01-01T09:00:00Z", "on": "n1", "x": 1, "y": 2},
        {"kind": "timer", "ref": "DEMO-1", "frame": "f1"},
        {"kind": "timer", "at": "2030-01-01T09:00:00Z", "w": 80},
        {"kind": "note", "text": "x", "at": "2030-01-01T09:00:00Z"},
    ],
)
def test_a_reminder_that_cannot_ring_is_refused(setup, timer):
    board_id, key = setup
    response = add(key, board_id, timer)
    assert response.status_code == 422, response.json()


def test_a_status_reminder_sits_on_its_tasks_card(admin, setup):
    board_id, key = setup
    made = add(
        key,
        board_id,
        {"id": "agent-c1", "kind": "card", "ref": "DEMO-1"},
        {"id": "agent-r", "kind": "timer", "note": "Tell me", "ref": "DEMO-1"},
    )
    assert made.status_code == 200, made.json()
    reminder = elements(key, board_id)["agent-r"]
    assert reminder["attached_to"] == "agent-c1" and reminder["due_at"] is None
    watch = reminder["watch"]
    assert (watch["key"], watch["source"], watch["changed_to"]) == ("DEMO-1", "demo", None)
    assert watch["status"]
    given = add(key, board_id, {"kind": "timer", "on": "agent-c1", "status": "Done"})
    assert given.status_code == 200, given.json()
    assert given.json()["elements"][0]["watch"]["status"] == "Done"


def test_a_status_reminder_needs_one_card_of_its_task(setup):
    board_id, key = setup
    none = add(key, board_id, {"kind": "timer", "ref": "DEMO-2"})
    assert (none.status_code, code(none)) == (422, "validation_failed")
    assert "no card" in none.json()["error"]["message"]
    add(
        key,
        board_id,
        {"id": "agent-a", "kind": "card", "ref": "DEMO-2"},
        {"id": "agent-b", "kind": "card", "ref": "DEMO-2"},
    )
    two = add(key, board_id, {"kind": "timer", "ref": "DEMO-2"})
    assert "several cards" in two.json()["error"]["message"]
    note = add(key, board_id, {"kind": "timer", "on": "n1"})
    assert note.status_code == 422
    chosen = add(key, board_id, {"kind": "timer", "ref": "DEMO-2", "on": "agent-b"})
    assert chosen.status_code == 200, chosen.json()
    other = add(key, board_id, {"kind": "timer", "ref": "DEMO-1", "on": "agent-b"})
    assert (other.status_code, code(other)) == (422, "validation_failed")
    assert "does not show DEMO-1" in other.json()["error"]["message"]


def test_a_status_reminder_on_a_card_this_tiko_cannot_read_needs_status(admin, setup):
    board_id, key = setup
    current = admin.get(f"/api/boards/{board_id}").json()
    card = {
        "id": "c9",
        "type": "task_card",
        "position": {"x": 0, "y": 0},
        "data": {"key": "PROJ-1", "source": "jira"},
    }
    doc = current["doc"] | {"nodes": [*current["doc"]["nodes"], card]}
    saved = admin.put(f"/api/boards/{board_id}", json={"version": current["version"], "doc": doc})
    assert saved.status_code == 200, saved.json()
    asked = add(key, board_id, {"kind": "timer", "on": "c9"})
    assert asked.status_code == 422, asked.json()
    assert "give status" in asked.json()["error"]["message"]
    given = add(key, board_id, {"kind": "timer", "on": "c9", "status": "Done"})
    assert given.status_code == 200, given.json()


def test_a_board_holds_fifty_waiting_reminders(admin, setup):
    board_id, key = setup
    fifty = [{"id": f"agent-r{i}", "kind": "timer", "at": soon()} for i in range(50)]
    assert add(key, board_id, *fifty).status_code == 200
    over = add(key, board_id, {"kind": "timer", "at": soon()})
    assert (over.status_code, code(over)) == (409, "timer_limit")
    current = admin.get(f"/api/boards/{board_id}").json()
    doc = current["doc"]
    for node in doc["nodes"]:
        if node["id"] == "agent-r0":
            node["data"]["done"] = True
    saved = admin.put(f"/api/boards/{board_id}", json={"version": current["version"], "doc": doc})
    assert saved.status_code == 200
    assert add(key, board_id, {"kind": "timer", "at": soon()}).status_code == 200
    url = f"/api/v1/boards/{board_id}/elements"
    back = key.patch(url, json={"changes": [{"id": "agent-r0", "done": False}]})
    assert (back.status_code, code(back)) == (409, "timer_limit")
    again = key.patch(url, json={"changes": [{"id": "agent-r0", "at": soon(30)}]})
    assert (again.status_code, code(again)) == (409, "timer_limit")


def test_only_the_apis_reminders_change_and_go_with_their_card(admin, setup):
    board_id, key = setup
    url = f"/api/v1/boards/{board_id}/elements"
    add(
        key,
        board_id,
        {"id": "agent-c", "kind": "card", "ref": "DEMO-1"},
        {"id": "agent-r", "kind": "timer", "at": soon(), "on": "agent-c", "repeat": "daily"},
    )
    later = soon(90)
    moved = key.patch(url, json={"changes": [{"id": "agent-r", "at": later, "note": "Later"}]})
    assert moved.status_code == 200, moved.json()
    once = key.patch(url, json={"changes": [{"id": "agent-r", "repeat": None}]})
    reminder = once.json()["elements"][0]
    assert (reminder["note"], reminder["repeat"]) == ("Later", None)
    past = key.patch(url, json={"changes": [{"id": "agent-r", "at": "2020-01-01T00:00:00Z"}]})
    assert past.status_code == 422
    not_timer = key.patch(url, json={"changes": [{"id": "n1", "note": "x"}]})
    assert not_timer.status_code == 422
    current = admin.get(f"/api/boards/{board_id}").json()
    person_timer = {
        "id": "t-person",
        "type": "timer",
        "position": {"x": 0, "y": 0},
        "data": {"note": "mine", "dueAt": soon()},
    }
    doc = current["doc"] | {"nodes": [*current["doc"]["nodes"], person_timer]}
    assert (
        admin.put(
            f"/api/boards/{board_id}", json={"version": current["version"], "doc": doc}
        ).status_code
        == 200
    )
    theirs = key.patch(url, json={"changes": [{"id": "t-person", "note": "agent"}]})
    assert (theirs.status_code, code(theirs)) == (409, "not_api_element")
    gone = key.post(f"{url}/remove", json={"ids": ["agent-c"]})
    assert gone.status_code == 204
    left = elements(key, board_id)
    assert "agent-c" not in left and "agent-r" not in left and "t-person" in left


PERSONS_CODE = {
    "nodes": [
        {
            "id": "k1",
            "type": "code",
            "position": {"x": 0, "y": 0},
            "width": 480,
            "data": {"text": "x = 1", "language": "plain"},
        }
    ],
    "edges": [],
}


def test_code_blocks_are_added_and_changed(app, admin, setup):
    board_id, key = setup
    long = "print(1)\n" * 700
    made = add(
        key,
        board_id,
        {"id": "agent-k", "kind": "code", "text": long, "language": "python", "title": "Loop"},
        {"id": "agent-k2", "kind": "code", "text": "a\nb", "marked": [2], "numbered": True},
    )
    assert made.status_code == 200, made.json()
    now = elements(key, board_id)
    block = now["agent-k"]
    assert (block["kind"], block["language"], block["title"], block["w"]) == (
        "code",
        "python",
        "Loop",
        480,
    )
    assert block["text"] == long and block["editable"] is True
    assert (now["agent-k2"]["language"], now["agent-k2"]["marked"]) == ("plain", [2])
    url = f"/api/v1/boards/{board_id}/elements"
    changed = key.patch(
        url,
        json={"changes": [{"id": "agent-k", "text": "x", "language": "go", "collapsed": True}]},
    )
    assert changed.status_code == 200, changed.json()
    block = elements(key, board_id)["agent-k"]
    assert (block["text"], block["language"], block["collapsed"]) == ("x", "go", True)
    # A person's block: how it shows its code is anyone's, the code is theirs.
    persons = board(admin, "Persons", PERSONS_CODE)
    shown = key.patch(
        f"/api/v1/boards/{persons}/elements",
        json={"changes": [{"id": "k1", "language": "python", "numbered": True, "marked": [1]}]},
    )
    assert shown.status_code == 200, shown.json()
    words = key.patch(
        f"/api/v1/boards/{persons}/elements", json={"changes": [{"id": "k1", "text": "y = 2"}]}
    )
    assert (words.status_code, code(words)) == (409, "not_api_element")


@pytest.mark.parametrize(
    "item",
    [
        {"kind": "note", "text": "x", "language": "python"},
        {"kind": "note", "text": "x" * 5001},
        {"kind": "code", "text": "x", "h": 100},
        {"kind": "code", "text": "x", "language": "cobol"},
        {"kind": "code", "text": "x", "marked": [0]},
        {"kind": "code", "text": "x" * 10_001},
    ],
)
def test_a_code_field_off_its_block_is_refused(setup, item):
    board_id, key = setup
    refused = add(key, board_id, item)
    assert (refused.status_code, code(refused)) == (422, "invalid_request")


def test_a_note_takes_no_code_change(setup):
    board_id, key = setup
    refused = key.patch(
        f"/api/v1/boards/{board_id}/elements", json={"changes": [{"id": "n1", "marked": [1]}]}
    )
    assert (refused.status_code, code(refused)) == (422, "validation_failed")


def test_an_arrow_takes_a_label_when_added_and_changed(setup):
    board_id, key = setup
    made = add(
        key,
        board_id,
        {"id": "agent-n1", "kind": "note", "text": "API"},
        {"id": "agent-a1", "kind": "arrow", "from": "agent-n1", "to": "n1", "label": "blocks"},
        {"id": "agent-a2", "kind": "arrow", "from": "n1", "to": "agent-n1"},
    )
    assert made.status_code == 200, made.json()
    now = elements(key, board_id)
    assert (now["agent-a1"]["label"], now["agent-a2"]["label"]) == ("blocks", "")
    url = f"/api/v1/boards/{board_id}/elements"
    changed = key.patch(url, json={"changes": [{"id": "agent-a2", "label": "waits for"}]})
    assert changed.status_code == 200, changed.json()
    assert changed.json()["elements"][0]["label"] == "waits for"
    cleared = key.patch(url, json={"changes": [{"id": "agent-a1", "label": ""}]})
    assert cleared.json()["elements"][0]["label"] == ""


def test_a_label_change_keeps_where_and_how_the_label_sits(app, admin, setup):
    board_id, key = setup
    add(
        key,
        board_id,
        {"id": "agent-n1", "kind": "note", "text": "API"},
        {"id": "agent-a1", "kind": "arrow", "from": "agent-n1", "to": "n1", "label": "old"},
    )
    current = admin.get(f"/api/boards/{board_id}").json()
    for edge in current["doc"]["edges"]:
        edge["data"]["label"] |= {"at": 0.2, "color": "pink"}
    admin.put(
        f"/api/boards/{board_id}", json={"version": current["version"], "doc": current["doc"]}
    )
    key.patch(
        f"/api/v1/boards/{board_id}/elements",
        json={"changes": [{"id": "agent-a1", "label": "new"}]},
    )
    (edge,) = admin.get(f"/api/boards/{board_id}").json()["doc"]["edges"]
    assert edge["data"]["label"] == {"text": "new", "at": 0.2, "color": "pink"}


def test_a_persons_arrow_keeps_its_label_and_an_arrow_keeps_its_ends(app, admin, setup):
    board_id, key = setup
    add(key, board_id, {"id": "agent-n1", "kind": "note", "text": "API"})
    current = admin.get(f"/api/boards/{board_id}").json()
    doc = current["doc"] | {"edges": [{"id": "e1", "source": "n1", "target": "agent-n1"}]}
    admin.put(f"/api/boards/{board_id}", json={"version": current["version"], "doc": doc})
    url = f"/api/v1/boards/{board_id}/elements"
    person = key.patch(url, json={"changes": [{"id": "e1", "label": "mine"}]})
    assert (person.status_code, code(person)) == (409, "not_api_element")
    add(key, board_id, {"id": "agent-a1", "kind": "arrow", "from": "agent-n1", "to": "n1"})
    ends = key.patch(url, json={"changes": [{"id": "agent-a1", "label": "x", "x": 1, "y": 2}]})
    assert ends.status_code == 422 and "only its label" in ends.json()["error"]["message"]
    note = key.patch(url, json={"changes": [{"id": "agent-n1", "label": "x"}]})
    assert note.status_code == 422
    other = add(key, board_id, {"kind": "note", "text": "x", "label": "no"})
    too_long = add(
        key, board_id, {"kind": "arrow", "from": "agent-n1", "to": "n1", "label": "x" * 501}
    )
    assert (other.status_code, too_long.status_code) == (422, 422)


def test_a_reminder_is_ticked_done_and_brought_back(admin, setup):
    board_id, key = setup
    url = f"/api/v1/boards/{board_id}/elements"
    add(
        key,
        board_id,
        {"id": "agent-once", "kind": "timer", "at": soon()},
        {"id": "agent-daily", "kind": "timer", "at": soon(), "repeat": "daily"},
    )
    done = key.patch(url, json={"changes": [{"id": "agent-once", "done": True}]})
    assert done.status_code == 200, done.json()
    assert elements(key, board_id)["agent-once"]["done"] is True
    back = key.patch(url, json={"changes": [{"id": "agent-once", "done": False}]})
    assert back.status_code == 200, back.json()
    assert not elements(key, board_id)["agent-once"]["done"]
    daily = key.patch(url, json={"changes": [{"id": "agent-daily", "done": True}]})
    assert daily.status_code == 422
    stopped = key.patch(
        url, json={"changes": [{"id": "agent-daily", "repeat": None, "done": True}]}
    )
    assert stopped.status_code == 200, stopped.json()
    null = key.patch(url, json={"changes": [{"id": "agent-once", "done": None}]})
    assert null.status_code == 422


def test_a_key_locks_and_unlocks_any_element(setup):
    board_id, key = setup
    url = f"/api/v1/boards/{board_id}/elements"

    def patch(**fields):
        return key.patch(url, json={"changes": [{"id": "n1", **fields}]})

    assert elements(key, board_id)["n1"]["locked"] is False
    assert patch(locked=True).json()["elements"][0]["locked"] is True
    moved = patch(x=5, y=5)
    assert (moved.status_code, code(moved)) == (409, "element_locked")
    now = elements(key, board_id)["n1"]
    assert now["locked"] is True and now["x"] == 900
    assert patch(locked=False, x=5, y=5).status_code == 200
    now = elements(key, board_id)["n1"]
    assert now["locked"] is False and now["x"] == 5


def test_a_whole_board_save_leaves_a_locked_element(app, admin, setup):
    board_id, key = setup
    url = f"/api/v1/boards/{board_id}/elements"
    key.patch(url, json={"changes": [{"id": "n1", "locked": True}]})
    now = admin.get(f"/api/boards/{board_id}").json()
    note = next(n for n in now["doc"]["nodes"] if n["id"] == "n1")
    note["position"]["x"] = 1
    saved = admin.put(
        f"/api/boards/{board_id}", json={"version": now["version"], "doc": now["doc"]}
    )
    assert saved.status_code == 200
    assert elements(key, board_id)["n1"]["x"] == 900


def test_marks_go_in_and_out_and_text_stays_the_words(setup):
    board_id, key = setup
    made = add(
        key, board_id, {"id": "m1", "kind": "note", "markdown": "**Now**: [doc](https://a.dev)"}
    )
    assert made.status_code == 200, made.json()
    note = elements(key, board_id)["m1"]
    assert (note["text"], note["markdown"]) == ("Now: doc", "**Now**: [doc](https://a.dev)")
    assert elements(key, board_id)["n1"]["markdown"] is None
    both = add(key, board_id, {"kind": "note", "text": "a", "markdown": "a"})
    assert (both.status_code, code(both)) == (422, "invalid_request")
    url = f"/api/v1/boards/{board_id}/elements"
    key.patch(url, json={"changes": [{"id": "m1", "text": "Later"}]})
    note = elements(key, board_id)["m1"]
    assert (note["text"], note["markdown"]) == ("Later", None)


def test_retro_looks_are_written_and_read_back(setup):
    board_id, key = setup
    made = add(
        key,
        board_id,
        {
            "id": "pile",
            "kind": "note",
            "text": "Went well",
            "stack": True,
            "font_size": 24,
            "align": "center",
            "valign": "middle",
        },
        {"id": "plain", "kind": "text", "text": "Title", "size": "large"},
    )
    assert made.status_code == 200, made.json()
    url = f"/api/v1/boards/{board_id}/elements"
    assert key.patch(url, json={"changes": [{"id": "f1", "hidden": True}]}).status_code == 200
    now = elements(key, board_id)
    assert (now["pile"]["stack"], now["pile"]["font_size"], now["pile"]["align"]) == (
        True,
        24,
        "center",
    )
    assert (now["pile"]["valign"], now["plain"]["valign"]) == ("middle", None)
    assert (now["plain"]["size"], now["plain"]["font_size"]) == ("large", None)
    assert now["f1"]["hidden"] is True and now["n1"]["stack"] is False
    for odd in (
        {"id": "f1", "stack": True},
        {"id": "n1", "font_size": 200},
        {"id": "n1", "align": "justify"},
        {"id": "n1", "valign": "center"},
        {"id": "f1", "valign": "top"},
        {"id": "f1", "hidden": None},
    ):
        assert key.patch(url, json={"changes": [odd]}).status_code == 422, odd


def test_elements_are_grouped_and_read_back(setup):
    board_id, key = setup
    made = add(
        key,
        board_id,
        {"id": "a", "kind": "note", "text": "A", "group": "pair"},
        {"id": "b", "kind": "text", "text": "B", "group": "pair"},
    )
    assert made.status_code == 200, made.json()
    now = elements(key, board_id)
    assert (now["a"]["group"], now["b"]["group"], now["n1"]["group"]) == ("pair", "pair", None)
    assert "group" not in now["f1"]
    url = f"/api/v1/boards/{board_id}/elements"
    out = key.patch(url, json={"changes": [{"id": "a", "group": None}, {"id": "n1", "group": "x"}]})
    assert out.status_code == 200, out.json()
    now = elements(key, board_id)
    assert (now["a"]["group"], now["b"]["group"], now["n1"]["group"]) == (None, "pair", "x")
    for odd in ({"id": "f1", "group": "x"}, {"id": "a", "group": "two words"}):
        assert key.patch(url, json={"changes": [odd]}).status_code == 422, odd
    refused = add(key, board_id, {"id": "f9", "kind": "frame", "title": "F", "group": "x"})
    assert refused.status_code == 422
