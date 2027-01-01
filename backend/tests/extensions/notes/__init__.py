"""A made-up extension for the tests: one line of text per workspace."""

from importlib.resources import files
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.extending import Found
from app.extensions import Extension, Host, Refused, Started, Who


class Note(BaseModel):
    text: str


def start(host: Host) -> Started:
    router = APIRouter()
    Asker = Annotated[Who, Depends(host.person)]

    def enter(who: Who, workspace_id: str) -> None:
        if workspace_id not in {place.id for place in host.places(who.id)}:
            raise Refused(404, "workspace_not_found", "There is no such workspace.")

    @router.get("/{workspace_id}")
    def read(workspace_id: str, who: Asker) -> Note:
        enter(who, workspace_id)
        with host.transaction() as conn:
            row = conn.execute(
                "SELECT text FROM notes WHERE workspace_id = %s", (workspace_id,)
            ).fetchone()
        return Note(text=row["text"] if row else "")

    @router.put("/{workspace_id}")
    def write(workspace_id: str, note: Note, who: Asker) -> Note:
        enter(who, workspace_id)
        with host.transaction() as conn:
            conn.execute(
                "INSERT INTO notes (workspace_id, text, written_by) VALUES (%s, %s, %s)"
                " ON CONFLICT (workspace_id) DO UPDATE"
                " SET text = excluded.text, written_by = excluded.written_by",
                (workspace_id, note.text, who.id),
            )
        return note

    return Started(router=router)


extension = Extension(contract=1, migrations=files(__name__) / "migrations", start=start)
# As the server finds it once it is installed.
NOTES = Found("notes", extension, "1.0")
