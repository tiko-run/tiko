"""A made-up extension that says how much fits in a workspace."""

from app.extending import Found
from app.extensions import Action, Extension, Host, Room, Started


class RoomSaid:
    def __init__(self, **limits: int | None) -> None:
        self.limits: dict[str, int | None] = limits
        self.asked: list[str] = []
        self.broken = False

    def room(self, workspace: str) -> Room:
        self.asked.append(workspace)
        if self.broken:
            raise RuntimeError("the made-up extension is broken")
        return Room(
            limits=self.limits,
            message="More room is a word with us away.",
            action=Action(label="Contact us", url="https://example.com/more"),
        )

    def found(self, name: str = "rooms") -> Found:
        def start(host: Host) -> Started:
            return Started(room=self.room)

        return Found(name, Extension(contract=1, start=start), "1.0")
