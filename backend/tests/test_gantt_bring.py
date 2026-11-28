import json
from pathlib import Path

import pytest

from app.domain.gantt_bring import Brought, Make, land

CASES = json.loads(
    (Path(__file__).parents[2] / "frontend/src/modules/gantt/bring.fixtures.json").read_text()
)


def _maker(ids: list[str]) -> Make:
    left = list(ids)
    links = iter(range(1, 1000))
    return Make(
        row=lambda item: {
            "id": left.pop(0),
            "title": "",
            "key": item.key,
            "source": item.source,
            "follow": True,
            "start": "2026-12-01",
            "end": "2026-12-07",
        },
        link_id=lambda _: f"l{next(links)}",
    )


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_lands_as_the_web_app(case):
    items = [Brought.model_validate(i) for i in case["items"]]
    out = land(case["before"], items, set(case["fresh"]), _maker(case["ids"]))
    assert out.content == case["after"]
    assert [out.added, out.moved, out.lines, out.already, out.deep] == [
        case["added"],
        case["moved"],
        case["lines"],
        case["already"],
        case["deep"],
    ]
