"""Fills the index of reminders from the boards that were there before it, once (spec 074).

Every process may call it at start. Nobody knows who set these reminders, so they are their board
owner's.
"""

import logging

from app.adapters.storage.postgres import Database, index_reminders
from app.domain.boards import BoardDoc
from app.domain.tasks import now_iso

log = logging.getLogger(__name__)

MARK = "reminders_indexed"


def index_once(db: Database) -> int:
    """Returns how many boards were read; 0 once it has run."""
    with db.jobs() as conn:
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (MARK,))
        if conn.execute("SELECT 1 FROM server_settings WHERE key = %s", (MARK,)).fetchone():
            return 0
        # Boards in the trash too: a restore brings their reminders back.
        ids = [
            row["id"]
            for row in conn.execute(
                "SELECT id FROM boards WHERE"
                " jsonb_path_exists(doc, '$.nodes[*].type ? (@ == \"timer\")') ORDER BY id"
            )
        ]
        for board_id in ids:
            row = conn.execute(
                "SELECT workspace_id, doc FROM boards WHERE id = %s", (board_id,)
            ).fetchone()
            try:
                doc = BoardDoc.model_validate_json(row["doc"])
            except ValueError:
                log.exception("board %s: unreadable, its reminders wait for a save", board_id)
                continue
            index_reminders(conn, row["workspace_id"], board_id, doc)
        conn.execute("INSERT INTO server_settings (key, value) VALUES (%s, %s)", (MARK, now_iso()))
    if ids:
        log.info("reminders of %d boards indexed", len(ids))
    return len(ids)
