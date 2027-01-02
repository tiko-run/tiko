"""How many threads of this process may wait for trackers at once."""

import functools
import threading
import time
from collections import Counter
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Concatenate, Literal

from app.domain.errors import TrackerBusy
from app.domain.workspaces import current_workspace

# Worker threads of a process, and how many of them trackers may take: boards, sign-in and
# settings always have the rest.
THREADS = 120
PLACES = 80
# Everything one question asks of a tracker, however many requests that takes.
MAX_ASKING_S = 60

Kind = Literal["poll", "ask", "setup"]
# A workspace gets one more place while what it has, times this, is less than what is free: the
# tighter it is, the less each one gets, so a newcomer finds a place. Polls leave room for what
# a person does, and both for a check of new settings.
SHARE: dict[Kind, int] = {"poll": 8, "ask": 4, "setup": 3}


class Places:
    def __init__(self, total: int = PLACES, clock: Callable[[], float] = time.monotonic) -> None:
        self._total = total
        self._clock = clock
        self._lock = threading.Lock()
        self._taken: Counter[str | None] = Counter()
        self._mine = threading.local()

    @property
    def busy(self) -> int:
        return self._taken.total()

    def held(self) -> bool:
        """Whether this thread has a place."""
        return self.left() is not None

    def left(self) -> float | None:
        """Seconds this thread may still ask its tracker; None without a place."""
        until = getattr(self._mine, "until", None)
        return None if until is None else until - self._clock()

    @contextmanager
    def take(self, kind: Kind) -> Iterator[None]:
        """Raises TrackerBusy at once when there is none. A thread that has one keeps it."""
        if self.held():
            yield
            return
        workspace = current_workspace.get()
        with self._lock:
            if self._taken[workspace] * SHARE[kind] >= self._total - self._taken.total():
                raise TrackerBusy
            self._taken[workspace] += 1
        self._mine.until = self._clock() + MAX_ASKING_S
        try:
            yield
        finally:
            self._mine.until = None
            with self._lock:
                self._taken[workspace] -= 1
                if not self._taken[workspace]:
                    del self._taken[workspace]


places = Places()


def asks[S, **P, R](
    kind: Kind,
) -> Callable[[Callable[Concatenate[S, P], R]], Callable[Concatenate[S, P], R]]:
    """For a tracker's method that may send a request, or wait for one that does."""

    def wrap(method: Callable[Concatenate[S, P], R]) -> Callable[Concatenate[S, P], R]:
        @functools.wraps(method)
        def asking(self: S, *args: P.args, **kwargs: P.kwargs) -> R:
            with places.take(kind):
                return method(self, *args, **kwargs)

        return asking

    return wrap
