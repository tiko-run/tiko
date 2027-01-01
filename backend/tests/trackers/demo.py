import httpx

from app.main import create_app
from tests.trackers.bench import Bench


class DemoBench(Bench):
    """The made-up tasks: no API, no credentials."""

    id = source = "demo"
    task, rich, missing = "DEMO-3", "DEMO-4", "DEMO-404"
    detailed = "DEMO-1"
    mine = {"DEMO-13", "DEMO-14", "DEMO-15", "DEMO-16", "DEMO-17"}
    under = {"DEMO-1", "DEMO-5", "DEMO-9"}
    linked = {"DEMO-2", "DEMO-6"}
    finds, finds_nothing, finds_many = '"DEMO-4"', '"nothing like it"', "project = DEMO"
    bad_query = 'summary ~ "open'
    bare = "DEMO-4"
    shows = {
        "assignee_name": "Alex Rivera",
        "priority_name": "High",
        "start_field": "startdate",
        "due_field": "duedate",
    }
    column = ("quarter", ["Q1"])

    def make_app(self, transport, clock):
        return create_app(self.settings(), clock=clock)

    def answer(self, request: httpx.Request) -> httpx.Response:
        raise AssertionError("the demo tasks ask nobody")

    def change(self) -> dict[str, str]:
        changed = self.ann.put(f"/api/demo/tasks/{self.task}/status", json={"status": "In Review"})
        assert changed.status_code == 200
        return {"status_name": "In Review"}
