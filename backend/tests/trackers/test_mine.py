"""My tasks of My day on every tracker (spec 071, contracts/my-tasks.md)."""

import contextvars
import threading

import pytest

from app.domain.my_tasks import MyTasksService
from tests.trackers.bench import SECRET
from tests.trackers.benches import NO_CREDENTIAL, NO_REQUESTS, on_benches


@on_benches()
def test_tasks_with_a_due_date_come_first_and_none_is_done(bench):
    body = bench.my_tasks(bench.ann).json()
    dues = [t["due"] for t in body["tasks"]]
    dated = [d for d in dues if d]
    assert dated and dues == sorted(dated) + [None] * (len(dues) - len(dated))
    assert {t["status_category"] for t in body["tasks"]} <= {"new", "indeterminate"}
    assert (body["more"], body["more_dated"]) == (False, False)
    assert body["status"]["synced_at"]


@on_benches(NO_CREDENTIAL)
def test_each_person_gets_what_their_own_access_reads(bench):
    assert SECRET in bench.my_tasks(bench.ann).text
    bob = bench.my_tasks(bench.bob())
    assert (bob.status_code, bob.json()["status"]["state"]) == (200, "ok")
    assert bob.json()["tasks"] and SECRET not in bob.text


@on_benches(NO_CREDENTIAL)
def test_without_an_own_credential_nobody_is_asked(bench):
    # On the GitHub bench the server has a token of its own, with private tasks assigned to it.
    carl = bench.carl()
    bench.requests.clear()
    assert bench.my_state(carl) == "not_connected"
    assert bench.my_tasks(carl).status_code == 404
    assert bench.requests == []


@on_benches(NO_CREDENTIAL)
def test_a_refused_credential_is_an_error_and_no_other_is_tried(bench):
    before = bench.my_tasks(bench.ann).json()
    bench.refused.add(bench.ann_login.header)
    bench.settle()
    bench.requests.clear()
    after = bench.my_tasks(bench.ann)
    assert after.status_code == 200
    assert after.json()["status"]["state"] == "error"
    assert after.json()["tasks"] == before["tasks"]
    assert after.json()["status"]["synced_at"] == before["status"]["synced_at"]
    sent = {r.headers["authorization"] for r in bench.requests}
    assert sent == {bench.ann_login.header}


@pytest.mark.parametrize("fails", [429, 500, None])
@on_benches(NO_REQUESTS)
def test_a_failure_here_leaves_the_boards_alone(bench, fails):
    board = bench.board(bench.task)
    before = bench.my_tasks(bench.ann).json()
    bench.settle()
    bench.fails, bench.offline = fails, fails is None
    failed = bench.my_tasks(bench.ann).json()
    assert failed["status"]["state"] == "error"
    assert failed["tasks"] == before["tasks"]
    assert bool(failed["status"]["error"]["retry_after"]) == (fails is not None)
    bench.fails, bench.offline = None, False
    # A tracker that asked to slow down is left alone by its own reader for as long as it said.
    bench.now += 45
    tasks, status = bench.refresh(bench.ann, board)
    assert (status["state"], tasks[bench.task]["state"]) == ("ok", "ok")


@on_benches(NO_REQUESTS)
def test_a_pause_of_the_boards_is_waited_out(bench):
    board = bench.board(bench.task)
    bench.fails = 500
    assert bench.refresh(bench.ann, board)[1]["error"]["retry_after"]
    bench.fails = None
    bench.requests.clear()
    status = bench.my_tasks(bench.ann).json()["status"]
    assert status["state"] == "error" and status["error"]["retry_after"] > 0
    assert bench.requests == []


@on_benches(NO_REQUESTS)
def test_two_tabs_cost_one_request(bench):
    first = bench.my_tasks(bench.ann).json()
    bench.requests.clear()
    assert bench.my_tasks(bench.ann).json() == first
    assert bench.requests == []
    bench.settle()
    bench.my_tasks(bench.ann)
    assert bench.requests


@on_benches(NO_CREDENTIAL)
def test_a_changed_credential_starts_from_nothing(bench):
    assert SECRET in bench.my_tasks(bench.ann).text
    bench.connect(bench.ann, bench.bob_login)
    assert SECRET not in bench.my_tasks(bench.ann).text
    # Not even as the last answer of a tracker that fails.
    bench.connect(bench.ann, bench.ann_login)
    bench.offline = True
    failed = bench.my_tasks(bench.ann)
    assert failed.json()["status"]["state"] == "error"
    assert SECRET not in failed.text
    bench.offline = False
    bench.disconnect(bench.ann)
    assert bench.my_tasks(bench.ann).status_code == 404


@pytest.mark.usefixtures("in_default")
@on_benches(NO_REQUESTS)
def test_a_board_does_not_wait_for_a_slow_answer_here(bench):
    """SC-004: the request of My day hangs in the tracker while a board refreshes."""
    board = bench.board(bench.task)
    provider = bench.ask(lambda p: p) or bench._answer
    person = bench.ann.get("/api/auth/status").json()["me"]["id"]
    hangs, goes_on = threading.Event(), threading.Event()
    answer, found = bench.answer, []
    service: MyTasksService = bench.app.state.my_tasks

    def slow() -> None:
        found.append(service.read(person, bench.source, "x", {bench.source: provider}, 30))

    # In the workspace of the test, as a request's thread would be.
    reader = threading.Thread(target=contextvars.copy_context().run, args=(slow,))

    def wait(request):
        if threading.current_thread() is reader:
            hangs.set()
            assert goes_on.wait(20)
        return answer(request)

    refreshed: list = []
    bench.answer = wait
    boards = threading.Thread(target=lambda: refreshed.append(bench.refresh(bench.ann, board)))
    reader.start()
    try:
        assert hangs.wait(10)
        boards.start()
        boards.join(10)
        assert refreshed, "the board waits for My day"
        assert refreshed[0][1]["state"] == "ok"
    finally:
        goes_on.set()
        reader.join(20)
        boards.join(20)
    assert found[0].status.state == "ok" and found[0].tasks
