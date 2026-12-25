"""Planning API batches on a board's stored state (spec 046)."""

import re
from pathlib import Path

import pytest

from app.domain import boards, layout
from app.domain.batch import _STYLES, Batch, Change, NewElement, plan
from app.domain.errors import ElementLocked, KeepsPeopleWork, ValidationFailed, VoteRunning

FRONTEND = Path(__file__).parents[2] / "frontend/src/canvas"


def node(kind: str, x: float, y: float, parent: str | None = None, **data) -> dict:
    place = {"x": x, "y": y} | ({"parentId": parent} if parent else {})
    size = {"width": 480, "height": 320} if kind == "frame" else {"width": 200, "height": 200}
    defaults = {
        "frame": {"title": "F"},
        "sticky": {"text": "", "color": "yellow"},
        "text": {"text": ""},
        "timer": {"note": "", "done": False},
    }
    return {"type": kind, "place": place, "size": size, "order": 1, "data": defaults[kind] | data}


def test_sizes_match_what_the_web_app_makes():
    shown = (FRONTEND / "Canvas.tsx").read_text()
    for kind, name in (("frame", "frame"), ("sticky", "sticky")):
        match = re.search(rf"{name}: {{ width: (\d+), height: (\d+)", shown)
        assert match, name
        assert layout.SIZES[kind] == (int(match.group(1)), int(match.group(2)))
    assert re.search(r"text: { width: (\d+)", shown).group(1) == str(int(layout.SIZES["text"][0]))
    assert re.search(r"code: { width: (\d+)", shown).group(1) == str(int(layout.SIZES["code"][0]))
    pattern = r"CARD_GUESS: Size = { width: (\d+), height: (\d+)"
    card = re.search(pattern, (FRONTEND / "layout.ts").read_text())
    assert layout.SIZES["task_card"] == (int(card.group(1)), int(card.group(2)))
    pattern = r"SHAPE_SIZE = { width: (\d+), height: (\d+)"
    shape = re.search(pattern, (FRONTEND / "shapes.ts").read_text())
    assert layout.SIZES["shape"] == (int(shape.group(1)), int(shape.group(2)))


def test_removing_a_frame_leaves_its_content_where_it_was():
    nodes = {"f": node("frame", 100, 100), "n": node("sticky", 10, 20, "f")}
    planned, _, applied = plan(nodes, {}, Batch(removes=["f"], mine=["f"]))
    assert applied.removed == ["f"]
    assert planned["n"]["place"] == {"x": 110, "y": 120}


def test_a_reminder_on_an_element_keeps_it_from_going():
    nodes = {"n": node("sticky", 0, 0), "t": node("timer", 0, 0, "n")}
    with pytest.raises(KeepsPeopleWork):
        plan(nodes, {}, Batch(removes=["n"], mine=["n"]))


def test_an_api_arrow_goes_with_its_element():
    nodes = {"a": node("sticky", 0, 0), "b": node("sticky", 300, 0)}
    edges = {"e": {"source": "a", "target": "b"}}
    planned, kept, _ = plan(nodes, edges, Batch(removes=["a"], mine=["a", "e"]))
    assert "a" not in planned and kept == {}


def test_a_frame_grows_to_hold_what_is_placed_in_it():
    nodes = {"f": node("frame", 0, 0)}
    adds = [NewElement(id=f"n{i}", kind="note", frame="f") for i in range(6)]
    planned, _, _ = plan(nodes, {}, Batch(adds=adds))
    frame = planned["f"]["size"]
    for i in range(6):
        place = planned[f"n{i}"]["place"]
        assert place["parentId"] == "f"
        assert place["x"] + 200 <= frame["width"] and place["y"] + 200 <= frame["height"]


def test_a_card_takes_no_size_and_text_takes_a_width_only():
    with pytest.raises(ValueError):
        NewElement(kind="card", ref="DEMO-1", w=100)
    with pytest.raises(ValueError):
        NewElement(kind="text", h=50)
    nodes = {"n": node("sticky", 0, 0)}
    with pytest.raises(ValidationFailed):
        plan(nodes, {}, Batch(changes=[Change(id="n", shape="ellipse")], mine=["n"]))


def test_names_the_browser_holds_are_not_ids():
    with pytest.raises(ValueError):
        NewElement(id="constructor", kind="note")


def test_every_style_is_a_field_of_the_stored_element():
    models = {
        "sticky": boards.StickyData,
        "shape": boards.ShapeData,
        "text": boards.TextData,
        "frame": boards.FrameData,
    }
    for kind, styles in _STYLES.items():
        assert styles <= set(models[kind].model_fields), kind


@pytest.mark.parametrize(("given", "stored"), [(270, -90), (180, -180), (-190.6, 169), (725, 5)])
def test_rotation_is_folded_as_the_rotate_handle_stores_it(given, stored):
    assert Change(id="n", rotation=given).rotation == stored


def test_a_running_vote_keeps_the_look_too():
    nodes = {"n": node("sticky", 0, 0)}
    with pytest.raises(VoteRunning):
        plan(nodes, {}, Batch(changes=[Change(id="n", bold=True)]), frozenset({"n"}))


def change(**fields) -> Batch:
    return Batch(changes=[Change(**fields)], by="ann")


def test_a_locked_element_refuses_every_change_but_unlocking():
    nodes = {"f": node("frame", 0, 0), "n": node("sticky", 10, 20, "f", lock="bob")}
    for fields in (
        {"x": 5, "y": 5},
        {"w": 300},
        {"color": "pink"},
        {"frame": None},
        {"locked": True, "x": 5, "y": 5},
    ):
        with pytest.raises(ElementLocked):
            plan(nodes, {}, change(id="n", **fields))
    for gone in ("n", "f"):
        with pytest.raises(ElementLocked):
            plan(nodes, {}, Batch(removes=[gone], mine=["n", "f"]))
    planned, _, _ = plan(nodes, {}, change(id="n", locked=False, x=5, y=5))
    assert planned["n"]["place"] == {"x": 5, "y": 5, "parentId": "f"}
    assert "lock" not in planned["n"]["data"]
    # The frame itself is free: it moves with what is locked in it.
    planned, _, _ = plan(nodes, {}, change(id="f", x=500, y=0))
    assert planned["f"]["place"]["x"] == 500


def test_locking_applies_the_rest_of_the_change_first_and_keeps_who_locked():
    planned, _, _ = plan({"n": node("sticky", 0, 0)}, {}, change(id="n", locked=True, x=5, y=5))
    assert planned["n"]["place"]["x"] == 5 and planned["n"]["data"]["lock"] == "ann"
    again, _, _ = plan(
        {"n": planned["n"]}, {}, Batch(changes=[Change(id="n", locked=True)], by="bob")
    )
    assert again["n"]["data"]["lock"] == "ann"


def test_an_element_joins_and_leaves_a_group_unless_locked():
    nodes = {"n": node("sticky", 0, 0), "k": node("sticky", 0, 0, lock="bob", group="g1")}
    planned, _, _ = plan(nodes, {}, change(id="n", group="g1"))
    assert planned["n"]["data"]["group"] == "g1"
    left, _, _ = plan(planned, {}, change(id="n", group=None))
    assert "group" not in left["n"]["data"]
    for group in (None, "g2"):
        with pytest.raises(ElementLocked):
            plan(nodes, {}, change(id="k", group=group))
    # A vote keeps the words and the look; which elements go together is neither.
    voted, _, _ = plan(nodes, {}, change(id="n", group="g1"), frozenset({"n"}))
    assert voted["n"]["data"]["group"] == "g1"


@pytest.mark.parametrize("kind", ["frame", "timer"])
def test_only_what_lives_in_a_frame_takes_a_group(kind):
    with pytest.raises(ValidationFailed):
        plan({"n": node(kind, 0, 0)}, {}, change(id="n", group="g1"))


def test_reminders_and_arrows_cannot_be_locked():
    nodes = {"a": node("sticky", 0, 0), "b": node("sticky", 300, 0), "t": node("timer", 0, 0)}
    edges = {"e": {"source": "a", "target": "b"}}
    for element_id in ("t", "e"):
        with pytest.raises(ValidationFailed):
            plan(nodes, edges, change(id=element_id, locked=True))


def test_a_locked_frame_takes_elements_that_fit_and_does_not_grow():
    nodes = {"f": node("frame", 0, 0, lock="bob")}
    planned, _, _ = plan(nodes, {}, Batch(adds=[NewElement(id="n", kind="note", frame="f")]))
    assert planned["n"]["place"]["parentId"] == "f"
    adds = [NewElement(id=f"n{i}", kind="note", frame="f") for i in range(6)]
    with pytest.raises(ElementLocked):
        plan(nodes, {}, Batch(adds=adds))


def test_a_size_word_and_a_number_replace_each_other():
    nodes = {"t": node("text", 0, 0, size="large"), "n": node("sticky", 0, 0)}
    planned, _, _ = plan(nodes, {}, change(id="t", font_size=33, align="center"))
    assert planned["t"]["data"]["font"] == 33 and planned["t"]["data"]["align"] == "center"
    planned, _, _ = plan({"t": planned["t"]}, {}, change(id="t", size="small"))
    assert planned["t"]["data"]["size"] == "small" and "font" not in planned["t"]["data"]
    with pytest.raises(ValidationFailed):
        plan(nodes, {}, change(id="n", size="small"))
    for size in (7, 145):
        with pytest.raises(ValueError):
            Change(id="n", font_size=size)


def test_a_locked_frame_is_hidden_and_shown_but_not_recoloured():
    nodes = {"f": node("frame", 0, 0, lock="bob"), "n": node("sticky", 10, 20, "f")}
    planned, _, _ = plan(nodes, {}, change(id="f", hidden=True))
    assert planned["f"]["data"]["hidden"] is True
    again, _, _ = plan(planned, {}, change(id="f", hidden=False))
    assert "hidden" not in again["f"]["data"]
    with pytest.raises(ElementLocked):
        plan(nodes, {}, change(id="f", hidden=True, color="pink"))
    with pytest.raises(ValidationFailed):
        plan(nodes, {}, change(id="n", hidden=True))


def test_a_frame_of_a_running_vote_is_not_hidden():
    nodes = {"f": node("frame", 0, 0), "n": node("sticky", 10, 20, "f")}
    with pytest.raises(VoteRunning):
        plan(nodes, {}, change(id="f", hidden=True), frozenset({"n"}))


def test_an_element_of_a_running_vote_does_not_go_into_a_hidden_frame():
    nodes = {"f": node("frame", 0, 0), "n": node("sticky", 900, 20)}
    hide, into = Change(id="f", hidden=True), Change(id="n", frame="f")
    batches = [[hide, into], [into, hide]]
    for changes in batches:
        with pytest.raises(VoteRunning):
            plan(nodes, {}, Batch(changes=changes), frozenset({"n"}))
    hidden, _, _ = plan(nodes, {}, Batch(changes=[hide]))
    with pytest.raises(VoteRunning):
        plan(hidden, {}, Batch(changes=[into]), frozenset({"n"}))
    assert plan(hidden, {}, Batch(changes=[into]))[0]["n"]["place"]["parentId"] == "f"


def test_only_a_note_becomes_a_stack():
    nodes = {"n": node("sticky", 0, 0), "t": node("text", 0, 0)}
    planned, _, _ = plan(nodes, {}, change(id="n", stack=True))
    assert planned["n"]["data"]["stack"] is True
    with pytest.raises(ValidationFailed):
        plan(nodes, {}, change(id="t", stack=True))
