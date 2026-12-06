"""Get phone's answers, in memory only (PLAN-V34 T5-3, choice 37).

Signal Hire answers a phone lookup later, at our callback address. Each lookup waits here, by its
own request id, for at most `LIFE_SECONDS` (10 minutes) from the click: then it is gone, answered
or not, and so is the phone. A timer on the running event loop takes each one out when its 10
minutes are up, even if nobody asks again, and every use sweeps out the old ones too. Nothing here
is ever written to the database or a log, and the phone never leaves this process except in the
answer to the person who asked. One copy of the backend runs (App Platform's `instance_count:
1`), so the callback and the poll reach the same inbox.
"""

import asyncio
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial
from typing import Final, Literal

from starlette.applications import Starlette

LIFE_SECONDS: Final = 600.0
MAX_WAITING: Final = 500  # the most lookups held at once; the oldest goes first

PhoneState = Literal["looking_up", "found", "none", "failed"]
# Runs a callback after so many seconds: the running loop's timer, or a test's own
Schedule = Callable[[float, Callable[[], None]], object]


def on_the_loop(delay: float, callback: Callable[[], None]) -> object:
    """The running event loop's timer. Outside a loop (a script, a plain test) there is none, and
    the sweep on each use still keeps the 10 minutes."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return None
    return loop.call_later(delay, callback)


@dataclass
class Waiting:
    """One phone lookup: whose it is, whom it is for (Signal Hire's id for the person), its row in
    the click log, and, once answered, the phone. Its `repr` never shows the phone."""

    request_id: uuid.UUID
    user_id: uuid.UUID | None
    person_id: str
    click_id: int | None
    asked_at: float
    state: PhoneState = "looking_up"
    phone: str | None = field(default=None, repr=False)


class PhoneInbox:
    """The lookups waiting for Signal Hire, and their answers, for 10 minutes at most."""

    def __init__(
        self, clock: Callable[[], float] = time.monotonic, schedule: Schedule = on_the_loop
    ) -> None:
        self._clock = clock
        self._schedule = schedule
        self._waiting: dict[uuid.UUID, Waiting] = {}

    def _sweep(self) -> None:
        now = self._clock()
        for key in [k for k, item in self._waiting.items() if now - item.asked_at >= LIFE_SECONDS]:
            self._drop(key)

    def _drop(self, request_id: uuid.UUID) -> None:
        """Takes one lookup out, and its phone with it."""
        item = self._waiting.pop(request_id, None)
        if item is not None:
            item.phone = None

    def add(self, *, user_id: uuid.UUID | None, person_id: str, click_id: int | None) -> Waiting:
        self._sweep()
        while len(self._waiting) >= MAX_WAITING:
            self._drop(next(iter(self._waiting)))
        item = Waiting(uuid.uuid4(), user_id, person_id, click_id, self._clock())
        self._waiting[item.request_id] = item
        # Gone when its 10 minutes are up, whether or not anyone asks again
        self._schedule(LIFE_SECONDS, partial(self._drop, item.request_id))
        return item

    def get(self, request_id: uuid.UUID, user_id: uuid.UUID | None) -> Waiting | None:
        """The lookup, only for the person who asked; None when it is gone or someone else's."""
        self._sweep()
        item = self._waiting.get(request_id)
        return item if item is not None and item.user_id == user_id else None

    def answer(self, person_id: str, phone: str | None, *, failed: bool = False) -> list[Waiting]:
        """Signal Hire's answer for one person: every lookup still waiting for them takes it."""
        self._sweep()
        answered = [
            item
            for item in self._waiting.values()
            if item.person_id == person_id and item.state == "looking_up"
        ]
        for item in answered:
            item.phone = phone
            item.state = "failed" if failed else "found" if phone else "none"
        return answered

    def fail(self, request_id: uuid.UUID) -> None:
        item = self._waiting.get(request_id)
        if item is not None:
            item.state = "failed"

    def __len__(self) -> int:
        self._sweep()
        return len(self._waiting)


def inbox_of(app: Starlette) -> PhoneInbox:
    """The backend's one inbox (`app.state.phone_inbox`), made on first use. Tests may set their
    own first."""
    state = app.state
    found: PhoneInbox | None = getattr(state, "phone_inbox", None)
    if found is None:
        found = PhoneInbox()
        state.phone_inbox = found
    return found
