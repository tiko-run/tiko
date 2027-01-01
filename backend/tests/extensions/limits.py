"""A made-up extension that lets people create workspaces, as many as the test says."""

from app.extending import Found
from app.extensions import Action, Extension, Host, Quota, Started, WorkspaceEvent


class Limits:
    def __init__(self, limit: int | None = None) -> None:
        self.limit = limit
        self.message = "One more needs a word with us."
        self.action: Action | None = Action(label="Contact us", url="https://example.com/more")
        self.asked: list[str] = []
        self.events: list[WorkspaceEvent] = []
        self.broken = False

    def quota(self, user_id: str) -> Quota:
        self.asked.append(user_id)
        return Quota(limit=self.limit, message=self.message, action=self.action)

    def happened(self, event: WorkspaceEvent) -> None:
        if self.broken:
            raise RuntimeError("the made-up extension is broken")
        self.events.append(event)

    def found(self, name: str = "limits") -> Found:
        def start(host: Host) -> Started:
            return Started(workspaces=self)

        return Found(name, Extension(contract=1, start=start), "1.0")


# As an installed package offers it.
extension = Limits().found().extension
