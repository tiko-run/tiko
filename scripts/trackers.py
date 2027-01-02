"""Print what tiko does with each tracker, for the guide's table and the web app's test."""

import json
from dataclasses import fields

from app.domain.sources import SOURCES
from app.domain.support import No, NotYet, Search, Support

# How the guide names a capability. A new one without a name here stops `make trackers`.
LABELS = {
    "search": "Search for many tasks at once",
    "prefixes": "Add by a short key like ENG-12",
    "assignee": "Assignee",
    "mine": "Your open tasks in My day",
    "priority": "Priority",
    "labels": "Labels on the card",
    "start": "Start date",
    "due": "Due date",
    "children": "Tasks under a task",
    "links": "Linked tasks",
    "fields": "Its fields as Gantt columns",
    "guests": "Full card on a public link",
    "write_status": "Make and change tasks in tiko",
}
# No tracker takes some of these and not others yet, so the guide says it once, by the status.
TOGETHER = {
    "create",
    "write_text",
    "write_dates",
    "write_priority",
    "write_assignee",
    "write_parent",
}


def answer(given: object) -> dict:
    if isinstance(given, NotYet):
        return {"answer": "not_yet", "issue": given.issue}
    if isinstance(given, No):
        return {"answer": "no", "text": given.reason}
    out = {"answer": "works", "text": given.note}
    return out | {"by": given.by} if isinstance(given, Search) else out


def trackers() -> dict:
    names = [f.name for f in fields(Support) if f.name not in TOGETHER]
    return {
        "capabilities": [{"id": name, "label": LABELS[name]} for name in names],
        "trackers": [
            {
                "id": source.id,
                "name": source.name,
                # Whether a person connects it with a credential of their own.
                "connects": source.credential is not None,
                # False when the key is an id that means nothing to people.
                "readable_key": source.readable_key,
                "support": {name: answer(getattr(source.support, name)) for name in names},
            }
            for source in SOURCES.values()
        ],
    }


if __name__ == "__main__":
    print(json.dumps(trackers(), indent=2, ensure_ascii=False))
