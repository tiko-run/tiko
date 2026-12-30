import json

from app.main import create_app
from tests.linear_fake import KEY, FakeLinear, issue
from tests.trackers.bench import SECRET, Bench, Login

K_BOB = "_".join(["lin", "api", "bob", "key", "for", "tests"])
PARENT = {"identifier": "ENG-2", "title": "Rich task"}


class LinearBench(Bench):
    id = source = "linear"
    hosts = {"api.linear.app"}
    reads = [("POST", "/graphql")]
    ann_login = Login(KEY, KEY)
    bob_login = Login(K_BOB, K_BOB)
    task, rich, missing, private = "acme/ENG-1", "acme/ENG-2", "acme/ENG-404", "acme/ENG-3"
    under = {"acme/ENG-3", "acme/ENG-4"}
    # The cards keep what they last showed.
    revoked = ("linear_rejected", {})
    bad_query = "summary ~"
    bare = "ENG-2"
    shows = {
        "assignee_name": "Alex Rivera",
        "priority_name": "High",
        "labels": [{"name": "bug", "color": "d73a4a"}],
        "due": "2026-11-20",
        "due_field": "dueDate",
    }
    fed = {"links"}

    def make_app(self, transport, clock):
        fake = self.answer = FakeLinear()
        relation = {"type": "blocks", "relatedIssue": issue("ENG-5", title="Linked task")}
        issues = [
            issue("ENG-1", title="Plain task"),
            issue(
                "ENG-2",
                title="Rich task",
                dueDate="2026-11-20",
                labels={"nodes": [{"name": "bug", "color": "#d73a4a"}]},
                relations={"nodes": [relation]},
            ),
            issue("ENG-3", title=SECRET, parent=PARENT),
            issue("ENG-4", title="Child task", parent=PARENT),
            issue("ENG-5", title="Linked task"),
        ]
        fake.issues = {found["identifier"]: found for found in issues}
        fake.keys = {KEY, K_BOB}
        fake.visible = {K_BOB: set(fake.issues) - {"ENG-3"}}
        return create_app(self.settings(), linear_transport=transport, clock=clock)

    def change(self) -> dict[str, str]:
        self.answer.issues["ENG-1"]["title"] = "Renamed"
        return {"summary": "Renamed"}

    def check_requests(self) -> None:
        super().check_requests()
        # Reads and writes share one address.
        assert not [r for r in self.requests if "mutation" in json.loads(r.content)["query"]]
