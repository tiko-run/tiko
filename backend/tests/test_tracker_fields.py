"""Gantt columns from tracker fields (spec 061): what Jira offers, how values read, the API."""

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.tasks.jira_dc import JiraDcProvider, read_value
from app.config import Settings
from app.domain.settings import JiraCredentials
from app.main import create_app
from tests.conftest import signed_in
from tests.jira_fake import TOKEN, FakeJira, issue

BASE = "https://jira.example.com/jira"

SITE = [
    {
        "id": "customfield_1",
        "name": "Leading team",
        "custom": True,
        "schema": {
            "type": "option",
            "custom": "com.atlassian.jira.plugin.system.customfieldtypes:select",
        },
    },
    {
        "id": "customfield_2",
        "name": "Notes",
        "custom": True,
        "schema": {
            "type": "string",
            "custom": "com.atlassian.jira.plugin.system.customfieldtypes:textarea",
        },
    },
    {
        "id": "customfield_3",
        "name": "Launch",
        "custom": True,
        "schema": {
            "type": "date",
            "custom": "com.atlassian.jira.plugin.system.customfieldtypes:datepicker",
        },
    },
    {
        "id": "customfield_4",
        "name": "Sprint",
        "custom": True,
        "schema": {"type": "array", "custom": "com.pyxis.greenhopper.jira:gh-sprint"},
    },
    {
        "id": "customfield_5",
        "name": "Squad",
        "custom": True,
        "schema": {
            "type": "option",
            "custom": "com.atlassian.jira.plugin.system.customfieldtypes:select",
        },
        "scope": {"type": "PROJECT", "project": {"id": "10023"}},
    },
    {"id": "labels", "name": "Labels", "custom": False, "schema": {"type": "array"}},
    {"id": "status", "name": "Status", "custom": False, "schema": {"type": "status"}},
    {"id": "description", "name": "Description", "custom": False, "schema": {"type": "string"}},
]


@pytest.mark.parametrize(
    ("kind", "value", "items"),
    [
        ("option", {"value": "Payments"}, ["Payments"]),
        ("options", [{"value": "A"}, {"name": "Doe, John"}], ["A", "Doe, John"]),
        ("options", ["web", "api"], ["web", "api"]),
        ("cascade", {"value": "EU", "child": {"value": "DE"}}, ["EU / DE"]),
        ("user", [{"displayName": "Ann Lee"}], ["Ann Lee"]),
        ("number", 3.0, ["3"]),
        ("number", 2.5, ["2.5"]),
        ("date", "2026-12-01T10:00:00.000+0000", ["2026-12-01"]),
        ("text", "x" * 300, ["x" * 200]),
        ("sprint", [{"name": "S1", "state": "closed"}, {"name": "S2", "state": "active"}], ["S2"]),
        (
            "sprint",
            ["com.atlassian.greenhopper.service.sprint.Sprint@1[id=1,state=CLOSED,name=S9]"],
            ["S9"],
        ),
        ("team", {"title": "Core"}, ["Core"]),
        ("option", None, []),
    ],
)
def test_a_value_reads_as_text_items(kind, value, items):
    assert read_value(kind, value) == items


def provider(fake: FakeJira, wanted: list[str] | None = None) -> JiraDcProvider:
    creds = JiraCredentials(base_url=BASE, token=SecretStr(TOKEN))
    client = httpx.Client(transport=httpx.MockTransport(fake))
    return JiraDcProvider(lambda: creds, client, wanted=(lambda host: wanted or []))


def test_the_site_offers_only_short_fields():
    fake = FakeJira()
    fake.fields = SITE
    offered = {f.id: (f.type, f.project) for f in provider(fake).short_fields()}
    assert offered == {
        "customfield_1": ("option", None),
        "customfield_3": ("date", None),
        "customfield_4": ("sprint", None),
        "customfield_5": ("option", "10023"),
        "labels": ("options", None),
        "status": ("option", None),
    }


def test_every_read_asks_for_the_columns_fields_the_site_has():
    one = issue("DEV-1")
    one["fields"] |= {"customfield_1": {"value": "Payments"}, "labels": ["web"]}
    fake = FakeJira({"DEV-1": one, "DEV-2": issue("DEV-2")})
    fake.fields = SITE
    jira = provider(fake, ["customfield_1", "labels", "customfield_99"])
    task = jira.resolve("DEV-1")
    assert task.fields == {"customfield_1": ["Payments"], "labels": ["web"]}
    asked = fake.requests[-1].url.params["fields"].split(",")
    assert "customfield_1" in asked and "customfield_99" not in asked
    polled = {t.key: t.fields for t in jira.poll(["DEV-1", "DEV-2"])}
    assert polled["DEV-2"] == {"customfield_1": [], "labels": []}
    assert [t.fields for t in jira.search("project = DEV", 5).tasks][0]["labels"] == ["web"]


def test_a_status_column_reads_the_status_name():
    one = issue("DEV-1")
    one["fields"]["status"] = {"name": "In Review", "statusCategory": {"key": "indeterminate"}}
    fake = FakeJira({"DEV-1": one})
    fake.fields = SITE
    assert provider(fake, ["status"]).resolve("DEV-1").fields == {"status": ["In Review"]}


@pytest.fixture
def client() -> TestClient:
    admin = signed_in(create_app(Settings(db_path=":memory:")))
    admin.patch("/api/planning", json={"enabled": True})
    return admin


def test_a_demo_field_becomes_a_read_only_column(client: TestClient):
    sources = client.get("/api/planning/field-sources").json()
    assert sources[-1] == {"id": "demo", "name": "the demo tracker"}
    found = client.get("/api/planning/field-sources/demo/fields", params={"q": "quar"}).json()
    assert [f["id"] for f in found] == ["quarter"]
    field = client.post("/api/planning/fields/tracker", json={"source": "demo", "field": "quarter"})
    field = field.json()
    assert (field["kind"], field["type"], field["tracker_field"]) == (
        "tracker",
        "option",
        "quarter",
    )
    again = client.post("/api/planning/fields/tracker", json={"source": "demo", "field": "quarter"})
    assert again.status_code == 422
    # Team is seeded, so the demo's Team gets its source's name.
    team = client.post("/api/planning/fields/tracker", json={"source": "demo", "field": "team"})
    assert team.json()["name"] == "Team (the demo tracker)"
    missing = {"source": "demo", "field": "nope"}
    assert client.post("/api/planning/fields/tracker", json=missing).status_code == 404


def test_a_source_reads_at_most_twenty_fields(client: TestClient, monkeypatch):
    monkeypatch.setattr("app.domain.planning.MAX_TRACKER_FIELDS", 1)
    first = {"source": "demo", "field": "quarter"}
    assert client.post("/api/planning/fields/tracker", json=first).status_code == 200
    second = {"source": "demo", "field": "points"}
    refused = client.post("/api/planning/fields/tracker", json=second)
    assert refused.status_code == 422 and "at most 1" in refused.json()["error"]["message"]


def test_a_sprint_name_may_hold_a_comma():
    raw = (
        "com.atlassian.greenhopper.service.sprint.Sprint@1"
        "[id=12,state=ACTIVE,name=Sprint 12, API,startDate=x]"
    )
    assert read_value("sprint", [raw]) == ["Sprint 12, API"]


def test_names_stay_free_and_restore_keeps_the_cap(client: TestClient, monkeypatch):
    add = "/api/planning/fields/tracker"
    client.post("/api/planning/fields", json={"name": "Team (the demo tracker)"})
    team = client.post(add, json={"source": "demo", "field": "team"}).json()
    assert team["name"] == "Team (the demo tracker 2)"
    client.patch(f"/api/planning/fields/{team['id']}", json={"archived": True})
    monkeypatch.setattr("app.domain.planning.MAX_TRACKER_FIELDS", 1)
    assert client.post(add, json={"source": "demo", "field": "quarter"}).status_code == 200
    refused = client.patch(f"/api/planning/fields/{team['id']}", json={"archived": False})
    assert refused.status_code == 422 and "at most 1" in refused.json()["error"]["message"]


def test_a_rename_never_writes_back_old_options(client: TestClient):
    path = "/api/planning/fields"
    stage = client.post(path, json={"name": "Stage", "type": "list", "options": ["A"]}).json()
    assert (
        client.post(path, json={"name": "X", "type": "list", "options": ["a,b"]}).status_code == 422
    )
    client.patch(f"{path}/{stage['id']}", json={"options": ["A", "B"]})
    client.patch(f"{path}/{stage['id']}", json={"name": "Phase"})
    listed = {f["id"]: f for f in client.get("/api/planning").json()["fields"]}
    assert (listed[stage["id"]]["name"], listed[stage["id"]]["options"]) == ("Phase", ["A", "B"])
