import base64

import httpx

from app.main import create_app
from tests.caldav_fake import HOST, FakeCalDav, resolver, todo
from tests.trackers.bench import SECRET, Bench, Login

P_ANN = "-".join(["ann", "fake", "app", "password"])
P_BOB = "-".join(["bob", "fake", "app", "password"])


def login(user: str, password: str) -> Login:
    pair = base64.b64encode(f"{user}:{password}".encode()).decode()
    body = {"address": HOST, "username": user, "password": password}
    return Login(password, f"Basic {pair}", body)


class CalDavBench(Bench):
    id = source = "caldav"
    # Requests go to the checked IP address; the name is in the Host header.
    hosts = {HOST}
    reads = [("PROPFIND", r"/.*"), ("REPORT", r"/remote\.php/dav/calendars/.*")]
    ann_login, bob_login = login("ann", P_ANN), login("bob", P_BOB)
    task, rich, missing, private = "task-1", "task-2", "task-404", "task-3"
    revoked = (None, {task: "no_token", private: "no_token"})
    finds, finds_private, finds_nothing, finds_many = "Rich", SECRET, "Nothing like it", "task"
    shows = {
        "priority_name": "High",
        "labels": [{"name": "home", "color": ""}],
        "start": "2026-11-02",
        "start_field": "DTSTART",
        "due": "2026-11-20",
        "due_field": "DUE",
    }
    fed = {"assignee"}

    def make_app(self, transport, clock):
        ann, bob = FakeCalDav("ann"), FakeCalDav("bob")
        ann.password, bob.password = P_ANN, P_BOB
        rich = [
            "PRIORITY:1",
            "CATEGORIES:home",
            "DTSTART;VALUE=DATE:20261102",
            "DUE;VALUE=DATE:20261120",
            "ATTENDEE;CN=Alex Rivera:mailto:alex@example.com",
        ]
        ann.lists["personal"].items = {
            "a1.ics": todo("task-1", "Plain task"),
            "a2.ics": todo("task-2", "Rich task", *rich),
            "a3.ics": todo("task-3", SECRET),
        }
        bob.lists["personal"].items = {"b1.ics": todo("bob-1", "Another task")}
        self.accounts = {self.ann_login.header: ann, self.bob_login.header: bob}
        return create_app(
            self.settings(), caldav_transport=transport, caldav_resolver=resolver(), clock=clock
        )

    def answer(self, request: httpx.Request) -> httpx.Response:
        return self.accounts[request.headers["authorization"]](request)

    def connect(self, client, login) -> None:
        saved = client.put("/api/me/caldav", json=login.body)
        assert saved.status_code == 200, saved.json()

    def disconnect(self, client) -> None:
        assert client.delete("/api/me/caldav").status_code == 204

    def resolve(self, client, key):
        # Nobody types a task's id, so no route looks one up: the reader is asked itself.
        return self.put(client, lambda p: {"task": p.resolve(key).model_dump(mode="json")})

    def find(self, client, query, limit=50):
        return client.post("/api/tasks/caldav", json={"query": query, "limit": limit})

    def change(self) -> dict[str, str]:
        ann = self.accounts[self.ann_login.header]
        ann.put("personal", "a1.ics", todo("task-1", "Renamed"))
        return {"summary": "Renamed"}
