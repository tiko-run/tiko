"""Seed boards for the zoom bench: `500x1` is 500 cards, notes, shapes and texts and one Gantt.

Every third element has an arrow. Prints the boards as JSON for `bench.mjs`.
Stdlib only: `python seed.py --base http://localhost:3000 --password <admin> 500x1 1990x1`.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "gantt"))
from seed import client, gantt  # noqa: E402

COLORS = ["yellow", "orange", "pink", "violet", "blue", "green"]
SHAPES = ["rectangle", "ellipse", "rhombus", "triangle", "parallelogram", "hexagon"]


def element(i: int) -> dict:
    color = COLORS[i % 6]
    kinds = [
        {
            "type": "sticky",
            "width": 220,
            "height": 180,
            "data": {"text": f"Note {i}: which documents do we need", "color": color},
        },
        {
            "type": "shape",
            "width": 200,
            "height": 140,
            "data": {"shape": SHAPES[i % 6], "text": f"Shape {i}", "color": color},
        },
        {
            "type": "task_card",
            "data": {"key": f"DEMO-{i % 12 + 1}", "source": "demo", "collapsed": False},
        },
        {
            "type": "text",
            "width": 240,
            "height": 60,
            "data": {"text": f"Text {i}\nsecond line"},
        },
    ]
    position = {"x": i % 25 * 300, "y": i // 25 * 260}
    return {"id": f"n{i}", "position": position, **kinds[i % 4]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://localhost:3000")
    parser.add_argument("--username", default="admin")
    parser.add_argument("--password", required=True)
    parser.add_argument("boards", nargs="+", help="elements x Gantts, such as 500x1")
    args = parser.parse_args()
    call = client(args.base)
    status, _ = call(
        "POST", "/api/auth/login", {"username": args.username, "password": args.password}
    )
    if status != 204:
        raise SystemExit(f"sign in failed: {status}")
    planning = call("PATCH", "/api/planning", {"enabled": True})[1]
    types = [t["id"] for t in planning["types"]]
    people = [p["id"] for p in planning["people"]]
    for i in range(len(people), 12):
        people.append(call("POST", "/api/planning/people", {"name": f"Person {i}"})[1]["id"])

    boards = {}
    for name in args.boards:
        count, gantts = (int(n) for n in name.split("x"))
        nodes = [element(i) for i in range(count)]
        edges = [
            {
                "id": f"e{i}",
                "source": f"n{i - 1}",
                "target": f"n{i}",
                "sourceHandle": "r",
                "targetHandle": "l",
            }
            for i in range(1, count, 3)
        ]
        nodes += [
            {
                "id": f"g{i}",
                "type": "module",
                "position": {"x": i * 1700, "y": count // 25 * 260 + 400},
                "width": 1600,
                "height": 2200,
                "data": {"kind": "gantt", "content": gantt(60, 3, types, people)},
            }
            for i in range(gantts)
        ]
        board = call("POST", "/api/boards", {"name": f"zoom {name}"})[1]["id"]
        doc = {"nodes": nodes, "edges": edges}
        status, answer = call("PUT", f"/api/boards/{board}", {"version": 1, "doc": doc})
        if status >= 300:
            raise SystemExit(f"{name}: {status} {answer}")
        boards[name] = board
    print(json.dumps(boards))


if __name__ == "__main__":
    main()
