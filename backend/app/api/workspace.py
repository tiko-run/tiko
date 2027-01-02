import re
from collections.abc import Callable
from typing import Literal, NamedTuple
from urllib.parse import quote

import anyio.to_thread
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.api.errors import KEY_CHALLENGE, error_body
from app.domain.accounts import Person
from app.domain.api_keys import KeyIdentity
from app.domain.live import ACCESS_CHANGED, POLICY
from app.domain.workspaces import WorkspaceLookup, in_workspace

# Which workspace a route works in; specs/076-several-workspaces/contracts/api.md.
Kind = Literal["board", "server", "workspace"]

BOARDS = "/api/boards/"
BY_PUBLIC = "/api/boards/by-public/"
PUBLIC = "/api/public/"
_NAMED = re.compile(r"/api/w/([^/]+)/(.+)", re.DOTALL)
# By the first word of the path after /api/. Boards, invites and me hold routes of two kinds.
_SERVER = {
    "auth",
    "accounts",
    "privacy",
    "version",
    "update",
    "public",
    "v1",
    "mcp",
    "hooks",
    "ext",
    "workspaces",
}
_WORKSPACE = {
    "demo",
    "folders",
    "jql",
    "people",
    "planning",
    "settings",
    "stickers",
    "tasks",
    "trash",
    "webhooks",
    "workspace",
}
# What a workspace itself is changed by: never by accident, so the address has to name it.
_ONLY_NAMED = {
    "/api/workspace",
    "/api/workspace/close",
    "/api/workspace/closing",
    "/api/workspace/owner",
    "/api/me/workspace",
}


def kind_of(method: str, path: str) -> Kind | None:
    """`board`: the board in the path names the workspace. `server`: the route needs none, or a
    link, a key or a webhook names it. `workspace`: the address or the person does. None: no
    route of the API is there."""
    if not path.startswith("/api/"):
        return None
    root, _, below = path.removeprefix("/api/").partition("/")
    if root == "boards":
        if below in ("", "import"):
            return "workspace"
        return "server" if path.startswith(BY_PUBLIC) else "board"
    if root == "invites":
        # An invite is made and revoked in a workspace; whoever holds its link needs none.
        return "server" if below and method != "DELETE" else "workspace"
    if root == "me":
        return "server" if below.split("/")[0] in ("", "password", "sign-in") else "workspace"
    if root in _SERVER:
        return "server"
    return "workspace" if root in _WORKSPACE else None


class Refusal(NamedTuple):
    status: int
    code: str
    message: str


NO_ROUTE = Refusal(404, "not_found", "Not Found")
NO_BOARD = Refusal(404, "not_found", "board not found")
NO_WORKSPACE = Refusal(
    403, "no_workspace", "You are not in a workspace. Ask an admin for an invite link."
)
WORKSPACE_NEEDED = Refusal(409, "workspace_needed", "Say which workspace this is for.")
WORKSPACE_NOT_FOUND = Refusal(
    404, "workspace_not_found", "There is no such workspace, or you are not in it."
)
KEY_REFUSED = {
    "token_revoked": Refusal(401, "token_revoked", "This API key's person left its workspace."),
    "api_disabled": Refusal(403, "api_disabled", "Your admin has switched API keys off."),
}


async def _refuse(why: Refusal, scope: Scope, receive: Receive, send: Send) -> None:
    if scope["type"] == "websocket":
        if why is NO_BOARD:
            # Accepted first: a refused upgrade cannot carry the code that tells the tab why.
            await receive()
            await send({"type": "websocket.accept"})
            await send({"type": "websocket.close", "code": ACCESS_CHANGED})
        else:
            await send({"type": "websocket.close", "code": POLICY})
        return
    headers = KEY_CHALLENGE if why.status == 401 else None
    body = error_body(why.code, why.message)
    await JSONResponse(body, status_code=why.status, headers=headers)(scope, receive, send)


def _segment(path: str, prefix: str) -> str | None:
    """The first path segment after `prefix`, if the path starts with it."""
    if not path.startswith(prefix):
        return None
    return path[len(prefix) :].split("/", 1)[0] or None


class WorkspaceAddress:
    """Takes `/w/{id}` out of the path and puts the id on the request, so the gate and the
    routes see the paths they know."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        named = _NAMED.fullmatch(scope["path"]) if scope["type"] != "lifespan" else None
        if named:
            path = f"/api/{named[2]}"
            # A slash at the end would be answered with a redirect to the address without `/w/`.
            if path.endswith("/") or kind_of(scope.get("method", ""), path) != "workspace":
                await _refuse(NO_ROUTE, scope, receive, send)
                return
            scope["path"], scope["raw_path"] = path, quote(path).encode()
            scope.setdefault("state", {})["workspace_named"] = named[1]
        await self.app(scope, receive, send)


class WorkspaceScope:
    """Sets the workspace a request works in and the person's role there. Membership is read on
    each request; the address only says which workspace is asked for."""

    def __init__(
        self,
        app: ASGIApp,
        lookup: WorkspaceLookup,
        keys_enabled: Callable[[], bool] = lambda: False,
    ) -> None:
        self.app = app
        self.lookup = lookup
        # The workspace's API key switch, read inside the workspace.
        self.keys_enabled = keys_enabled

    def _by_key(self, scope: Scope, key: KeyIdentity) -> str | Refusal:
        """A key works in its own workspace only, as a member: no admin reaches every board
        through it."""
        state = scope["state"]
        person: Person = state["person"]
        role = self.lookup.role_in(person.id, key.workspace_id)
        if role is None:
            return KEY_REFUSED["token_revoked"]
        # Who the person is still sets limits such as the board limit; only board access drops.
        state["workspace_role"] = role
        state["person"] = person.model_copy(update={"role": "member"})
        with in_workspace(key.workspace_id):
            enabled = self.keys_enabled()
        return key.workspace_id if enabled else KEY_REFUSED["api_disabled"]

    def _find(self, scope: Scope) -> str | Refusal | None:
        path = scope["path"]
        if path.startswith(PUBLIC):
            token = _segment(path, PUBLIC)
            return (self.lookup.of_public_token(token) if token else None) or NO_BOARD
        state = scope.get("state", {})
        person: Person | None = state.get("person")
        if person is None:
            return None
        # Without a membership a person is nobody's admin.
        state["person"] = person.model_copy(update={"role": "member"})
        kind = kind_of(scope.get("method", ""), path)
        if kind == "board" or path.startswith(BY_PUBLIC):
            if kind == "board":
                found = self.lookup.of_board(_segment(path, BOARDS) or "")
            else:
                found = self.lookup.of_public_token(_segment(path, BY_PUBLIC) or "")
            return (self._enter(state, person, found) if found else None) or NO_BOARD
        if kind != "workspace":
            return None
        if named := state.get("workspace_named"):
            return self._enter(state, person, named) or WORKSPACE_NOT_FOUND
        if path in _ONLY_NAMED:
            return NO_ROUTE
        # A tab from before the upgrade, or a script: fine while there is nothing to mix up.
        places = self.lookup.of_person(person.id)
        if len(places) > 1:
            return WORKSPACE_NEEDED
        if not places:
            return NO_WORKSPACE
        state["person"] = person.model_copy(update={"role": places[0].role})
        return places[0].id

    def _enter(self, state: dict, person: Person, workspace: str) -> str | None:
        """The workspace, with the person's role there put on the request; None for a stranger."""
        role = self.lookup.role_in(person.id, workspace)
        if role is None:
            return None
        state["person"] = person.model_copy(update={"role": role})
        return workspace

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "lifespan":
            await self.app(scope, receive, send)
            return
        state = scope.get("state", {})
        found: str | Refusal | None
        if (hook := state.get("hook")) is not None:
            # A delivery works in its webhook's workspace and nowhere else (spec 060).
            found = hook.workspace_id
        elif (key := state.get("api_key")) is not None:
            found = await anyio.to_thread.run_sync(self._by_key, scope, key)
        else:
            found = await anyio.to_thread.run_sync(self._find, scope)
        if isinstance(found, Refusal):
            await _refuse(found, scope, receive, send)
            return
        with in_workspace(found):
            await self.app(scope, receive, send)
