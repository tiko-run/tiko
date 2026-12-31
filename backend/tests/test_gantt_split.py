import pytest
from pycrdt import Map

from app.adapters.storage import gantt_split
from app.domain.boards import BoardDoc
from app.domain.live import LiveDoc
from tests.conftest import add_person


def _old_state(doc: BoardDoc) -> bytes:
    """A live state from before spec 063: the Gantt's content is one value."""
    live = LiveDoc()
    node = doc.model_dump(mode="json", exclude_none=True)["nodes"][0]
    with live.doc.transaction():
        live.doc["nodes"][node["id"]] = Map(
            {
                "type": "module",
                "place": {"x": 0, "y": 0},
                "size": {},
                "order": 0,
                "data": Map(node["data"]),
            }
        )
    return live.state()


@pytest.mark.usefixtures("in_default")
def test_stored_gantts_are_split_once_keeping_version_and_time(store):
    mod, db = store
    repo = mod.BoardRepo(db)
    content = {
        "start": "2026-10-01",
        "end": "2026-12-31",
        "rows": [{"id": "a", "title": "A", "start": "2026-10-05", "end": "2026-10-09"}],
    }
    doc = BoardDoc.model_validate(
        {
            "nodes": [
                {
                    "id": "g",
                    "type": "module",
                    "position": {"x": 0, "y": 0},
                    "data": {"kind": "gantt", "content": content},
                }
            ],
            "edges": [],
        }
    )
    board_id = repo.create("Plan", doc, add_person(store, "owner"))
    repo.save_live(board_id, doc, _old_state(doc))
    broken = repo.create("Broken", doc, "owner")
    repo.save_live(broken, doc, b"not a state")

    def stored(board: str):
        with db.jobs() as conn:
            return conn.execute(
                "SELECT ydoc, version, updated_at, doc FROM boards WHERE id = %s", (board,)
            ).fetchone()

    before = stored(board_id)
    with db.jobs() as conn:
        conn.execute("DELETE FROM server_settings WHERE key = %s", (gantt_split.MARK,))
    assert gantt_split.split_once(db) >= 2
    after = stored(board_id)
    assert (after["version"], after["updated_at"], after["doc"]) == (
        before["version"],
        before["updated_at"],
        before["doc"],
    )
    data = LiveDoc(after["ydoc"]).doc["nodes"]["g"]["data"]
    assert "content" not in data and set(data["rows"].keys()) == {"a"}
    # A state that cannot be read is built again from the saved board when the room opens.
    assert stored(broken)["ydoc"] is None
    assert gantt_split.split_once(db) == 0
    assert stored(board_id)["ydoc"] == after["ydoc"]
