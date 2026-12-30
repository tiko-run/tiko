from app.main import create_app
from tests.github_fake import REPO, T_ANN, T_BOB, TOKEN, FakeGitHub, issue
from tests.trackers.bench import SECRET, Bench, Login

HIDDEN = "octo-org/secret"


class GitHubBench(Bench):
    """With the server's own token set: it opens the private repository too, so what guests and
    people without a token see rests on tiko alone."""

    id = source = "github"
    hosts = {"api.github.com"}
    reads = [("GET", r"/(user|issues)"), ("GET", r"/repos/[^/]+/[^/]+(/issues(/\d+)?)?")]
    ann_login = Login(T_ANN, f"Bearer {T_ANN}")
    bob_login = Login(T_BOB, f"Bearer {T_BOB}")
    task, rich, missing, private = f"{REPO}#1", f"{REPO}#2", f"{REPO}#404", f"{HIDDEN}#7"
    revoked = (None, {task: "ok", private: "no_token"})
    connect_hint = "its repository is private"
    shows = {
        "assignee_name": "alex-rivera",
        "labels": [{"name": "bug", "color": "d73a4a"}],
        "due": "2026-11-20",
        "due_field": "milestone",
    }

    def make_app(self, transport, clock):
        fake = self.answer = FakeGitHub()
        fake.limit = fake.remaining = 5000
        fake.repos[REPO][2] = issue(
            2,
            title="Rich task",
            labels=[{"name": "bug", "color": "D73A4A"}],
            milestone={"due_on": "2026-11-20T08:00:00Z"},
        )
        fake.repos[HIDDEN] = {7: issue(7, HIDDEN, title=SECRET)}
        fake.private = {HIDDEN}
        fake.tokens = {T_ANN: {HIDDEN}}
        mine = [fake.repos[REPO][1], fake.repos[REPO][2]]
        fake.assigned = {
            T_ANN: [*mine, fake.repos[HIDDEN][7]],
            T_BOB: mine,
            TOKEN: [fake.repos[HIDDEN][7]],
        }
        return create_app(
            self.settings(github_token=TOKEN), github_transport=transport, clock=clock
        )

    def logins(self) -> list[Login]:
        return [*super().logins(), Login(TOKEN, f"Bearer {TOKEN}")]

    def change(self) -> dict[str, str]:
        self.answer.repos[REPO][1] |= {"title": "Renamed", "updated_at": "2026-10-02T09:00:00Z"}
        return {"summary": "Renamed"}
