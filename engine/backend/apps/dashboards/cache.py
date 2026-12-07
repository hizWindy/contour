"""Each dashboard as last counted, kept in memory for 5 minutes (PLAN-V30 choice 22).

The key is the module, the scope, the HubSpot owner for Just me (or the whole team), and the
values of the settings the module uses, so a changed target shows at once. Two asks for the same
key at once count it once: the second waits for the first (`asyncio.Lock` per key). It keeps at
most `SIZE` answers, dropping the oldest. One memory per backend: a restart counts again.

The time is the app's clock (`app.state.clock` in tests), so a test moves past the 5 minutes.
"""

import asyncio
from collections.abc import Awaitable, Callable, Hashable
from datetime import datetime, timedelta
from typing import Final

from fastapi import FastAPI

from apps.dashboards.schemas import DashboardOut

KEEP: Final = timedelta(minutes=5)
SIZE: Final = 256

type CacheKey = tuple[Hashable, ...]


class DashboardCache:
    def __init__(self, keep: timedelta = KEEP, size: int = SIZE) -> None:
        self.keep = keep
        self.size = size
        self._kept: dict[CacheKey, tuple[datetime, DashboardOut]] = {}
        self._locks: dict[CacheKey, asyncio.Lock] = {}
        self.builds = 0  # how many times something was counted, for the tests

    def _fresh(self, key: CacheKey, now: datetime) -> DashboardOut | None:
        found = self._kept.get(key)
        if found is None:
            return None
        made, dashboard = found
        return dashboard if made <= now < made + self.keep else None

    async def get(
        self, key: CacheKey, now: datetime, build: Callable[[], Awaitable[DashboardOut]]
    ) -> DashboardOut:
        """The kept answer while it is fresh, else a new one from `build`."""
        fresh = self._fresh(key, now)
        if fresh is not None:
            return fresh
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            fresh = self._fresh(key, now)
            if fresh is not None:
                return fresh
            dashboard = await build()
            self.builds += 1
            self._kept[key] = (now, dashboard)
            self._trim()
            return dashboard

    def _trim(self) -> None:
        while len(self._kept) > self.size:
            oldest = min(self._kept, key=lambda key: self._kept[key][0])
            del self._kept[oldest]
            lock = self._locks.get(oldest)
            if lock is not None and not lock.locked():
                del self._locks[oldest]

    def clear(self) -> None:
        self._kept.clear()


def report_cache(app: FastAPI) -> DashboardCache:
    """The app's 5-minute memory of the dashboards, made on first use. The routes, the Monday
    notes and Ask your numbers all count through this one, so they give the same numbers."""
    cache: DashboardCache | None = getattr(app.state, "dashboard_cache", None)
    if cache is None:
        cache = DashboardCache()
        app.state.dashboard_cache = cache
    return cache
