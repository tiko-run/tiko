import hashlib
import html
import re
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import NamedTuple
from urllib.parse import quote, urlparse

import httpx

from app.adapters.network import AddressRefused, AnswerTooBig, read_whole, took_it
from app.domain.errors import (
    InvalidJql,
    JiraRateLimited,
    JiraUnauthorized,
    JiraUnavailable,
    JiraUnreachable,
    TaskNotFound,
)
from app.domain.jql import JqlField, JqlValue, JqlVocabulary
from app.domain.places import asks
from app.domain.relations import CHILDREN, MAX_CALL, SUBTASKS, Related
from app.domain.settings import JiraCredentials
from app.domain.tasks import (
    MyTasks,
    SearchResult,
    StatusCategory,
    Task,
    TrackerField,
    nearest,
    now_iso,
    tracker_day,
)

DUE_FIELD = "duedate"
_MINE = "assignee = currentUser() AND statusCategory != Done"
FIELDS = ["summary", "status", "issuetype", "assignee", "priority", "updated", DUE_FIELD]
# Jira has no start field of its own; these are the names Jira Software and Plans give it,
# in the order they are tried.
START_NAMES = ("start date", "target start")
DATE_TYPES = ("date", "datetime")
# A project key a token's Jira knows, or does not, is asked again after this long.
PREFIX_TTL_S = 3600
PREFIX_MISS_TTL_S = 600
# Answers kept across all people, and locks the lookups share.
PREFIX_ANSWERS = 5000
# A site's fields change only when an admin adds one.
DATE_FIELDS_TTL_S = 600
SEARCH_CHUNK = 500
SOURCE_ID = "jira"
_KEY_IN_ERROR = re.compile(r"'([A-Z][A-Z0-9_]+-\d+)'")
DEFAULT_RETRY_AFTER_S = 60
# The vocabulary is a few hundred KB and changes only when an admin adds a field.
VOCABULARY_TTL_S = 600
_TAGS = re.compile(r"<[^>]+>")

_CATEGORIES: dict[str, StatusCategory] = {
    "new": "new",
    "indeterminate": "indeterminate",
    "done": "done",
}


def _name(value: dict | None, field: str = "name") -> str | None:
    return value.get(field) if value else None


class DateField(NamedTuple):
    id: str
    name: str
    # "date", a field that holds a task's parent ("epic_link", "parent_link"), or "short": a
    # field a Gantt column may show (spec 061).
    role: str = "date"
    # How a short field's values read, as `TrackerField.type`; a custom date field is "date".
    kind: str = "date"
    # The one project a team-managed field belongs to (Jira Cloud).
    project: str | None = None


class Reading(list[str]):
    """The extra fields a read asks Jira for: the start fields, then the tracker fields of
    Gantt columns (spec 061), each with its kind so the answer can be read."""

    def __init__(self, starts: list[str], extra: dict[str, str] | None = None) -> None:
        self.starts = list(starts)
        self.extra = dict(extra or {})
        super().__init__(self.starts + [f for f in self.extra if f not in self.starts])


# Short custom fields by the last part of their schema type (spec 061).
_CUSTOM_KINDS = {
    "select": "option",
    "radiobuttons": "option",
    "multiselect": "options",
    "multicheckboxes": "options",
    "labels": "options",
    "cascadingselect": "cascade",
    "userpicker": "user",
    "multiuserpicker": "user",
    "grouppicker": "user",
    "multigrouppicker": "user",
    "float": "number",
    "datepicker": "date",
    "datetime": "date",
    "textfield": "text",
    "url": "text",
    "gh-sprint": "sprint",
    "rm-teams-custom-field-team": "team",
    "atlassian-team": "team",
}
# Jira's own fields worth a column; summary, description and the like never are.
_SYSTEM_KINDS = {
    "status": "option",
    "labels": "options",
    "components": "options",
    "fixVersions": "options",
    "versions": "options",
    "priority": "option",
    "resolution": "option",
    "assignee": "user",
    "reporter": "user",
    "duedate": "date",
}
# A value is cut here and a field gives at most this many: a cell shows a few words.
MAX_VALUE = 200
MAX_VALUES = 20
_SPRINT_NAME = re.compile(r"name=(.*?)(?=,\w+=|\]$)")
_SPRINT_STATE = re.compile(r"state=([^,\]]*)")


def _text(value: object) -> str | None:
    """One item of a field's value as words: an option, a name, a person, a number."""
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return str(int(value)) if float(value).is_integer() else str(value)
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        for key in ("value", "displayName", "name", "title"):
            if isinstance(value.get(key), str) and value[key]:
                return value[key]
    return None


def _sprint(items: list) -> list[str]:
    """The active sprint, else the last one; DC may give each as a `…[name=…,state=…]` string."""
    sprints: list[tuple[str, str]] = []
    for item in items:
        if isinstance(item, dict) and isinstance(item.get("name"), str):
            sprints.append((item["name"], str(item.get("state") or "")))
        elif isinstance(item, str) and (name := _SPRINT_NAME.search(item)):
            state = _SPRINT_STATE.search(item)
            sprints.append((name.group(1), state.group(1) if state else ""))
    active = [n for n, s in sprints if s.lower() == "active"]
    return active[:1] or [n for n, _ in sprints[-1:]]


def read_value(kind: str, value: object) -> list[str]:
    """A field's value as text items for a cell (spec 061); empty when the field is empty."""
    items = value if isinstance(value, list) else [value]
    if kind == "sprint":
        out = _sprint(items)
    elif kind == "date":
        day = tracker_day(value) if isinstance(value, str) else None
        out = [day.isoformat()] if day else []
    elif kind == "cascade" and isinstance(value, dict):
        parent, child = _text(value), _text(value.get("child"))
        out = [f"{parent} / {child}" if child else parent] if parent else []
    else:
        out = [t for t in (_text(i) for i in items) if t]
    return [t[:MAX_VALUE] for t in out[:MAX_VALUES]]


# Fields told apart by their type, not their name, which a site may translate.
PARENT_FIELDS = {
    "com.pyxis.greenhopper.jira:gh-epic-link": "epic_link",
    "com.atlassian.jpo:jpo-custom-field-parent": "parent_link",
}
_KEY = re.compile(r"^[A-Z][A-Z0-9_]+-\d+$")


class JiraDateFields:
    """The date fields each token sees on its Jira site, kept across the providers built per
    request: Jira lists only the fields the account may view."""

    def __init__(self) -> None:
        self._sites: dict[str, tuple[float, list[DateField]]] = {}

    def get(self, base_url: str) -> list[DateField] | None:
        cached = self._sites.get(base_url)
        return cached[1] if cached and cached[0] > time.monotonic() else None

    def put(self, base_url: str, fields: list[DateField]) -> None:
        self._sites[base_url] = (time.monotonic() + DATE_FIELDS_TTL_S, fields)


class JiraPrefixes:
    """Which project keys each token's Jira knows, kept across the providers built per request."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._known: dict[tuple[str, str], tuple[float, bool]] = {}
        self._guard = threading.Lock()
        # A lock per key being looked up, and how many threads hold or wait for it.
        self._turns: dict[tuple[str, str], tuple[threading.Lock, int]] = {}

    @contextmanager
    def turn(self, site: str, prefix: str) -> Iterator[None]:
        """One lookup per project key and token at a time: keys pasted together share its
        answer, and nobody waits for another site."""
        key = (site, prefix)
        with self._guard:
            lock, users = self._turns.get(key, (threading.Lock(), 0))
            self._turns[key] = lock, users + 1
        try:
            with lock:
                yield
        finally:
            with self._guard:
                lock, users = self._turns[key]
                if users == 1:
                    del self._turns[key]
                else:
                    self._turns[key] = lock, users - 1

    def get(self, site: str, prefix: str) -> bool | None:
        cached = self._known.get((site, prefix))
        return cached[1] if cached and cached[0] > self._clock() else None

    def put(self, site: str, prefix: str, known: bool) -> None:
        now = self._clock()
        ttl = PREFIX_TTL_S if known else PREFIX_MISS_TTL_S
        with self._guard:
            if len(self._known) >= PREFIX_ANSWERS:
                self._known = {k: v for k, v in self._known.items() if v[0] > now}
            # Still full of live answers: the oldest half goes, so the cache stays bounded.
            if len(self._known) >= PREFIX_ANSWERS:
                kept = sorted(self._known.items(), key=lambda item: item[1][0])
                self._known = dict(kept[len(kept) // 2 :])
            self._known[(site, prefix)] = (now + ttl, known)


def _site_field(item: object) -> DateField | None:
    if not isinstance(item, dict):
        return None
    field_id, name = item.get("id"), item.get("name")
    if not isinstance(field_id, str) or not isinstance(name, str):
        return None
    if item.get("custom") is not True:
        kind = _SYSTEM_KINDS.get(field_id)
        return DateField(field_id, name, "short", kind) if kind else None
    schema = item.get("schema") or {}
    custom = schema.get("custom") or ""
    role = PARENT_FIELDS.get(custom)
    if role:
        return DateField(field_id, name, role)
    project = ((item.get("scope") or {}).get("project") or {}).get("id")
    project = str(project) if project else None
    # Jira's own date fields (created, due date, resolved) never hold a start.
    if schema.get("type") in DATE_TYPES:
        return DateField(field_id, name, "date", "date", project)
    kind = _CUSTOM_KINDS.get(custom.rsplit(":", 1)[-1])
    return DateField(field_id, name, "short", kind, project) if kind else None


def _parent_key(value: object) -> str | None:
    """A parent field's value as a key: Epic Link holds the key, Parent Link may hold an object."""
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        for found in (value.get("key"), (value.get("data") or {}).get("key")):
            if isinstance(found, str):
                return found
    return None


def start_fields(fields: list[DateField], chosen: str | None) -> list[str]:
    """The fields a task's start is read from, first filled wins: the admin's choice while the
    site has it, else every field named as in START_NAMES, so projects that fill different
    ones all work."""
    if chosen and any(f.id == chosen for f in fields):
        return [chosen]
    named = [f for f in fields if f.name.strip().lower() in START_NAMES]
    return [f.id for f in sorted(named, key=lambda f: START_NAMES.index(f.name.strip().lower()))]


def to_task(base_url: str, issue: dict, starts: list[str] | tuple[str, ...] = ()) -> Task:
    reading = starts if isinstance(starts, Reading) else Reading(list(starts))
    starts = reading.starts
    fields = issue["fields"]
    status = fields.get("status") or {}
    category = (status.get("statusCategory") or {}).get("key", "new")
    start_field = next((f for f in starts if tracker_day(fields.get(f))), None)
    due = tracker_day(fields.get(DUE_FIELD))
    return Task(
        source=SOURCE_ID,
        key=issue["key"],
        summary=fields.get("summary") or "",
        status_name=status.get("name") or "",
        status_category=_CATEGORIES.get(category, "new"),
        type_name=_name(fields.get("issuetype")) or "",
        assignee_name=_name(fields.get("assignee"), "displayName"),
        priority_name=_name(fields.get("priority")),
        updated=fields.get("updated"),
        url=f"{base_url}/browse/{issue['key']}",
        fetched_at=now_iso(),
        start=tracker_day(fields.get(start_field)) if start_field else None,
        start_field=start_field,
        due=due,
        due_field=DUE_FIELD if due else None,
        fields={f: read_value(kind, fields.get(f)) for f, kind in reading.extra.items()},
    )


def _plain(text: str) -> str:
    """Suggestion labels come with <b> highlights; the UI shows plain text only."""
    return html.unescape(_TAGS.sub("", text)).strip()


def _json(response: httpx.Response) -> dict:
    # An SSO login page or a wrong base path answers 200 with HTML.
    try:
        body = response.json()
    except ValueError as exc:
        raise JiraUnavailable("Jira returned an unexpected response. Check the URL.") from exc
    if not isinstance(body, dict):
        raise JiraUnavailable("Jira returned an unexpected response. Check the URL.")
    return body


def query_answer(response: httpx.Response) -> dict:
    """The body of an answer to a query; Jira's own message when it rejects the query."""
    if response.status_code == 400:
        messages = _json(response).get("errorMessages") or ["Jira rejected the query."]
        raise InvalidJql(" ".join(messages))
    if response.status_code != 200:
        raise JiraUnavailable(f"Jira returned {response.status_code}")
    return _json(response)


def _task(base_url: str, issue: dict, starts: list[str] | tuple[str, ...] = ()) -> Task:
    try:
        return to_task(base_url, issue, starts)
    except (KeyError, TypeError, AttributeError) as exc:
        raise JiraUnavailable("Jira returned an issue in an unexpected format.") from exc


class JiraDcProvider:
    """Jira Data Center REST v2 with a personal access token (Bearer)."""

    source_id = SOURCE_ID
    source_name = "Jira Data Center"
    source_note = None
    # Keys read in one request of a poll.
    poll_chunk = SEARCH_CHUNK

    def __init__(
        self,
        credentials: Callable[[], JiraCredentials],
        client: httpx.Client,
        date_fields: JiraDateFields | None = None,
        prefixes: JiraPrefixes | None = None,
        wanted: Callable[[str], list[str]] | None = None,
    ) -> None:
        self._credentials = credentials
        # The tracker field ids a workspace shows as Gantt columns on a site (spec 061).
        self._wanted = wanted
        self._client = client
        self._vocabulary: tuple[str, float, JqlVocabulary] | None = None
        self._date_fields = date_fields or JiraDateFields()
        self._prefixes = prefixes or JiraPrefixes()

    def _site(self) -> str:
        """The site and the token's hash, never the token: what one token sees stays its own."""
        creds = self._credentials()
        token = hashlib.sha256(creds.token.get_secret_value().encode()).hexdigest()[:16]
        return f"{creds.base_url} {token}"

    @asks("ask")
    def has_prefix(self, prefix: str) -> bool | None:
        """Whether the token sees a project with this key; None when Jira could not be asked."""
        site = self._site()
        with self._prefixes.turn(site, prefix):
            cached = self._prefixes.get(site, prefix)
            if cached is not None:
                return cached
            try:
                _, response = self._request("GET", f"/rest/api/2/project/{quote(prefix)}")
            except (JiraUnauthorized, JiraRateLimited, JiraUnavailable):
                return None
            if response.status_code not in (200, 404):
                return None
            known = response.status_code == 200
            self._prefixes.put(site, prefix, known)
            return known

    def key_for(self, identifier: str) -> str:
        return identifier

    @asks("ask")
    def date_fields(self) -> list[DateField]:
        """The site's date fields this token sees; none when Jira does not list them, so tasks
        still load."""
        return [f for f in self._site_fields() if f.role == "date"]

    def _parent_fields(self) -> list[DateField]:
        """Epic Link and Parent Link where the site has them; Cloud keeps all in `parent`."""
        return [f for f in self._site_fields() if f.role in ("epic_link", "parent_link")]

    @asks("ask")
    def short_fields(self) -> list[TrackerField]:
        """Fields a Gantt column may show, as the token sees them on the site (spec 061)."""
        return [
            TrackerField(id=f.id, name=f.name, type=f.kind, project=f.project)
            for f in self._site_fields()
            if f.role in ("date", "short")
        ]

    def _site_fields(self) -> list[DateField]:
        site = self._site()
        cached = self._date_fields.get(site)
        if cached is not None:
            return cached
        try:
            _, response = self._request("GET", "/rest/api/2/field")
        except (JiraUnavailable, JiraUnreachable):
            # Asked again next time: a site that is down now may list them in a minute.
            return []
        try:
            body = response.json() if response.status_code == 200 else None
        except ValueError:
            body = None
        fields = [_site_field(item) for item in body] if isinstance(body, list) else []
        fields = [f for f in fields if f is not None]
        self._date_fields.put(site, fields)
        return fields

    def _starts(self) -> Reading:
        """What every read asks for besides `FIELDS`: start fields and the columns' fields that
        the site has, so an id the token cannot see is never sent."""
        starts = start_fields(self.date_fields(), self._credentials().start_field)
        wanted = self._wanted(self.base_host) if self._wanted else []
        if not wanted:
            return Reading(starts)
        kinds = {f.id: f.kind for f in self._site_fields() if f.role in ("date", "short")}
        return Reading(starts, {f: kinds[f] for f in wanted if f in kinds})

    @property
    def base_host(self) -> str:
        return urlparse(self._credentials().base_url).hostname or ""

    def _authorization(self, creds: JiraCredentials) -> str:
        return f"Bearer {creds.token.get_secret_value()}"

    def _request(self, method: str, path: str, **kwargs) -> tuple[str, httpx.Response]:
        creds = self._credentials()
        headers = {"Authorization": self._authorization(creds), "Accept": "application/json"}
        try:
            request = self._client.build_request(
                method, f"{creds.base_url}{path}", headers=headers, **kwargs
            )
            # Some names fail only when they are read.
            _ = request.url.host
        except (httpx.InvalidURL, UnicodeError) as exc:
            # Saved by a version that did not check the address.
            raise JiraUnreachable(
                "tiko cannot use this Jira URL or token. Check them in Settings."
            ) from exc
        # One client serves everyone: a session of one person must never ride along with the
        # next person's token.
        request.headers.pop("cookie", None)
        try:
            response = read_whole(self._client.send(request, stream=True))
        except AddressRefused as exc:
            raise JiraUnreachable(str(exc)) from exc
        except AnswerTooBig as exc:
            raise JiraUnavailable("Jira sent too much at once.") from exc
        except httpx.TimeoutException as exc:
            raise JiraUnreachable("Jira did not answer in time.", took_it(exc)) from exc
        except httpx.HTTPError as exc:
            raise JiraUnreachable("Jira is unreachable. Check the URL and your network.") from exc
        if response.status_code in (401, 403):
            raise JiraUnauthorized(
                f"Jira returned {response.status_code}. Check your token in Settings."
            )
        if response.status_code == 429:
            # Jira Cloud may send only the beta header while its new limits are rolled out.
            retry_after = response.headers.get("retry-after") or response.headers.get(
                "beta-retry-after", ""
            )
            seconds = int(retry_after) if retry_after.isdigit() else DEFAULT_RETRY_AFTER_S
            raise JiraRateLimited("Jira is rate limiting requests", seconds)
        if response.status_code >= 500:
            raise JiraUnavailable(f"Jira returned {response.status_code}")
        return creds.base_url, response

    @asks("setup")
    def check(self) -> str:
        _, response = self._request("GET", "/rest/api/2/myself")
        if response.status_code != 200:
            raise JiraUnavailable(f"Jira returned {response.status_code}")
        body = _json(response)
        return body.get("displayName") or body.get("name") or "unknown user"

    @asks("ask")
    def resolve(self, key: str) -> Task:
        starts = self._starts()
        base_url, response = self._request(
            "GET", f"/rest/api/2/issue/{quote(key)}", params={"fields": ",".join(FIELDS + starts)}
        )
        # Jira DC answers 404 both for missing issues and for issues the token cannot see.
        if response.status_code == 404:
            raise TaskNotFound(f"{key} not found or you have no access")
        if response.status_code != 200:
            raise JiraUnavailable(f"Jira returned {response.status_code}")
        return _task(base_url, _json(response), starts)

    def _fetch(self, keys: list[str], starts: list[str]) -> tuple[str, list[dict]]:
        base_url, response = self._request(
            "POST",
            "/rest/api/2/search",
            # false skips JQL validation so unknown or hidden keys do not fail the whole search.
            # Jira DC's POST /search takes a boolean here and rejects "warn" with a 400.
            json={
                "jql": f"key in ({','.join(keys)})",
                "fields": FIELDS + starts,
                "maxResults": len(keys),
                "validateQuery": False,
            },
        )
        if response.status_code == 400:
            # In case a Jira version validates anyway: drop the keys named in the error, retry.
            messages = " ".join(_json(response).get("errorMessages", []))
            bad = set(_KEY_IN_ERROR.findall(messages))
            rest = [key for key in keys if key not in bad]
            if bad and rest and len(rest) < len(keys):
                return self._fetch(rest, starts)
            if bad and not rest:
                return base_url, []
        if response.status_code != 200:
            raise JiraUnavailable(f"Jira returned {response.status_code}")
        issues = _json(response).get("issues", [])
        return base_url, issues if isinstance(issues, list) else []

    @asks("ask")
    def search(self, jql: str, limit: int) -> SearchResult:
        starts = self._starts()
        base_url, response = self._request(
            "POST",
            "/rest/api/2/search",
            json={"jql": jql, "fields": FIELDS + starts, "maxResults": limit},
        )
        body = query_answer(response)
        issues = body.get("issues")
        tasks = (
            [_task(base_url, issue, starts) for issue in issues] if isinstance(issues, list) else []
        )
        total = body.get("total")
        return SearchResult(tasks, total if isinstance(total, int) else len(tasks))

    def _issues(self, jql: str, fields: list[str], limit: int) -> tuple[str, list[dict]]:
        """Raw issues for a query, up to `limit`; an admin may allow fewer in one answer."""
        out: list[dict] = []
        while True:
            body: dict = {"jql": jql, "fields": fields, "maxResults": limit - len(out)}
            if out:
                body["startAt"] = len(out)
            base_url, response = self._request("POST", "/rest/api/2/search", json=body)
            answer = query_answer(response)
            issues, total = answer.get("issues"), answer.get("total")
            out += issues if isinstance(issues, list) else []
            if not issues or len(out) >= min(limit, total if isinstance(total, int) else 0):
                return base_url, out[:limit]

    @asks("ask")
    def my_tasks(self, limit: int) -> MyTasks:
        """Two queries: where Jira sorts tasks without a due date differs from site to site."""
        starts = self._starts()
        # One past what is wanted says whether there are more.
        base_url, dated = self._issues(
            f"{_MINE} AND duedate is not EMPTY ORDER BY duedate ASC", FIELDS + starts, limit + 1
        )
        issues = dated
        if len(dated) <= limit:
            base_url, rest = self._issues(
                f"{_MINE} AND duedate is EMPTY ORDER BY updated DESC",
                FIELDS + starts,
                limit + 1 - len(dated),
            )
            issues = dated + rest
        return nearest([_task(base_url, issue, starts) for issue in issues], limit)

    @asks("ask")
    def link_types(self) -> list[tuple[str, str]]:
        """Each link type of the site twice, as (group id, Jira's words) per direction."""
        _, response = self._request("GET", "/rest/api/2/issueLinkType")
        if response.status_code != 200:
            raise JiraUnavailable(f"Jira returned {response.status_code}")
        kinds = _json(response).get("issueLinkTypes")
        if kinds is None:
            kinds = []
        if not isinstance(kinds, list):
            raise JiraUnavailable("Jira answered with something other than link types")
        out: list[tuple[str, str]] = []
        for kind in kinds:
            if not isinstance(kind, dict) or not str(kind.get("id") or "").isdigit():
                continue
            for words, direction in (("outward", "out"), ("inward", "in")):
                label = kind.get(words) or kind.get("name")
                if isinstance(label, str) and label:
                    out.append((f"link:{kind['id']}:{direction}", label))
        return out

    @asks("ask")
    def related(self, keys: list[str], links: bool) -> list[Related]:
        """Sub-tasks and children of each key, one level down: `parent` everywhere, plus Epic
        Link and Parent Link where the site keeps them apart, plus links the admin counts as
        children (spec 062); other linked tasks when asked."""
        keys = [k for k in dict.fromkeys(keys) if _KEY.match(k)]
        if not keys:
            return []
        starts = self._starts()
        listed = ", ".join(keys)
        queries = [(f"parent in ({listed})", "parent")] + [
            (f"cf[{f.id.removeprefix('customfield_')}] in ({listed})", f.id)
            for f in self._parent_fields()
        ]
        out: list[Related] = []
        for jql, field in queries:
            if len(out) >= MAX_CALL:
                break
            try:
                base_url, issues = self._issues(
                    f"{jql} ORDER BY key", FIELDS + starts + [field], MAX_CALL - len(out)
                )
            except InvalidJql:
                # A field this token may not search: the other queries still answer.
                continue
            for issue in issues:
                fields = issue.get("fields") or {}
                raw = fields.get(field)
                of = _parent_key(
                    raw.get("key") if field == "parent" and isinstance(raw, dict) else raw
                )
                if of not in keys:
                    continue
                subtask = (fields.get("issuetype") or {}).get("subtask") is True
                out.append(
                    Related(
                        task=_task(base_url, issue, starts),
                        of=of,
                        group=SUBTASKS if subtask else CHILDREN,
                        label="Sub-tasks" if subtask else "Child issues",
                        kind="under",
                    )
                )
        child_links = set(self._credentials().child_links)
        if (links or child_links) and len(out) < MAX_CALL:
            only = None if links else child_links
            # A sub-task or child also linked as a child stays where its parent field put it.
            under = {(r.of, r.task.key) for r in out}
            for found in self._linked(keys, MAX_CALL - len(out), only):
                if found.group in child_links:
                    if (found.of, found.task.key) in under:
                        continue
                    out.append(
                        found.model_copy(
                            update={
                                "group": CHILDREN,
                                "label": "Child issues",
                                "kind": "under",
                                "blocking": False,
                            }
                        )
                    )
                else:
                    out.append(found)
        return out

    def _linked(self, keys: list[str], limit: int, only: set[str] | None = None) -> list[Related]:
        """Linked tasks of each key, grouped by link type and direction: on X a link with an
        outward issue Y reads "X <outward> Y", with an inward one "X <inward> Y". `only` keeps
        the given groups, so the limit is spent on them."""
        try:
            _, issues = self._issues(f"key in ({', '.join(keys)})", ["issuelinks"], len(keys))
        except InvalidJql:
            # Jira refuses the whole search over one key it cannot find; ask for the rest.
            keys = [t.key for t in self.poll(keys) if t.state == "ok"]
            if not keys:
                return []
            _, issues = self._issues(f"key in ({', '.join(keys)})", ["issuelinks"], len(keys))
        found: list[tuple[str, str, str, bool, str]] = []
        for issue in issues:
            of = issue.get("key")
            if of not in keys:
                continue
            for link in (issue.get("fields") or {}).get("issuelinks") or []:
                kind = link.get("type") or {}
                for side, words in (("outwardIssue", "outward"), ("inwardIssue", "inward")):
                    other = (link.get(side) or {}).get("key")
                    if isinstance(other, str) and _KEY.match(other) and kind.get("id"):
                        direction = "out" if words == "outward" else "in"
                        label = kind.get(words) or kind.get("name") or "linked"
                        # Jira marks no link as blocking; its default type is named Blocks.
                        blocking = (kind.get("name") or "").lower() == "blocks"
                        found.append((of, f"link:{kind['id']}:{direction}", label, blocking, other))
        if only is not None:
            found = [f for f in found if f[1] in only]
        wanted = list(dict.fromkeys(f[4] for f in found))[:limit]
        if not wanted:
            return []
        # The poll copes with keys the token cannot see, which a plain search refuses.
        tasks = {t.key: t for t in self.poll(wanted) if t.state == "ok"}
        return [
            Related(task=tasks[other], of=of, group=group, label=label, kind="link", blocking=b)
            for of, group, label, b, other in found
            if other in tasks
        ][:limit]

    @asks("ask")
    def jql_vocabulary(self) -> JqlVocabulary:
        base_url = self._credentials().base_url
        cached = self._vocabulary
        if cached and cached[0] == base_url and cached[1] > time.monotonic():
            return cached[2]
        _, response = self._request("GET", "/rest/api/2/jql/autocompletedata")
        if response.status_code != 200:
            raise JiraUnavailable(f"Jira returned {response.status_code}")
        body = _json(response)
        fields = [
            JqlField(
                name=item["value"],
                label=_plain(item.get("displayName") or item["value"]),
                operators=item.get("operators") or [],
            )
            for item in body.get("visibleFieldNames") or []
            if isinstance(item, dict) and item.get("value")
        ]
        functions = {
            item["value"]
            for item in body.get("visibleFunctionNames") or []
            if isinstance(item, dict) and item.get("value")
        }
        vocabulary = JqlVocabulary(fields=fields, functions=sorted(functions))
        self._vocabulary = (base_url, time.monotonic() + VOCABULARY_TTL_S, vocabulary)
        return vocabulary

    @asks("ask")
    def jql_values(self, field: str, prefix: str) -> list[JqlValue]:
        _, response = self._request(
            "GET",
            "/rest/api/2/jql/autocompletedata/suggestions",
            params={"fieldName": field.strip('"'), "fieldValue": prefix},
        )
        # Fields without value suggestions (text, dates) answer with an error, not an empty list.
        if response.status_code != 200:
            return []
        return [
            JqlValue(value=item["value"], label=_plain(item.get("displayName") or item["value"]))
            for item in _json(response).get("results") or []
            if isinstance(item, dict) and item.get("value")
        ]

    @asks("poll")
    def poll(self, keys: list[str]) -> list[Task]:
        found: dict[str, Task] = {}
        base_url = self._credentials().base_url
        starts = self._starts()
        for start in range(0, len(keys), self.poll_chunk):
            base_url, issues = self._fetch(keys[start : start + self.poll_chunk], starts)
            for issue in issues:
                task = _task(base_url, issue, starts)
                found[task.key] = task
        return [
            found.get(key)
            or Task(
                source=SOURCE_ID,
                key=key,
                state="not_found",
                url=f"{base_url}/browse/{key}",
                fetched_at=now_iso(),
            )
            for key in keys
        ]
