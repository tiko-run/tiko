from app.main import create_app
from tests.jira_cloud_fake import FakeJiraCloud, basic
from tests.jira_fake import FakeJira, issue
from tests.trackers.bench import SECRET, Bench, Login

T_ANN = "-".join(["ann", "jira", "token", "for", "tests"])
T_BOB = "-".join(["bob", "jira", "token", "for", "tests"])
START = "customfield_10015"
TEAM = "customfield_10050"
FIELDS = [
    {
        "id": START,
        "name": "Start date",
        "custom": True,
        "schema": {"type": "date", "custom": "x:datepicker"},
    },
    {
        "id": TEAM,
        "name": "Squad",
        "custom": True,
        "schema": {"type": "option", "custom": "x:select"},
    },
]


def named(key: str, summary: str, **fields) -> dict:
    found = issue(key)
    found["fields"] |= {"summary": summary} | fields
    return found


def site() -> dict[str, dict]:
    blocks = {"id": "10000", "name": "Blocks", "inward": "is blocked by", "outward": "blocks"}
    rich = {
        START: "2026-11-02",
        "duedate": "2026-11-20",
        TEAM: {"value": "Payments"},
        "labels": ["web", "urgent"],
        "issuelinks": [{"type": blocks, "outwardIssue": {"key": "DEV-5"}}],
    }
    issues = [
        named("DEV-1", "Plain task"),
        named("DEV-2", "Rich task", **rich),
        named("DEV-3", SECRET, parent={"key": "DEV-2"}),
        named("DEV-4", "Child task", parent={"key": "DEV-2"}),
        named("DEV-5", "Linked task"),
    ]
    return {found["key"]: found for found in issues}


SEEN_BY_BOB = {"DEV-1", "DEV-2", "DEV-4", "DEV-5"}


class JiraDcBench(Bench):
    id = "jira-dc"
    source = "jira"
    codes = "jira"
    address = "https://jira.example.com"
    hosts = {"jira.example.com"}
    reads = [
        ("GET", r"/rest/api/2/(serverInfo|field|myself)"),
        ("GET", r"/rest/api/2/(issue|project)/[A-Z0-9-]+"),
        ("POST", r"/rest/api/2/search"),
    ]
    ann_login = Login(T_ANN, f"Bearer {T_ANN}")
    bob_login = Login(T_BOB, f"Bearer {T_BOB}")
    task, rich, missing, private = "DEV-1", "DEV-2", "DEV-404", "DEV-3"
    under, linked = {"DEV-3", "DEV-4"}, {"DEV-5"}
    # The cards keep what they last showed.
    revoked = ("jira_unauthorized", {})
    connect_hint = "token"
    bad_query = "bad query"
    bare = "DEV-2"
    shows = {
        "assignee_name": "Alex Rivera",
        "priority_name": "High",
        "start": "2026-11-02",
        "start_field": START,
        "due": "2026-11-20",
        "due_field": "duedate",
    }
    column = (TEAM, ["Payments"])
    fed = {"labels"}

    def make_fake(self) -> FakeJira:
        fake = FakeJira(site())
        fake.tokens = {T_ANN: set(fake.issues), T_BOB: SEEN_BY_BOB}
        return fake

    def make_app(self, transport, clock):
        self.answer = self.make_fake()
        self.answer.fields = FIELDS
        return create_app(self.settings(), jira_transport=transport, clock=clock)

    def set_up(self) -> None:
        body = {"provider": "jira", "jira": {"base_url": self.address}}
        assert self.ann.put("/api/settings", json=body).status_code == 200

    def change(self) -> dict[str, str]:
        self.answer.issues[self.task]["fields"]["summary"] = "Renamed"
        return {"summary": "Renamed"}


ANN_MAIL, BOB_MAIL = "ann@example.com", "bob@example.com"


class JiraCloudBench(JiraDcBench):
    id = "jira-cloud"
    address = "https://example.atlassian.net"
    hosts = {"example.atlassian.net"}
    reads = [
        ("GET", r"/rest/api/2/(serverInfo|field|myself)"),
        ("GET", r"/rest/api/2/(issue|project)/[A-Z0-9-]+"),
        ("POST", r"/rest/api/2/search/(jql|approximate-count)"),
        ("POST", r"/rest/api/3/(issue/bulkfetch|jql/parse)"),
    ]
    ann_login = Login(T_ANN, basic(ANN_MAIL, T_ANN), {"email": ANN_MAIL})
    bob_login = Login(T_BOB, basic(BOB_MAIL, T_BOB), {"email": BOB_MAIL})

    def make_fake(self) -> FakeJira:
        fake = FakeJiraCloud(site())
        fake.tokens = {self.ann_login.header: set(fake.issues), self.bob_login.header: SEEN_BY_BOB}
        return fake
