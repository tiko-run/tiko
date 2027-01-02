import math
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from pydantic import BaseModel

from app.domain.boards import task_refs
from app.domain.errors import (
    DomainError,
    NotFound,
    TrackerBusy,
    TrackerRateLimited,
    TrackerUnavailable,
    TrackerUnreachable,
)
from app.domain.places import places
from app.domain.ports import BoardRepo, SnapshotRepo, TaskProvider
from app.domain.sources import is_local
from app.domain.tasks import Task, now_iso, split_ref, task_ref
from app.domain.workspaces import current_workspace

MAX_BACKOFF_S = 300
# What a person's trackers last said is forgotten after this long without a poll.
IDLE_S = 3600
# A person's second tab waits this long for the poll of the first, then keeps its cards.
PATIENCE_S = 2.0


class SourceError(BaseModel):
    code: str
    message: str
    retry_after: int | None = None


class SourceStatus(BaseModel):
    """How the last poll of one tracker went."""

    id: str
    name: str
    state: Literal["ok", "error"]
    synced_at: str | None
    error: SourceError | None = None
    # What a person should know about this tracker's sync while it works.
    note: str | None = None


@dataclass
class _Source:
    used: float = 0.0
    # A thread is asking the tracker for this person now.
    polling: bool = False
    fails: int = 0
    backoff_until: float = 0.0
    synced_at: str | None = None
    error: SourceError | None = None


def pause_after(exc: DomainError, fails: int, interval_s: int) -> int | None:
    """Seconds to leave a tracker alone after its `fails`-th failure in a row; None to ask again
    at the normal pace."""
    # Only an overloaded tracker is spared; auth, config and network errors retry at the normal
    # pace, so a fixed token or a VPN coming back shows up on the next tick.
    if not isinstance(exc, TrackerUnavailable | TrackerRateLimited):
        return None
    if isinstance(exc, TrackerUnreachable) and not exc.hung:
        return None
    retry_after = exc.retry_after if isinstance(exc, TrackerRateLimited) else 0
    return min(MAX_BACKOFF_S, max(retry_after, interval_s * 2**fails))


def busy_error() -> SourceError:
    busy = TrackerBusy()
    return SourceError(code=busy.code, message=busy.message, retry_after=busy.retry_after)


def _key(source_id: str, owner: str) -> tuple[str | None, str, str]:
    # The same person has another token in each workspace.
    return current_workspace.get(), source_id, owner


class RefreshService:
    """One batched poll per tracker per call, and one at a time per tracker, person and
    workspace: nobody waits for anybody else's tracker. Backoff is kept by the same three and
    shared by the boards there."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._sources: dict[tuple[str | None, str, str], _Source] = {}
        # Those with a second poll waiting for the first; a third one does not wait.
        self._waiting: set[tuple[str | None, str, str]] = set()
        # Guards the two above; never held while a tracker is asked.
        self._lock = threading.Lock()
        self._polled = threading.Condition(self._lock)

    def reset(self, workspace: str | None) -> None:
        """Called when the workspace's settings change: a fixed URL or token deserves an
        immediate try. A poll still out with the old ones is left to write into an entry nobody
        reads any more."""
        with self._lock:
            for key, source in self._sources.items():
                if key[0] == workspace:
                    error = source.error and source.error.model_copy(update={"retry_after": None})
                    self._sources[key] = _Source(
                        used=source.used, synced_at=source.synced_at, error=error
                    )
            self._polled.notify_all()

    def pause(self, source_id: str, owner: str) -> SourceError | None:
        """Why the person's boards leave the tracker alone now, and for how long."""
        source = self._sources.get(_key(source_id, owner))
        left = source.backoff_until - self._clock() if source else 0
        error = source.error if source else None
        if left <= 0 or error is None:
            return None
        return error.model_copy(update={"retry_after": math.ceil(left)})

    def refresh(
        self,
        board_id: str,
        interval_s: int,
        boards: BoardRepo,
        snapshots: SnapshotRepo,
        providers: dict[str, TaskProvider],
        default_source: str,
        owner: str = "",
        tokens_before: dict[str, str | None] | None = None,
        tokens_now: Callable[[], dict[str, str | None]] = dict,
        max_age_s: float | None = None,
        patience_s: float = PATIENCE_S,
    ) -> tuple[dict[str, Task], list[SourceStatus]]:
        """Polls each tracker of the board once with the providers of `owner`; each person's
        tracker errors and backoff are their own, since each uses their own token. A failing
        tracker leaves the others alone. Tasks come back by ref.

        `tokens_before` stamps the tokens and the address the providers were built with,
        `tokens_now` reads them again: a tracker where one changed meanwhile has its tasks
        dropped.

        `max_age_s`: tasks cached more recently than this are not asked for again. A browser
        tab paces itself; a caller of the API may not.

        A tracker that is busy with the person's other poll for longer than `patience_s`, or
        that there is no place to wait for, answers with what the person last got from it."""
        record = boards.get(board_id)
        if record is None:
            raise NotFound("board not found")
        keys: dict[str, list[str]] = {}
        for ref in task_refs(record.doc, default_source):
            source_id, key = split_ref(ref)
            keys.setdefault(source_id, []).append(key)
        if max_age_s is not None:
            keys = _stale(keys, snapshots, max_age_s)
        # The instance's own tracker is reported even while the board has none of its tasks.
        keys.setdefault(default_source, [])
        tasks, statuses, skipped = self.poll(
            keys, interval_s, snapshots, providers, owner, tokens_before, tokens_now, patience_s
        )
        kept = [task_ref(source, key) for source in skipped for key in keys[source]]
        return {**(snapshots.get_many(kept) if kept else {}), **tasks}, statuses

    def fresh(
        self,
        refs: list[str],
        interval_s: int,
        snapshots: SnapshotRepo,
        providers: dict[str, TaskProvider],
        owner: str,
        tokens_before: dict[str, str | None],
        tokens_now: Callable[[], dict[str, str | None]],
    ) -> dict[str, Task]:
        """Tasks by ref, whatever board they are on. What a board's poll has just read is not
        asked for again; a task its tracker did not answer for is left out."""
        keys: dict[str, list[str]] = {}
        for ref in refs:
            source_id, key = split_ref(ref)
            keys.setdefault(source_id, []).append(key)
        # Half the pace of the caller: its own last answer never counts as fresh.
        stale = _stale(keys, snapshots, interval_s / 2)
        asked = {task_ref(source, key) for source, found in stale.items() for key in found}
        known = snapshots.get_many([ref for ref in refs if ref not in asked])
        tasks, *_ = self.poll(
            stale, interval_s, snapshots, providers, owner, tokens_before, tokens_now
        )
        return {**known, **tasks}

    @contextmanager
    def _turn(self, key: tuple[str | None, str, str], patience_s: float) -> Iterator[_Source]:
        """The person's turn to ask the tracker; TrackerBusy when their other poll does not end
        in time, or has somebody waiting already: one person's tabs must not take the places of
        the whole workspace."""
        if key in self._waiting:
            raise TrackerBusy
        # The place comes first, so the one who waits for a turn is counted too.
        with places.take("poll"):
            with self._lock:
                if self._entry(key).polling:
                    if key in self._waiting:
                        raise TrackerBusy
                    self._waiting.add(key)
                    try:
                        free = self._polled.wait_for(
                            lambda: not self._entry(key).polling, patience_s
                        )
                    finally:
                        self._waiting.discard(key)
                    if not free:
                        raise TrackerBusy
                source = self._entry(key)
                source.polling = True
            try:
                yield source
            finally:
                with self._lock:
                    source.polling = False
                    self._polled.notify_all()

    def _entry(self, key: tuple[str | None, str, str]) -> _Source:
        """Call it with the lock held."""
        now = self._clock()
        idle = [k for k, s in self._sources.items() if not s.polling and now - s.used > IDLE_S]
        for gone in idle:
            del self._sources[gone]
        source = self._sources.setdefault(key, _Source())
        source.used = now
        return source

    def poll(
        self,
        keys: dict[str, list[str]],
        interval_s: int,
        snapshots: SnapshotRepo,
        providers: dict[str, TaskProvider],
        owner: str = "",
        tokens_before: dict[str, str | None] | None = None,
        tokens_now: Callable[[], dict[str, str | None]] = dict,
        patience_s: float = PATIENCE_S,
    ) -> tuple[dict[str, Task], list[SourceStatus], set[str]]:
        """Tasks by ref, how each tracker is doing, and the trackers that were not asked."""
        tasks: list[Task] = []
        statuses: list[SourceStatus] = []
        skipped: set[str] = set()
        before = tokens_before or {}

        def changed() -> set[str]:
            now = tokens_now()
            return {source for source, stamp in before.items() if now.get(source) != stamp}

        for source_id, source_keys in keys.items():
            provider = providers.get(source_id)
            if provider is None:
                tasks += _unknown(source_id, source_keys)
                continue
            key = _key(source_id, owner)
            if source_keys:
                try:
                    with self._turn(key, patience_s) as source:
                        # After the turn: a change from now on replaces the entry, one before
                        # it shows here. Either way an old address pauses nobody.
                        if source_id not in changed():
                            tasks += self._poll(source, source_keys, interval_s, provider)
                except TrackerBusy:
                    skipped.add(source_id)
            with self._lock:
                source = self._entry(key)
                error = source.error
                if source_id in skipped and error is None and source.synced_at is None:
                    # Nothing came from it yet: the page asks again soon.
                    error = busy_error()
                statuses.append(
                    SourceStatus(
                        id=source_id,
                        name=provider.source_name,
                        state="error" if error else "ok",
                        synced_at=source.synced_at,
                        error=error,
                        note=provider.source_note,
                    )
                )
        # A token replaced or removed mid-poll cleared the cache; its tasks must not refill it.
        stale = changed()
        tasks = _kept([task for task in tasks if task.source not in stale], snapshots)
        snapshots.put_many(tasks)
        # A change that lands between the check and the write may have cleared the cache first.
        late = changed() - stale
        for source in late:
            snapshots.forget(source)
        tasks = [task for task in tasks if task.source not in late]
        return {task.ref: task for task in tasks}, statuses, skipped

    def _poll(
        self, source: _Source, keys: list[str], interval_s: int, provider: TaskProvider
    ) -> list[Task]:
        now = self._clock()
        if now < source.backoff_until:
            if source.error:
                left = math.ceil(source.backoff_until - now)
                source.error = source.error.model_copy(update={"retry_after": left})
            return []
        try:
            tasks = provider.poll(keys)
        except DomainError as exc:
            wait = pause_after(exc, source.fails + 1, interval_s)
            if wait is not None:
                source.fails += 1
                # From the answer on: a tracker that hung for long is still left alone.
                source.backoff_until = self._clock() + wait
            source.error = SourceError(code=exc.code, message=exc.message, retry_after=wait)
            return []
        source.fails = 0
        source.error = None
        source.synced_at = now_iso()
        return tasks


def _stale(
    keys: dict[str, list[str]], snapshots: SnapshotRepo, max_age_s: float
) -> dict[str, list[str]]:
    """Only the keys whose cached task is missing or older than `max_age_s`."""
    refs = [task_ref(source, key) for source, source_keys in keys.items() for key in source_keys]
    cached = snapshots.get_many(refs)
    since = datetime.now(UTC) - timedelta(seconds=max_age_s)
    stale: dict[str, list[str]] = {}
    for source, source_keys in keys.items():
        for key in source_keys:
            task = cached.get(task_ref(source, key))
            if task is None or _older(task.fetched_at, since):
                stale.setdefault(source, []).append(key)
    return stale


def _older(fetched_at: str, since: datetime) -> bool:
    """A time that cannot be read counts as old: the task is asked for again."""
    try:
        fetched = datetime.fromisoformat(fetched_at)
    except ValueError:
        return True
    return fetched.tzinfo is None or fetched < since


def _unknown(source_id: str, keys: list[str]) -> list[Task]:
    """Tasks of a tracker this instance does not read, as on a board from elsewhere."""
    return [
        Task(source=source_id, key=key, state="not_connected", url="", fetched_at=now_iso())
        for key in keys
    ]


# A task its tracker cannot be asked about yet: what was last seen of it still says what it is.
_UNREAD = ("no_token", "not_connected")


def _kept(tasks: list[Task], snapshots: SnapshotRepo) -> list[Task]:
    unread = [
        task.ref
        for task in tasks
        # A task missing from tiko's own database came with a board from another tiko.
        if task.state in _UNREAD or (task.state == "not_found" and is_local(task.source))
    ]
    if not unread:
        return tasks
    cached = snapshots.get_many(unread)
    out = []
    for task in tasks:
        last = cached.get(task.ref)
        if last is not None and last.summary:
            task = last.model_copy(update={"state": task.state})
        out.append(task)
    return out
