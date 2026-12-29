"""A small SVG picture of a board, drawn from its document alone.

Nothing outside the document is read, so no task title or tracker name can get in. One picture
is drawn and kept, in the colors of the light theme; `in_dark` recolors it as it is served.
"""

import re
from datetime import date
from xml.sax.saxutils import escape

from app.domain.boards import (
    BoardDoc,
    CodeNode,
    FrameNode,
    ImageNode,
    ModuleNode,
    Node,
    ShapeNode,
    StickyNode,
    TaskCardNode,
    TextNode,
)
from app.domain.errors import NotFound
from app.domain.ports import BoardRepo
from app.domain.sources import readable_key

WIDTH, HEIGHT = 320, 200
# Raised whenever the picture changes for the same board, so kept and cached pictures are redrawn.
DRAWING = 6
# Board units around the content, so nothing touches the card's edge.
MARGIN = 40
# The largest elements win past this: a huge board stays small and quick to draw (SC-005).
MAX_DRAWN = 400
MAX_BYTES = 48_000
MAX_LINES, MAX_CHARS = 4, 40
# Text smaller than this on the picture is noise and bytes: elements are drawn without it.
MIN_TEXT_PX = 2
GANTT_HEADER, GANTT_ROW = 48, 34
CALENDAR_HEADER, CALENDAR_WEEKS = 64, 5

LINE = "#81878f"
INK = "#1c1f24"
ACCENT = "#3280dd"
# What lies on the board: cards, code blocks and modules, with the edge around them.
CARD = "#ffffff"
EDGE = "#d9dde2"
STICKY = {
    "yellow": "#f5ecc6",
    "orange": "#ffe4ca",
    "pink": "#ffdeea",
    "violet": "#f0e4ff",
    "blue": "#cef1ff",
    "green": "#d5f5da",
}
# The same colors in the dark theme, as `index.css` of the web app has them.
DARK = {
    LINE: "#949ba6",
    INK: "#efebe4",
    ACCENT: "#5f9ff0",
    CARD: "#24282d",
    EDGE: "#3f454d",
    STICKY["yellow"]: "#584c2c",
    STICKY["orange"]: "#62422d",
    STICKY["pink"]: "#5f3c44",
    STICKY["violet"]: "#4c425f",
    STICKY["blue"]: "#314b5e",
    STICKY["green"]: "#344f3d",
}
# Inside a tag only: words of a note may look like an attribute, but no ">" follows them, as it
# is escaped there.
_PAINT = re.compile(r"(fill|stroke)='(#[0-9a-f]{6})'(?=[^<>]*>)")
FONT = "system-ui, sans-serif"
SLANT, CAP = 0.2, 0.12
# Sizes the web app gives an element that has none stored; a frame or shape without one is
# drawn at zero size there, so here it is not drawn either.
SIZE = {
    "task_card": (240, 72),
    "text": (240, 0),
    "code": (480, 0),
    "module": (960, 320),
}
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]")

Box = tuple[float, float, float, float]
# The header of a code block: language, copy and fold.
CODE_HEAD = 32


def _text(value: str) -> str:
    return escape(_CONTROL.sub("", value))


def _lines(text: str) -> list[str]:
    out: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if line:
            out.append(line[:MAX_CHARS])
        if len(out) == MAX_LINES:
            break
    return out


def _n(value: float) -> str:
    return str(round(value))


def _fit(text: str) -> tuple[float, float]:
    # What the board measures for a note with no size stored: it grows with its text.
    lines = _lines(text) or [""]
    return max(40, 7 * max(len(line) for line in lines) + 16), 20 * len(lines) + 8


def _size(node: Node) -> tuple[float, float]:
    width, height = SIZE.get(node.type, (0, 0))
    if isinstance(node, StickyNode) and not (node.width and node.height):
        fit = _fit(node.data.text)
        return node.width or fit[0], node.height or fit[1]
    if isinstance(node, ImageNode):
        return node.width or node.data.w, node.height or node.data.h
    width = node.width or width
    if node.height:
        return width, node.height
    if isinstance(node, TextNode):
        return width, 20 * max(1, len(_lines(node.data.text)))
    if isinstance(node, CodeNode):
        rows = 0 if node.data.collapsed else max(1, len(_lines(node.data.text)))
        return width, CODE_HEAD + 18 * rows
    return width, height


def _boxes(doc: BoardDoc) -> dict[str, Box]:
    """Each node's box on the board; a child's position is relative to its parent."""
    boxes: dict[str, Box] = {}
    for node in doc.nodes:
        x, y = node.position.x, node.position.y
        if node.parentId in boxes:
            x, y = x + boxes[node.parentId][0], y + boxes[node.parentId][1]
        boxes[node.id] = (x, y, *_size(node))
    return boxes


def _shape_path(kind: str, x: float, y: float, w: float, h: float) -> str:
    def p(px: float, py: float) -> str:
        return f"{_n(x + px)} {_n(y + py)}"

    s, mx, my = w * SLANT, w / 2, h / 2
    if kind == "ellipse":
        return f"<ellipse cx='{_n(x + mx)}' cy='{_n(y + my)}' rx='{_n(mx)}' ry='{_n(my)}'"
    if kind in ("rectangle", "rounded"):
        radius = min(w, h) * 0.2 if kind == "rounded" else 0
        return f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='{_n(radius)}'"
    if kind == "cylinder":
        ry = h * CAP
        return (
            f"<path d='M{p(0, ry)}A{_n(mx)} {_n(ry)} 0 0 1 {p(w, ry)}V{_n(y + h - ry)}"
            f"A{_n(mx)} {_n(ry)} 0 0 1 {p(0, h - ry)}Z"
            f"M{p(0, ry)}A{_n(mx)} {_n(ry)} 0 0 0 {p(w, ry)}'"
        )
    points = {
        "rhombus": [(mx, 0), (w, my), (mx, h), (0, my)],
        "triangle": [(mx, 0), (w, h), (0, h)],
        "parallelogram": [(s, 0), (w, 0), (w - s, h), (0, h)],
        "hexagon": [(s, 0), (w - s, 0), (w, my), (w - s, h), (s, h), (0, my)],
    }[kind]
    return "<path d='M" + "L".join(p(px, py) for px, py in points) + "Z'"


def _gantt(node: ModuleNode, x: float, y: float, w: float, h: float) -> list[str]:
    content = node.data.content
    out = [
        f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='6'"
        f" fill='{CARD}' stroke='{EDGE}'/>"
    ]
    try:
        start = date.fromisoformat(content["start"])
        days = max(1, (date.fromisoformat(content["end"]) - start).days + 1)
    except (KeyError, TypeError, ValueError):
        return out
    left = x + content.get("labelWidth", 160)
    span = x + w - left
    parents = {row.get("parent") for row in content.get("rows", [])}
    for i, row in enumerate(content.get("rows", [])):
        top = y + GANTT_HEADER + i * GANTT_ROW + 8
        if top + 18 > y + h or span <= 0:
            break
        try:
            first = (date.fromisoformat(row["start"]) - start).days
            last = (date.fromisoformat(row["end"]) - start).days + 1
        except (KeyError, TypeError, ValueError):
            continue
        first, last = max(0, first), min(days, last)
        if last <= first:
            continue
        opacity = ".35" if row.get("id") in parents else ".7"
        out.append(
            f"<rect x='{_n(left + span * first / days)}' y='{_n(top)}'"
            f" width='{_n(span * (last - first) / days)}' height='18' rx='4'"
            f" fill='{ACCENT}' fill-opacity='{opacity}'/>"
        )
    return out


def _calendar(x: float, y: float, w: float, h: float) -> list[str]:
    """An empty month: its tasks come from cards and trackers, which the picture does not read."""
    top = min(y + CALENDAR_HEADER, y + h)
    day, week = w / 7, (y + h - top) / CALENDAR_WEEKS
    grid = [f"M{_n(x + day * i)} {_n(top)}V{_n(y + h)}" for i in range(1, 7)]
    grid += [f"M{_n(x)} {_n(top + week * i)}H{_n(x + w)}" for i in range(CALENDAR_WEEKS)]
    return [
        f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='6'"
        f" fill='{CARD}' stroke='{EDGE}'/>",
        f"<path d='{''.join(grid)}' fill='none' stroke='{EDGE}'/>",
    ]


def _lines_svg(
    lines: list[str], x: float, y: float, size: int, color: str, mono: bool = False
) -> str:
    if not lines:
        return ""
    spans = "".join(
        f"<tspan x='{_n(x)}' dy='{0 if i == 0 else round(size * 1.3)}'>{_text(line)}</tspan>"
        for i, line in enumerate(lines)
    )
    font = " font-family='monospace'" if mono else ""
    return (
        f"<text x='{_n(x)}' y='{_n(y + size)}' font-size='{size}'{font} fill='{color}'>"
        f"{spans}</text>"
    )


def _node(node: Node, box: Box, words: bool) -> list[str]:
    x, y, w, h = box
    if w <= 0 or h <= 0:
        return []
    if isinstance(node, FrameNode):
        color = STICKY.get(node.data.color or "")
        fill = f"fill='{color}' fill-opacity='.6'" if color else f"fill='{LINE}' fill-opacity='.08'"
        out = [
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='6'"
            f" {fill} stroke='{EDGE}'/>"
        ]
        if words and node.data.title.strip():
            out.append(
                f"<text x='{_n(x)}' y='{_n(y - 8)}' font-size='13' fill='{LINE}'>"
                f"{_text(node.data.title.strip()[:MAX_CHARS])}</text>"
            )
        return out
    if isinstance(node, StickyNode):
        color = STICKY.get(node.data.color, STICKY["yellow"])
        return [
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='4'"
            f" fill='{color}'/>",
            _lines_svg(_lines(node.data.text), x + 8, y + 4, 13, INK) if words else "",
        ]
    if isinstance(node, ShapeNode):
        color = STICKY.get(node.data.color)
        if color:
            fill = f"fill='{color}'"
        elif node.data.color == "surface":
            fill = f"fill='{LINE}' fill-opacity='.08'"
        else:
            fill = "fill='none'"
        text = _lines(node.data.text)[:1] if words else []
        label = ""
        if text:
            label = (
                f"<text x='{_n(x + w / 2)}' y='{_n(y + h / 2 + 5)}' font-size='14'"
                f" text-anchor='middle' fill='{INK if color else LINE}'>{_text(text[0])}</text>"
            )
        stroke = INK if color else LINE
        return [f"{_shape_path(node.data.shape, x, y, w, h)} {fill} stroke='{stroke}'/>", label]
    if isinstance(node, TextNode):
        if words:
            return [_lines_svg(_lines(node.data.text), x, y, 16, LINE)]
        return [
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}'"
            f" fill='{LINE}' fill-opacity='.3'/>"
        ]
    if isinstance(node, CodeNode):
        out = [
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='6'"
            f" fill='{CARD}' stroke='{EDGE}'/>"
        ]
        if words and node.data.title:
            out.append(
                f"<text x='{_n(x + 10)}' y='{_n(y + 21)}' font-size='13' fill='{LINE}'>"
                f"{_text(node.data.title[:MAX_CHARS])}</text>"
            )
        if words and not node.data.collapsed:
            out.append(_lines_svg(_lines(node.data.text), x + 10, y + CODE_HEAD, 13, LINE, True))
        return out
    if isinstance(node, ImageNode):
        # The picture's own colour, the same in both themes, so not an attribute `in_dark` reads;
        # its bytes stay out of a drawing made from the document.
        return [
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}'"
            f" style='fill:{node.data.color}'/>"
        ]
    if isinstance(node, TaskCardNode):
        card = (
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='6'"
            f" fill='{CARD}' stroke='{EDGE}'/>"
        )
        # An id that means nothing to people, as a CalDAV key is, leaves the card bare.
        if not words or not readable_key(node.data.source):
            return [card]
        return [
            card,
            f"<text x='{_n(x + 10)}' y='{_n(y + 22)}' font-size='13' font-family='monospace'"
            f" fill='{ACCENT}'>{_text(node.data.key)}</text>",
        ]
    if isinstance(node, ModuleNode) and node.data.kind == "gantt":
        return _gantt(node, x, y, w, h)
    if isinstance(node, ModuleNode) and node.data.kind == "calendar":
        return _calendar(x, y, w, h)
    if isinstance(node, ModuleNode):
        return [
            f"<rect x='{_n(x)}' y='{_n(y)}' width='{_n(w)}' height='{_n(h)}' rx='6'"
            f" fill='{LINE}' fill-opacity='.12'/>"
        ]
    # Anchors are arrow ends and timers sit on other elements: neither is drawn.
    return []


def draw(doc: BoardDoc) -> str | None:
    """The board as a WIDTH by HEIGHT SVG; None when there is nothing to draw."""
    boxes = _boxes(doc)
    cap, text = MAX_DRAWN, True
    while True:
        svg = _draw(doc, boxes, cap, text)
        if svg is None or len(svg.encode()) <= MAX_BYTES or cap == 1:
            return svg
        # Too heavy: text goes first, then half of the smallest elements at a time.
        cap, text = (cap, False) if text else (max(1, cap // 2), False)


def _hidden(doc: BoardDoc) -> set[str]:
    """What sits in frames whose content is hidden."""
    frames = {n.id for n in doc.nodes if isinstance(n, FrameNode) and n.data.hidden}
    return {n.id for n in doc.nodes if n.parentId in frames}


def _draw(doc: BoardDoc, boxes: dict[str, Box], cap: int, text: bool) -> str | None:
    hidden = _hidden(doc)
    shown = [
        n
        for n in doc.nodes
        if n.type not in ("anchor", "timer")
        and n.id not in hidden
        and boxes[n.id][2] > 0
        and boxes[n.id][3] > 0
    ]
    if len(shown) > cap:
        by_area = sorted(shown, key=lambda n: boxes[n.id][2] * boxes[n.id][3], reverse=True)
        keep = {n.id for n in by_area[:cap]}
        shown = [n for n in shown if n.id in keep]
    if not shown:
        return None
    drawn = {n.id for n in shown} | {
        n.id for n in doc.nodes if n.type == "anchor" and n.id not in hidden
    }
    lines: list[Box] = []
    for edge in doc.edges:
        if len(lines) < cap and edge.source in drawn and edge.target in drawn:
            (sx, sy, sw, sh), (tx, ty, tw, th) = boxes[edge.source], boxes[edge.target]
            lines.append((sx + sw / 2, sy + sh / 2, tx + tw / 2, ty + th / 2))
    edges = [
        f"<line x1='{_n(x1)}' y1='{_n(y1)}' x2='{_n(x2)}' y2='{_n(y2)}'/>"
        for x1, y1, x2, y2 in lines
    ]

    # An arrow may end on a bare anchor past every element, so its ends count too.
    xs = [x for line in lines for x in (line[0], line[2])]
    ys = [y for line in lines for y in (line[1], line[3])]
    left = min([boxes[n.id][0] for n in shown] + xs) - MARGIN
    # A frame's title sits above it.
    top = min([boxes[n.id][1] - (24 if n.type == "frame" else 0) for n in shown] + ys) - MARGIN
    right = max([boxes[n.id][0] + boxes[n.id][2] for n in shown] + xs) + MARGIN
    bottom = max([boxes[n.id][1] + boxes[n.id][3] for n in shown] + ys) + MARGIN
    scale = min(WIDTH / (right - left), HEIGHT / (bottom - top))
    words = text and 13 * scale >= MIN_TEXT_PX
    frames = [part for n in shown if n.type == "frame" for part in _node(n, boxes[n.id], words)]
    rest = [part for n in shown if n.type != "frame" for part in _node(n, boxes[n.id], words)]
    edge_group = f"<g stroke='{LINE}' stroke-width='1.5'>{''.join(edges)}</g>" if edges else ""
    view = f"{_n(left)} {_n(top)} {_n(right - left)} {_n(bottom - top)}"
    return (
        f"<svg xmlns='http://www.w3.org/2000/svg' width='{WIDTH}' height='{HEIGHT}'"
        f" viewBox='{view}' preserveAspectRatio='xMidYMid meet' font-family='{FONT}'>"
        f"<style>*{{vector-effect:non-scaling-stroke}}</style>"
        f"{''.join(frames)}{edge_group}{''.join(rest)}</svg>"
    )


def in_dark(svg: str) -> str:
    """The picture in the colors of the dark theme."""
    return _PAINT.sub(lambda m: f"{m[1]}='{DARK.get(m[2], m[2])}'", svg)


def preview_tag(version: int) -> str:
    return f"{version}.{DRAWING}"


def board_preview(board_id: str, boards: BoardRepo, seen: set[str]) -> tuple[str, str | None]:
    """The tag of the board's preview and the preview, or no preview when the caller has `seen`
    that tag. Drawn here, not on save, so a save is never held up."""
    found = boards.preview(board_id, DRAWING)
    if found is None:
        raise NotFound("board not found")
    version, svg = found
    if preview_tag(version) in seen:
        return preview_tag(version), None
    if svg is None:
        record = boards.get(board_id)
        if record is None:
            raise NotFound("board not found")
        svg = draw(record.doc)
        if svg is None:
            raise NotFound("board has nothing to preview")
        version = record.version
        boards.keep_preview(board_id, version, DRAWING, svg)
    return preview_tag(version), svg
