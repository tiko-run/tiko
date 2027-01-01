"""Made-up Linear GraphQL answers for httpx.MockTransport."""

import json
import re

import httpx

# Obviously fake, assembled so secret scanners do not flag it.
KEY = "_".join(["lin", "api", "fake", "key", "for", "tests"])
WORKSPACE = "acme"


def issue(identifier: str, **fields) -> dict:
    return {
        "id": f"uuid-{identifier}",
        "identifier": identifier,
        "title": f"Title of {identifier}",
        "url": f"https://linear.app/{WORKSPACE}/issue/{identifier}/title-of-it",
        "updatedAt": "2026-11-01T10:00:00.000Z",
        "priority": 2,
        "priorityLabel": "High",
        "dueDate": None,
        "estimate": None,
        "state": {"name": "In Progress", "type": "started"},
        "assignee": {"name": "Alex Rivera"},
        "project": None,
        "cycle": None,
        "parent": None,
        "labels": {"nodes": []},
    } | fields


def asked(issue: dict, query: str) -> dict:
    """The issue with only the fields the query selects, nested ones too, as GraphQL answers."""
    return _pick(issue, selected(query))


def _pick(value, fields: dict):
    if isinstance(value, list):
        return [_pick(item, fields) for item in value]
    if not isinstance(value, dict):
        return value
    return {name: _pick(value[name], inner) for name, inner in fields.items() if name in value}


def selected(query: str) -> dict:
    """The fields selected on the issue, each with those selected inside it."""
    bare = re.sub(r"\([^()]*\)", "", query)
    start = re.search(r"\bissues?\s*\{(\s*nodes\s*\{)?", bare)
    fields: dict = {}
    open_blocks, last = [fields], fields
    for token in re.findall(r"\w+|[{}]", bare[start.end() :] if start else ""):
        if token == "{":
            open_blocks.append(last)
        elif token == "}":
            open_blocks.pop()
            if not open_blocks:
                break
        else:
            last = open_blocks[-1].setdefault(token, {})
    return fields


class FakeLinear:
    """Answers the queries tiko sends for one workspace, to requests with `keys`."""

    def __init__(self) -> None:
        self.issues: dict[str, dict] = {"ENG-1": issue("ENG-1"), "ENG-2": issue("ENG-2")}
        # An old identifier of an issue that moved to another team: Linear still opens it.
        self.moved: dict[str, str] = {}
        self.keys = {KEY}
        # The issues a key sees when it does not see them all.
        self.visible: dict[str, set[str]] = {}
        self.headers: dict[str, str] = {}
        self.status: int | None = None
        self.requests: list[httpx.Request] = []
        # Saved views by slug id, with the identifiers they show.
        self.views: dict[str, list[str]] = {}
        # Answer every search as Linear does a value it refuses.
        self.reject_filter = False
        # The filters searches sent, newest last.
        self.filters: list[dict] = []
        # The person's team keys, answered a page of `team_page` at a time.
        self.teams = ["ENG"]
        self.team_page = 250

    def _page(self, ids: list[str], variables: dict, issues: dict[str, dict]) -> dict:
        first = variables.get("first") or 50
        title = (variables.get("filter") or {}).get("title") or {}
        words = title.get("containsIgnoreCase", "").lower()
        nodes = [issues[i] for i in ids if i in issues and words in self.issues[i]["title"].lower()]
        return {"nodes": nodes[:first], "pageInfo": {"hasNextPage": len(nodes) > first}}

    def _mine(self, variables: dict, issues: dict[str, dict]) -> dict:
        """Open issues of the person, by due date; the cursor is where the next page starts."""
        wanted = variables["filter"]["and"]
        assert {"assignee": {"isMe": {"eq": True}}} in wanted
        [closed] = [w["state"]["type"]["nin"] for w in wanted if "state" in w]
        mine = [
            i
            for i in issues
            if self.issues[i]["assignee"] == {"name": "Alex Rivera"}
            and self.issues[i]["state"]["type"] not in closed
        ]
        mine.sort(key=lambda i: self.issues[i]["dueDate"] or "9999")
        start = int(variables.get("after") or 0)
        end = start + variables["first"]
        info = {"hasNextPage": end < len(mine), "endCursor": str(end)}
        return {"nodes": [issues[i] for i in mine[start:end]], "pageInfo": info}

    def _answer(self, body: dict, status: int = 200) -> httpx.Response:
        return httpx.Response(status, json=body, headers=self.headers)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.status:
            return httpx.Response(self.status, json={"errors": [{"message": "down"}]})
        if request.headers.get("authorization") not in self.keys:
            error = {
                "message": "Authentication required",
                "extensions": {"code": "AUTHENTICATION_ERROR"},
            }
            return httpx.Response(401, json={"errors": [error]})
        body = json.loads(request.content)
        query, variables = body["query"], body.get("variables") or {}
        sees = self.visible.get(request.headers["authorization"], set(self.issues))
        issues = {i: asked(found, query) for i, found in self.issues.items() if i in sees}
        if "viewer" in query:
            org = {"name": "Acme", "urlKey": WORKSPACE, "previousUrlKeys": ["acme-old"]}
            return self._answer({"data": {"viewer": {"name": "Ada Lovelace"}, "organization": org}})
        if "teams(" in query:
            start = int(variables.get("after") or 0)
            page = self.teams[start : start + self.team_page]
            more = start + self.team_page < len(self.teams)
            info = {"hasNextPage": more, "endCursor": str(start + self.team_page) if more else None}
            nodes = [{"key": k} for k in page]
            return self._answer({"data": {"teams": {"nodes": nodes, "pageInfo": info}}})
        if "customView(" in query:
            ids = self.views.get(variables["id"])
            if ids is None:
                error = {
                    "message": "Entity not found: CustomView",
                    "extensions": {"code": "INPUT_ERROR"},
                }
                return self._answer({"errors": [error], "data": None})
            return self._answer(
                {"data": {"customView": {"issues": self._page(ids, variables, issues)}}}
            )
        if "sort: [{dueDate: {order: Ascending, nulls: last}}]" in query:
            return self._answer({"data": {"issues": self._mine(variables, issues)}})
        if "filter: $filter" in query:
            self.filters.append(variables["filter"])
            if self.reject_filter:
                error = {
                    "message": "Argument Validation Error",
                    "extensions": {"code": "INVALID_INPUT"},
                }
                return self._answer({"errors": [error], "data": None})
            return self._answer({"data": {"issues": self._page(list(issues), variables, issues)}})
        if "workflowStates(" in query or "projects(" in query or "issueLabels(" in query:
            names = {
                "workflowStates": ["In Progress", "In Review"],
                "projects": ["Billing"],
                "issueLabels": ["bug", "Backend"],
            }
            name = next(n for n in names if f"{n}(" in query)
            found = [
                {"name": v} for v in names[name] if variables.get("p", "").lower() in v.lower()
            ]
            return self._answer({"data": {name: {"nodes": found}}})
        if "users(" in query:
            return self._answer({"data": {"users": {"nodes": [{"name": "Ada Lovelace"}]}}})
        if "cycles(" in query:
            nodes = [{"number": 12, "name": "Cycle 12"}, {"number": 13, "name": None}]
            return self._answer({"data": {"cycles": {"nodes": nodes}}})
        if "issues(" in query and "parent: {id:" in query:
            wanted = set(variables["ids"])
            found = [
                i
                for name, i in issues.items()
                if (self.issues[name].get("parent") or {}).get("identifier") in wanted
            ]
            # The cursor is just where the next page starts.
            start = int(variables.get("after") or 0)
            end = start + variables["first"]
            info = {"hasNextPage": end < len(found), "endCursor": str(end)}
            page = {"nodes": found[start:end], "pageInfo": info}
            return self._answer({"data": {"issues": page}})
        if "issues(" in query:
            found = [issues[i] for i in variables["ids"] if i in issues]
            return self._answer({"data": {"issues": {"nodes": found}}})
        wanted = self.moved.get(variables["id"], variables["id"])
        if wanted in issues:
            return self._answer({"data": {"issue": issues[wanted]}})
        error = {
            "message": "Entity not found: Issue",
            "extensions": {"code": "INPUT_ERROR", "statusCode": 400},
        }
        return self._answer({"errors": [error], "data": None})
