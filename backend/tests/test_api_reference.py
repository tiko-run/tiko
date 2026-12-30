import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def script(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_guide_reference_matches_the_api():
    """The guide's API reference is built from a committed schema; `make openapi` refreshes it."""
    path = ROOT / "docs" / "guide" / "openapi.json"
    committed = json.loads(path.read_text())
    assert committed == script("openapi").schema(), f"{path.name} is stale: run `make openapi`"


def test_guide_table_matches_the_support_sheets():
    path = ROOT / "docs" / "guide" / "src" / "data" / "trackers.json"
    committed = json.loads(path.read_text())
    assert committed == script("trackers").trackers(), f"{path.name} is stale: run `make trackers`"
