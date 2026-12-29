import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.domain.boards import BoardDoc, check_doc, task_refs
from app.domain.errors import ValidationFailed
from app.domain.modules import content_bytes, validate_module

GANTT = {"start": "2026-10-01", "end": "2026-12-31", "scale": "week"}


def module(node_id, kind="gantt", content=None, parent=None):
    node = {
        "id": node_id,
        "type": "module",
        "position": {"x": 0, "y": 0},
        "data": {"kind": kind, "content": GANTT if content is None else content},
    }
    if parent:
        node["parentId"] = parent
    return node


def doc(nodes):
    return BoardDoc.model_validate({"nodes": nodes})


def test_known_kind_is_normalized():
    content = validate_module("gantt", GANTT | {"extra": 1})
    assert content == GANTT | {"labelWidth": 160, "rows": [], "milestones": [], "links": []}


def test_a_calendar_keeps_how_it_shows_tasks_and_its_own():
    assert validate_module("calendar", {}) == {
        "view": "month",
        "dueOnly": False,
        "hideDone": False,
        "off": [],
        "tasks": [],
        "plan": {},
    }
    days = {"jira:DEV-1": {"start": "2026-12-28", "end": "2027-01-05"}}
    assert validate_module("calendar", {"plan": days})["plan"] == days
    sprint = {"view": "custom", "range": {"start": "2026-12-28", "end": "2027-01-10"}}
    assert validate_module("calendar", sprint)["range"] == sprint["range"]
    own = {"tasks": [{"key": "DEV-1", "source": "jira"}]}
    assert task_refs(doc([module("c", "calendar", own)]), "demo") == ["jira:DEV-1"]


CALENDARS = json.loads(
    (Path(__file__).parents[2] / "frontend/src/modules/calendar/calendar.fixtures.json").read_text()
)


def filled(case: dict) -> dict:
    """`off`, `tasks` and `plan` say how many entries to fill in, as schema.test.ts does."""
    day = {"start": "2026-12-28", "end": "2026-12-28"}
    content = dict(case["content"])
    if count := case.get("off"):
        content["off"] = [f"jira:P{i}" for i in range(count)]
    if count := case.get("tasks"):
        content["tasks"] = [{"key": f"DEV-{i + 1}", "source": "jira"} for i in range(count)]
    if count := case.get("plan"):
        content["plan"] = {f"jira:DEV-{i + 1}": day for i in range(count)}
    return content


# The web app reads the same examples (frontend/src/modules/calendar/schema.test.ts).
@pytest.mark.parametrize("case", CALENDARS["valid"], ids=lambda case: case["name"])
def test_a_calendar_takes_what_it_can_show(case):
    assert validate_module("calendar", filled(case))


@pytest.mark.parametrize("case", CALENDARS["invalid"], ids=lambda case: case["name"])
def test_a_calendar_refuses_what_it_cannot_show(case):
    with pytest.raises(ValueError, match="calendar: "):
        validate_module("calendar", filled(case))


def test_a_calendar_refuses_a_key_its_tracker_cannot_have():
    with pytest.raises(ValueError, match="calendar: "):
        validate_module("calendar", {"tasks": [{"key": "no key", "source": "jira"}]})


def test_unknown_kind_passes_through():
    content = {"anything": [1, 2, {"deep": True}]}
    assert validate_module("future_thing", content) == content


def test_content_size_is_limited():
    with pytest.raises(ValueError, match="over 256 KB"):
        validate_module("future_thing", {"blob": "x" * 300_000})


def test_a_gantt_holds_768_kb_counted_as_compact_utf8():
    def plan(people: int) -> dict:
        # Cyrillic titles take two bytes a letter; people ids fill the stages.
        stage = {"type": "t", "start": "2026-10-05", "end": "2026-10-09"}
        rows = [
            {
                "id": f"r{i}",
                "title": "п" * 199,
                "start": "2026-10-05",
                "end": "2026-10-09",
                "stages": [
                    {
                        **stage,
                        "id": f"s{i}",
                        "people": [f"person-with-a-long-id-{k:03}" for k in range(people)],
                    }
                ],
            }
            for i in range(1000)
        ]
        return {"start": "2026-10-01", "end": "2026-12-31", "rows": rows}

    assert content_bytes(plan(3)) < 768 * 1024 < content_bytes(plan(10))
    assert validate_module("gantt", plan(3))
    with pytest.raises(ValueError, match="over 768 KB"):
        validate_module("gantt", plan(10))


def test_invalid_kind_name_rejected():
    with pytest.raises(ValidationError):
        doc([module("m", kind="Gantt")])


def test_invalid_content_names_the_kind():
    with pytest.raises(ValidationError, match="gantt: end before start"):
        doc([module("m", content=GANTT | {"end": "2026-09-01"})])


def test_module_round_trips_through_doc():
    board = doc([module("m"), module("u", kind="future_thing", content={"a": 1})])
    check_doc(board)
    nodes = board.model_dump(exclude_none=True)["nodes"]
    assert nodes[0]["data"]["content"]["start"] == "2026-10-01"
    assert nodes[1]["data"] == {"kind": "future_thing", "content": {"a": 1}}


def test_module_cannot_be_nested_or_a_parent():
    frame = {"id": "f", "type": "frame", "position": {"x": 0, "y": 0}, "data": {}}
    with pytest.raises(ValidationFailed, match="modules cannot be nested"):
        check_doc(doc([frame, module("m", parent="f")]))
    card = {
        "id": "c",
        "type": "task_card",
        "position": {"x": 0, "y": 0},
        "data": {"key": "DEV-1"},
        "parentId": "m",
    }
    with pytest.raises(ValidationFailed, match="must follow its parent frame"):
        check_doc(doc([module("m"), card]))


def test_task_refs_include_module_rows():
    rows = [
        {"id": "r1", "key": "DEV-3", "start": "2026-10-01", "end": "2026-10-02"},
        {"id": "r2", "title": "Plain", "start": "2026-10-01", "end": "2026-10-02"},
    ]
    card = {"id": "c", "type": "task_card", "position": {"x": 0, "y": 0}, "data": {"key": "DEV-1"}}
    board = doc([card, module("m", content=GANTT | {"rows": rows}), module("u", "x", {"rows": 1})])
    assert task_refs(board, "jira") == ["jira:DEV-1", "jira:DEV-3"]


def test_a_plan_is_counted_as_the_web_app_counts_it():
    fixture = json.loads(
        (Path(__file__).parents[2] / "frontend/src/modules/gantt/size.fixtures.json").read_text()
    )
    # Counted as stored: with the defaults the server adds.
    assert content_bytes(validate_module("gantt", fixture["content"])) == fixture["bytes"]
