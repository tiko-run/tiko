import httpx

from app.main import create_app
from tests.trackers.bench import Bench


class OwnBench(Bench):
    """tiko's own tasks: no API, no credentials, and the only tracker that is written to."""

    id = source = "tiko"
    missing = "f" * 32
    finds, finds_nothing, finds_many = "rich", "Nothing like it", "task"
    bare = "TIKO-2"
    shows = {
        "assignee_name": "Admin",
        "priority_name": "High",
        "start": "2026-11-02",
        "start_field": "start",
        "due": "2026-11-20",
        "due_field": "due",
    }

    def make_app(self, transport, clock):
        return create_app(self.settings(), clock=clock)

    def answer(self, request: httpx.Request) -> httpx.Response:
        raise AssertionError("tiko's own tasks ask nobody")

    def set_up(self) -> None:
        me = self.ann.get("/api/auth/status").json()["me"]["id"]
        self.task = self.make("Plain task", assignee_id=me)
        self.rich = self.make(
            "Rich task", assignee_id=me, priority="high", start="2026-11-02", due="2026-11-20"
        )
        child = self.make("Child task", parent=self.rich, status="done")
        self.mine, self.under = {self.task, self.rich}, {child}

    def make(self, title: str, **fields) -> str:
        made = self.ann.post("/api/tasks/create", json={"source": "tiko", "title": title})
        assert made.status_code == 201, made.json()
        key = made.json()["task"]["key"]
        if fields:
            self.write(key, **fields)
        return key

    def write(self, key: str, **fields) -> dict:
        body = {"source": "tiko", "key": key, "change": fields}
        changed = self.ann.patch("/api/tasks/change", json=body)
        assert changed.status_code == 200, changed.json()
        return changed.json()

    def find(self, client, query, limit=50):
        body = {"source": "tiko", "query": query, "done": True, "limit": limit}
        return client.post("/api/tasks/find", json=body)

    def change(self) -> dict[str, str]:
        self.write(self.task, title="Renamed")
        return {"summary": "Renamed"}
