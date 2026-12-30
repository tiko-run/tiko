"""Made-up Todoist answers for httpx.MockTransport, as a live account gave them in December 2026."""

import re

import httpx

# Obviously fake, assembled so secret scanners do not flag it.
TOKEN = "-".join(["fake", "todoist", "token", "for", "tests"])
PROJECT, SECTION = "6Project00000001", "6Section00000001"
MINE = "(assigned to: me | !shared)"
ME = "1"
_ID = re.compile(r"[2-9A-Za-z][0-9A-Za-z]{15}")


def tid(number: int) -> str:
    """A task id in Todoist's shape."""
    return f"6Task{number:011d}"


def item(number: int, content: str = "", **fields) -> dict:
    return {
        "id": tid(number),
        "user_id": "1",
        "project_id": PROJECT,
        "section_id": None,
        "parent_id": None,
        "responsible_uid": None,
        "labels": [],
        "deadline": None,
        "duration": None,
        "checked": False,
        "is_deleted": False,
        "completed_at": None,
        "updated_at": "2026-12-01T10:00:00.000000Z",
        "due": None,
        "priority": 1,
        "content": content or f"Task {number}",
        "description": "",
    } | fields


def due(day: str, zone: str | None = None, repeats: bool = False) -> dict:
    return {"date": day, "timezone": zone, "string": day, "lang": "en", "is_recurring": repeats}


class FakeTodoist:
    """Accounts by token, each with the tasks it sees. The list names open tasks of active
    projects only and refuses a whole request over one string that is not an id."""

    def __init__(self) -> None:
        self.items: dict[str, dict] = {i["id"]: i for i in (item(1), item(2))}
        self.tokens: dict[str, set[str] | None] = {TOKEN: None}
        self.archived: set[str] = set()
        self.shared: set[str] = set()
        # Ids the list refuses though they look right.
        self.not_ids: set[str] = set()
        # Single requests for these answer with a server error.
        self.broken: set[str] = set()
        self.projects = [{"id": PROJECT, "name": "Home"}]
        self.sections = [{"id": SECTION, "name": "Doing", "project_id": PROJECT}]
        self.requests: list[httpx.Request] = []

    def asked(self, path: str) -> list[httpx.Request]:
        return [r for r in self.requests if r.url.path == f"/api/v1{path}"]

    def singles(self) -> list[str]:
        found = [re.fullmatch(r"/api/v1/tasks/(\w{16})", r.url.path) for r in self.requests]
        return [m.group(1) for m in found if m]

    def _refuse(self, status: int, tag: str) -> httpx.Response:
        return httpx.Response(status, json={"error": tag, "error_tag": tag, "http_code": status})

    def _page(self, found: list[dict], params: httpx.QueryParams) -> httpx.Response:
        start, limit = int(params.get("cursor") or 0), int(params.get("limit") or 50)
        if limit > 200:
            return self._refuse(400, "INVALID_ARGUMENT_VALUE")
        after = str(start + limit) if len(found) > start + limit else None
        body = {"results": found[start : start + limit], "next_cursor": after}
        return httpx.Response(200, json=body)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if len(request.url.raw_path) > 4080:
            return httpx.Response(400, text="<html>Request Line is too large</html>")
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        if token not in self.tokens:
            return self._refuse(401, "UNAUTHORIZED")
        sees = self.tokens[token]
        items = {k: v for k, v in self.items.items() if sees is None or k in sees}
        listed = [i for k, i in items.items() if not i["checked"] and k not in self.archived]
        path, params = request.url.path.removeprefix("/api/v1"), request.url.params
        if path == "/user":
            # The live answer holds the token too.
            return httpx.Response(200, json={"full_name": "Ann Example", "token": token})
        if path == "/projects":
            return self._page(self.projects, params)
        if path == "/sections":
            return self._page(self.sections, params)
        if path == "/tasks":
            ids = params["ids"].split(",")
            if any(not _ID.fullmatch(i) or i in self.not_ids for i in ids):
                return self._refuse(400, "INVALID_ARGUMENT_VALUE")
            return self._page([i for i in listed if i["id"] in ids], params)
        if path == "/tasks/filter" and params["query"].startswith(MINE):
            dated = params["query"] == f"{MINE} & (!no date | !no deadline)"
            assert dated or params["query"] == f"{MINE} & no date & no deadline"
            mine = [
                i
                for i in listed
                if (i["responsible_uid"] == ME or i["project_id"] not in self.shared)
                and bool(i["due"] or i["deadline"]) == dated
            ]
            return self._page(mine, params)
        if path == "/tasks/filter":
            words = re.fullmatch(r"search: (.+)", params["query"])
            if "," in params["query"]:
                return self._page([], params)
            if params["query"] == "today":
                return self._page([i for i in listed if i["due"]], params)
            if not words:
                return self._refuse(400, "INVALID_SEARCH_QUERY")
            wanted = words.group(1).lower()
            return self._page([i for i in listed if wanted in i["content"].lower()], params)
        key = path.removeprefix("/tasks/")
        if key in self.broken:
            return httpx.Response(500, text="oops")
        if key in items:
            return httpx.Response(200, json=items[key])
        return self._refuse(404, "NOT_FOUND")
