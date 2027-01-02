"""A person's own open tasks, tracker by tracker, for My day (spec 071)."""

import math
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel

from app.domain.errors import DomainError, NotFound, TrackerBusy
from app.domain.places import places
from app.domain.ports import KnowsMine, TaskProvider
from app.domain.refresh import PATIENCE_S, SourceError, SourceStatus, busy_error, pause_after
from app.domain.sources import SOURCES
from app.domain.support import Works
from app.domain.tasks import MyTasks, Task, now_iso
from app.domain.workspaces import current_workspace

LIMIT = 200
# The workspace, the person, the tracker and the stamp of the token.
_Key = tuple[str | None, str, str, str | None]
# What nobody asked for this long is forgotten.
IDLE_S = 3600


class MySource(BaseModel):
    """A tracker My day may ask."""

    id: str
    name: str
    # not_connected: the person has no access of their own. not_covered: tiko cannot ask this
    # tracker for a person's tasks.
    state: Literal["ready", "not_connected", "not_covered"]


class MyTasksAnswer(BaseModel):
    status: SourceStatus
    tasks: list[Task]
    more: bool
    # Some of the tasks beyond these have a due date, or the tracker cannot say.
    more_dated: bool


def my_sources(
    providers: Mapping[str, TaskProvider], tracker: str, visitor: bool = False
) -> list[MySource]:
    """The trackers of a request, none of them asked. The demo tasks are everybody's, so they
    count only where they are the request's tracker; a demo visitor has nothing else but
    tiko's own."""

    def state(source_id: str) -> Literal["ready", "not_connected", "not_covered"]:
        found = SOURCES.get(source_id)
        if found is None or not isinstance(found.support.mine, Works):
            return "not_covered"
        return "ready" if isinstance(providers[source_id], KnowsMine) else "not_connected"

    def local(source_id: str) -> bool:
        return source_id in SOURCES and SOURCES[source_id].local

    shown = [s for s in providers if s == tracker or local(s) or (s != "demo" and not visitor)]
    return [MySource(id=s, name=providers[s].source_name, state=state(s)) for s in shown]


@dataclass
class _Kept:
    """What one tracker last answered one person, read with one token."""

    used: float
    # Two requests for the same tasks: the second waits a little for the answer of the first.
    lock: threading.Lock = field(default_factory=threading.Lock)
    # Held by the second while it waits; a third takes the last answer at once.
    next: threading.Lock = field(default_factory=threading.Lock)
    asked_at: float | None = None
    found: MyTasks = MyTasks([], False, False)
    synced_at: str | None = None
    error: SourceError | None = None
    fails: int = 0
    paused_until: float = 0.0


class MyTasksService:
    """Asks trackers apart from the boards' refresh: a slow tracker here must not hold back the
    person's boards."""

    def __init__(
        self,
        board_pause: Callable[[str, str], SourceError | None],
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        # The pause the boards' refresh of a tracker and a person is in.
        self._board_pause = board_pause
        self._clock = clock
        self._kept: dict[_Key, _Kept] = {}
        self._guard = threading.Lock()

    def _of(self, key: _Key) -> _Kept:
        now = self._clock()
        with self._guard:
            for idle in [k for k, kept in self._kept.items() if now - kept.used > IDLE_S]:
                del self._kept[idle]
            kept = self._kept.setdefault(key, _Kept(used=now))
            kept.used = now
            return kept

    def read(
        self,
        person_id: str,
        source_id: str,
        stamp: str | None,
        providers: Mapping[str, TaskProvider],
        interval_s: int,
    ) -> MyTasksAnswer:
        """`stamp` changes with the person's token: what another token read is never served."""
        provider = providers.get(source_id)
        if not isinstance(provider, KnowsMine):
            raise NotFound("This tracker is not connected.")
        if source_id in SOURCES and SOURCES[source_id].local:
            # Nobody to spare and nothing to wait for: the answer is always the one of now.
            kept = _Kept(used=self._clock(), found=provider.my_tasks(LIMIT), synced_at=now_iso())
            return _answer(kept, provider, None)
        kept = self._of((current_workspace.get(), person_id, source_id, stamp))
        try:
            # The place comes first, so the one who waits for the first answer is counted too.
            with places.take("ask"):
                if not kept.lock.acquire(blocking=False):
                    if not kept.next.acquire(blocking=False):
                        raise TrackerBusy
                    try:
                        if not kept.lock.acquire(timeout=PATIENCE_S):
                            raise TrackerBusy
                    finally:
                        kept.next.release()
                try:
                    return self._read(kept, source_id, person_id, provider, interval_s)
                finally:
                    kept.lock.release()
        except TrackerBusy:
            error = kept.error
            if error is None and kept.synced_at is None:
                # Nothing was read yet, and an empty list would say there is nothing to do.
                error = busy_error()
            return _answer(kept, provider, error)

    def _read(
        self,
        kept: _Kept,
        source_id: str,
        person_id: str,
        provider: KnowsMine,
        interval_s: int,
    ) -> MyTasksAnswer:
        error = kept.error
        now = self._clock()
        if now < kept.paused_until:
            left = math.ceil(kept.paused_until - now)
            error = error and error.model_copy(update={"retry_after": left})
        elif kept.asked_at is None or now - kept.asked_at >= interval_s / 2:
            error = self._board_pause(source_id, person_id)
            if error is None:
                self._ask(kept, provider, interval_s)
                error = kept.error
        return _answer(kept, provider, error)

    def _ask(self, kept: _Kept, provider: KnowsMine, interval_s: int) -> None:
        try:
            kept.found = provider.my_tasks(LIMIT)
        except DomainError as exc:
            kept.error = SourceError(code=exc.code, message=exc.message)
            if (wait := pause_after(exc, kept.fails + 1, interval_s)) is not None:
                kept.fails += 1
                kept.paused_until = self._clock() + wait
                kept.error.retry_after = wait
        else:
            kept.error, kept.fails, kept.synced_at = None, 0, now_iso()
        # From the answer on: a slow tracker is not asked again at once.
        kept.asked_at = self._clock()


def _answer(kept: _Kept, provider: KnowsMine, error: SourceError | None) -> MyTasksAnswer:
    # Read once: another thread may be putting a new answer here.
    found = kept.found
    return MyTasksAnswer(
        status=SourceStatus(
            id=provider.source_id,
            name=provider.source_name,
            state="error" if error else "ok",
            synced_at=kept.synced_at,
            error=error,
        ),
        tasks=found.tasks,
        more=found.more,
        more_dated=found.more_dated,
    )
