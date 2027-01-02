"""How much fits in a workspace: every way a board or a file comes in asks for room."""

import inspect
import io
import json
import re
import threading
import time
from contextlib import contextmanager
from pathlib import Path

import pytest
from PIL import Image

from app.adapters.storage import postgres as pg
from app.config import Settings
from app.domain.files import Picture
from app.domain.room import _size
from app.domain.workspaces import in_workspace
from app.extensions import Extension, Started
from app.main import create_app
from tests.conftest import signed_in
from tests.extensions.rooms import RoomSaid
from tests.test_api_keys import make_key, with_key
from tests.test_people import invite, join

MB = 1024 * 1024

# Every method of the storage that adds a board or a file, or takes one back from the trash.
ASKS = {"PgBoardRepo.create", "PgBoardRepo._welcome", "PgBoardRepo.restore", "PgFileStore.add"}
# These do not, and why.
DOES_NOT = {"PgBoardRepo._insert": "called by the two that ask"}


def app_with(said: RoomSaid, **settings):
    return create_app(Settings(db_path=":memory:", **settings), extensions=[said.found()])


def boards_of(client) -> list[str]:
    return [b["id"] for b in client.get("/api/boards").json()["boards"]]


def noisy(seed: int, side: int = 440) -> bytes:
    out = io.BytesIO()
    Image.effect_noise((side, side), 100 + seed).convert("RGB").save(out, "PNG")
    return out.getvalue()


def upload(client, board: str, data: bytes):
    return client.post(
        f"/api/boards/{board}/files", content=data, headers={"content-type": "image/png"}
    )


def test_every_way_in_is_known():
    adds = re.compile(r"INSERT INTO (boards|files) |UPDATE boards SET deleted_at = NULL")
    found = {
        method.__qualname__
        for _, cls in inspect.getmembers(pg, inspect.isclass)
        if cls.__module__ == pg.__name__
        for _, method in inspect.getmembers(cls, inspect.isfunction)
        if adds.search(re.sub(r'"\s*"', "", inspect.getsource(method)))
        or "self._insert(" in inspect.getsource(method)
    }
    assert found == ASKS | DOES_NOT.keys(), "say in this test whether it asks for room"
    for name in ASKS:
        cls, method = name.split(".")
        source = inspect.getsource(getattr(getattr(pg, cls), method))
        assert "room.check(" in source or "room.fits(" in source, name


def test_a_full_workspace_takes_no_board_in_any_way():
    said = RoomSaid(boards=3)
    app = app_with(said)
    client = signed_in(app)
    first = client.post("/api/boards", json={"name": "A"}).json()["id"]
    gone = client.post("/api/boards", json={"name": "B"}).json()["id"]
    assert client.delete(f"/api/boards/{gone}").status_code == 204
    # A board in the trash takes no place.
    while len(boards_of(client)) < 3:
        assert client.post("/api/boards", json={"name": "More"}).status_code == 201
    bundle = client.get(f"/api/boards/{first}/export").content
    for refused in (
        client.post("/api/boards", json={"name": "C"}),
        client.post(f"/api/boards/{first}/duplicate"),
        client.post("/api/boards/import", content=bundle),
        client.post(f"/api/boards/{gone}/restore"),
    ):
        assert refused.status_code == 409
        assert refused.json()["error"] == {
            "code": "board_limit",
            "message": "This workspace has room for 3 boards, and 3 are in it."
            " More room is a word with us away.",
            "kind": "boards",
            "used": 3,
            "limit": 3,
            "action": {"label": "Contact us", "url": "https://example.com/more"},
        }
    assert len(boards_of(client)) == 3
    # What is there goes on working, and a changed limit holds at once.
    assert client.get(f"/api/boards/{first}").status_code == 200
    said.limits = {"boards": 4}
    assert client.post(f"/api/boards/{gone}/restore").status_code == 204


def test_fewer_than_there_are_takes_nothing_away():
    said = RoomSaid(boards=5)
    client = signed_in(app_with(said))
    made = [client.post("/api/boards", json={"name": "A"}).json()["id"] for _ in range(3)]
    said.limits = {"boards": 1}
    assert set(made) <= set(boards_of(client))
    told = client.post("/api/boards", json={"name": "C"}).json()["error"]
    assert (told["used"], told["limit"]) == (len(boards_of(client)), 1)


def test_the_welcome_board_waits_for_an_answer_and_home_opens():
    said = RoomSaid(boards=1)
    said.broken = True
    client = signed_in(app_with(said))
    assert boards_of(client) == []
    said.broken = False
    assert len(boards_of(client)) == 1
    # Once it is there, Home asks nobody.
    said.asked.clear()
    board = boards_of(client)[0]
    client.get(f"/api/boards/{board}")
    client.post(f"/api/boards/{board}/refresh")
    assert said.asked == []


def test_a_welcome_board_never_takes_the_place_somebody_frees():
    said = RoomSaid(boards=2)
    app = app_with(said)
    admin = signed_in(app)
    boards_of(admin)
    full = admin.post("/api/boards", json={"name": "A"}).json()["id"]
    member = join(app, invite(admin), "rita")
    assert boards_of(member) == []
    admin.delete(f"/api/boards/{full}")
    said.asked.clear()
    assert boards_of(member) == [] and said.asked == []
    assert admin.post("/api/boards", json={"name": "B"}).status_code == 201


def test_a_first_visit_and_a_new_board_at_once_do_not_lock_each_other(monkeypatch):
    app = app_with(RoomSaid(boards=50))
    client = signed_in(app)
    me = client.get("/api/auth/status").json()["me"]["id"]
    repo, db = app.state.boards, app.state.boards._db
    counted = pg._boards_in

    def slowly(conn):
        time.sleep(0.3)
        return counted(conn)

    monkeypatch.setattr(pg, "_boards_in", slowly)
    failed: list[Exception] = []

    def run(call) -> None:
        with in_workspace(db.default_workspace):
            try:
                call()
            except Exception as error:
                failed.append(error)

    threads = [
        threading.Thread(target=run, args=(lambda: repo.create_welcome(me, "W", pg.BoardDoc()),)),
        threading.Thread(target=run, args=(lambda: repo.create("B", pg.BoardDoc(), me),)),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(20)
    assert not any(thread.is_alive() for thread in threads)
    assert failed == []


@pytest.fixture(autouse=True)
def nobody_is_asked_inside_a_transaction(monkeypatch):
    """The extension's own transaction could wait for a row that one holds."""
    inside = threading.local()
    real = pg.Database._tx

    @contextmanager
    def watched(self, *args):
        inside.depth = getattr(inside, "depth", 0) + 1
        try:
            with real(self, *args) as conn:
                yield conn
        finally:
            inside.depth -= 1

    asked_inside: list[str] = []
    answer = RoomSaid.room

    def room(self, workspace):
        if getattr(inside, "depth", 0):
            asked_inside.append(workspace)
        return answer(self, workspace)

    monkeypatch.setattr(pg.Database, "_tx", watched)
    monkeypatch.setattr(RoomSaid, "room", room)
    yield
    assert asked_inside == []


def test_a_member_is_told_whom_to_ask_and_sees_no_button():
    app = app_with(RoomSaid(boards=1))
    admin = signed_in(app)
    boards_of(admin)
    member = join(app, invite(admin), "rita")
    told = member.post("/api/boards", json={"name": "C"}).json()["error"]
    assert "action" not in told
    assert told["message"].endswith("Ask an admin of the workspace to make room.")
    seen = member.get("/api/workspace/usage").json()
    assert seen == {
        "usage": [{"kind": "boards", "used": 1, "limit": 1}],
        "message": None,
        "action": None,
    }


def test_media_has_room_by_the_smaller_of_two_limits():
    said = RoomSaid(bytes=100 * MB)
    client = signed_in(app_with(said, tiko_files_quota_mb=1))
    board = client.post("/api/boards", json={"name": "A"}).json()["id"]
    kept = noisy(1)
    assert upload(client, board, kept).status_code == 201
    refused = upload(client, board, noisy(2, 1200))
    assert refused.status_code == 507
    told = refused.json()["error"]
    assert (told["kind"], told["limit"]) == ("bytes", MB)
    assert re.fullmatch(
        r"This picture needs [\d.]+ MB, and 0\.\d MB of the 1 MB this workspace has for media is"
        r" left\. More room is a word with us away\.",
        told["message"],
    )
    said.limits = {"bytes": 1}
    # The same picture again takes no room.
    assert upload(client, board, kept).status_code == 201


def test_usage_says_only_what_has_a_limit(client):
    assert client.get("/api/workspace/usage").json() == {
        "usage": [],
        "message": None,
        "action": None,
    }
    said = RoomSaid(boards=10, bytes=None, minutes=5)
    told = signed_in(app_with(said)).get("/api/workspace/usage").json()
    assert [u["kind"] for u in told["usage"]] == ["boards"]
    assert told["action"]["label"] == "Contact us"


def test_a_broken_extension_adds_nothing_and_breaks_nothing_else():
    said = RoomSaid(boards=10)
    app = app_with(said)
    client = signed_in(app)
    board = client.post("/api/boards", json={"name": "A"}).json()["id"]
    said.broken = True
    client._transport.raise_server_exceptions = False
    before = len(boards_of(client))
    assert client.post("/api/boards", json={"name": "B"}).status_code == 500
    assert upload(client, board, noisy(1)).status_code == 500
    assert len(boards_of(client)) == before
    assert client.get(f"/api/boards/{board}").status_code == 200


@pytest.mark.parametrize("kind", ["boards", "bytes"])
def test_many_at_once_never_pass_the_limit(kind):
    """Two apps on one database, as two processes of a server."""
    said = RoomSaid(boards=100)
    apps = [app_with(said), app_with(said)]
    clients = [signed_in(app) for app in apps]
    board = clients[0].post("/api/boards", json={"name": "A"}).json()["id"]
    db = apps[0].state.boards._db
    store = pg.PgRoomUse(db, db.default_workspace)
    if kind == "boards":
        most = store.used()["boards"] + 5
    else:
        assert upload(clients[0], board, noisy(0, 120)).status_code == 201
        most = store.used()["bytes"] + 4
        ready = [Picture("image/png", bytes([n]), 1, 1, "#000000", False, {}) for n in range(20)]
    said.limits = {kind: most}
    codes: list[int] = []
    go = threading.Barrier(20)

    def add(n: int) -> None:
        go.wait()
        repo = apps[n % 2].state
        with in_workspace(db.default_workspace):
            try:
                if kind == "boards":
                    repo.boards.create("B", pg.BoardDoc(), admin)
                else:
                    repo.files._store.add(f"sha-{n}", ready[n], 1, admin)
                codes.append(201)
            except Exception as refused:
                codes.append(getattr(refused, "details", {}).get("limit", 0))

    admin = clients[0].get("/api/auth/status").json()["me"]["id"]
    threads = [threading.Thread(target=add, args=(n,)) for n in range(20)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(60)
    assert set(codes) == {201, most} and len(codes) == 20
    assert store.used()[kind] <= most
    assert codes.count(201) == (5 if kind == "boards" else 4)


def test_two_extensions_cannot_both_say_it():
    with pytest.raises(SystemExit):
        create_app(
            Settings(db_path=":memory:"),
            extensions=[RoomSaid().found("one"), RoomSaid().found("two")],
        )


def test_room_is_optional_for_an_extension():
    assert Started().room is None and Extension(contract=1, start=lambda _: Started())


SIZES = json.loads((Path(__file__).parents[2] / "frontend/src/lib/sizes.fixtures.json").read_text())


@pytest.mark.parametrize(("n", "shown"), SIZES)
def test_sizes_read_as_in_the_web_app(n, shown):
    assert _size(n) == shown


def test_what_is_needed_is_rounded_up():
    assert [_size(n, up=True) for n in (0, 2 * MB - 1, 10 * MB + 5, 1024 * MB)] == [
        "0 MB",
        "2 MB",
        "11 MB",
        "1 GB",
    ]


def test_an_admins_api_key_is_told_what_the_admin_is():
    said = RoomSaid(boards=1)
    client = signed_in(app_with(said))
    boards_of(client)
    key = with_key(client.app, make_key(client, scope="write")["token"])
    told = key.post("/api/v1/boards", json={"name": "C"}).json()["error"]
    assert told["code"] == "board_limit" and told["action"]["label"] == "Contact us"
