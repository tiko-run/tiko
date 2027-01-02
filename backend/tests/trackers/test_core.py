"""What every tracker must do, whatever its sheet says (spec 073)."""

import httpx
import pytest

from app.domain.sources import SOURCES
from app.domain.support import Works
from tests.trackers.bench import SECRET
from tests.trackers.benches import BENCHES, NO_CREDENTIAL, NO_REQUESTS, on_benches


def code(response) -> str:
    return response.json()["error"]["code"]


def test_every_tracker_has_a_bench():
    assert {b.source for b in BENCHES.values()} == set(SOURCES)


@on_benches()
def test_a_missing_task_is_said_to_be_missing(bench):
    refused = bench.resolve(bench.ann, bench.missing)
    assert (refused.status_code, code(refused)) == (404, "task_not_found")
    board = bench.board(bench.task, bench.missing)
    tasks, status = bench.refresh(bench.ann, board)
    assert {k: t["state"] for k, t in tasks.items()} == {
        bench.task: "ok",
        bench.missing: "not_found",
    }
    assert status["state"] == "ok"


@on_benches()
def test_a_refresh_brings_every_task_and_shows_a_change(bench):
    keys = {bench.task, bench.rich, bench.missing}
    board = bench.board(*keys)
    bench.refresh(bench.ann, board)
    bench.settle()
    before, _ = bench.refresh(bench.ann, board)
    assert set(before) == keys
    changed = bench.change()
    bench.settle()
    after, _ = bench.refresh(bench.ann, board)
    assert set(after) == keys
    for name, value in changed.items():
        assert before[bench.task][name] != value
        assert after[bench.task][name] == value


FAILURES = {"rate limit": "rate_limited", "error": "unavailable", "no network": "unavailable"}


@pytest.mark.parametrize("failure", FAILURES)
@on_benches(NO_REQUESTS)
def test_a_failing_tracker_is_an_error_and_not_a_lost_task(bench, failure):
    board = bench.board(bench.task, bench.rich)
    bench.refresh(bench.ann, board)
    bench.settle()
    bench.fails = {"rate limit": 429, "error": 500}.get(failure)
    bench.offline = failure == "no network"
    expected = f"{bench.codes}_{FAILURES[failure]}"
    tasks, status = bench.refresh(bench.ann, board)
    assert (status["state"], status["error"]["code"]) == ("error", expected)
    assert {t["state"] for t in tasks.values()} <= {"ok"}
    refused = bench.resolve(bench.ann, bench.task)
    assert (refused.status_code, code(refused)) == (
        429 if failure == "rate limit" else 503,
        expected,
    )


@on_benches(NO_CREDENTIAL)
def test_a_revoked_credential_loses_no_task(bench):
    board = bench.board(bench.task, bench.private)
    before, _ = bench.refresh(bench.ann, board)
    assert {t["state"] for t in before.values()} == {"ok"}
    bench.refused.add(bench.ann_login.header)
    bench.settle()
    after, status = bench.refresh(bench.ann, board)
    error, states = bench.revoked
    assert (status["error"] or {}).get("code") == error
    assert {k: t["state"] for k, t in after.items()} == states
    assert "not_found" not in states.values()


@on_benches(NO_CREDENTIAL)
def test_a_task_one_person_reads_never_reaches_another(bench):
    board = bench.board(bench.task, bench.private)
    # Ann sees it first, everywhere it could be kept.
    seen, _ = bench.refresh(bench.ann, board)
    assert seen[bench.private]["summary"] == SECRET
    assert bench.resolve(bench.ann, bench.private).json()["task"]["summary"] == SECRET
    sheet = SOURCES[bench.source].support
    found = bench.find(bench.ann, bench.finds_private)
    assert (SECRET in found.text) == isinstance(sheet.search, Works)
    assert (SECRET in bench.related(bench.ann).text) == isinstance(sheet.children, Works)
    asks = [
        lambda who: who.get(f"/api/boards/{board}"),
        lambda who: who.post(f"/api/boards/{board}/refresh"),
        lambda who: bench.resolve(who, bench.private),
        lambda who: bench.related(who),
        lambda who: bench.find(who, bench.finds_private),
    ]
    for client in (bench.bob(), bench.carl()):
        for ask in asks * 2:
            answer = ask(client)
            assert answer.status_code < 500
            assert SECRET not in answer.text
        bench.settle()


@on_benches(NO_CREDENTIAL)
def test_a_replaced_or_removed_credential_drops_what_it_read(bench):
    board = bench.board(bench.task, bench.private)

    def opened() -> str:
        return bench.ann.get(f"/api/boards/{board}").text

    bench.refresh(bench.ann, board)
    assert SECRET in opened()
    bench.connect(bench.ann, bench.bob_login)
    assert SECRET not in opened()
    bench.connect(bench.ann, bench.ann_login)
    bench.refresh(bench.ann, board)
    assert SECRET in opened()
    bench.disconnect(bench.ann)
    assert SECRET not in opened()


@on_benches(NO_CREDENTIAL)
def test_a_person_without_a_credential_is_told_how_to_connect(bench):
    board = bench.board(bench.task, bench.private)
    carl = bench.carl()
    tasks, _ = bench.refresh(carl, board)
    hidden = tasks[bench.private]
    assert (hidden["state"], hidden["summary"]) == ("no_token", "")
    # Only a tracker with public tasks shows any.
    public = tasks[bench.task]["state"] == "ok"
    assert public == (bench.source == "github")
    refused = bench.resolve(carl, bench.private)
    assert not refused.is_success
    assert bench.connect_hint in refused.json()["error"]["message"]


@on_benches(NO_CREDENTIAL)
def test_a_guest_gets_only_the_key_of_a_private_task(bench):
    board = bench.board(bench.task, bench.private)
    assert bench.refresh(bench.ann, board)[0][bench.private]["summary"] == SECRET
    for answer in bench.guest(board):
        assert SECRET not in answer.text
        hidden = answer.json()["tasks"][bench.ref(bench.private)]
        assert (hidden["key"], hidden["state"]) == (bench.private, "private")


@on_benches(NO_REQUESTS)
def test_a_tracker_that_took_the_request_and_hung_gets_a_pause(bench):
    board = bench.board(bench.task)
    bench.settle()

    def hang(request):
        raise httpx.ReadTimeout("slow")

    answer, bench.answer = bench.answer, hang
    assert bench.refresh(bench.ann, board)[1]["error"]["retry_after"] == 60
    bench.answer = answer
