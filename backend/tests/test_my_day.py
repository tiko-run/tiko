"""Settings of My day (spec 071, contracts/my-day.md)."""

import json
import threading

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.day import MAX_BYTES, MAX_WIDGETS
from app.main import create_app
from tests.conftest import query_on, signed_in
from tests.test_membership import remove
from tests.test_people import invite, join

DAY = "/api/me/day"


@pytest.fixture
def app():
    return create_app(Settings(db_path=":memory:"))


@pytest.fixture
def admin(app) -> TestClient:
    return signed_in(app)


def change(client: TestClient, widgets: dict):
    return client.patch(DAY, json={"widgets": widgets})


def kept(client: TestClient) -> dict:
    return client.get(DAY).json()["widgets"]


def test_settings_are_kept_widget_by_widget(admin):
    assert kept(admin) == {}
    calendar = {"view": "month", "off": ["jira:ABC"], "later": {"unknown": [1, None, True]}}
    assert change(admin, {"calendar": calendar}).json() == {"widgets": {"calendar": calendar}}
    change(admin, {"some-day": {"team": "Web"}})
    assert kept(admin) == {"calendar": calendar, "some-day": {"team": "Web"}}
    # The whole of one widget is replaced, and nothing of the other.
    change(admin, {"calendar": {"view": "week"}})
    assert kept(admin) == {"calendar": {"view": "week"}, "some-day": {"team": "Web"}}
    change(admin, {"calendar": None})
    assert kept(admin) == {"some-day": {"team": "Web"}}


def test_two_changes_at_once_both_count(app, admin):
    clients = [admin, *(TestClient(app, cookies=admin.cookies) for _ in range(5))]
    start = threading.Barrier(len(clients))

    def run(n: int) -> None:
        start.wait()
        change(clients[n], {f"w{n}": {"n": n}})

    threads = [threading.Thread(target=run, args=(n,)) for n in range(len(clients))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(20)
    assert kept(admin) == {f"w{n}": {"n": n} for n in range(len(clients))}


@pytest.mark.parametrize(
    "widgets",
    [
        {"Calendar": {}},
        {"": {}},
        {"1a": {}},
        {"a\n": {}},
        {"a" * 41: {}},
        {"calendar": "week"},
        {"calendar": {"text": "a\0b"}},
        {"calendar": {"a\0b": 1}},
        {"calendar": {"deep": [{"text": "\0"}]}},
        {"calendar": {"text": "я" * (MAX_BYTES // 2)}},
        {f"w{n}": {} for n in range(MAX_WIDGETS + 1)},
    ],
)
def test_what_cannot_be_kept_is_refused(admin, widgets):
    change(admin, {"calendar": {"view": "week"}})
    assert change(admin, widgets).status_code == 422
    assert kept(admin) == {"calendar": {"view": "week"}}


@pytest.mark.parametrize("value", ["NaN", "Infinity", '"\\ud800"'])
def test_json_a_database_cannot_hold_is_refused(admin, value):
    body = f'{{"widgets": {{"calendar": {{"x": {value}}}}}}}'
    headers = {"content-type": "application/json"}
    assert admin.patch(DAY, content=body, headers=headers).status_code == 422


def test_the_limit_is_on_everything_kept(admin):
    half = {"text": "a" * (MAX_BYTES // 2)}
    assert change(admin, {"one": half}).status_code == 200
    assert change(admin, {"two": half}).status_code == 422
    assert set(kept(admin)) == {"one"}
    # Room is made in the same change.
    assert change(admin, {"one": None, "two": half}).status_code == 200


def test_settings_are_the_persons_own_and_go_with_the_membership(app, admin):
    ann = join(app, invite(admin))
    change(admin, {"calendar": {"view": "year"}})
    change(ann, {"calendar": {"view": "day"}})
    assert kept(admin) == {"calendar": {"view": "year"}}
    assert kept(ann) == {"calendar": {"view": "day"}}
    remove(admin, "ann")
    assert ann.get(DAY).status_code == 403
    rows = query_on(app.state.boards._db, "SELECT widgets FROM person_day")
    assert [json.loads(row[0]) for row in rows] == [{"calendar": {"view": "year"}}]


def test_a_session_is_needed(app):
    nobody = TestClient(app)
    assert nobody.get(DAY).status_code == 401
    assert change(nobody, {"calendar": {}}).status_code == 401
