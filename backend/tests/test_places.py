"""A slow tracker of one person holds back nobody else."""

import contextvars
import threading
import time
from contextlib import contextmanager
from types import SimpleNamespace

import anyio.to_thread
import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.network import read_whole
from app.adapters.tasks.caldav import CalDavReaders
from app.adapters.tasks.github import GitHubApi
from app.adapters.tasks.jira_dc import JiraPrefixes
from app.adapters.tasks.linear import LinearApi
from app.adapters.tasks.todoist import TodoistApi
from app.api import transfer
from app.config import Settings
from app.domain import my_tasks as my_tasks_module
from app.domain.caldav import CalDavAccount
from app.domain.errors import TrackerBusy, TrackerRateLimited, TrackerUnreachable
from app.domain.places import MAX_ASKING_S, PLACES, THREADS, Places, places
from app.domain.refresh import RefreshService, pause_after
from app.domain.workspaces import in_workspace
from app.main import create_app
from tests.conftest import signed_in
from tests.trackers.jira import JiraDcBench


class Taker:
    """Takes places as so many threads would."""

    def __init__(self) -> None:
        self.pool = Places()
        # Kept: a dropped one would give its place back.
        self._held: list = []

    def all(self, workspace: str, kind: str) -> int:
        taken = 0
        with in_workspace(workspace):
            while taken <= PLACES:
                held = self.pool.take(kind)
                try:
                    held.__enter__()
                except TrackerBusy:
                    break
                self._held.append(held)
                # As if another thread came next.
                self.pool._mine.until = None
                taken += 1
        return taken


class Fake:
    source_id, source_name, source_note = "jira", "Jira", None

    def poll(self, keys):
        return []


class Empty:
    """Keeps no cards."""

    def get_many(self, refs):
        return {}

    def put_many(self, tasks):
        pass


def wait_until(ready) -> None:
    until = time.monotonic() + 5
    while not ready():
        assert time.monotonic() < until
        time.sleep(0.01)


def test_one_workspace_never_takes_every_place():
    taker = Taker()
    polls, asks, checks = (taker.all("a", kind) for kind in ("poll", "ask", "setup"))
    # Polls leave room for what a person does, and both for a check of new settings.
    assert (polls, polls + asks, polls + asks + checks) == (9, 16, 20)
    assert PLACES < THREADS


def test_twenty_hanging_workspaces_leave_a_place_for_the_next():
    taker = Taker()
    for n in range(20):
        taker.all(f"w{n}", "poll")
    assert taker.all("new", "poll") >= 1


def test_a_place_comes_back_after_an_error_and_is_taken_once():
    pool = Places()
    with pytest.raises(ValueError), pool.take("ask"):
        with pool.take("poll"):
            assert pool.busy == 1
        # The inner question did not give the outer one's place away.
        assert pool.held() and pool.busy == 1
        raise ValueError
    assert pool.busy == 0 and not pool.held()


@contextmanager
def no_place(monkeypatch):
    with monkeypatch.context() as patched:
        patched.setattr(places, "_total", 0)
        yield


@contextmanager
def hanging(bench: JiraDcBench, header: str):
    """Jira does not answer this login until the block ends; yields when a request hangs."""
    goes_on, hangs, answer = threading.Event(), threading.Event(), bench.answer

    def wait(request):
        if request.headers.get("authorization") == header:
            hangs.set()
            assert goes_on.wait(20)
        return answer(request)

    bench.answer = wait
    threads: list[threading.Thread] = []

    def start(call) -> None:
        threads.append(threading.Thread(target=call))
        threads[-1].start()

    try:
        yield start, hangs
    finally:
        goes_on.set()
        for thread in threads:
            thread.join(20)
        bench.answer = answer


def quickly(call):
    start = time.monotonic()
    answer = call()
    assert time.monotonic() - start < 1
    return answer


def test_nobody_waits_for_another_persons_tracker():
    bench = JiraDcBench()
    bob, board = bench.bob(), bench.board(bench.task)
    with hanging(bench, bench.ann_login.header) as (start, hangs):
        start(lambda: bench.refresh(bench.ann, board))
        assert hangs.wait(5)
        tasks, status = quickly(lambda: bench.refresh(bob, board))
        assert status["state"] == "ok" and tasks[bench.task]["state"] == "ok"


def test_a_second_tab_keeps_its_cards_and_does_not_ask_again():
    bench = JiraDcBench()
    board, other = bench.board(bench.task), bench.board(bench.rich)
    bench.refresh(bench.ann, board)
    bench.refresh(bench.ann, other)
    with hanging(bench, bench.ann_login.header) as (start, hangs):
        start(lambda: bench.refresh(bench.ann, board))
        assert hangs.wait(5)
        asked = len(bench.requests)
        tasks, status = bench.refresh(bench.ann, other)
        assert tasks[bench.rich]["summary"] and status["state"] == "ok"
        assert len(bench.requests) == asked


def test_two_boards_opened_at_once_both_get_fresh_cards():
    bench = JiraDcBench()
    boards = [bench.board(bench.task), bench.board(bench.rich)]
    answer, got = bench.answer, []

    def slow(request):
        time.sleep(0.2)
        return answer(request)

    bench.answer = slow
    threads = [
        threading.Thread(target=lambda b=b: got.append(bench.refresh(bench.ann, b)[0]))
        for b in boards
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(20)
    assert {key for tasks in got for key in tasks} == {bench.task, bench.rich}


def test_new_settings_are_saved_while_the_old_tracker_hangs():
    bench = JiraDcBench()
    board = bench.board(bench.task)
    old: list = []
    with hanging(bench, bench.ann_login.header) as (start, hangs):
        start(lambda: old.append(bench.ann.post(f"/api/boards/{board}/refresh").json()))
        assert hangs.wait(5)
        body = {"provider": "jira", "jira": {"base_url": "https://new.example.com"}}
        saved = quickly(lambda: bench.ann.put("/api/settings", json=body))
        assert saved.status_code == 200
    # Read at an address that is gone by now.
    assert f"jira:{bench.task}" not in old[0]["tasks"]


def test_a_tab_that_waited_does_not_ask_the_old_address():
    """The admin saves a new one while one board asks and the next waits for its turn."""
    service, now, asked = RefreshService(), {"jira": "old"}, []
    asks, goes_on = threading.Event(), threading.Event()

    class Old(Fake):
        def poll(self, keys):
            asked.append(keys)
            asks.set()
            assert goes_on.wait(20)
            raise TrackerUnreachable("gone", hung=True)

    def tab():
        service.poll(
            {"jira": ["A-1"]}, 30, Empty(), {"jira": Old()}, "ann", {"jira": "old"}, lambda: now
        )

    tabs = [threading.Thread(target=tab) for _ in range(2)]
    tabs[0].start()
    assert asks.wait(5)
    tabs[1].start()
    wait_until(lambda: service._waiting)
    now["jira"] = "new"
    service.reset(None)
    tabs[1].join(5)
    goes_on.set()
    tabs[0].join(5)
    assert len(asked) == 1 and service.pause("jira", "ann") is None


def test_a_saved_setting_drops_the_old_wait():
    service = RefreshService()

    class Limited(Fake):
        def poll(self, keys):
            raise TrackerRateLimited("slow down", 300)

    def poll(keys):
        return service.poll({"jira": keys}, 30, Empty(), {"jira": Limited()}, "ann")[1][0]

    assert poll(["A-1"]).error.retry_after == 300
    service.reset(None)
    # Told to a board that has nothing to ask: its tab would sleep for as long.
    assert poll([]).error.retry_after is None


def test_one_persons_tabs_leave_places_to_their_colleagues():
    bench = JiraDcBench()
    bob, board = bench.bob(), bench.board(bench.task)
    with hanging(bench, bench.ann_login.header) as (start, hangs):
        for _ in range(20):
            start(lambda: bench.refresh(bench.ann, board))
        assert hangs.wait(5)
        tasks, _ = quickly(lambda: bench.refresh(bob, board))
        assert tasks[bench.task]["state"] == "ok"
        assert places.busy <= 2


def test_a_crowd_of_guests_reads_what_the_first_one_brought(monkeypatch):
    from tests.trackers.github import GitHubBench

    bench = GitHubBench()
    shared = bench.app.state.github
    shared.poll([bench.task])
    asked = len(bench.requests)
    with no_place(monkeypatch):
        assert [t.state for t in shared.poll([bench.task])] == ["ok"]
    assert len(bench.requests) == asked


def test_an_import_does_not_wait_for_somebody_elses_jira(monkeypatch):
    bench = JiraDcBench()
    hangs, goes_on, first = threading.Event(), threading.Event(), []
    providers = transfer.deps.providers

    def slow(request):
        if not first:
            first.append(request)
            hangs.set()
            assert goes_on.wait(20)
        return providers(request)

    monkeypatch.setattr(transfer.deps, "providers", slow)
    board = bench.board(bench.task)
    bundle = bench.ann.get(f"/api/boards/{board}/export").content

    def bring():
        return bench.ann.post("/api/boards/import", content=bundle)

    one = threading.Thread(target=bring)
    one.start()
    try:
        assert hangs.wait(5)
        assert quickly(bring).status_code == 201
    finally:
        goes_on.set()
        one.join(20)


def test_the_check_of_a_new_address_takes_a_place(monkeypatch):
    bench = JiraDcBench()
    body = {"provider": "jira", "jira": {"base_url": "https://new.example.com"}}
    with no_place(monkeypatch):
        refused = bench.ann.put("/api/settings", json=body)
    assert (refused.status_code, refused.json()["error"]["code"]) == (429, "tracker_busy")


def test_the_server_starts_with_threads_to_spare():
    app = create_app(Settings(db_path=":memory:"))

    @app.get("/health/threads")
    async def threads() -> float:
        return anyio.to_thread.current_default_thread_limiter().total_tokens

    with TestClient(app) as client:
        client.cookies.update(signed_in(app).cookies)
        assert client.get("/health/threads").json() == THREADS


def test_who_was_away_for_an_hour_is_forgotten():
    now = [0.0]
    service = RefreshService(lambda: now[0])
    for who, at in (("ann", 0), ("bob", 3601)):
        now[0] = at
        service.poll({"jira": ["A-1"]}, 30, Empty(), {"jira": Fake()}, who)
    assert [owner for _, _, owner in service._sources] == ["bob"]


def test_keys_of_one_site_do_not_wait_for_another():
    prefixes = JiraPrefixes()
    with prefixes.turn("ann's", "ENG"):
        for n in range(100):
            with prefixes.turn("bob's", f"P{n}"):
                pass
        assert list(prefixes._turns) == [("ann's", "ENG")]
    assert not prefixes._turns


def test_a_poll_with_old_settings_pauses_nobody():
    class Hangs(Fake):
        def poll(self, keys):
            service.reset(None)
            raise TrackerUnreachable("gone", hung=True)

    service = RefreshService()
    _, (status,), _ = service.poll({"jira": ["A-1"]}, 30, Empty(), {"jira": Hangs()}, "ann")
    assert status.state == "ok" and service.pause("jira", "ann") is None


def test_a_tracker_that_hangs_is_left_alone_and_one_out_of_reach_is_not():
    assert pause_after(TrackerUnreachable("slow", hung=True), 1, 30) == 60
    assert pause_after(TrackerUnreachable("no network"), 1, 30) is None


def test_without_a_place_a_board_keeps_its_cards_and_an_action_is_refused(monkeypatch):
    bench = JiraDcBench()
    board = bench.board(bench.task)
    bench.refresh(bench.ann, board)
    asked = len(bench.requests)
    with no_place(monkeypatch):
        tasks, status = bench.refresh(bench.ann, board)
        assert tasks[bench.task]["summary"] and status["state"] == "ok"
        refused = bench.resolve(bench.ann, bench.task)
        assert refused.status_code == 429
        assert refused.json()["error"]["code"] == "tracker_busy"
        assert refused.headers["retry-after"] == "2"
        # Nothing was read before, and "nothing to do" would be a lie.
        mine = bench.my_tasks(bench.ann).json()["status"]
        assert mine["error"]["code"] == "tracker_busy"
        assert bench.ann.get("/api/boards").status_code == 200
        assert len(bench.requests) == asked


def test_my_day_shows_the_last_answer_while_the_next_one_hangs(monkeypatch):
    monkeypatch.setattr(my_tasks_module, "PATIENCE_S", 0.1)
    bench = JiraDcBench()
    before = bench.my_tasks(bench.ann).json()
    bench.settle()
    with hanging(bench, bench.ann_login.header) as (start, hangs):
        start(lambda: bench.my_tasks(bench.ann))
        assert hangs.wait(5)
        assert quickly(lambda: bench.my_tasks(bench.ann)).json() == before


def test_a_guests_open_page_keeps_its_cards(monkeypatch):
    from tests.trackers.github import GitHubBench

    bench = GitHubBench()
    board = bench.board(bench.task)
    bench.guest(board)
    # Past what the reader answers from memory.
    bench.settle()
    with no_place(monkeypatch):
        _, refreshed = bench.guest(board)
    body = refreshed.json()
    assert bench.ref(bench.task) not in body["tasks"]
    status = next(s for s in body["sources"] if s["id"] == "github")
    assert status["error"]["code"] == "tracker_busy"


def test_a_hanging_caldav_server_stops_nobody_elses_reader():
    hangs, goes_on = threading.Event(), threading.Event()

    def server(request):
        hangs.set()
        assert goes_on.wait(20)
        return httpx.Response(500)

    readers = CalDavReaders(
        httpx.Client(transport=httpx.MockTransport(server)), True, lambda *_: ["93.184.216.34"]
    )

    def of(who: str):
        account = CalDavAccount(
            address=f"https://{who}.example/dav/", username=who, password=SecretStr("p")
        )
        return readers.of(who, account)

    def poll():
        with pytest.raises(Exception, match="."):
            of("ann").poll(["a"])

    asking = threading.Thread(target=contextvars.copy_context().run, args=(poll,))
    asking.start()
    try:
        assert hangs.wait(5)
        quickly(lambda: of("ann"))
        quickly(lambda: of("bob"))
    finally:
        goes_on.set()
        asking.join(20)


def test_settings_open_while_the_kind_of_jira_is_asked():
    bench = JiraDcBench()
    with in_workspace(bench.app.state.boards._db.default_workspace):
        bench.app.state.settings._repo.set_many({"jira_kind_url": ""})
    hangs, goes_on, asked = threading.Event(), threading.Event(), []

    def hang(url):
        asked.append(url)
        hangs.set()
        assert goes_on.wait(20)
        return "dc", True

    bench.app.state.settings._find_kind = hang
    first = threading.Thread(target=lambda: bench.ann.get("/api/settings"))
    first.start()
    try:
        assert hangs.wait(5)
        other = signed_in(bench.app)
        assert quickly(lambda: other.get("/api/settings")).json()["jira"]["kind"] == "dc"
        assert len(asked) == 1
    finally:
        goes_on.set()
        first.join(20)


def test_everything_one_question_asks_shares_one_deadline(monkeypatch):
    now = [0.0]
    monkeypatch.setattr(places, "_clock", lambda: now[0])
    client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, text="ok")))
    with places.take("ask"):
        assert read_whole(client.get("https://jira.example.com")).text == "ok"
        now[0] = MAX_ASKING_S + 1
        with pytest.raises(httpx.ReadTimeout):
            read_whole(client.get("https://jira.example.com"))


def test_a_first_refresh_without_a_place_is_asked_again_soon(monkeypatch):
    bench = JiraDcBench()
    board = bench.board(bench.task)
    with no_place(monkeypatch):
        _, status = bench.refresh(bench.ann, board)
    assert (status["error"]["code"], status["error"]["retry_after"]) == ("tracker_busy", 2)


def test_a_token_is_not_saved_by_a_guess_of_the_kind(monkeypatch):
    """Cloud needs the e-mail too, and a guess by the name of the site would drop it."""
    bench = JiraDcBench()
    settings = bench.app.state.settings
    with in_workspace(bench.app.state.boards._db.default_workspace):
        settings._repo.set_many({"jira_kind_url": ""})
    body = {"token": "new", "source": "jira", "email": "ann@example.com"}
    with no_place(monkeypatch):
        refused = bench.ann.put("/api/me/tracker", json=body)
    assert (refused.status_code, refused.json()["error"]["code"]) == (429, "tracker_busy")
    settings._find_kind = lambda _url: ("cloud", True)
    assert bench.ann.put("/api/me/tracker", json=body).status_code == 200
    assert bench.ann.get("/api/me/tracker").json()["email"] == "ann@example.com"


@pytest.mark.parametrize("source", ["github", "linear", "todoist"])
def test_no_next_request_once_the_time_is_spent(monkeypatch, source):
    asked = []

    def server(request):
        asked.append(request)
        return httpx.Response(200, json={"data": {}})

    now = [0.0]
    monkeypatch.setattr(places, "_clock", lambda: now[0])
    client = httpx.Client(transport=httpx.MockTransport(server))
    ask = {
        "github": lambda: GitHubApi(client, "t").get("/user"),
        "linear": lambda: LinearApi(client, "t").query("{viewer{id}}"),
        "todoist": lambda: TodoistApi(client, "t").get("/user"),
    }[source]
    with places.take("ask"):
        ask()
        now[0] = MAX_ASKING_S + 1
        with pytest.raises(TrackerUnreachable) as gone:
            ask()
    assert len(asked) == 1 and gone.value.hung


def test_imports_that_built_their_trackers_together_are_still_counted(monkeypatch):
    bench = JiraDcBench()
    bundle = bench.ann.get(f"/api/boards/{bench.board(bench.task)}/export").content
    crowd = [0, transfer.MAX_WAITING]

    class Limiter:
        def statistics(self):
            return SimpleNamespace(tasks_waiting=crowd.pop(0))

    monkeypatch.setattr(transfer, "_IMPORTING", Limiter())
    refused = bench.ann.post("/api/boards/import", content=bundle)
    assert (refused.status_code, crowd) == (429, [])
