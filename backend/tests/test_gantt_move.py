"""Moving rows between two Gantts (spec 067), on the cases the web app's move is checked by."""

import json
from datetime import date
from itertools import count
from pathlib import Path

import pytest

from app.domain.batch import Batch, plan
from app.domain.errors import NotApiElement, ValidationFailed
from app.domain.gantt_move import GanttMove, move_rows
from app.domain.modules import validate_module

CASES = json.loads(
    (Path(__file__).parents[2] / "frontend/src/modules/gantt/move.fixtures.json").read_text()
)


def moved(case: dict):
    ids = count(1)
    move = GanttMove(module="a", to="b", rows=case["rows"], today=date(2026, 12, 23), **case["api"])
    return move_rows(case["from"], case["to"], move, lambda: f"new-{next(ids)}")


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_moves_as_the_web_app_does(case):
    if "refused" in case:
        with pytest.raises(ValidationFailed):
            moved(case)
        return
    result, expected = moved(case), case["expect"]
    assert result.source == validate_module("gantt", expected["from"])
    assert result.target == validate_module("gantt", expected["to"])
    assert result.rows == expected["ids"]
    assert result.renamed == expected["renamed"]
    assert len(result.unlinked) == expected["unlinked"]


def gantt(content: dict) -> dict:
    return {
        "type": "module",
        "place": {"x": 0, "y": 0},
        "size": {"width": 900, "height": 400},
        "order": 1,
        "data": {"kind": "gantt", "title": "", "content": content},
    }


def test_both_plans_change_together_and_only_those_the_key_may_change():
    case = CASES[0]
    nodes = {
        "a": gantt(validate_module("gantt", case["from"])),
        "b": gantt(validate_module("gantt", case["to"])),
    }
    move = GanttMove(module="a", to="b", rows=["b"], today=date(2026, 12, 23))
    after, _, applied = plan(nodes, {}, Batch(move=move, mine=["a", "b"]))
    assert applied.overwrote == ["a", "b"]
    assert [r["id"] for r in after["a"]["data"]["content"]["rows"]] == ["a", "c"]
    with pytest.raises(NotApiElement):
        plan(nodes, {}, Batch(move=move, mine=["a"]))
    with pytest.raises(ValidationFailed):
        plan(nodes, {}, Batch(move=move.model_copy(update={"to": "a"}), mine=["a"]))
