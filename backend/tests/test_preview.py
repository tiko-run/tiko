import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime

from app.domain.boards import BoardDoc
from app.domain.preview import DARK, STICKY, draw, in_dark
from app.domain.welcome import welcome_doc

SVG = "{http://www.w3.org/2000/svg}"


def board(nodes, edges=()):
    return BoardDoc.model_validate({"nodes": nodes, "edges": list(edges)})


def node(node_id, kind, data, x=0, y=0, **extra):
    return {"id": node_id, "type": kind, "position": {"x": x, "y": y}, "data": data} | extra


def parsed(doc):
    svg = draw(doc)
    assert svg is not None
    return svg, ET.fromstring(svg)


def texts(root):
    return ["".join(el.itertext()) for el in root.iter(f"{SVG}text")]


GANTT = {
    "start": "2026-10-01",
    "end": "2026-10-31",
    "rows": [
        {"id": "a", "title": "Secret plan", "start": "2026-10-05", "end": "2026-10-09"},
        {"id": "b", "key": "DEV-2", "start": "2026-10-12", "end": "2026-10-20"},
    ],
}


def test_every_kind_of_element_is_drawn_in_its_place():
    svg, root = parsed(
        board(
            [
                node(
                    "f",
                    "frame",
                    {"title": "Sprint", "color": "blue"},
                    100,
                    100,
                    width=480,
                    height=320,
                ),
                node("c", "task_card", {"key": "DEV-1"}, 20, 30, parentId="f"),
                node("s", "sticky", {"text": "Ship it\non Friday", "color": "pink"}, 700, 100),
                node(
                    "sh",
                    "shape",
                    {"shape": "hexagon", "text": "Idea"},
                    700,
                    400,
                    width=160,
                    height=100,
                ),
                node("t", "text", {"text": "Notes"}, 0, 600),
                node("g", "module", {"kind": "gantt", "content": GANTT}, 0, 800),
                node("x", "module", {"kind": "future_kind", "content": {}}, 1000, 800),
                node("end", "anchor", {}, 1200, 0),
            ],
            [{"id": "e", "source": "s", "target": "end"}],
        )
    )
    assert texts(root) == ["Sprint", "DEV-1", "Ship iton Friday", "Idea", "Notes"]
    card = next(el for el in root.iter(f"{SVG}text") if el.text == "DEV-1")
    # Inside the frame: its own offset plus the frame's.
    assert (card.get("x"), card.get("y")) == ("130", "152")
    assert len(root.findall(f".//{SVG}line")) == 1
    gantt_bars = [el for el in root.iter(f"{SVG}rect") if el.get("height") == "18"]
    assert len(gantt_bars) == 2
    assert "#ffdeea" in svg and "#cef1ff" in svg


def test_no_task_title_gets_in():
    svg = draw(board([node("g", "module", {"kind": "gantt", "content": GANTT})]))
    assert svg is not None and "Secret" not in svg and "DEV-2" not in svg


def test_text_is_escaped():
    hostile = "<script>alert(1)</script> & \x07 ]]>"
    svg, root = parsed(board([node("s", "sticky", {"text": hostile})]))
    assert "<script" not in svg
    assert not list(root.iter(f"{SVG}script"))
    assert texts(root) == ["<script>alert(1)</script> &  ]]>"]


def test_the_dark_picture_recolors_the_board_and_not_its_words_or_pictures():
    words = "fill='#f5ecc6' stroke='#ffffff'"
    svg, _ = parsed(
        board(
            [
                node("s", "sticky", {"text": words, "color": "yellow"}, width=400, height=100),
                node("c", "task_card", {"key": "DEV-1"}, 0, 200),
                node("i", "image", {"w": 100, "h": 100, "color": "#ffffff"}, 0, 400),
            ]
        )
    )
    dark = in_dark(svg)
    assert texts(ET.fromstring(dark))[0] == words[:40]
    assert f"fill='{DARK[STICKY['yellow']]}'" in dark
    assert "style='fill:#ffffff'" in dark
    # No light fill is left in a tag.
    tags = "".join(part.split(">")[0] for part in dark.split("<"))
    assert "'#ffffff'" not in tags and STICKY["yellow"] not in tags


def test_a_calendar_is_drawn_as_a_month():
    svg, _ = parsed(board([node("c", "module", {"kind": "calendar", "content": {}})]))
    assert svg.count("V") == 6


def test_an_empty_board_has_no_preview():
    assert draw(BoardDoc()) is None
    assert draw(board([node("a", "anchor", {})])) is None


def test_the_welcome_board_draws():
    svg, _ = parsed(BoardDoc.model_validate(welcome_doc(datetime.now(UTC))))
    assert len(svg) < 50_000


def test_a_huge_board_stays_small_and_quick():
    nodes = [
        node(
            f"n{i}",
            "sticky",
            {"text": f"Sticky note number {i}\nwith a second line\nand a third"},
            (i % 50) * 220,
            (i // 50) * 220,
        )
        for i in range(2000)
    ]
    raw = BoardDoc.model_validate({"nodes": nodes}).model_dump_json(exclude_none=True)
    # CPU time, best of three: a busy CI runner stretches wall time, not the work done (#451).
    elapsed = []
    for _ in range(3):
        started = time.process_time()
        svg = draw(BoardDoc.model_validate_json(raw))
        elapsed.append(time.process_time() - started)
    assert svg is not None
    # SC-005: under 50 KB and 200 ms.
    assert len(svg.encode()) < 50_000
    assert min(elapsed) < 0.2, elapsed


def test_a_heavy_board_drops_text_then_elements_to_fit():
    text = "\n".join(["W" * 40] * 4)
    nodes = [
        node(f"n{i}", "sticky", {"text": text}, (i % 20) * 40, (i // 20) * 40) for i in range(400)
    ]
    edges = [{"id": f"e{i}", "source": f"n{i}", "target": f"n{i + 1}"} for i in range(399)]
    svg = draw(board(nodes, edges))
    assert svg is not None and len(svg.encode()) <= 50_000


def test_a_note_without_a_size_takes_the_size_of_its_text():
    _, root = parsed(board([node("s", "sticky", {"text": "Idea 0", "color": "green"})]))
    note = next(el for el in root.iter(f"{SVG}rect"))
    assert (note.get("width"), note.get("height")) == ("58", "28")


def test_a_frame_or_shape_without_a_size_is_not_drawn_as_on_the_board():
    doc = board(
        [
            node("t", "text", {"text": "Kept"}),
            node("f", "frame", {"title": "Ghost"}, 900, 900),
            node("sh", "shape", {"shape": "ellipse", "text": "Mood"}, 300, 0),
        ]
    )
    svg, root = parsed(doc)
    assert texts(root) == ["Kept"] and "ellipse" not in svg
    # Nor does it stretch the picture: the view box ends near the text.
    assert int(root.get("viewBox").split()[2]) < 400


def test_an_arrow_to_a_bare_end_stays_in_the_picture():
    doc = board(
        [
            node("s", "sticky", {"text": "Go"}, width=100, height=100),
            node("end", "anchor", {}, 900, 50),
        ],
        [{"id": "e", "source": "s", "target": "end"}],
    )
    _, root = parsed(doc)
    x, _, width, _ = (int(v) for v in root.get("viewBox").split())
    assert x + width >= 900 + 40


def test_a_caldav_card_is_drawn_without_its_long_id():
    _, root = parsed(
        board([node("c", "task_card", {"key": "stand-apple-1", "source": "caldav"}, 20, 30)])
    )
    assert "stand-apple-1" not in texts(root)


def test_a_code_block_is_drawn_in_monospace_and_folded_without_its_lines():
    doc = board(
        [
            node("k", "code", {"text": "def f():\n    return 1", "language": "python"}),
            node("z", "code", {"title": "Health", "text": "SECRET", "collapsed": True}, 0, 300),
        ]
    )
    svg, root = parsed(doc)
    assert texts(root) == ["def f():return 1", "Health"]
    assert "font-family='monospace'" in svg


def test_a_hidden_frame_shows_its_title_and_not_what_it_holds():
    nodes = [
        node("f", "frame", {"title": "Went well", "hidden": True}, width=400, height=300),
        node("s", "sticky", {"text": "secret"}, parentId="f", width=100, height=100),
    ]
    assert texts(parsed(board(nodes))[1]) == ["Went well"]
