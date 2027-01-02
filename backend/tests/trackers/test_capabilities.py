"""Each tracker does what its sheet says, and nothing it does not say (spec 073)."""

from collections.abc import Callable
from dataclasses import fields, replace

import pytest

from app.domain.errors import InvalidJql, ValidationFailed
from app.domain.ports import (
    KnowsFields,
    KnowsMine,
    KnowsPrefixes,
    KnowsRelations,
    WritesTasks,
)
from app.domain.sources import SOURCES
from app.domain.support import NotYet, Search, Support, Works
from tests.test_support_sheet import ASSIGNED, OWN
from tests.trackers.bench import Bench
from tests.trackers.benches import BENCHES, on_benches


def keys(response) -> list[str]:
    assert response.status_code == 200, response.json()
    return [task["key"] for task in response.json()["tasks"]]


# One probe per capability: whether the behaviour is there. It asserts what must hold when it is.


def search(bench: Bench) -> bool:
    # The routes ask the sheet before the tracker, so the provider itself is asked.
    def answers(provider) -> bool:
        if hasattr(provider, "find_tasks"):
            return True
        try:
            provider.search(bench.finds, 10)
        except ValidationFailed:
            return False
        except InvalidJql:
            pass
        return True

    if not bench.ask(answers):
        return False
    assert keys(bench.find(bench.ann, bench.finds)) == [bench.rich]
    assert keys(bench.find(bench.ann, bench.finds_nothing)) == []
    many = bench.find(bench.ann, bench.finds_many, limit=1)
    assert len(keys(many)) == 1
    assert many.json().get("more") or many.json()["total"] > 1
    if bench.bad_query:
        refused = bench.find(bench.ann, bench.bad_query)
        assert (refused.status_code, refused.json()["error"]["code"]) == (422, "invalid_jql")
    return True


def prefixes(bench: Bench) -> bool:
    if not bench.ask(lambda provider: isinstance(provider, KnowsPrefixes)):
        return False
    prefix = bench.bare.rpartition("-")[0]
    known = bench.ask(lambda p: (p.has_prefix(prefix), p.has_prefix("NOPE"), p.key_for(bench.bare)))
    assert known == (True, False, bench.rich)
    assert bench.resolve(bench.ann, bench.rich).is_success
    return True


def shown(*names: str) -> Callable[[Bench], bool]:
    """Fields of a task, the same on lookup and in a refresh."""

    def probe(bench: Bench) -> bool:
        key = bench.detailed or bench.rich
        looked_up = bench.resolve(bench.ann, key).json()["task"]
        # Past the time a reader answers from memory, so the refresh reads the tracker itself.
        bench.settle()
        refreshed = bench.refresh(bench.ann, bench.board(key))[0][key]
        assert [looked_up[n] for n in names] == [refreshed[n] for n in names]
        if not looked_up[names[0]]:
            return False
        for name in names:
            if name in bench.shows:
                assert looked_up[name] == bench.shows[name]
            else:
                assert looked_up[name], name
        return True

    return probe


def mine(bench: Bench) -> bool:
    if not bench.ask(lambda provider: isinstance(provider, KnowsMine)):
        return False
    answer = bench.my_tasks(bench.ann)
    assert answer.json()["status"]["state"] == "ok"
    assert set(keys(answer)) >= (bench.mine or {bench.rich, bench.private})
    return True


def related(kind: str, wanted: str) -> Callable[[Bench], bool]:
    """Tasks one level away from the rich one."""

    def probe(bench: Bench) -> bool:
        if not bench.ask(lambda provider: isinstance(provider, KnowsRelations)):
            return False
        if not (bench.under or bench.linked):
            # The bench has no such tasks to show, so the port alone says it is there.
            return True
        response = bench.related(bench.ann)
        assert response.status_code == 200, response.json()
        [groups] = [t["groups"] for t in response.json()["sources"].get(bench.source, [])] or [[]]
        found = {t["key"] for g in groups if g["kind"] == kind for t in g["tasks"]}
        if not found:
            return False
        assert found == getattr(bench, wanted)
        return True

    return probe


def columns(bench: Bench) -> bool:
    if not bench.ask(lambda provider: isinstance(provider, KnowsFields)):
        return False
    field, value = bench.column
    listed = bench.ann.get(f"/api/planning/field-sources/{bench.source}/fields").json()
    assert field in {f["id"] for f in listed}
    body = {"source": bench.source, "field": field}
    added = bench.ann.post("/api/planning/fields/tracker", json=body)
    assert added.status_code == 200, added.json()
    tasks, _ = bench.refresh(bench.ann, bench.board(bench.rich))
    assert tasks[bench.rich]["fields"][field] == value
    return True


def guests(bench: Bench) -> bool:
    board = bench.board(bench.task)
    tasks, _ = bench.refresh(bench.ann, board)
    seen = [r.json()["tasks"][bench.ref(bench.task)] for r in bench.guest(board)]
    if {t["state"] for t in seen} == {"private"}:
        assert {t["summary"] for t in seen} == {""}
        return False
    assert [t["summary"] for t in seen] == [tasks[bench.task]["summary"]] * 2
    return True


def writes(field: str, value: object) -> Callable[[Bench], bool]:
    """A field written from tiko, seen by the next person who opens the task."""

    def probe(bench: Bench) -> bool:
        body = {"source": bench.source, "key": bench.task}
        sent = bench.ann.patch("/api/tasks/change", json=body | {"change": {field: value}})
        if not bench.ask(lambda provider: isinstance(provider, WritesTasks)):
            # Refused by the route as well, whatever a page sends.
            assert sent.status_code == 422, sent.json()
            return False
        wanted = value
        if field == "assignee_id":
            wanted = bench.ann.get("/api/auth/status").json()["me"]["id"]
        if field in ("assignee_id", "parent"):
            wanted = wanted or bench.rich
            sent = bench.ann.patch("/api/tasks/change", json=body | {"change": {field: wanted}})
        assert sent.status_code == 200, sent.json()
        seen = bench.bob().post("/api/tasks/details", json=body).json()
        found = {**seen["task"], "title": seen["task"]["summary"], **seen}[field]
        assert (found["key"] if field == "parent" else found) == wanted
        return True

    return probe


def creates(bench: Bench) -> bool:
    body = {"source": bench.source, "title": "Made here"}
    made = bench.ann.post("/api/tasks/create", json=body)
    if not bench.ask(lambda provider: isinstance(provider, WritesTasks)):
        assert made.status_code == 422, made.json()
        return False
    assert (made.status_code, made.json()["task"]["summary"]) == (201, "Made here")
    return True


PROBES: dict[str, Callable[[Bench], bool]] = {
    "search": search,
    "prefixes": prefixes,
    "assignee": shown("assignee_name"),
    "mine": mine,
    "priority": shown("priority_name"),
    "labels": shown("labels"),
    "start": shown("start", "start_field"),
    "due": shown("due", "due_field"),
    "children": related("under", "under"),
    "links": related("link", "linked"),
    "fields": columns,
    "guests": guests,
    "create": creates,
    "write_text": writes("title", "Written here"),
    "write_status": writes("status", "done"),
    "write_dates": writes("due", "2026-12-01"),
    "write_priority": writes("priority", "low"),
    "write_assignee": writes("assignee_id", None),
    "write_parent": writes("parent", None),
}


def disagreement(name: str, support: Support, bench: Bench) -> str | None:
    answer = getattr(support, name)
    there = PROBES[name](bench)
    if there == isinstance(answer, Works):
        return None
    if there:
        return f"{bench.id} does `{name}` now: change {answer} to Works in domain/sources.py"
    return f"the sheet says {bench.source} does `{name}`, and it does not"


@pytest.mark.parametrize("name", [f.name for f in fields(Support)])
@on_benches()
def test_the_sheet_tells_the_truth(bench, name):
    assert disagreement(name, SOURCES[bench.source].support, bench) is None


def test_every_capability_is_probed():
    assert set(PROBES) == {f.name for f in fields(Support)}


# No bench feeds these, so only the read calls of a bench or a person would notice them.
UNFED = {
    "demo": {"labels": "the made-up tasks have none"},
    "github": {
        "priority": "in an answer tiko does not ask for (#489)",
        "start": "in an answer tiko does not ask for (#489)",
    },
    "linear": {"start": "Linear has no such field"},
    "tiko": {"labels": "its own tasks have none"},
    "todoist": {"assignee": "a task names its assignee by id only (#500)"},
}


def test_what_no_bench_feeds_is_written_down():
    """A capability read from the task itself is seen to be absent only if its data is there."""
    in_the_task = {"assignee", "priority", "labels", "start", "due"}
    found: dict[str, set[str]] = {}
    for bench in BENCHES.values():
        sheet = SOURCES[bench.source].support
        unfed = {n for n in in_the_task - bench.fed if not isinstance(getattr(sheet, n), Works)}
        if unfed:
            found.setdefault(bench.source, set()).update(unfed)
    assert found == {source: set(reasons) for source, reasons in UNFED.items()}


@on_benches({b: "one bench is enough to test the check" for b in BENCHES if b != "demo"})
def test_the_check_notices_a_sheet_that_lies(bench):
    sheet = SOURCES[bench.source].support
    assert "does not" in disagreement("labels", replace(sheet, labels=Works()), bench)
    assert "change" in disagreement("due", replace(sheet, due=NotYet(1)), bench)
    assert "change" in disagreement("search", replace(sheet, search=NotYet(1)), bench)
    assert disagreement("search", replace(sheet, search=Search()), bench) is None


# Ports of one tracker: the same method on another tracker is new there.
ONE_TRACKER = {"CalDavSource": "caldav", "DemoTasks": "demo", "JiraChoices": "jira"}


def test_a_port_with_methods_of_one_tracker_names_the_tracker():
    assert {n.partition(".")[0] for n, to in ASSIGNED.items() if to == OWN} == set(ONE_TRACKER)


# Public methods of a provider that no port names.
UNNAMED = {
    "CalDavReader.set_hidden": "takes the person's list switches from the reader registry",
    "DemoTaskProvider.scoped": "picks whose demo statuses are read",
}


@on_benches()
def test_every_method_of_a_provider_is_named_by_a_port(bench):
    """A method no port names would pass by the assignments of test_support_sheet.py."""
    ports = [name.partition(".") for name in ASSIGNED if not name.startswith("Task.")]
    named = {n for port, _, n in ports if ONE_TRACKER.get(port, bench.source) == bench.source}

    def unnamed(provider) -> set[str]:
        kind = type(provider)
        methods = {n for n in dir(kind) if n[0] != "_" and callable(getattr(kind, n))}
        return {f"{kind.__name__}.{n}" for n in methods - named}

    assert bench.ask(unnamed) <= set(UNNAMED)
