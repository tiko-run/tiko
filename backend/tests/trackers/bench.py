"""The test setup of one tracker: the app on top of the tracker's fake API (spec 073)."""

import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, ClassVar

import httpx
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app.api import deps
from app.config import Settings
from app.domain.ports import TaskProvider
from tests.conftest import signed_in
from tests.test_people import invite, join

LONG = "long-enough-password"
# In the title of the task only Ann may read.
SECRET = "Secret plans"
# Past every reader's wait between two reads, and well under the hour an idle reader is kept.
SETTLE_S = 120


@dataclass(frozen=True)
class Login:
    """What a person connects."""

    secret: str
    # The Authorization header the tracker gets for it.
    header: str
    body: dict = field(default_factory=dict)


class LogLines(logging.Handler):
    """The log as it was written: a secret is masked only from when the app knows it."""

    def __init__(self, formatter: logging.Formatter) -> None:
        super().__init__()
        self.setFormatter(formatter)
        self.lines: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(self.format(record))


class Bench:
    """One tracker with an agreed set of tasks. Ann reads all of them, Bob not the private one,
    Carl connected nothing."""

    id: ClassVar[str]
    source: ClassVar[str]
    # Where a credential may go, by the Host header.
    hosts: ClassVar[set[str]] = set()
    # Every call that reads: method and path. A new one is a decision: see `check_requests`.
    reads: ClassVar[list[tuple[str, str]]] = []
    ann_login: ClassVar[Login | None] = None
    bob_login: ClassVar[Login | None] = None

    # Keys of the agreed tasks. `rich` has data for everything the tracker offers.
    task: ClassVar[str]
    rich: ClassVar[str]
    missing: ClassVar[str]
    private: ClassVar[str | None] = None
    # The rich task's own: the tasks under it and linked to it, where the sheet says Works.
    under: ClassVar[set[str]] = set()
    linked: ClassVar[set[str]] = set()

    # The task whose own fields are compared with `shows`, when it is not the rich one.
    detailed: ClassVar[str | None] = None

    # Error codes start with this: `jira_rate_limited`.
    codes: ClassVar[str] = "tracker"
    # After the credential is revoked: the error of the refresh, and each task's state in it.
    revoked: ClassVar[tuple[str | None, dict[str, str]]] = (None, {})
    # What a person without a credential is told when they open the private task.
    connect_hint: ClassVar[str] = "Settings → Connections"

    # Queries that find the rich task, the private one, nothing, and more than one task.
    finds: ClassVar[str] = 'summary ~ "Rich"'
    finds_private: ClassVar[str] = f'summary ~ "{SECRET}"'
    finds_nothing: ClassVar[str] = 'summary ~ "Nothing like it"'
    finds_many: ClassVar[str] = 'summary ~ "task"'
    bad_query: ClassVar[str | None] = None
    # The rich task's bare key.
    bare: ClassVar[str | None] = None
    # What the detailed task shows, by the name of a `Task` field.
    shows: ClassVar[dict[str, Any]] = {}
    # A field offered as a Gantt column, and the rich task's value.
    column: ClassVar[tuple[str, list[str]] | None] = None
    # Tasks My day shows Ann; the rich and the private one when not given.
    mine: ClassVar[set[str] | None] = None

    # Capabilities the sheet does not claim though the rich task carries their data.
    fed: ClassVar[set[str]] = set()

    def __init__(self) -> None:
        self.now = time.time()
        self.requests: list[httpx.Request] = []
        self.responses: list[httpx.Response] = []
        # Switches: an error status for every request, no network, Authorization headers refused.
        self.fails: int | None = None
        self.offline = False
        self.refused: set[str] = set()
        self._asking: Callable[[TaskProvider], Any] | None = None
        self.app = self.make_app(httpx.MockTransport(self._handle), lambda: self.now)
        # The app sets up logging anew, which drops the handlers of pytest.
        root = logging.getLogger()
        self.log = LogLines(root.handlers[0].formatter)
        root.addHandler(self.log)
        root.setLevel(logging.DEBUG)

        @self.app.get("/api/tasks/bench")
        def bench(request: Request) -> dict:
            self._answer = self._asking(deps.providers(request)[self.source])
            return self._answer if isinstance(self._answer, dict) else {}

        self.ann = self._watched(signed_in(self.app))
        self.set_up()
        if self.ann_login:
            self.connect(self.ann, self.ann_login)

    # What each tracker says for itself.

    def make_app(self, transport: httpx.MockTransport, clock: Callable[[], float]) -> FastAPI:
        raise NotImplementedError

    def set_up(self) -> None:
        """Settings of the instance the tracker needs."""

    def answer(self, request: httpx.Request) -> httpx.Response:
        """The tracker's fake API."""
        raise NotImplementedError

    def connect(self, client: TestClient, login: Login) -> None:
        body = {"token": login.secret, "source": self.source} | login.body
        saved = client.put("/api/me/tracker", json=body)
        assert saved.status_code == 200, saved.json()

    def disconnect(self, client: TestClient) -> None:
        gone = client.delete("/api/me/tracker", params={"source": self.source})
        assert gone.status_code == 204

    def change(self) -> dict[str, str]:
        """Changes the ordinary task in the tracker; what a card must then show."""
        raise NotImplementedError

    # People.

    def _watched(self, client: TestClient) -> TestClient:
        client.event_hooks["response"].append(self.responses.append)
        return client

    def person(self, name: str, login: Login | None = None) -> TestClient:
        client = self._watched(join(self.app, invite(self.ann), name))
        if login:
            self.connect(client, login)
        return client

    def bob(self) -> TestClient:
        return self.person("bob", self.bob_login)

    def carl(self) -> TestClient:
        return self.person("carl")

    # What people do.

    def settings(self, **more: Any) -> Settings:
        return Settings(db_path=":memory:", tiko_secret_key="test-secret-key", **more)

    def settle(self) -> None:
        """Moves the clock until the reader may ask the tracker again."""
        self.now += SETTLE_S

    def ref(self, key: str) -> str:
        return f"{self.source}:{key}"

    def resolve(self, client: TestClient, key: str) -> httpx.Response:
        return client.post("/api/tasks/resolve", json={"ref": key, "source": self.source})

    def board(self, *keys: str) -> str:
        """Ann's board with these tasks, open to everyone in the workspace."""
        board_id = self.ann.post("/api/boards", json={"name": "Bench"}).json()["id"]
        nodes = [
            {
                "id": f"n{i}",
                "type": "task_card",
                "position": {"x": 0, "y": 200 * i},
                "data": {"key": key, "source": self.source},
            }
            for i, key in enumerate(keys)
        ]
        doc = {"nodes": nodes, "edges": []}
        saved = self.ann.put(f"/api/boards/{board_id}", json={"version": 1, "doc": doc})
        assert saved.status_code == 200, saved.json()
        shared = self.ann.put(f"/api/boards/{board_id}/everyone", json={"role": "viewer"})
        assert shared.is_success
        return board_id

    def refresh(self, client: TestClient, board_id: str) -> tuple[dict[str, dict], dict]:
        """The board's tasks by key and the tracker's sync status."""
        response = client.post(f"/api/boards/{board_id}/refresh")
        assert response.status_code == 200, response.json()
        body = response.json()
        tasks = {t["key"]: t for t in body["tasks"].values() if t["source"] == self.source}
        return tasks, next(s for s in body["sources"] if s["id"] == self.source)

    def find(self, client: TestClient, query: str, limit: int = 50) -> httpx.Response:
        body = {"jql": query, "limit": limit, "source": self.source}
        return client.post("/api/tasks/search", json=body)

    def related(self, client: TestClient) -> httpx.Response:
        """What sits under the rich task and is linked to it."""
        tasks = [{"key": self.rich, "source": self.source}]
        return client.post("/api/tasks/relations", json={"tasks": tasks, "links": True})

    def my_tasks(self, client: TestClient) -> httpx.Response:
        return client.get(f"/api/me/tasks/{self.source}")

    def my_state(self, client: TestClient) -> str:
        """Whether My day may ask the tracker for this person."""
        listed = client.get("/api/me/tasks").json()["sources"]
        return next(s["state"] for s in listed if s["id"] == self.source)

    def guest(self, board_id: str) -> tuple[httpx.Response, httpx.Response]:
        """The board opened and refreshed by its public link."""
        shared = self.ann.put(f"/api/boards/{board_id}/public", json={"public": True}).json()
        client = self._watched(TestClient(self.app))
        link = f"/api/public/{shared['public_token']}"
        opened, refreshed = client.get(link), client.post(f"{link}/refresh")
        assert (opened.status_code, refreshed.status_code) == (200, 200)
        return opened, refreshed

    def ask(self, question: Callable[[TaskProvider], Any]) -> Any:
        """Asks the provider Ann's requests get, with every wrapper around it."""
        response = self.put(self.ann, question)
        assert response.status_code == 200, response.json()
        return self._answer

    def put(self, client: TestClient, question: Callable[[TaskProvider], Any]) -> httpx.Response:
        """The same as a request of any person, errors answered as the app answers them."""
        self._asking = question
        return client.get("/api/tasks/bench")

    # The tracker's side.

    def _handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.offline:
            raise httpx.ConnectError("no network")
        header = request.headers.get("authorization", "")
        if self.fails:
            # Some servers repeat the request in their error page.
            told = {"message": header, "errorMessages": [header], "errors": [{"message": header}]}
            return httpx.Response(self.fails, json=told, headers={"retry-after": "42"})
        if header in self.refused:
            return httpx.Response(401, json={"message": "Bad credentials"})
        return self.answer(request)

    def logins(self) -> list[Login]:
        return [login for login in (self.ann_login, self.bob_login) if login]

    def check_requests(self) -> None:
        """Nothing was written to the tracker, and no credential went elsewhere."""
        for request in self.requests:
            assert request.headers["host"] in self.hosts, f"asked {request.url}"
            path = request.url.path
            known = any(m == request.method and re.fullmatch(p, path) for m, p in self.reads)
            assert known, (
                f"{request.method} {path} is new. If it only reads, add it to `reads` of the"
                f" {self.id} bench and see whether the tracker's sheet in domain/sources.py still"
                " tells the truth."
            )

    def check_leaks(self) -> None:
        """No answer and no log line holds a credential, raw or as it was sent."""
        texts = [r.text for r in self.responses]
        texts += [value for r in self.responses for value in r.headers.values()]
        texts += self.log.lines
        # Nor does the log keep what a person searched for or the title of a task.
        words = re.compile(r"\W+|%20".join(SECRET.split()))
        assert not [line for line in self.log.lines if words.search(line)], "a title is in the log"
        for login in self.logins():
            for secret in (login.secret, login.header.rpartition(" ")[2]):
                assert not [t for t in texts if secret in t], "a credential got out"
