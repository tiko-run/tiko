from app.main import create_app
from tests.todoist_fake import PROJECT, SECTION, TOKEN, FakeTodoist, due, item, tid
from tests.trackers.bench import SECRET, Bench, Login

T_BOB = "-".join(["bob", "todoist", "token", "for", "tests"])


class TodoistBench(Bench):
    """Two accounts of their own: nothing of Ann's is Bob's to read."""

    id = source = "todoist"
    hosts = {"api.todoist.com"}
    reads = [
        ("GET", r"/api/v1/(user|projects|sections|tasks|tasks/filter)"),
        ("GET", r"/api/v1/tasks/[0-9A-Za-z]{16}"),
    ]
    ann_login = Login(TOKEN, f"Bearer {TOKEN}")
    bob_login = Login(T_BOB, f"Bearer {T_BOB}")
    task, rich, missing, private = tid(1), tid(2), tid(404), tid(3)
    # The cards keep what they last showed.
    revoked = ("todoist_rejected", {})
    finds, finds_private = "search: Rich", f"search: {SECRET}"
    finds_nothing, finds_many = "search: Nothing like it", "search: task"
    bad_query = "rich"
    shows = {
        "priority_name": "P1",
        "labels": [{"name": "home", "color": ""}],
        "start": "2026-11-02",
        "start_field": "due",
        "due": "2026-11-20",
        "due_field": "deadline",
    }

    def make_app(self, transport, clock):
        fake = self.answer = FakeTodoist()
        rich = item(
            2,
            "Rich task",
            section_id=SECTION,
            priority=4,
            labels=["home"],
            due=due("2026-11-02"),
            deadline={"date": "2026-11-20", "lang": "en"},
            responsible_uid="42",
        )
        items = [
            item(1, "Plain task"),
            rich,
            item(3, SECRET, parent_id=tid(2)),
            item(4, "Another task", project_id=PROJECT),
        ]
        fake.items = {i["id"]: i for i in items}
        fake.tokens = {TOKEN: {tid(1), tid(2), tid(3)}, T_BOB: {tid(4)}}
        return create_app(self.settings(), todoist_transport=transport, clock=clock)

    def resolve(self, client, key):
        # No route takes a bare id: people paste a link.
        link = f"https://app.todoist.com/app/task/some-name-{key}"
        return client.post("/api/tasks/resolve", json={"ref": link})

    def change(self) -> dict[str, str]:
        self.answer.items[tid(1)]["content"] = "Renamed"
        return {"summary": "Renamed"}
