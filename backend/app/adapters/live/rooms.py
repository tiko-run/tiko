"""Live boards in the memory of this process: one room per open board.

Everything here runs on the event loop that served the first socket; calls from request threads
cross over with `call_soon_threadsafe`. Storage is blocking and runs in worker threads.
"""

import asyncio
import contextlib
import logging
import time
import weakref
from collections.abc import Callable
from typing import Any

import anyio.to_thread
from pycrdt import (
    Decoder,
    Encoder,
    TransactionEvent,
    YMessageType,
    YSyncMessageType,
    create_awareness_message,
    create_sync_message,
    create_update_message,
    handle_sync_message,
    read_message,
)

from app.domain.accounts import Person
from app.domain.batch import Applied, Batch, plan
from app.domain.boards import LOCK_KEY, BoardDoc
from app.domain.copies import holds, same, written
from app.domain.errors import Conflict, NotFound, ValidationFailed, VersionConflict, VoteRunning
from app.domain.live import (
    ACCESS_CHANGED,
    GANTT_TRIMMED,
    GOING_AWAY,
    MAX_CONNECTIONS,
    MAX_GUESTS,
    PLANNING_CHANGED,
    ROOM_FULL,
    SESSION_ENDED,
    TOO_SLOW,
    VOTES_CHANGED,
    LiveDoc,
    Stored,
    from_board,
    repaired,
    to_json,
)
from app.domain.members import role_on
from app.domain.ports import BoardCopies, BoardRepo, MemberRepo
from app.domain.workspaces import WorkspaceLookup, in_workspace
from app.observability import LIVE_CHECK, LIVE_NODES, LIVE_SAVE

log = logging.getLogger(__name__)

# One write that removes this many nodes is logged with its source, so a large deletion can be
# traced to the tab or the request that made it.
MASS_DELETE = 50


def note_mass_delete(board_id: str, before: int, after: int, source: str) -> None:
    if before - after >= MASS_DELETE:
        log.warning(
            "live board %s: %s removed %d of %d nodes", board_id, source, before - after, before
        )


QUEUE_SIZE = 512

# pycrdt reports a transaction that changed nothing as this update.
_EMPTY_UPDATE = b"\x00\x00"
_WRITES = (YSyncMessageType.SYNC_STEP2, YSyncMessageType.SYNC_UPDATE)


class Listener:
    """One socket and what is waiting to be sent to it. On its own it is a guest of a public
    link: it hears the board and has no say in it."""

    def __init__(self, room: "Room") -> None:
        self.room = room
        # Bytes to send, or an int: the code to close the socket with.
        self.outbox: asyncio.Queue[bytes | int] = asyncio.Queue(QUEUE_SIZE)
        self.closing = False

    def push(self, data: bytes) -> None:
        if self.closing:
            return
        try:
            self.outbox.put_nowait(data)
        except asyncio.QueueFull:
            self.kick(TOO_SLOW)

    def kick(self, code: int) -> None:
        if self.closing:
            return
        self.closing = True
        while not self.outbox.empty():
            self.outbox.get_nowait()
        self.outbox.put_nowait(code)


class Connection(Listener):
    """A signed-in person's socket: who it belongs to and what it may do."""

    def __init__(self, room: "Room", person: Person, session: str, can_edit: bool) -> None:
        super().__init__(room)
        self.person = person
        self.session = session
        self.can_edit = can_edit
        self.clients: set[int] = set()


class Room:
    def __init__(
        self,
        rooms: "LiveRooms",
        board_id: str,
        doc: BoardDoc,
        version: int,
        state: bytes | None,
        workspace: str,
    ) -> None:
        self._rooms = rooms
        self.board_id = board_id
        # Saves come from timers and other processes too; each goes to the board's workspace.
        self.workspace = workspace
        self.live = live = LiveDoc(state)
        # A state from before spec 063, say from a backup, keeps a Gantt as one value.
        if state is not None:
            live.split_gantts()
        self.last = doc
        self.version = version
        self.connections: set[Connection] = set()
        # Guests of the public link: they get the document and never presence.
        self.guests: set[Listener] = set()
        # Latest presence of each tab by its Yjs client id: (clock, state as JSON text).
        self.presence: dict[int, tuple[int, str]] = {}
        # Which connection each presence state belongs to.
        self._owners: dict[int, Connection] = {}
        # States that changed since the last presence frame went out.
        self._news: dict[int, tuple[int, str]] = {}
        self._presence_timer: asyncio.TimerHandle | None = None
        # The loop's clock starts near zero on a fresh host, so "never" is not 0.
        self._presence_sent = float("-inf")
        self._sender: Connection | None = None
        self._dirty_since: float | None = None
        # Opening a board is not a change of it: a state built here is stored as it is, and the
        # board keeps its version until somebody edits.
        self._state_only = state is None
        if state is None:
            live.apply_json(doc)
            # The first save stores the state, so later rooms share its history.
            self._dirty_since = asyncio.get_running_loop().time()
        self._check_timer: asyncio.TimerHandle | None = None
        self._save_timer: asyncio.TimerHandle | None = None
        self._drop_timer: asyncio.TimerHandle | None = None
        self._keepalive_timer = asyncio.get_running_loop().call_later(
            rooms.keepalive_s, self._keepalive
        )
        self._saving = asyncio.Lock()
        # API batches being written; the room is not dropped under one.
        self.busy = 0
        # Elements of a running vote, and when its timer runs out (spec 043).
        self.locked: frozenset[str] = frozenset()
        self.locked_until: float | None = None
        self.lock_reads = 0
        # pycrdt objects must be freed on the thread that made them. A bound method here would
        # tie the room and the document into a cycle that the collector may free on any thread.
        room = weakref.ref(self)
        self._subscription = live.doc.observe(lambda event: room()._on_update(event))
        # Who put each new element here: only a reminder keeps it, beside the board (spec 074).
        self._made: dict[str, str] = {}
        live.take_added()
        # Who edited since the last check: told when the check had to drop their rows.
        self._editors: set[Connection] = set()

    def _on_update(self, event: TransactionEvent) -> None:
        if event.update == _EMPTY_UPDATE:
            return
        # Presence heard before an edit leaves before it: a drag ends with both.
        self._send_presence()
        message = create_update_message(event.update)
        if self._sender is not None:
            self._editors.add(self._sender)
        for connection in (*self.connections, *self.guests):
            if connection is not self._sender:
                connection.push(message)
        loop = asyncio.get_running_loop()
        self._dirty_since = self._dirty_since or loop.time()
        self._state_only = False
        # Checked once per burst: validating a big board on every keystroke would stall the loop.
        if self._check_timer is None:
            self._check_timer = loop.call_later(self._rooms.check_delay_s, self.check)

    def _keepalive(self) -> None:
        """A browser tab in the background wakes its timers once a minute, so its own heartbeat
        comes too late and its provider reconnects after 30 s of silence. The room speaks first."""
        for listener in (*self.connections, *self.guests):
            listener.push(_KEEPALIVE)
        self._keepalive_timer = asyncio.get_running_loop().call_later(
            self._rooms.keepalive_s, self._keepalive
        )

    def _stay(self) -> None:
        if self._drop_timer:
            self._drop_timer.cancel()
            self._drop_timer = None

    def _left(self) -> None:
        if self.connections or self.guests:
            return
        loop = asyncio.get_running_loop()
        loop.create_task(self.save())
        self._drop_timer = loop.call_later(
            self._rooms.idle_s, lambda: loop.create_task(self._rooms.drop(self))
        )

    def join_guest(self, guest: Listener) -> None:
        self._stay()
        self.guests.add(guest)
        guest.push(create_sync_message(self.live.doc))

    def leave_guest(self, guest: Listener) -> None:
        self.guests.discard(guest)
        self._left()

    def answer(self, guest: Listener, data: bytes) -> None:
        """A guest may ask for the board; whatever else it sends is dropped."""
        if len(data) < 2 or data[0] != YMessageType.SYNC:
            return
        if data[1] == YSyncMessageType.SYNC_STEP1:
            reply = handle_sync_message(data[1:], self.live.doc)
            if reply:
                guest.push(reply)

    def join(self, connection: Connection) -> None:
        self._stay()
        self.connections.add(connection)
        connection.push(create_sync_message(self.live.doc))
        if self.presence:
            connection.push(_presence_message(self.presence))

    def leave(self, connection: Connection) -> None:
        self.connections.discard(connection)
        for client in connection.clients:
            if self._owners.get(client) is connection:
                del self._owners[client]
        gone: dict[int, tuple[int, str]] = {}
        for client in connection.clients:
            # Told at once, with a goodbye the tab itself sent and that was still waiting.
            waiting = self._news.pop(client, None)
            if client in self.presence:
                gone[client] = (self.presence.pop(client)[0] + 1, "null")
            elif waiting:
                gone[client] = waiting
        if gone:
            message = _presence_message(gone)
            for other in self.connections:
                other.push(message)
        if (
            (self.connections or self.guests)
            and connection.can_edit
            and self._dirty_since is not None
        ):
            # Their Home reads the saved board, whoever stays on this one.
            asyncio.get_running_loop().create_task(self.save())
        self._left()

    def receive(self, connection: Connection, data: bytes) -> None:
        if len(data) < 2:
            return
        if data[0] == YMessageType.SYNC:
            if data[1] == YSyncMessageType.SYNC_STEP1:
                reply = handle_sync_message(data[1:], self.live.doc)
                if reply:
                    connection.push(reply)
            elif data[1] in _WRITES and connection.can_edit:
                self._sender = connection
                before = self.live.node_count()
                try:
                    handle_sync_message(data[1:], self.live.doc)
                finally:
                    self._sender = None
                for node_id in self.live.take_added():
                    self._made.setdefault(node_id, connection.person.id)
                source = f"an update from user {connection.person.id}"
                note_mass_delete(self.board_id, before, self.live.node_count(), source)
        elif data[0] == YMessageType.AWARENESS:
            # A browser sends back every presence change it hears, other people's included.
            # Only a tab's own state counts: otherwise one tab closing would take the others'
            # cursors with it, and anyone could move anyone's cursor.
            accepted = False
            decoder = Decoder(read_message(data[1:]))
            for _ in range(decoder.read_var_uint()):
                client, clock = decoder.read_var_uint(), decoder.read_var_uint()
                state = decoder.read_var_string()
                owner = self._owners.get(client)
                if owner is None or owner not in self.connections:
                    owner = self._owners[client] = connection
                if owner is not connection:
                    continue
                connection.clients.add(client)
                self._news[client] = (clock, state)
                accepted = True
                if state == "null":
                    self.presence.pop(client, None)
                else:
                    self.presence[client] = (clock, state)
            # At most one frame for the room every `presence_delay_s`, not one per pointer move:
            # relayed one by one, 30 people turn 130 messages a second into 4000. After a pause
            # the first one leaves at once, so a lone pointer is not held back.
            if accepted and self._presence_timer is None:
                loop = asyncio.get_running_loop()
                due = self._presence_sent + self._rooms.presence_delay(len(self.connections))
                if due <= loop.time():
                    self._send_presence()
                else:
                    self._presence_timer = loop.call_at(due, self._send_presence)

    def _send_presence(self) -> None:
        if self._presence_timer:
            self._presence_timer.cancel()
            self._presence_timer = None
        if not self._news:
            return
        # The sender gets it back too: the browser's provider reconnects when it hears
        # nothing for 30 s, and its own heartbeat is what keeps a lone tab connected.
        message = _presence_message(self._news)
        self._news = {}
        self._presence_sent = asyncio.get_running_loop().time()
        for connection in self.connections:
            connection.push(message)

    def _repaired_view(self) -> tuple[Stored, Stored]:
        locked = self.locked
        if self.locked_until is not None and time.time() >= self.locked_until:
            locked = frozenset()
        nodes, edges = self.live.read()
        previous = from_board(self.last)[0]
        relocked = self.live.relocked()
        good, kept, _ = repaired(nodes, edges, previous, None, locked, relocked=relocked)
        return good, kept

    def check(self, hold: bool = True) -> None:
        """Repairs what the last merges broke; `last` is the board as it will be saved."""
        if self._check_timer:
            self._check_timer.cancel()
            self._check_timer = None
        started = time.perf_counter()
        try:
            locked = self.locked
            if self.locked_until is not None and time.time() >= self.locked_until:
                locked = frozenset()
            self.last, notes = self.live.repair(self.last, locked, hold)
        except Exception:
            # The previous valid board stays the one that is saved.
            log.exception("live board %s failed its check", self.board_id)
            return
        finally:
            LIVE_CHECK.observe(time.perf_counter() - started)
        for note in notes:
            log.warning("live board %s repaired: %s", self.board_id, note)
        editors, self._editors = self._editors, set()
        dropped = notes.count("gantt_rows_dropped")
        if dropped:
            message = bytes([GANTT_TRIMMED]) + str(dropped).encode()
            for connection in editors & self.connections:
                connection.push(message)
        self._plan_save()

    def _plan_save(self) -> None:
        if self._dirty_since is None:
            return
        loop = asyncio.get_running_loop()
        if self._save_timer:
            self._save_timer.cancel()
        due = min(loop.time() + self._rooms.save_idle_s, self._dirty_since + self._rooms.save_max_s)
        self._save_timer = loop.call_at(due, lambda: loop.create_task(self.save()))

    async def save(self) -> None:
        async with self._saving:
            if self._check_timer:
                self.check()
            if self._save_timer:
                self._save_timer.cancel()
                self._save_timer = None
            if self._dirty_since is None:
                return
            self._dirty_since = None
            state_only, self._state_only = self._state_only, False
            doc, state = self.last, self.live.state()
            made, self._made = self._made, {}
            LIVE_NODES.observe(len(doc.nodes))
            started = time.perf_counter()
            try:
                with in_workspace(self.workspace):
                    await self._store(state_only, doc, state, made)
            except NotFound:
                self.close(ACCESS_CHANGED)
            except Exception:
                log.exception("live board %s was not saved", self.board_id)
                self._made = {**self._made, **made}
                self._state_only = state_only and self._dirty_since is None
                self._dirty_since = asyncio.get_running_loop().time()
                self._plan_save()
            finally:
                LIVE_SAVE.observe(time.perf_counter() - started)

    async def _store(
        self, state_only: bool, doc: BoardDoc, state: bytes, made: dict[str, str]
    ) -> None:
        if state_only:
            await anyio.to_thread.run_sync(self._rooms.boards.keep_live_state, self.board_id, state)
        else:
            self.version = await anyio.to_thread.run_sync(
                self._rooms.boards.save_live, self.board_id, doc, state, made
            )

    async def put(self, version: int, doc: BoardDoc) -> int:
        if version != self.version:
            raise VersionConflict("board was changed elsewhere; reload it")
        self.last = self.last.model_copy(update={"viewport": doc.viewport})
        before = self.live.node_count()
        self.live.apply_json(doc)
        self.live.take_added()
        note_mass_delete(self.board_id, before, self.live.node_count(), "a REST save")
        # A save even when nothing differs, so the caller gets a new version as it always did.
        self._dirty_since = self._dirty_since or asyncio.get_running_loop().time()
        self._state_only = False
        await self.save()
        return self.version

    async def apply(self, batch: Batch, locked: frozenset[str]) -> Applied:
        self._stay()
        self.busy += 1
        try:
            if batch.restore is not None:
                return await self._restore(batch, locked)
            if batch.dry:
                # Planned on the board as the next check will leave it, which is not run: a
                # dry run writes nothing to the document, so open tabs see nothing.
                nodes, edges = self.live.checked() or self._repaired_view()
                planned, kept, applied = plan(nodes, edges, batch, locked)
                return _dry(applied, planned, kept)
            # A copy awaits the database, and a tab may change the board meanwhile: the batch is
            # planned again on what the board then holds, until the newest copy has it all.
            for _ in range(_COPY_TRIES):
                # A check first, so the document and the copy its repair keeps agree.
                self.check()
                nodes, edges = self.live.checked() or self.live.read()
                planned, kept, applied = plan(nodes, edges, batch, locked)
                copy_id = None
                if applied.overwrote:
                    copy_id = await self._copied(nodes, edges, applied, batch)
                    if copy_id is None or self._moved(nodes, edges):
                        continue
                # From here to the write nothing awaits, so no update from a tab lands between.
                self.live.write(planned, kept, current=(nodes, edges))
                self.live.take_added()
                self._made.update(_made_by(batch, applied))
                self.check()
                # Saved before the answer, so a read right after it sees the change.
                await self.save()
                if copy_id is not None and self._rooms.copies is not None:
                    # On the copy it was checked against, never a newer one saved meanwhile.
                    left = written(planned, kept, applied.overwrote)
                    with in_workspace(self.workspace):
                        await anyio.to_thread.run_sync(
                            self._rooms.copies.note_written, self.board_id, copy_id, left
                        )
                return applied
            raise Conflict("The board kept changing while tiko saved a copy of it; try again.")
        finally:
            self.busy -= 1
            self._left()

    async def _copied(
        self, nodes: Stored, edges: Stored, applied: Applied, batch: Batch
    ) -> str | None:
        """The newest copy when it holds what the batch overwrites; else saves one and gives
        None, so the batch is planned again."""
        copies = self._rooms.copies
        if copies is None:
            raise RuntimeError("people's work cannot change without a place for copies")
        with in_workspace(self.workspace):
            latest = await anyio.to_thread.run_sync(copies.latest, self.board_id)
            if latest is not None and holds(latest, nodes, edges, applied.overwrote):
                return latest.id
            # The board as the check left it, which is what was just read.
            await anyio.to_thread.run_sync(copies.add, self.board_id, self.last, batch.by, "key")
        return None

    def _moved(self, nodes: Stored, edges: Stored) -> bool:
        """Whether a tab changed the board while something awaited after it was read."""
        self.check()
        return (self.live.checked() or self.live.read()) != (nodes, edges)

    async def _restore(self, batch: Batch, locked: frozenset[str]) -> Applied:
        if locked:
            raise VoteRunning("A vote is running on this board; restore it after the vote ends.")
        copies = self._rooms.copies
        if copies is None:
            raise NotFound("copy not found")
        with in_workspace(self.workspace):
            found = await anyio.to_thread.run_sync(copies.get, self.board_id, batch.restore)
        if found is None:
            raise NotFound("copy not found")
        for _ in range(_COPY_TRIES):
            self.check()
            nodes, edges = self.live.checked() or self.live.read()
            with in_workspace(self.workspace):
                latest = await anyio.to_thread.run_sync(copies.latest, self.board_id)
            if not same(latest, nodes, edges):
                # So the restore itself can be undone the same way.
                with in_workspace(self.workspace):
                    await anyio.to_thread.run_sync(
                        copies.add, self.board_id, self.last, batch.by, "restore"
                    )
                continue
            if self._moved(nodes, edges):
                continue
            self.live.write(*from_board(found.doc), current=(nodes, edges))
            self.live.take_added()
            self.check(hold=False)
            await self.save()
            return Applied()
        raise Conflict("The board kept changing while tiko saved a copy of it; try again.")

    def close(self, code: int) -> None:
        for connection in (*self.connections, *self.guests):
            connection.kick(code)

    def stop(self) -> None:
        for timer in (
            self._check_timer,
            self._save_timer,
            self._drop_timer,
            self._presence_timer,
            self._keepalive_timer,
        ):
            if timer:
                timer.cancel()
        self.live.doc.unobserve(self._subscription)
        # Freed here, on the loop's thread, whatever still points at the room.
        self._subscription = self.live = None


def _made_by(batch: Batch, applied: Applied) -> dict[str, str]:
    return dict.fromkeys(applied.created, batch.by) if batch.by else {}


def _presence_message(states: dict[int, tuple[int, str]]) -> bytes:
    encoder = Encoder()
    encoder.write_var_uint(len(states))
    for client, (clock, state) in states.items():
        encoder.write_var_uint(client)
        encoder.write_var_uint(clock)
        # pycrdt's write_var_string counts characters, not bytes, and cuts any name beyond ASCII.
        raw = state.encode()
        encoder.write_var_uint(len(raw))
        encoder.stream.append(raw)
    return create_awareness_message(encoder.to_bytes())


# Presence of nobody: every client takes it, and it counts as hearing from the server.
_KEEPALIVE = _presence_message({})
# Under the 30 s after which a browser's provider gives up on a silent socket.
KEEPALIVE_S = 15.0
# Copies saved for one call before the board holds still long enough to change it.
_COPY_TRIES = 3
# A list that waits for a board's save goes without it after this long.
SETTLE_S = 2.0


class LiveRooms:
    """Opens, finds and closes rooms; the `LiveBoards` port of the domain."""

    def __init__(self, boards: BoardRepo, members: MemberRepo, workspaces: WorkspaceLookup) -> None:
        self.boards = boards
        self._members = members
        self._workspaces = workspaces
        self._rooms: dict[str, Room] = {}
        self._opening: dict[str, asyncio.Future[Room | None]] = {}
        self._loop: asyncio.AbstractEventLoop | None = None
        self.check_delay_s = 0.05
        self.presence_delay_s = 0.05
        # A room of this many sockets sends presence half as often: a frame for each of them
        # on every turn is what fills the host.
        self.presence_busy_from = 10
        self.presence_busy_delay_s = 0.1
        self.save_idle_s = 2.0
        self.save_max_s = 10.0
        self.idle_s = 30.0
        self.keepalive_s = KEEPALIVE_S
        # Where copies go before a key with full access changes people's work; set by the app.
        self.copies: BoardCopies | None = None
        # What a running vote locks on a board: its elements and when it ends; set by the app.
        self.locks: Callable[[str], tuple[frozenset[str], float | None] | None] | None = None

    def presence_delay(self, sockets: int) -> float:
        busy = sockets >= self.presence_busy_from
        return self.presence_busy_delay_s if busy else self.presence_delay_s

    def stats(self) -> tuple[int, int, int, int]:
        """Open rooms, sockets of people and of guests, and the fullest queue of a socket."""
        people = guests = fullest = 0
        for room in self._rooms.values():
            people += len(room.connections)
            guests += len(room.guests)
            for listener in (*room.connections, *room.guests):
                fullest = max(fullest, listener.outbox.qsize())
        return len(self._rooms), people, guests, fullest

    async def _room(self, board_id: str) -> Room | None:
        self._loop = asyncio.get_running_loop()
        if board_id in self._rooms:
            return self._rooms[board_id]
        if board_id in self._opening:
            return await self._opening[board_id]
        future = self._opening[board_id] = self._loop.create_future()
        room = None
        try:
            workspace = await anyio.to_thread.run_sync(self._workspaces.of_board, board_id)
            found = None
            if workspace is not None:
                with in_workspace(workspace):
                    found = await anyio.to_thread.run_sync(self.boards.load, board_id)
            if found is not None:
                record, state = found
                room = self._rooms[board_id] = Room(
                    self, board_id, record.doc, record.version, state, workspace
                )
                # Not awaited: opening the board must not wait for its votes. Until it lands,
                # the tabs' own lock holds the vote's elements.
                self._loop.create_task(self._load_lock(room))
        finally:
            del self._opening[board_id]
            future.set_result(room)
        return room

    async def join(
        self, board_id: str, person: Person, session: str, can_edit: bool
    ) -> Connection | int:
        """A connection in the board's room, or the code to close the socket with."""
        room = await self._room(board_id)
        if room is None:
            return ACCESS_CHANGED
        if len(room.connections) >= MAX_CONNECTIONS:
            return ROOM_FULL
        connection = Connection(room, person, session, can_edit)
        room.join(connection)
        return connection

    async def join_guest(self, board_id: str) -> Listener | int:
        """A guest's place in the board's room, or the code to close the socket with."""
        room = await self._room(board_id)
        if room is None:
            return ACCESS_CHANGED
        if len(room.guests) >= MAX_GUESTS:
            return ROOM_FULL
        guest = Listener(room)
        room.join_guest(guest)
        return guest

    async def drop(self, room: Room) -> None:
        if room.connections or room.guests or self._rooms.get(room.board_id) is not room:
            return
        await room.save()
        if room.busy or room._dirty_since is not None:
            # An API batch came in during the save: the room stays until it is quiet again.
            return
        if not (room.connections or room.guests):
            del self._rooms[room.board_id]
            room.stop()

    async def shutdown(self) -> None:
        for room in list(self._rooms.values()):
            await room.save()
            room.close(GOING_AWAY)
            room.stop()
        self._rooms.clear()

    def _workspace(self, board_id: str) -> str:
        found = self._workspaces.of_board(board_id)
        if found is None:
            raise NotFound("board not found")
        return found

    def put(self, board_id: str, version: int, doc: BoardDoc) -> int:
        loop = self._loop
        if loop and loop.is_running() and (board_id in self._rooms or board_id in self._opening):
            return asyncio.run_coroutine_threadsafe(self._put(board_id, version, doc), loop).result(
                30
            )
        with in_workspace(self._workspace(board_id)):
            found = self.boards.load(board_id)
            if found is None:
                raise NotFound("board not found")
            record, state = found
            live = LiveDoc(state)
            before = live.node_count()
            live.apply_json(doc)
            locked = self._locked_now(board_id)
            if locked or any(getattr(n.data, LOCK_KEY, None) for n in record.doc.nodes):
                # No room checks here: the save itself puts back what a vote or a lock holds.
                last = record.doc.model_copy(update={"viewport": doc.viewport})
                doc, _ = live.repair(last, locked)
            saved = self.boards.save(board_id, version, doc, live.state())
            note_mass_delete(board_id, before, live.node_count(), "a REST save")
            return saved

    def apply(self, board_id: str, batch: Batch) -> Applied:
        if batch.dry and batch.restore is not None:
            raise ValidationFailed("A restore cannot be tried first.")
        loop = self._loop
        if loop and loop.is_running() and (board_id in self._rooms or board_id in self._opening):
            return asyncio.run_coroutine_threadsafe(self._apply(board_id, batch), loop).result(30)
        # Nobody has the board open in this process: the stored state takes the batch.
        with in_workspace(self._workspace(board_id)):
            found = self.boards.load(board_id)
            if found is None:
                raise NotFound("board not found")
            record, state = found
            live = LiveDoc(state)
            if state is None:
                live.apply_json(record.doc)
            locked = self._locked_now(board_id)
            nodes, edges = live.read()
            if batch.restore is not None:
                return self._restore_stored(board_id, record, live, batch, locked)
            planned, kept, applied = plan(nodes, edges, batch, locked)
            if batch.dry:
                return _dry(applied, planned, kept)
            if (batch.marks or batch.fires) and not applied.marked:
                return applied
            if applied.overwrote:
                if self.copies is None:
                    raise RuntimeError("people's work cannot change without a place for copies")
                latest = self.copies.latest(board_id)
                if latest is not None and holds(latest, nodes, edges, applied.overwrote):
                    copy_id = latest.id
                else:
                    now, _ = live.repair(record.doc, locked)
                    copy_id = self.copies.add(board_id, now, batch.by, "key")
            live.write(planned, kept, current=(nodes, edges))
            doc, _ = live.repair(record.doc, locked)
            self.boards.save(board_id, record.version, doc, live.state(), _made_by(batch, applied))
            if applied.overwrote and self.copies is not None:
                left = written(planned, kept, applied.overwrote)
                self.copies.note_written(board_id, copy_id, left)
            return applied

    def _restore_stored(
        self, board_id: str, record: Any, live: LiveDoc, batch: Batch, locked: frozenset[str]
    ) -> Applied:
        if locked:
            raise VoteRunning("A vote is running on this board; restore it after the vote ends.")
        found = self.copies.get(board_id, batch.restore) if self.copies else None
        if found is None:
            raise NotFound("copy not found")
        nodes, edges = live.read()
        now, _ = live.repair(record.doc, locked)
        if not same(self.copies.latest(board_id), nodes, edges):
            self.copies.add(board_id, now, batch.by, "restore")
        live.write(*from_board(found.doc), current=live.read())
        doc, _ = live.repair(now, locked, hold=False)
        self.boards.save(board_id, record.version, doc, live.state())
        return Applied()

    async def _apply(self, board_id: str, batch: Batch) -> Applied:
        room = await self._room(board_id)
        if room is None:
            raise NotFound("board not found")
        with in_workspace(room.workspace):
            # Read from the votes themselves: a room just opened may not hold its lock yet.
            locked = await anyio.to_thread.run_sync(self._locked_now, board_id)
        return await room.apply(batch, locked)

    def settle(self, board_id: str) -> None:
        loop = self._loop
        if loop is None or not loop.is_running() or board_id not in self._rooms:
            return

        async def run() -> None:
            room = self._rooms.get(board_id)
            if room is not None:
                await room.save()

        try:
            asyncio.run_coroutine_threadsafe(run(), loop).result(SETTLE_S)
        except TimeoutError:
            log.warning("live board %s is still being saved; a list goes without it", board_id)

    async def _put(self, board_id: str, version: int, doc: BoardDoc) -> int:
        room = await self._room(board_id)
        if room is None:
            raise NotFound("board not found")
        return await room.put(version, doc)

    def _each(self, wanted: Callable[[Room, Connection], bool], act: Callable[..., Any]) -> None:
        loop = self._loop
        if loop is None or not loop.is_running():
            return

        def run() -> None:
            for room in list(self._rooms.values()):
                for connection in [c for c in room.connections if wanted(room, c)]:
                    act(room, connection)

        loop.call_soon_threadsafe(run)

    def end_session(self, token: str) -> None:
        self._each(lambda _, c: c.session == token, lambda _, c: c.kick(SESSION_ENDED))

    def end_person(self, user_id: str, keep_token: str | None = None) -> None:
        self._each(
            lambda _, c: c.person.id == user_id and c.session != keep_token,
            lambda _, c: c.kick(SESSION_ENDED),
        )

    def recheck_person(self, user_id: str, workspace: str | None = None) -> None:
        self._each(
            lambda room, c: c.person.id == user_id and workspace in (None, room.workspace),
            lambda _, c: c.kick(ACCESS_CHANGED),
        )

    def end_workspace(self, workspace: str) -> None:
        self._each(lambda room, _: room.workspace == workspace, lambda _, c: c.kick(ACCESS_CHANGED))
        self.end_public(workspace=workspace)

    def end_public(self, board_id: str | None = None, workspace: str | None = None) -> None:
        loop = self._loop
        if loop is None or not loop.is_running():
            return

        def run() -> None:
            for room in list(self._rooms.values()):
                if board_id in (None, room.board_id) and workspace in (None, room.workspace):
                    for guest in list(room.guests):
                        guest.kick(ACCESS_CHANGED)

        loop.call_soon_threadsafe(run)

    def planning_changed(self, workspace: str | None = None) -> None:
        # Only `connections`: guests sit in `room.guests` and read names from the public payload.
        data = bytes([PLANNING_CHANGED])
        self._each(
            lambda room, _: workspace is None or room.workspace == workspace,
            lambda _, c: c.push(data),
        )

    def _locked_now(self, board_id: str) -> frozenset[str]:
        found = self.locks(board_id) if self.locks else None
        if found is None or (found[1] is not None and time.time() >= found[1]):
            return frozenset()
        return found[0]

    async def _load_lock(self, room: Room) -> None:
        if self.locks is None:
            return
        # Reads may finish out of order; only the latest one counts.
        room.lock_reads += 1
        read = room.lock_reads
        try:
            with in_workspace(room.workspace):
                found = await anyio.to_thread.run_sync(self.locks, room.board_id)
        except Exception:
            log.exception("live board %s could not read its vote", room.board_id)
            return
        if read == room.lock_reads:
            room.locked, room.locked_until = found or (frozenset(), None)

    def votes_changed(self, board_id: str) -> None:
        loop = self._loop
        if loop is None or not loop.is_running():
            return

        async def run() -> None:
            room = self._rooms.get(board_id)
            if room is None:
                return
            await self._load_lock(room)
            # Only `connections`: guests of a public link never see a vote.
            for connection in list(room.connections):
                connection.push(bytes([VOTES_CHANGED]))

        loop.call_soon_threadsafe(lambda: loop.create_task(run()))

    def recheck_board(self, board_id: str) -> None:
        def recheck(room: Room, connection: Connection) -> None:
            asyncio.get_running_loop().create_task(self._recheck(room, connection))

        self._each(lambda room, _: room.board_id == board_id, recheck)

    async def _recheck(self, room: Room, connection: Connection) -> None:
        with contextlib.suppress(Exception), in_workspace(room.workspace):
            role = await anyio.to_thread.run_sync(
                role_on, self._members, connection.person, room.board_id
            )
            if role is not None and (role != "viewer") == connection.can_edit:
                return
        connection.kick(ACCESS_CHANGED)


def _dry(applied: Applied, planned: Stored, kept: Stored) -> Applied:
    """A dry run stops at the plan: the board, copies and tabs stay as they were."""
    applied.planned = to_json(planned, kept)
    return applied
