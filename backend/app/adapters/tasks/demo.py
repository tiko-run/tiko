import re
from datetime import date, timedelta

from app.domain.errors import InvalidJql, TaskNotFound
from app.domain.jql import JqlField, JqlValue, JqlVocabulary
from app.domain.ports import DemoStatusRepo
from app.domain.relations import CHILDREN, SUBTASKS, Related
from app.domain.tasks import (
    MyTasks,
    SearchResult,
    StatusCategory,
    Task,
    TrackerField,
    nearest,
    now_iso,
)

DEMO_HOST = "jira.example.com"
_QUOTED = re.compile(r'"([^"]*)"')
_EQUALITY = ["=", "!=", "in", "not in", "is", "is not", "was", "was in", "changed"]
_TEXT = ["~", "!~", "is", "is not"]
# Demo fields and where their values come from in the seed.
_FIELDS = {
    "project": (_EQUALITY, None),
    "key": (["=", "!=", "in", "not in", "<", ">"], None),
    "status": (_EQUALITY, "status_name"),
    "assignee": (_EQUALITY, "assignee_name"),
    "priority": (_EQUALITY, "priority_name"),
    "issuetype": (_EQUALITY, "type_name"),
    "summary": (_TEXT, None),
    "text": (["~"], None),
}

_CATEGORY: dict[str, StatusCategory] = {
    "To Do": "new",
    "Backlog": "new",
    "In Progress": "indeterminate",
    "In Review": "indeterminate",
    "Done": "done",
    "Closed": "done",
}

# What sits under what among the made-up tasks: the epic's stories and a story's sub-task.
_UNDER = {"DEMO-4": ["DEMO-1", "DEMO-5", "DEMO-9"], "DEMO-1": ["DEMO-8"]}

# Links among them: (task, how, other, blocking), as Jira's default Blocks and Relates read.
_LINKS = [
    ("DEMO-4", "is blocked by", "DEMO-2", True),
    ("DEMO-2", "blocks", "DEMO-4", True),
    ("DEMO-4", "relates to", "DEMO-6", False),
    ("DEMO-6", "relates to", "DEMO-4", False),
]

# Whose tasks My day shows: everyone who looks at the demo is this person.
ME = "Robin Park"

# Made-up tasks so the whole scenario runs without a Jira instance.
_SEED = [
    (
        "DEMO-1",
        "Story",
        "Show live task status on the team board",
        "In Progress",
        "Alex Rivera",
        "High",
    ),
    (
        "DEMO-2",
        "Bug",
        "Login page times out behind the corporate proxy",
        "To Do",
        "Sam Lee",
        "Highest",
    ),
    ("DEMO-3", "Task", "Rotate service account credentials", "Done", "Jordan Kim", "Medium"),
    ("DEMO-4", "Epic", "Q4 reliability goals", "In Progress", None, "High"),
    ("DEMO-5", "Story", "Export board as PNG for the weekly review", "Backlog", None, "Low"),
    ("DEMO-6", "Task", "Write the on-call handbook draft", "In Review", "Taylor Morgan", "Medium"),
    ("DEMO-7", "Bug", "Duplicate alerts after deploy", "In Progress", "Alex Rivera", "High"),
    ("DEMO-8", "Sub-task", "Add retry to the nightly export job", "To Do", "Sam Lee", "Medium"),
    ("DEMO-9", "Story", "Quarterly capacity planning", "To Do", "Jordan Kim", "Medium"),
    ("DEMO-10", "Task", "Clean up stale feature flags", "Closed", "Taylor Morgan", "Low"),
    ("DEMO-11", "Bug", "Dashboard shows wrong time zone", "In Review", None, "Medium"),
    ("DEMO-12", "Epic", "Migrate CI runners", "Backlog", "Alex Rivera", "High"),
    ("DEMO-13", "Bug", "Invoice e-mails go out twice", "In Progress", ME, "High"),
    ("DEMO-14", "Task", "Renew the status page certificate", "To Do", ME, "Highest"),
    ("DEMO-15", "Story", "Checklist for new teammates", "To Do", ME, "Medium"),
    ("DEMO-16", "Task", "Agree on the release date with support", "In Progress", ME, "Medium"),
    ("DEMO-17", "Task", "Collect feedback on the new search", "To Do", ME, "Low"),
]

# Days from today, so a Gantt shows them near now: both dates, one of them, or none.
_DATES: dict[str, tuple[int | None, int | None]] = {
    "DEMO-1": (-7, 7),
    "DEMO-2": (None, 3),
    "DEMO-3": (-21, -10),
    "DEMO-4": (-14, 45),
    "DEMO-6": (-2, None),
    "DEMO-7": (None, 1),
    "DEMO-9": (10, 24),
    "DEMO-12": (20, 60),
    "DEMO-13": (-6, -2),
    "DEMO-14": (None, -1),
    "DEMO-15": (None, 1),
    "DEMO-16": (-1, 3),
}


def _dates(key: str) -> dict:
    start, due = _DATES.get(key, (None, None))
    today = date.today()
    return {
        "start": today + timedelta(days=start) if start is not None else None,
        "start_field": "startdate" if start is not None else None,
        "due": today + timedelta(days=due) if due is not None else None,
        "due_field": "duedate" if due is not None else None,
    }


# Made-up tracker fields, so Gantt columns from a tracker work without keys (spec 061).
DEMO_FIELDS = [
    TrackerField(id="status", name="Status", type="option"),
    TrackerField(id="team", name="Team", type="option"),
    TrackerField(id="quarter", name="Quarter", type="option"),
    TrackerField(id="points", name="Story points", type="number"),
]
_TEAMS = ("Payments", "Core", "Web")


def _demo_fields(key: str) -> dict[str, list[str]]:
    """Each demo task's own values, the same on every read."""
    n = int(key.rpartition("-")[2] or 0)
    return {
        "team": [_TEAMS[n % len(_TEAMS)]],
        "quarter": [f"Q{n % 4 + 1}"],
        "points": [str(n % 5 + 1)] if n % 3 else [],
    }


class DemoTaskProvider:
    base_host = DEMO_HOST
    source_id = "demo"
    source_name = "Demo tasks"
    source_note = None

    def __init__(self, statuses: DemoStatusRepo | None = None, owner: str = "") -> None:
        self._seed = {
            key: {
                "type_name": type_name,
                "summary": summary,
                "status_name": status,
                "assignee_name": assignee,
                "priority_name": priority,
                "updated": "2026-10-01T09:00:00+00:00",
            }
            for key, type_name, summary, status, assignee, priority in _SEED
        }
        # With a store each person has their own statuses; without one the instance shares them.
        self._statuses = statuses
        self._owner = owner

    def scoped(self, owner: str) -> "DemoTaskProvider":
        """The demo tasks as this person sees them."""
        return DemoTaskProvider(self._statuses, owner) if self._statuses else self

    @property
    def _tasks(self) -> dict[str, dict]:
        if self._statuses is None:
            return self._seed
        changed = self._statuses.get(self._owner)
        return {
            key: {**fields, "status_name": changed[key][0], "updated": changed[key][1]}
            if key in changed
            else fields
            for key, fields in self._seed.items()
        }

    def _task(self, key: str, tasks: dict[str, dict] | None = None) -> Task:
        fields = (tasks or self._tasks)[key]
        return Task(
            source=self.source_id,
            key=key,
            status_category=_CATEGORY.get(fields["status_name"], "new"),
            url=f"https://{DEMO_HOST}/browse/{key}",
            fetched_at=now_iso(),
            fields={**_demo_fields(key), "status": [fields["status_name"]]},
            **fields,
            **_dates(key),
        )

    def short_fields(self) -> list[TrackerField]:
        return list(DEMO_FIELDS)

    def has_prefix(self, prefix: str) -> bool:
        return any(key.rpartition("-")[0] == prefix for key in self._seed)

    def key_for(self, identifier: str) -> str:
        return identifier

    def resolve(self, key: str) -> Task:
        if key not in self._seed:
            raise TaskNotFound(f"{key} not found")
        return self._task(key)

    def poll(self, keys: list[str]) -> list[Task]:
        tasks = self._tasks
        return [
            self._task(key, tasks)
            if key in tasks
            else Task(
                source=self.source_id,
                key=key,
                state="not_found",
                url=f"https://{DEMO_HOST}/browse/{key}",
                fetched_at=now_iso(),
            )
            for key in keys
        ]

    def my_tasks(self, limit: int) -> MyTasks:
        tasks = self._tasks
        mine = [self._task(key, tasks) for key, t in tasks.items() if t["assignee_name"] == ME]
        return nearest([t for t in mine if t.status_category != "done"], limit)

    def related(self, keys: list[str], links: bool) -> list[Related]:
        tasks = self._tasks
        out = []
        for key in dict.fromkeys(keys):
            for child in _UNDER.get(key, []):
                task = self._task(child, tasks)
                subtask = task.type_name == "Sub-task"
                out.append(
                    Related(
                        task=task,
                        of=key,
                        group=SUBTASKS if subtask else CHILDREN,
                        label="Sub-tasks" if subtask else "Child issues",
                        kind="under",
                    )
                )
        for key in dict.fromkeys(keys) if links else []:
            for of, how, other, blocking in _LINKS:
                if of == key:
                    direction = "in" if how == "is blocked by" else "out"
                    type_id = "10000" if blocking else "10003"
                    out.append(
                        Related(
                            task=self._task(other, tasks),
                            of=key,
                            group=f"link:{type_id}:{direction}",
                            label=how,
                            kind="link",
                            blocking=blocking,
                        )
                    )
        return out

    def set_status(self, key: str, status: str) -> Task:
        """Lets smoke tests and demos change a status the way Jira would."""
        if key not in self._seed:
            raise TaskNotFound(f"{key} not found")
        if self._statuses is None:
            self._seed[key]["status_name"] = status
            self._seed[key]["updated"] = now_iso()
        else:
            self._statuses.set(self._owner, key, status, now_iso())
        return self._task(key)

    def search(self, jql: str, limit: int) -> SearchResult:
        """Not real JQL: quoted values must each appear in a task's text; no quotes match all."""
        if jql.count('"') % 2:
            raise InvalidJql("The query has an unclosed quote.")
        needles = [value.lower() for value in _QUOTED.findall(jql)]
        tasks = self._tasks
        keys = [
            key
            for key, fields in tasks.items()
            if all(needle in self._text(key, fields) for needle in needles)
        ]
        return SearchResult([self._task(key, tasks) for key in keys[:limit]], len(keys))

    def jql_vocabulary(self) -> JqlVocabulary:
        return JqlVocabulary(
            fields=[
                JqlField(name=name, label=name, operators=operators)
                for name, (operators, _) in _FIELDS.items()
            ],
            functions=["currentUser()", "now()", "startOfWeek()"],
        )

    def jql_values(self, field: str, prefix: str) -> list[JqlValue]:
        source = _FIELDS.get(field.lower(), ([], None))[1]
        if field.lower() == "project":
            values = {"DEMO"}
        elif source:
            values = {fields[source] for fields in self._tasks.values() if fields[source]}
        else:
            return []
        matches = sorted(v for v in values if v.lower().startswith(prefix.lower().strip('"')))
        return [JqlValue(value=f'"{v}"' if " " in v else v, label=v) for v in matches]

    @staticmethod
    def _text(key: str, fields: dict) -> str:
        values = [key, fields["summary"], fields["status_name"], fields["type_name"]]
        return " ".join([*values, fields["assignee_name"] or ""]).lower()

    def check(self) -> str:
        return "Demo User"
