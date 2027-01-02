"""Outlook events, kept in memory for 30 seconds (PLAN-V41 T1-3, choice 7).

Trying three times in one week asks Outlook the same question three times. So the events of that
week are kept here for 30 seconds from the moment they were asked for, and the next look is
instant.

- **Whose they are comes first in every key,** so one person's events can never answer another
  person's question. The asker gives the rest of the key: which Outlook sign-in read them, and
  the days (`times.py`).
- **Two questions at once for the same list share one read.** A read that fails fails for
  everyone who waited for it, and is never kept.
- **`drop` empties a person's lists, all their weeks.** It is called after every change made from
  here (a booking, a move, a cancel, a finish), at a connect and a disconnect, and by Sync. A read
  on its way then still answers whoever asked for it, but it isn't kept, so it can never put old
  events back.
- **At most 200 lists,** the oldest goes first. A timer takes each one out when its 30 seconds
  are up, even if nobody asks again.

Nothing here is ever saved or logged, and a list's `repr` never shows an event. The backend's one
`Outlook` (`connect.py`) holds it. Live runs one copy of the backend (`.do/app.yaml`,
`instance_count: 1`), so a list emptied here is emptied for everyone.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Hashable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Final

from apps.calendar.microsoft import Event

KEEP_FOR: Final = timedelta(seconds=30)
MOST_LISTS: Final = 200

type Key = tuple[uuid.UUID, Hashable]
Read = Callable[[], Awaitable[Sequence[Event]]]


@dataclass(eq=False)
class _List:
    """One read of Outlook. Once `done`, it has its events, or why it failed. It has neither when
    the request that was reading went away before Outlook answered."""

    asked_at: datetime
    done: asyncio.Event = field(default_factory=asyncio.Event, repr=False)
    events: tuple[Event, ...] | None = field(default=None, repr=False)
    error: Exception | None = field(default=None, repr=False)
    timer: asyncio.TimerHandle | None = field(default=None, repr=False)


class KeptEvents:
    """Each person's Outlook events, for 30 seconds."""

    def __init__(self, keep_for: timedelta = KEEP_FOR, most: int = MOST_LISTS) -> None:
        self.keep_for = keep_for
        self.most = most
        self._lists: dict[Key, _List] = {}  # the oldest first

    async def get(
        self, user_id: uuid.UUID, what: Hashable, now: datetime, read: Read
    ) -> tuple[Event, ...]:
        """This person's events for `what`: kept, or on their way for someone who asked a moment
        ago, else read now with `read`. Raises what the read raised. The caller holds no database
        connection while it waits."""
        key = (user_id, what)
        while (kept := self._lists.get(key)) is not None and self._fresh(kept, now):
            await kept.done.wait()
            if kept.error is not None:
                raise kept.error
            if kept.events is not None:
                return kept.events
            # Whoever was reading it went away, and it is out of the lists: look again.
        return await self._read(key, now, read)

    def drop(self, user_id: uuid.UUID) -> None:
        """Empties this person's lists, every one of them, also those still on their way."""
        for key, one in [item for item in self._lists.items() if item[0][0] == user_id]:
            self._take_out(key, one)

    def __len__(self) -> int:
        return len(self._lists)

    def _fresh(self, one: _List, now: datetime) -> bool:
        """Under 30 seconds old. Two requests at once can carry times a moment apart, in either
        order."""
        return abs(now - one.asked_at) < self.keep_for

    async def _read(self, key: Key, now: datetime, read: Read) -> tuple[Event, ...]:
        mine = self._add(key, now)
        try:
            events = mine.events = tuple(await read())
            return events
        except Exception as error:
            mine.error = error
            raise
        finally:
            if mine.events is None:  # it failed, or its request went away: never kept
                self._take_out(key, mine)
            mine.done.set()

    def _add(self, key: Key, now: datetime) -> _List:
        """A new list, on its way. It takes the place of an older one, and the oldest of all goes
        when there are too many."""
        older = self._lists.get(key)
        if older is not None:
            self._take_out(key, older)
        while len(self._lists) >= self.most:
            oldest = next(iter(self._lists))
            self._take_out(oldest, self._lists[oldest])
        mine = self._lists[key] = _List(now)
        mine.timer = asyncio.get_running_loop().call_later(
            self.keep_for.total_seconds(), self._take_out, key, mine
        )
        return mine

    def _take_out(self, key: Key, one: _List) -> None:
        """Takes this list out, if it is still the one under its key. A read on its way ends in a
        list nobody finds any more."""
        if one.timer is not None:
            one.timer.cancel()
        if self._lists.get(key) is one:
            del self._lists[key]
