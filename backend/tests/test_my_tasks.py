"""What each tracker's own way of asking comes to, and the pace of My day (spec 071)."""

import threading
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.tasks.caldav import CalDavReaders
from app.adapters.tasks.demo import DemoTaskProvider
from app.adapters.tasks.github import GitHubReaders
from app.adapters.tasks.jira_cloud import JiraCloudProvider
from app.adapters.tasks.jira_dc import JiraDcProvider
from app.adapters.tasks.linear import LinearReaders
from app.adapters.tasks.todoist import TodoistReaders
from app.config import Settings
from app.domain.caldav import CalDavAccount
from app.domain.errors import JiraUnauthorized, NotFound, TrackerUnavailable
from app.domain.my_tasks import IDLE_S, MyTasksService
from app.domain.refresh import SourceError
from app.domain.settings import JiraCredentials
from app.domain.tasks import MyTasks, Task, nearest
from app.main import create_app
from tests.caldav_fake import HOST, PASSWORD, USER, FakeCalDav, resolver, todo
from tests.conftest import signed_in
from tests.github_fake import T_ANN, FakeGitHub
from tests.github_fake import issue as github_issue
from tests.jira_cloud_fake import EMAIL, FakeJiraCloud
from tests.jira_fake import TOKEN, FakeJira
from tests.jira_fake import issue as jira_issue
from tests.linear_fake import KEY, FakeLinear
from tests.linear_fake import issue as linear_issue
from tests.test_demo import visitor
from tests.todoist_fake import TOKEN as TODOIST_TOKEN
from tests.todoist_fake import FakeTodoist, due, item, tid

FIRST = date(2026, 11, 1)


def day(n: int) -> str:
    return (FIRST + timedelta(days=n)).isoformat()


def client(fake) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(fake))


def dues(found: MyTasks) -> list[str | None]:
    return [t.due and t.due.isoformat() for t in found.tasks]


def jira(kind, fake, count_dated: int, count_rest: int):
    fake.issues = {}
    # The latest due first, so an order of the site's own shows.
    for n in reversed(range(count_dated + count_rest)):
        made = jira_issue(f"DEV-{n + 1}")
        if n < count_dated:
            made["fields"]["duedate"] = day(n)
        fake.issues[made["key"]] = made
    fake.issues["DEV-900"] = jira_issue("DEV-900", "Done", "done")
    fake.issues["DEV-901"] = jira_issue("DEV-901")
    fake.issues["DEV-901"]["fields"]["assignee"] = {"displayName": "Sam Lee"}
    address = "https://example.atlassian.net"
    cloud = kind is JiraCloudProvider
    creds = JiraCredentials(
        base_url=address,
        token=SecretStr(TOKEN),
        kind="cloud" if cloud else "dc",
        email=EMAIL if cloud else None,
    )
    return kind(lambda: creds, client(fake))


JIRAS = pytest.mark.parametrize(
    ("kind", "fake"), [(JiraDcProvider, FakeJira), (JiraCloudProvider, FakeJiraCloud)]
)


@JIRAS
def test_jira_fills_the_room_after_dated_tasks(kind, fake):
    found = jira(kind, fake(), 3, 4).my_tasks(5)
    assert dues(found) == [day(0), day(1), day(2), None, None]
    assert (found.more, found.more_dated) == (True, False)
    exact = jira(kind, fake(), 3, 2).my_tasks(5)
    assert (len(exact.tasks), exact.more, exact.more_dated) == (5, False, False)


@JIRAS
def test_jira_says_when_dated_tasks_were_cut(kind, fake):
    found = jira(kind, fake(), 230, 4).my_tasks(200)
    assert dues(found) == [day(n) for n in range(200)]
    assert (found.more, found.more_dated) == (True, True)


def test_jira_data_center_reads_on_past_an_admins_cap():
    fake = FakeJira()
    fake.page_cap = 50
    found = jira(JiraDcProvider, fake, 120, 30).my_tasks(200)
    assert (len(found.tasks), found.more) == (150, False)
    assert dues(found)[:120] == [day(n) for n in range(120)]


def linear(count_dated: int, count_rest: int):
    fake = FakeLinear()
    made = [
        linear_issue(f"ENG-{n + 1}", dueDate=day(n) if n < count_dated else None)
        for n in reversed(range(count_dated + count_rest))
    ]
    made += [
        linear_issue("ENG-900", state={"name": "Duplicate", "type": "duplicate"}),
        linear_issue("ENG-901", assignee=None),
    ]
    fake.issues = {i["identifier"]: i for i in made}
    return LinearReaders(client(fake)).of("a", KEY)


def test_linear_reads_page_by_page_the_soonest_first():
    found = linear(150, 20).my_tasks(200)
    assert dues(found) == [day(n) for n in range(150)] + [None] * 20
    assert (found.more, found.more_dated) == (False, False)
    assert found.tasks[0].key == "acme/ENG-1"


def test_linear_knows_whether_what_is_left_may_be_dated():
    found = linear(250, 0).my_tasks(200)
    assert (len(found.tasks), found.more, found.more_dated) == (200, True, True)
    found = linear(150, 100).my_tasks(200)
    assert (len(found.tasks), found.more, found.more_dated) == (200, True, False)


def todoist(items: list[dict], shared: set[str] = frozenset()):
    fake = FakeTodoist()
    fake.items = {i["id"]: i for i in items}
    fake.shared = set(shared)
    return TodoistReaders(client(fake)).of("a", TODOIST_TOKEN), fake


def test_todoist_sorts_by_what_the_card_shows_as_due():
    items = [
        item(1),
        item(2, due=due(day(5))),
        # The deadline is the due date, the date the start.
        item(3, due=due(day(1)), deadline={"date": day(9)}),
        item(4, deadline={"date": day(2)}),
    ]
    ann, _ = todoist(items)
    found = ann.my_tasks(200)
    assert [t.key for t in found.tasks] == [tid(4), tid(2), tid(3), tid(1)]
    assert found.tasks[0].type_name == "Home"


def test_todoist_leaves_out_what_nobody_took_in_a_shared_project():
    shared = "6Shared000000001"
    items = [
        item(1, project_id=shared),
        item(2, project_id=shared, responsible_uid="1"),
        item(3, project_id=shared, responsible_uid="7"),
        item(4),
    ]
    ann, _ = todoist(items, {shared})
    assert {t.key for t in ann.my_tasks(200).tasks} == {tid(2), tid(4)}


def test_todoist_finds_the_soonest_beyond_the_first_page():
    ann, _ = todoist([item(n, due=due(day(400 - n))) for n in range(1, 401)])
    found = ann.my_tasks(200)
    assert dues(found) == [day(n) for n in range(200)]
    assert (found.more, found.more_dated) == (True, True)
    ann, fake = todoist([item(n, due=due(day(n))) for n in range(1, 701)])
    assert ann.my_tasks(200).more_dated
    assert len(fake.asked("/tasks/filter")) == 3


def test_todoist_counts_an_undated_rest():
    ann, _ = todoist([item(1, due=due(day(1)))] + [item(n) for n in range(2, 250)])
    found = ann.my_tasks(200)
    assert (len(found.tasks), found.more, found.more_dated) == (200, True, False)


def github(issues: list[dict]):
    fake = FakeGitHub()
    fake.limit = fake.remaining = 5000
    fake.assigned = {T_ANN: issues}
    return GitHubReaders(client(fake), "server").of("a", T_ANN), fake


def test_github_brings_issues_and_pull_requests_of_any_repository():
    soon, later = {"due_on": "2026-11-02T08:00:00Z"}, {"due_on": "2026-11-20T08:00:00Z"}
    ann, _ = github(
        [
            github_issue(1),
            github_issue(2, milestone=later),
            github_issue(3, "octo-org/other", pull_request={}, milestone=soon),
        ]
    )
    found = ann.my_tasks(200)
    assert [t.key for t in found.tasks] == [
        "octo-org/other#3",
        "octo-org/widgets#2",
        "octo-org/widgets#1",
    ]
    assert found.tasks[0].type_name == "Pull request"
    assert not found.more


def test_github_stops_after_two_pages():
    ann, fake = github([github_issue(n) for n in range(1, 251)])
    found = ann.my_tasks(200)
    assert (len(found.tasks), found.more, found.more_dated) == (200, True, True)
    assert fake.paths() == ["/issues", "/issues"]


def test_caldav_reads_a_list_again_only_when_it_changed():
    fake = FakeCalDav()
    fake.lists["personal"].items = {
        "a1.ics": todo("late", "Late", "DUE;VALUE=DATE:20261120"),
        "a2.ics": todo("none", "None"),
        "a3.ics": todo("done", "Done", "STATUS:COMPLETED", "COMPLETED:20261101T090000Z"),
        "a4.ics": todo("ticked", "Ticked", "STATUS:COMPLETED"),
    }
    fake.lists["work"].items = {"b1.ics": todo("soon", "Soon", "DUE;VALUE=DATE:20261102")}
    now = [1_800_000_000.0]
    readers = CalDavReaders(client(fake), True, resolver(), lambda: now[0])
    account = CalDavAccount(address=f"https://{HOST}/", username=USER, password=SecretStr(PASSWORD))
    reader = readers.of("a", account)
    assert [t.key for t in reader.my_tasks(200).tasks] == ["soon", "late", "none"]
    assert fake.count("REPORT") == 2
    now[0] += 60
    assert len(reader.my_tasks(200).tasks) == 3
    assert fake.count("REPORT") == 2
    fake.put("work", "b2.ics", todo("new", "New"))
    now[0] += 60
    assert len(reader.my_tasks(200).tasks) == 4
    assert fake.count("REPORT") == 3
    # A list switched off leaves at once.
    [work] = [task_list.id for task_list in reader.lists() if task_list.name == "Work"]
    hidden = CalDavAccount(
        address=f"https://{HOST}/",
        username=USER,
        password=SecretStr(PASSWORD),
        hidden=frozenset({work}),
    )
    assert [t.key for t in readers.of("a", hidden).my_tasks(200).tasks] == ["late", "none"]


def test_the_demo_person_has_something_overdue_and_a_done_task_leaves():
    demo = DemoTaskProvider()
    found = demo.my_tasks(200).tasks
    assert {t.assignee_name for t in found} == {"Robin Park"}
    assert [t.due < date.today() for t in found if t.due] == [True, True, False, False]
    demo.set_status("DEMO-13", "Done")
    assert "DEMO-13" not in {t.key for t in demo.my_tasks(200).tasks}


def test_the_demo_tasks_count_only_where_they_are_the_tracker():
    app = create_app(Settings(db_path=":memory:", tiko_secret_key="test-secret-key"))
    ann = signed_in(app)

    def listed() -> dict[str, str]:
        return {s["id"]: s["state"] for s in ann.get("/api/me/tasks").json()["sources"]}

    assert listed()["demo"] == "ready"
    jira_site = {"provider": "jira", "jira": {"base_url": "https://jira.example.com"}}
    assert ann.put("/api/settings", json=jira_site).status_code == 200
    assert listed()["jira"] == "not_connected" and "demo" not in listed()
    assert ann.get("/api/me/tasks/demo").status_code == 404
    assert ann.get("/api/me/tasks/nothing").status_code == 404


def test_a_demo_visitor_has_the_demo_tasks_and_their_own():
    app = create_app(Settings(db_path=":memory:", tiko_demo=True))
    guest = visitor(app)
    assert [s["id"] for s in guest.get("/api/me/tasks").json()["sources"]] == ["tiko", "demo"]
    assert len(guest.get("/api/me/tasks/demo").json()["tasks"]) == 5
    assert guest.get("/api/me/tasks/github").status_code == 404


def test_my_tasks_need_a_session():
    app = create_app(Settings(db_path=":memory:"))
    for path in ("/api/me/tasks", "/api/me/tasks/demo"):
        assert TestClient(app).get(path).status_code == 401


# The pace.


def made(key: str) -> Task:
    return Task(source="stub", key=key, url="", fetched_at="2026-11-01T00:00:00+00:00")


class Stub:
    source_id = "stub"
    source_name = "Stub"

    def __init__(self) -> None:
        self.calls = 0
        self.error: Exception | None = None

    def my_tasks(self, limit: int) -> MyTasks:
        self.calls += 1
        if self.error:
            raise self.error
        return nearest([made(str(self.calls))], limit)


class Pace:
    def __init__(self) -> None:
        self.now = 0.0
        self.stub = Stub()
        self.boards: SourceError | None = None
        self.service = MyTasksService(lambda source, person: self.boards, lambda: self.now)

    def read(self, person: str = "ann", stamp: str | None = "t"):
        return self.service.read(person, "stub", stamp, {"stub": self.stub}, 30)


def test_an_overloaded_tracker_is_asked_less_and_less():
    pace = Pace()
    pace.read()
    pace.stub.error = TrackerUnavailable("down")
    waits = []
    for _ in range(4):
        pace.now += 300
        answer = pace.read()
        waits.append(answer.status.error.retry_after)
        assert [t.key for t in answer.tasks] == ["1"]
    assert waits == [60, 120, 240, 300]
    calls = pace.stub.calls
    pace.now += 100
    assert pace.read().status.error.retry_after == 200
    assert pace.stub.calls == calls
    pace.stub.error = None
    pace.now += 200
    assert pace.read().status.state == "ok"


def test_a_refused_token_is_tried_at_the_normal_pace():
    pace = Pace()
    pace.stub.error = JiraUnauthorized("401")
    answer = pace.read()
    assert (answer.status.state, answer.status.error.retry_after) == ("error", None)
    pace.now += 14
    pace.read()
    assert pace.stub.calls == 1
    pace.now += 1
    pace.read()
    assert pace.stub.calls == 2


def test_a_pause_of_the_boards_is_not_a_failure_here():
    pace = Pace()
    pace.boards = SourceError(code="tracker_rate_limited", message="slow", retry_after=40)
    assert pace.read().status.error.retry_after == 40
    pace.boards = None
    assert pace.read().status.state == "ok"
    assert pace.stub.calls == 1


def test_the_memory_is_by_person_and_token_and_does_not_last():
    pace = Pace()
    first = pace.read().tasks
    assert pace.read("bob").tasks != first
    assert pace.read(stamp="new").tasks != first
    assert pace.read().tasks == first
    pace.now += IDLE_S + 1
    pace.read("carl")
    assert len(pace.service._kept) == 1


def test_two_requests_at_once_ask_once():
    pace = Pace()
    inside, go_on = threading.Event(), threading.Event()
    ask = pace.stub.my_tasks

    def slow(limit: int) -> MyTasks:
        inside.set()
        assert go_on.wait(10)
        return ask(limit)

    pace.stub.my_tasks = slow
    answers: list = []
    threads = [threading.Thread(target=lambda: answers.append(pace.read())) for _ in range(2)]
    threads[0].start()
    assert inside.wait(10)
    threads[1].start()
    go_on.set()
    for thread in threads:
        thread.join(10)
    assert pace.stub.calls == 1
    assert answers[0] == answers[1]


def test_a_tracker_that_cannot_say_is_not_found():
    with pytest.raises(NotFound):
        Pace().service.read("ann", "stub", None, {}, 30)
