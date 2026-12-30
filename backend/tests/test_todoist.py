"""Spec 075: what is Todoist's own; what every tracker must do is in tests/trackers."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date

import httpx
import pytest

from app.adapters.tasks.todoist import FRESH_S, MAX_SPLIT, RECHECK_S, SINGLES, TodoistReaders, plain
from app.adapters.tasks.todoist import to_task as read
from app.config import Settings
from app.domain.errors import (
    InvalidJql,
    TaskNotFound,
    TrackerRateLimited,
    TrackerUnavailable,
    ValidationFailed,
)
from app.domain.tasks import todoist_key
from app.main import create_app
from tests.conftest import signed_in
from tests.test_api_keys import make_key, with_key
from tests.todoist_fake import PROJECT, SECTION, TOKEN, FakeTodoist, due, item, tid


class Clock:
    now = 1_800_000_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def fake() -> FakeTodoist:
    return FakeTodoist()


@pytest.fixture
def ann(fake, clock):
    return TodoistReaders(httpx.Client(transport=httpx.MockTransport(fake)), clock).of("a", TOKEN)


def board(fake: FakeTodoist, count: int) -> list[str]:
    fake.items = {tid(n): item(n) for n in range(1, count + 1)}
    return list(fake.items)


def states(tasks) -> dict[str, str]:
    return {t.key: t.status_name if t.state == "ok" else t.state for t in tasks}


def test_a_link_with_or_without_a_name_is_a_task():
    for link in (
        f"https://app.todoist.com/app/task/buy-milk-{tid(1)}",
        f"https://app.todoist.com/app/task/{tid(1)}",
        f" https://todoist.com/app/task/{tid(1)}?utm=1#comments ",
        f"https://app.todoist.com/app/task/%D0%BC%D0%BE%D0%BB%D0%BE%D0%BA%D0%BE-{tid(1)}",
    ):
        assert todoist_key(link) == tid(1)
    for other in (
        "https://app.todoist.com/app/task/2995104339",
        "https://app.todoist.com/app/project/home-6Project00000001",
        f"https://example.com/app/task/{tid(1)}",
        tid(1),
    ):
        assert todoist_key(other) is None


def test_a_completed_task_is_done_and_a_deleted_one_is_gone(ann, fake, clock):
    keys = board(fake, 3)
    assert states(ann.poll(keys)) == dict.fromkeys(keys, "To do")
    fake.items[keys[0]]["checked"] = True
    del fake.items[keys[1]]
    clock.now += 30
    assert states(ann.poll(keys)) == {keys[0]: "Done", keys[1]: "not_found", keys[2]: "To do"}
    # Reopened: the list has it again, and what the single request said is over at once.
    fake.items[keys[0]]["checked"] = False
    clock.now += 30
    assert states(ann.poll(keys))[keys[0]] == "To do"
    fake.items[keys[0]]["checked"] = True
    clock.now += 30
    assert states(ann.poll(keys))[keys[0]] == "Done"


def test_what_is_done_or_gone_is_asked_once_and_then_hourly(ann, fake, clock):
    keys = board(fake, 3)
    fake.items[keys[0]]["checked"] = True
    del fake.items[keys[1]]
    for _ in range(10):
        ann.poll(keys)
        clock.now += 30
    assert sorted(fake.singles()) == sorted(keys[:2])
    clock.now += RECHECK_S
    ann.poll(keys)
    assert len(fake.singles()) == 4


def test_an_open_task_outside_the_list_is_asked_in_longer_pauses(ann, fake, clock):
    [key] = board(fake, 1)
    fake.archived = {key}
    asked = []
    for minute in range(0, 61):
        assert states(ann.poll([key])) == {key: "To do"}
        asked += [minute] * (len(fake.singles()) - len(asked))
        clock.now += 60
    assert asked == [0, 1, 3, 7, 15, 25, 35, 45, 55]


def test_a_list_ahead_of_the_task_is_right_within_a_minute(ann, fake, clock):
    [key] = board(fake, 1)
    ann.poll([key])
    # The list has dropped the task, the single answer does not know yet that it is completed.
    fake.archived = {key}
    clock.now += 30
    assert states(ann.poll([key])) == {key: "To do"}
    fake.items[key]["checked"] = True
    clock.now += 60
    assert states(ann.poll([key])) == {key: "Done"}


def test_twenty_completed_at_once_are_done_in_the_next_refresh(ann, fake, clock):
    keys = board(fake, 60)
    ann.poll(keys)
    for key in keys[:45]:
        fake.items[key]["checked"] = True
    done = []
    for _ in range(3):
        clock.now += 30
        done.append(list(states(ann.poll(keys)).values()).count("Done"))
    assert done == [SINGLES, 2 * SINGLES, 45]
    assert ann.source_note is None


def test_tasks_not_read_yet_are_left_out_and_counted(ann, fake, clock):
    keys = board(fake, 30)
    for key in keys:
        fake.items[key]["checked"] = True
    assert len(ann.poll(keys)) == SINGLES
    assert ann.source_note == "10 tasks are still being checked"
    # Another board within the same seconds does not get a second share.
    ann.poll(keys)
    assert len(fake.singles()) == SINGLES
    clock.now += 30
    assert len(ann.poll(keys)) == 30


def test_a_task_that_just_left_the_list_goes_before_the_rest(ann, fake, clock):
    keys = board(fake, 60)
    ann.poll(keys[:1])
    for key in keys:
        fake.items[key]["checked"] = True
    clock.now += 30
    assert states(ann.poll([*keys[1:], keys[0]]))[keys[0]] == "Done"


def test_hourly_requests_hold_back_no_fresh_completion(ann, fake, clock):
    keys = board(fake, 120)
    old, new = keys[:100], keys[100:]
    for key in old:
        fake.items[key]["checked"] = True
    ann.poll(new)
    for _ in range(6):
        ann.poll(old)
        clock.now += 30
    clock.now += RECHECK_S - 200
    for key in new:
        fake.items[key]["checked"] = True
    ann.poll(new[:1])
    clock.now += 200
    ann.poll(old)
    assert set(states(ann.poll(new)).values()) == {"Done"}


def test_the_note_counts_the_tasks_of_the_board_that_asks(ann, fake, clock):
    keys = board(fake, 35)
    for key in keys[:30]:
        fake.items[key]["checked"] = True
    ann.poll(keys[:30])
    assert ann.source_note == "10 tasks are still being checked"
    ann.poll(keys[30:])
    assert ann.source_note is None
    ann.poll(keys[:30])
    assert ann.source_note == "10 tasks are still being checked"


def test_a_task_nobody_asks_about_is_forgotten(ann, fake, clock):
    keys = board(fake, 5)
    ann.poll(keys)
    clock.now += 1800
    ann.poll(keys[:1])
    clock.now += 1900
    ann.poll(keys[:1])
    assert set(ann._known) == set(keys[:1])


def test_a_slow_list_leaves_time_for_the_tasks_it_left_out(ann, fake, clock):
    [key] = board(fake, 1)
    ann.poll([key])
    fake.items[key]["checked"] = True

    def slow(request: httpx.Request) -> httpx.Response:
        clock.now += 6 if request.url.path.endswith("/tasks") else 0
        return fake(request)

    ann._api._client = httpx.Client(transport=httpx.MockTransport(slow))
    clock.now += 30
    assert states(ann.poll([key])) == {key: "Done"}


def test_a_slow_todoist_does_not_hold_the_refresh(ann, fake, clock):
    keys = board(fake, 20)
    for key in keys:
        fake.items[key]["checked"] = True
    answer = fake.__call__

    def slow(request: httpx.Request) -> httpx.Response:
        clock.now += 1
        return answer(request)

    ann._api._client = httpx.Client(transport=httpx.MockTransport(slow))
    assert len(ann.poll(keys)) < 6
    for _ in range(5):
        clock.now += 30
        found = ann.poll(keys)
    assert len(found) == 20


def test_a_big_board_costs_two_lists_and_two_reads_of_names(ann, fake, clock):
    keys = board(fake, 300)
    assert len(ann.poll(keys)) == 300
    assert [r.url.path for r in fake.requests] == [
        "/api/v1/tasks",
        "/api/v1/tasks",
        "/api/v1/projects",
        "/api/v1/sections",
    ]
    clock.now += 30
    ann.poll(keys)
    assert len(fake.requests) == 6


def test_two_boards_seconds_apart_both_keep_moving(ann, fake, clock):
    one, two = (keys := board(fake, 2))[:1], keys[1:]
    for turn in range(4):
        for keys in (one, two):
            fake.items[keys[0]]["content"] = f"turn {turn}"
            assert ann.poll(keys)[0].summary == f"turn {turn}"
            clock.now += 5
        clock.now += FRESH_S - 5
    asked = len(fake.requests)
    ann.poll(two)
    ann.poll(two)
    assert len(fake.requests) - asked <= 1


def test_one_refused_id_does_not_stop_the_board(ann, fake, clock):
    keys = board(fake, 200)
    fake.not_ids = {keys[77]}
    found = states(ann.poll(keys))
    assert found.pop(keys[77]) == "not_found"
    assert set(found.values()) == {"To do"} and len(found) == 199
    assert len(fake.asked("/tasks")) <= MAX_SPLIT
    before = len(fake.asked("/tasks"))
    clock.now += 30
    ann.poll(keys)
    assert len(fake.asked("/tasks")) == before + 1
    # Asked by itself after an hour, and back when it was no fault of the id.
    fake.not_ids.clear()
    clock.now += RECHECK_S
    assert states(ann.poll(keys))[keys[77]] == "To do"


@pytest.mark.parametrize("status", [400, 403, 404, 500])
def test_a_list_refused_for_every_id_loses_no_task(ann, fake, clock, status):
    keys = board(fake, 10)
    ann.poll(keys)
    working = ann._api._client
    down = httpx.MockTransport(lambda _: httpx.Response(status, json={}))
    ann._api._client = httpx.Client(transport=down)
    clock.now += 30
    with pytest.raises(TrackerUnavailable):
        ann.poll(keys)
    ann._api._client = working
    clock.now += 30
    assert set(states(ann.poll(keys)).values()) == {"To do"}


def test_a_string_that_is_not_an_id_is_never_sent(ann, fake):
    assert states(ann.poll(["2995104339", tid(1)])) == {"2995104339": "not_found", tid(1): "To do"}
    assert fake.asked("/tasks")[0].url.params["ids"] == tid(1)
    with pytest.raises(TaskNotFound):
        ann.resolve("filter")
    assert not fake.asked("/tasks/filter")


def test_one_failing_task_leaves_the_others(ann, fake, clock):
    keys = board(fake, 3)
    for key in keys[:2]:
        fake.items[key]["checked"] = True
    fake.broken = {keys[0]}
    assert states(ann.poll(keys)) == {keys[1]: "Done", keys[2]: "To do"}
    fake.broken.clear()
    clock.now += 90
    assert states(ann.poll(keys))[keys[0]] == "Done"


def test_an_open_task_completed_right_after_it_was_added_is_done(ann, fake, clock):
    ann.resolve(tid(1))
    fake.items[tid(1)]["checked"] = True
    clock.now += 30
    assert states(ann.poll([tid(1)])) == {tid(1): "Done"}


def test_a_rate_limit_waits_as_long_as_todoist_asks(clock):
    answers = [httpx.Response(429, json={"error_extra": {"retry_after": 17}})]
    asked = []

    def limited(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return answers[0]

    readers = TodoistReaders(httpx.Client(transport=httpx.MockTransport(limited)), clock)
    for _ in range(2):
        with pytest.raises(TrackerRateLimited) as error:
            readers.of("a", TOKEN).poll([tid(1)])
        assert error.value.retry_after == 17
    assert len(asked) == 1


@pytest.mark.parametrize("body", [{"error_extra": ["odd"]}, {"error_extra": None}, ["odd"], None])
def test_a_rate_limit_without_a_readable_wait(clock, body):
    def limited(request: httpx.Request) -> httpx.Response:
        clock.now += 10
        return httpx.Response(429, json=body)

    ann = TodoistReaders(httpx.Client(transport=httpx.MockTransport(limited)), clock).of("a", TOKEN)
    with pytest.raises(TrackerRateLimited) as error:
        ann.poll([tid(1)])
    assert error.value.retry_after == 60
    # The wait counts from the answer, not from the request.
    clock.now += 50
    with pytest.raises(TrackerRateLimited) as error:
        ann.poll([tid(1)])
    assert error.value.retry_after == 10


def test_two_boards_with_nameless_projects_read_the_names_once(ann, fake, clock):
    fake.items[tid(1)] |= {"project_id": "6Unknown00000001"}
    fake.items[tid(2)] |= {"project_id": "6Unknown00000002"}
    for _ in range(4):
        ann.poll([tid(1)])
        ann.poll([tid(2)])
        clock.now += 30
    assert len(fake.asked("/projects")) == 2


def test_names_are_read_hourly_and_never_hold_a_task_back(ann, fake, clock):
    fake.items[tid(1)] |= {"section_id": SECTION}
    fake.items[tid(2)] |= {"project_id": "6Unknown00000001"}
    one, two = ann.poll([tid(1), tid(2)])
    assert (one.type_name, [(r.label, r.value) for r in one.rows]) == (
        "Home",
        [("Section", "Doing")],
    )
    assert (two.type_name, two.rows) == ("", [])
    for _ in range(5):
        clock.now += 30
        ann.poll([tid(1), tid(2)])
    assert len(fake.asked("/projects")) == 1
    fake.projects.append({"id": "6Unknown00000001", "name": "Work"})
    clock.now += 3600
    assert ann.poll([tid(1), tid(2)])[1].type_name == "Work"


def test_a_failed_read_of_names_keeps_the_known_ones(ann, fake, clock):
    working = ann._api._client
    ann.poll([tid(1)])

    def flaky(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/projects"):
            return httpx.Response(403, json={})
        return fake(request)

    ann._api._client = httpx.Client(transport=httpx.MockTransport(flaky))
    fake.items[tid(2)] |= {"project_id": "6NewProject00001"}
    fake.projects.append({"id": "6NewProject00001", "name": "Work"})
    clock.now += 30
    assert [t.type_name for t in ann.poll([tid(1), tid(2)])] == ["Home", ""]
    ann._api._client = working
    clock.now += 60
    assert [t.type_name for t in ann.poll([tid(1), tid(2)])] == ["Home", "Work"]


def test_a_person_asks_from_two_boards_at_once(ann, fake):
    keys = board(fake, 40)
    for key in keys:
        fake.items[key]["checked"] = True
    with ThreadPoolExecutor(8) as pool:
        polls = [pool.submit(ann.poll, keys) for _ in range(4)]
        found = [pool.submit(ann.search, "search: task", 50) for _ in range(4)]
        assert all(p.result() is not None for p in [*polls, *found])
    assert len(fake.singles()) == SINGLES


def test_the_api_adds_more_completed_tasks_than_one_turn_reads(fake):
    keys = board(fake, 30)
    for key in keys:
        fake.items[key]["checked"] = True
    settings = Settings(db_path=":memory:", tiko_secret_key="test-secret-key")
    app = create_app(settings, todoist_transport=httpx.MockTransport(fake))
    admin = signed_in(app)
    saved = admin.put("/api/me/tracker", json={"token": TOKEN, "source": "todoist"})
    assert saved.status_code == 200
    board_id = admin.post("/api/boards", json={"name": "Week"}).json()["id"]
    key = with_key(app, make_key(admin, scope="write")["token"])
    cards = [{"kind": "card", "ref": f"todoist:{k}"} for k in keys]
    added = key.post(f"/api/v1/boards/{board_id}/elements", json={"elements": cards})
    assert added.status_code in (200, 201), added.json()
    long = f"https://app.todoist.com/app/task/{'%D0%BC' * 300}-{keys[0]}"
    cards = [{"kind": "card", "ref": long}]
    again = key.post(f"/api/v1/boards/{board_id}/elements", json={"elements": cards})
    assert again.status_code in (200, 201), again.json()
    cards = [{"kind": "card", "ref": f"todoist:{tid(999)}"}]
    missing = key.post(f"/api/v1/boards/{board_id}/elements", json={"elements": cards})
    assert missing.json()["error"]["code"] == "task_not_found"


def test_only_the_name_is_taken_from_the_account(fake, clock):
    readers = TodoistReaders(httpx.Client(transport=httpx.MockTransport(fake)), clock)
    assert readers.login(TOKEN) == "Ann Example"
    with pytest.raises(ValidationFailed, match="did not accept"):
        readers.login("wrong")


DAY, LATER = "2027-01-15", "2027-01-20"


@pytest.mark.parametrize(
    ("planned", "deadline", "start", "ends", "row"),
    [
        (due(DAY), None, None, (DAY, "due"), None),
        (None, LATER, None, (LATER, "deadline"), None),
        (due(DAY), LATER, DAY, (LATER, "deadline"), None),
        (due(DAY), DAY, DAY, (DAY, "deadline"), None),
        (due(LATER), DAY, None, (DAY, "deadline"), ("Date", "20 Jan 2027")),
        (due(LATER, repeats=True), DAY, None, (LATER, "due"), ("Deadline", "15 Jan 2027")),
        (due("2027-01-15T01:00:00"), None, None, (DAY, "due"), None),
        # One in the morning in Tokyo is still the day before in UTC.
        (due("2027-01-14T20:00:00Z", "Asia/Tokyo"), None, None, (DAY, "due"), None),
        (due("2027-01-15T20:00:00Z", "No/Where"), None, None, (DAY, "due"), None),
    ],
)
def test_dates(planned, deadline, start, ends, row):
    task = read(item(1, due=planned, deadline=deadline and {"date": deadline, "lang": "en"}))
    assert task.start == (date.fromisoformat(start) if start else None)
    assert (str(task.due), task.due_field) == ends
    assert [(r.label, r.value) for r in task.rows if r.label != "Repeats"] == ([row] if row else [])


def test_priority_counts_the_other_way_round():
    assert [read(item(1, priority=n)).priority_name for n in (4, 3, 2, 1)] == [
        "P1",
        "P2",
        "P3",
        None,
    ]


@pytest.mark.parametrize(
    ("content", "title"),
    [
        ("Call **Ann** about [the plan](https://example.com/x)", "Call Ann about the plan"),
        ("* Groceries", "Groceries"),
        ("[wiki](https://en.wikipedia.org/wiki/A_(b)) page", "wiki page"),
        ("_soon_ and *now*, `make check`, ~~never~~", "soon and now, make check, never"),
        ("rename snake_case_name to 2 * 3 * 4", "rename snake_case_name to 2 * 3 * 4"),
        ("__init__ files", "init files"),
    ],
)
def test_a_title_is_plain_text(content, title):
    assert plain(content) == title


def test_filters(ann, fake):
    board(fake, 30)
    fake.items[tid(1)] |= {"due": due(DAY)}
    assert [t.key for t in ann.search("today", 50).tasks] == [tid(1)]
    many = ann.search("search: task", 20)
    assert (len(many.tasks), many.total, many.more) == (20, None, True)
    counted = ann.search("search: task", 0)
    assert (counted.tasks, counted.total) == ([], 30)
    with pytest.raises(InvalidJql, match="search: word"):
        ann.search("&&(", 50)
    asked = len(fake.requests)
    for refused in ("today, tomorrow", "", "x" * 1025):
        with pytest.raises(InvalidJql):
            ann.search(refused, 50)
    assert len(fake.requests) == asked
    assert ann.search("search: a\\, b", 50).tasks == []


def test_a_project_id_is_not_shown_for_a_name(ann, fake):
    fake.projects = []
    assert PROJECT not in ann.poll([tid(1)])[0].model_dump_json()
