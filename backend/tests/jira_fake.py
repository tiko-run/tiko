"""Made-up Jira DC responses for httpx.MockTransport."""

import json
import re

import httpx

_UNDER = re.compile(r"^(parent|cf\[(\d+)\]) in \(([^)]*)\)")
_KEYS = re.compile(r"^key in \(([^)]*)\)")
_WORDS = re.compile(r'^summary ~ "([^"]*)"')


def asked_keys(jql: str) -> list[str] | None:
    match = _KEYS.match(jql)
    return [k.strip() for k in match.group(1).split(",")] if match else None


def filtered(jql: str, issues: dict[str, dict]) -> list[dict]:
    """`key in (…)` matches those keys, `parent in (…)` and `cf[N] in (…)` by that field,
    `summary ~ "…"` the title; any other query matches all."""
    keys_asked = asked_keys(jql)
    if keys_asked is not None:
        return [issues[k] for k in keys_asked if k in issues]
    if words := _WORDS.match(jql):
        return [i for i in issues.values() if words.group(1) in i["fields"]["summary"]]
    if jql.startswith(_MINE):
        return mine(jql, issues)
    match = _UNDER.match(jql)
    if not match:
        return list(issues.values())
    keys = {k.strip() for k in match.group(3).split(",")}
    field = f"customfield_{match.group(2)}" if match.group(2) else "parent"

    def holds(found: dict) -> bool:
        value = found["fields"].get(field)
        if isinstance(value, dict):
            value = value.get("key") or (value.get("data") or {}).get("key")
        return value in keys

    return [found for found in issues.values() if holds(found)]


_MINE = "assignee = currentUser() AND statusCategory != Done AND duedate is "


def mine(jql: str, issues: dict[str, dict]) -> list[dict]:
    """Open issues of the person, with a due date or without."""
    dated = jql == f"{_MINE}not EMPTY ORDER BY duedate ASC"
    assert dated or jql == f"{_MINE}EMPTY ORDER BY updated DESC"
    found = [
        i["fields"] | {"issue": i}
        for i in issues.values()
        if i["fields"]["assignee"] == {"displayName": "Alex Rivera"}
        and i["fields"]["status"]["statusCategory"]["key"] != "done"
        and bool(i["fields"].get("duedate")) == dated
    ]
    return [f["issue"] for f in sorted(found, key=lambda f: f.get("duedate") or "")]


def asked(issues: list[dict], fields: list[str]) -> list[dict]:
    """The issues with only the fields a request names, as Jira answers."""
    return [i | {"fields": {k: v for k, v in i["fields"].items() if k in fields}} for i in issues]


# Obviously fake, assembled so secret scanners do not flag it.
TOKEN = "-".join(["fake", "pat", "for", "tests", "only"])


def issue(key: str, status: str = "In Progress", category: str = "indeterminate") -> dict:
    return {
        "key": key,
        "fields": {
            "summary": f"Summary of {key}",
            "status": {"name": status, "statusCategory": {"key": category}},
            "issuetype": {"name": "Bug"},
            "assignee": {"displayName": "Alex Rivera"},
            "priority": {"name": "High"},
            "updated": "2026-10-01T09:00:00.000+0000",
        },
    }


AUTOCOMPLETE = {
    "visibleFieldNames": [
        {"value": "status", "displayName": "status", "operators": ["=", "!=", "in"]},
        {"value": "cf[10020]", "displayName": "Sprint - cf[10020]", "operators": ["=", "in"]},
        {"displayName": "broken entry without a value"},
    ],
    "visibleFunctionNames": [{"value": "currentUser()"}, {"value": "currentUser()"}],
    "jqlReservedWords": ["and", "or"],
}


class FakeJira:
    """Serves known issues; `fail` forces a status code for every request."""

    def __init__(self, issues: dict[str, dict] | None = None, strict_only: bool = False) -> None:
        self.issues = issues or {"DEV-1": issue("DEV-1"), "DEV-2": issue("DEV-2", "Done", "done")}
        # Other tokens and the keys each may see, like people with different Jira permissions.
        self.tokens: dict[str, set[str]] = {}
        self.fail: int | None = None
        # Like a Jira that validates JQL even with validateQuery=false.
        self.strict_only = strict_only
        self.html = False
        # The most issues an admin allows in one answer.
        self.page_cap = 1000
        # The site's fields as GET /field lists them.
        self.fields: list[dict] = []
        self.requests: list[httpx.Request] = []
        # Project keys beyond those of the issues, as GET /project/{key} finds them.
        self.projects: set[str] = set()
        # Link types as GET /issueLinkType lists them.
        self.link_types: list[dict] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.fail:
            headers = {"retry-after": "42"} if self.fail == 429 else {}
            return httpx.Response(self.fail, json={"errorMessages": ["nope"]}, headers=headers)
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        if token != TOKEN and token not in self.tokens:
            return httpx.Response(401, json={"errorMessages": ["unauthorized"]})
        issues = self.issues
        if token in self.tokens:
            issues = {k: v for k, v in self.issues.items() if k in self.tokens[token]}
        path = request.url.path
        if self.html:
            return httpx.Response(200, text="<html>Log in</html>")
        if path.endswith("/jql/autocompletedata"):
            return httpx.Response(200, json=AUTOCOMPLETE)
        if path.endswith("/jql/autocompletedata/suggestions"):
            if request.url.params.get("fieldName") != "status":
                return httpx.Response(400, json={"errorMessages": ["no suggestions"]})
            prefix = request.url.params.get("fieldValue", "").lower()
            results = [
                {"value": '"In Progress"', "displayName": "<b>In</b> Progress &amp; review"},
                {"value": "Done", "displayName": "Done"},
            ]
            return httpx.Response(
                200,
                json={
                    "results": [
                        r for r in results if r["value"].strip('"').lower().startswith(prefix)
                    ]
                },
            )
        if path.endswith("/rest/api/2/issueLinkType"):
            return httpx.Response(200, json={"issueLinkTypes": self.link_types})
        if path.endswith("/rest/api/2/field"):
            return httpx.Response(200, json=self.fields)
        if path.endswith("/myself"):
            return httpx.Response(200, json={"name": "alex", "displayName": "Alex Rivera"})
        if "/rest/api/2/project/" in path:
            key = path.rsplit("/", 1)[1]
            known = self.projects | {k.rpartition("-")[0] for k in issues}
            if key in known:
                return httpx.Response(200, json={"key": key, "name": f"Project {key}"})
            return httpx.Response(404, json={"errorMessages": ["No project could be found"]})
        if "/issue/" in path:
            key = path.rsplit("/", 1)[1]
            if key in issues:
                fields = request.url.params["fields"].split(",")
                return httpx.Response(200, json=asked([issues[key]], fields)[0])
            return httpx.Response(404, json={"errorMessages": ["Issue does not exist"]})
        if path.endswith("/search"):
            body = json.loads(request.content)
            jql = body["jql"]
            if not jql.startswith("key in ("):
                return self._query(jql, body, issues)
            keys = [k.strip() for k in jql[jql.index("(") + 1 : jql.index(")")].split(",")]
            missing = [k for k in keys if k not in issues]
            if not isinstance(body.get("validateQuery", True), bool):
                return httpx.Response(400, json={"errorMessages": ["Cannot deserialize value"]})
            if missing and (self.strict_only or body.get("validateQuery", True)):
                errors = [
                    f"An issue with key '{k}' does not exist for field 'key'." for k in missing
                ]
                return httpx.Response(400, json={"errorMessages": errors})
            found = [issues[k] for k in keys if k in issues]
            answer = {"issues": asked(found, body["fields"]), "total": len(found)}
            return httpx.Response(200, json=answer)
        return httpx.Response(404)

    def _query(self, jql: str, body: dict, issues: dict[str, dict]) -> httpx.Response:
        """Free JQL: "bad" in the query is a syntax error; `filtered` says what matches."""
        if "bad" in jql:
            return httpx.Response(400, json={"errorMessages": ["Error in the JQL Query"]})
        missing = [k for k in asked_keys(jql) or [] if k not in issues]
        if missing:
            error = f"An issue with key '{missing[0]}' does not exist for field 'key'."
            return httpx.Response(400, json={"errorMessages": [error]})
        found = filtered(jql, issues)
        start = body.get("startAt", 0)
        size = min(body.get("maxResults", 50), self.page_cap)
        page = asked(found[start : start + size], body["fields"])
        return httpx.Response(200, json={"issues": page, "total": len(found)})
