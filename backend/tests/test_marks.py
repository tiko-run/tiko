"""Marks in the text of elements (spec 068): the reading shared with the web app, and the API."""

import json
from pathlib import Path

import pytest

from app.domain.batch import Batch, Change, NewElement, plan
from app.domain.boards import MARKDOWN_MAX, BoardDoc
from app.domain.errors import ValidationFailed
from app.domain.live import LiveDoc
from app.domain.marks import read_marks
from tests.test_batch import node
from tests.test_live_doc import as_json, board, sticky

CASES = json.loads((Path(__file__).parents[2] / "frontend/src/lib/marks.fixtures.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=lambda case: repr(case["markdown"])[:40])
def test_reads_as_the_web_app_does(case):
    assert read_marks(case["markdown"]) == (case["words"], case["marked"])


def test_an_element_added_with_marks_keeps_its_words_apart():
    adds = [
        NewElement(id="a", kind="note", markdown="**Ship** on [Friday](https://a.dev)"),
        NewElement(id="b", kind="text", markdown="nothing marked"),
        NewElement(id="c", kind="shape", shape="rectangle", markdown="*ok?*"),
    ]
    planned, _, _ = plan({}, {}, Batch(adds=adds))
    assert planned["a"]["data"]["text"] == "Ship on Friday"
    assert planned["a"]["data"]["markdown"] == "**Ship** on [Friday](https://a.dev)"
    assert planned["b"]["data"] == {"text": "nothing marked"}
    assert planned["c"]["data"]["text"] == "ok?"


def test_new_words_take_the_old_marks_off():
    nodes = {"n": node("sticky", 0, 0, text="a b", markdown="**a** b")}
    looks = plan(nodes, {}, Batch(changes=[Change(id="n", color="pink")], mine=["n"]))[0]
    assert looks["n"]["data"]["markdown"] == "**a** b"
    plain = plan(nodes, {}, Batch(changes=[Change(id="n", text="a c")], mine=["n"]))[0]
    assert plain["n"]["data"]["text"] == "a c" and "markdown" not in plain["n"]["data"]
    marked = plan(nodes, {}, Batch(changes=[Change(id="n", markdown="- *c*")], mine=["n"]))[0]
    assert marked["n"]["data"]["text"] == "- c" and marked["n"]["data"]["markdown"] == "- *c*"


def test_markdown_goes_only_where_it_shows_and_never_beside_text():
    for fields in ({"kind": "frame"}, {"kind": "code"}, {"kind": "note", "text": "a"}):
        with pytest.raises(ValueError):
            NewElement(markdown="*a*", **fields)
    with pytest.raises(ValueError):
        Change(id="n", text="a", markdown="*a*")
    with pytest.raises(ValidationFailed):
        plan(
            {"f": node("frame", 0, 0)},
            {},
            Batch(changes=[Change(id="f", markdown="*a*")], mine=["f"]),
        )
    with pytest.raises(ValidationFailed):
        plan({}, {}, Batch(adds=[NewElement(id="a", kind="note", markdown="a" * 5001)]))


def test_marks_survive_the_board_and_a_vote_and_too_many_do_not():
    marked = sticky("s", data={"text": "a b", "color": "yellow", "markdown": "**a** b"})
    start = board([marked])
    assert BoardDoc.model_validate(as_json(start)) == start
    live = LiveDoc()
    live.apply_json(start)
    last, _ = live.repair(start, frozenset({"s"}))
    with live.doc.transaction():
        data = live.doc["nodes"]["s"]["data"]
        data["text"], data["markdown"] = "c", "**c**"
    fixed, notes = live.repair(last, frozenset({"s"}))
    kept = as_json(fixed)["nodes"][0]["data"]
    assert (kept["text"], kept["markdown"], notes) == ("a b", "**a** b", ["locked_restored"])
    with live.doc.transaction():
        live.doc["nodes"]["s"]["data"]["markdown"] = "a" * (MARKDOWN_MAX + 1)
    fixed, notes = live.repair(fixed)
    assert (
        notes == ["node_restored"] and as_json(fixed)["nodes"][0]["data"]["markdown"] == "**a** b"
    )
