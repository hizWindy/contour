"""Start-up and shut-down of the run engine. The app's lifespan calls these two functions.

`startup` builds the real run manager, takes the Postgres advisory lock that keeps a second
backend off the same database, marks the runs the last process left going as `interrupted`
(`recover`), and puts the manager in `app.state.run_manager`:
- If another backend holds the lock, two backends would both resume and both spend, so this one
  never runs the engine at the same time:
  - On this computer the app refuses to start ("Another backend is already running").
  - In server mode it starts without the run engine and waits (`take_over_later`). A deploy on
    DigitalOcean App Platform starts the new backend while the old one still runs, and stops the
    old one only once the new one is up (PLAN-V8 B3). Until then the run routes answer 503
    (`runs_not_ready`) and the website and sign-in work. Every few seconds the new backend tries
    the lock again. Once the old one has stopped and let it go, the new one recovers the runs,
    starts the run engine, and then the scheduler and the HubSpot copy.
- If the database is down, that is NOT fatal. It logs a plain message and leaves
  `app.state.run_manager` unset, so the run routes answer 503 (`runs_not_ready`) until the
  backend is restarted with the database up.

`shutdown` lets go of the manager: `manager.shutdown()` stops active runs (they end `interrupted`),
closes the checkpoint pool and releases the lock. It is safe to call when `startup` failed part
way. The lifespan calls it before the engine is disposed.

`engine_state` says which of these the engine is in (ready, waiting, off or stopping) and since
when, for Admin's Health tab, and `not_ready` turns it into the 503 the run routes answer, in plain
words: during a deploy "Runs are restarting", not a fault.

The lock lives on its own connection (autocommit), held for the life of the process. If that
connection is lost (a database restart or failover), Postgres lets the lock go, and a second
backend could take it while this one still runs runs. So `watch_lock` asks the connection every
`LOCK_CHECK_SECONDS` (PLAN-V15 T1-6). When it doesn't answer, this backend stops its run engine
(running runs end `interrupted`, resumable) and the scheduler, logs `run_engine_lost`, and tries
to take the lock back every few seconds, exactly as after a deploy.
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal, cast

import psycopg
from fastapi import FastAPI
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.api.errors import Problem
from core.claude import client as claude_client
from core.claude.client import Claude, configure_claude
from core.config import Settings, get_settings
from core.db import engine as db_engine
from core.hubspot.client import HubSpot
from core.memory.embedder import get_embedder
from core.prefs import service as prefs_service
from core.runs.checkpoint import PoolCheckpointer
from core.runs.manager import RunManager, kinds_from_specs, watchers_from_specs
from core.runs.types import (
    CheckpointerSource,
    ClaudeProvider,
    HubSpotProvider,
    SettingsProvider,
)

log = logging.getLogger(__name__)

RUN_ENGINE_LOCK = 7_244_002  # a Postgres advisory lock key: one backend per database
ANOTHER_BACKEND = (
    "Another backend is already running on this database. Stop it first, then start this one."
)
# In server mode, how often a backend that waits for the lock tries it again (PLAN-V8 B3).
LOCK_RETRY_SECONDS = 5.0
LOCK_CHECK_SECONDS = 30.0  # how often a backend that holds the lock checks it still does
LOCK_CHECK_TIMEOUT_SECONDS = 10.0
EngineWork = Callable[[FastAPI], Awaitable[None]]
WAITING_FOR_LOCK = (
    "Another backend holds the run engine on this database (during a deploy, the old one). This "
    "one starts without it and takes it over when the other one stops."
)
# What a database that is down looks like at start-up.
DATABASE_DOWN = (psycopg.Error, SQLAlchemyError, OSError, TimeoutError, Problem)


class BackendLock:
    """The Postgres advisory lock on a dedicated, autocommit connection.

    `acquire` and `release` are the hooks the manager takes. `release` is safe to call twice,
    or when the lock was never taken.
    """

    def __init__(self, settings: Settings | None = None, key: int = RUN_ENGINE_LOCK) -> None:
        self._settings = settings
        self._key = key
        self._connection: psycopg.AsyncConnection[Any] | None = None

    @property
    def held(self) -> bool:
        return self._connection is not None

    async def acquire(self) -> bool:
        """True when this process now holds the lock (also when it already did)."""
        if self._connection is not None:
            return True
        settings = self._settings or get_settings()
        connection = await psycopg.AsyncConnection.connect(
            settings.psycopg_conninfo(), autocommit=True
        )
        try:
            found = await connection.execute("SELECT pg_try_advisory_lock(%s)", (self._key,))
            row = await found.fetchone()
            taken = bool(row and row[0])
        except BaseException:
            await connection.close()
            raise
        if not taken:
            await connection.close()
            return False
        self._connection = connection
        return True

    async def still_held(self) -> bool:
        """True while the lock's connection answers: a lock lives as long as its connection."""
        connection = self._connection
        if connection is None:
            return False
        try:
            await asyncio.wait_for(connection.execute("SELECT 1"), LOCK_CHECK_TIMEOUT_SECONDS)
        except Exception:
            return False
        return True

    async def release(self) -> None:
        connection, self._connection = self._connection, None
        if connection is None:
            return
        try:
            with contextlib.suppress(Exception):  # closing the connection lets it go anyway
                await connection.execute("SELECT pg_advisory_unlock(%s)", (self._key,))
        finally:
            with contextlib.suppress(Exception):
                await connection.close()


def build(
    app: FastAPI,
    *,
    session_factory: async_sessionmaker[AsyncSession] | None = None,
    claude_provider: ClaudeProvider | None = None,
    settings_provider: SettingsProvider | None = None,
    checkpointer_source: CheckpointerSource | None = None,
    lock: BackendLock | None = None,
) -> RunManager:
    """Builds the run manager from the engine's real parts (database, embedder, Claude).

    Every part can be replaced (tests do). The session factory is made now, at start-up time,
    from the engine. The Claude provider is the shared client (`core.claude.client.get_claude`),
    unless the app has its own in `app.state.claude_provider` (the fake backend for the website
    tests sets one).
    """
    factory = session_factory or db_engine.get_sessionmaker()
    backend_lock = lock or BackendLock()
    return RunManager(
        session_factory=factory,
        embedder=get_embedder(),
        claude_provider=claude_provider or _claude_provider(app),
        checkpointer_source=checkpointer_source or PoolCheckpointer(),
        settings_provider=settings_provider or _settings_provider(factory),
        kinds=kinds_from_specs(app.state.apps),
        acquire_lock=backend_lock.acquire,
        release_lock=backend_lock.release,
        lock_alive=backend_lock.still_held,
        watchers=watchers_from_specs(app, app.state.apps),  # PLAN-V29 T3-1
        hubspot_provider=_hubspot_provider(app),  # PLAN-V36 T2-6
    )


def _claude_provider(app: FastAPI) -> ClaudeProvider:
    def provider() -> Claude:
        own = getattr(app.state, "claude_provider", None)
        if own is not None:
            return cast(Claude, own())
        return claude_client.get_claude()  # looked up now, so a replaced client is used

    return provider


def _hubspot_provider(app: FastAPI) -> HubSpotProvider:
    """The core's HubSpot client maker, looked up at each use, so the fake backend's own (in
    `app.state.hubspot_provider`) is used (`core.hubspot.connection.hubspot_provider`)."""

    def provider() -> HubSpot | None:
        from core.hubspot.connection import hubspot_provider  # it loads much of the core

        return cast("HubSpot | None", hubspot_provider(app)())

    return provider


def _settings_provider(factory: async_sessionmaker[AsyncSession]) -> SettingsProvider:
    """The settings a run starts with: .env with the Settings page on top. The shared Claude gets
    them too (the daily limit, the model), so a run a schedule starts after a restart, with no
    page opened since, still uses what the Settings page says."""

    async def provider() -> Settings:
        async with factory() as session:
            settings = await prefs_service.effective_settings(session)
        configure_claude(settings)
        return settings

    return provider


async def startup(app: FastAPI) -> None:
    """Called once when the app starts. See the module text for what it does and refuses."""
    manager = build(app)
    try:
        taken = await manager.acquire_backend_lock()
    except DATABASE_DOWN as error:
        _runs_off(error)
        return
    if not taken:
        await manager.shutdown()
        if not get_settings().server_mode:
            raise RuntimeError(ANOTHER_BACKEND)
        app.state.run_engine_waiting = True  # the lifespan then calls take_over_later
        app.state.run_engine_waiting_since = datetime.now(UTC)
        log.warning(WAITING_FOR_LOCK)
        return
    await _start_engine(app, manager)


async def _start_engine(app: FastAPI, manager: RunManager) -> bool:
    """With the lock held: recovers the runs and puts the manager in `app.state`. False (and the
    lock let go) when the database is down."""
    try:
        recovered = await manager.recover()
    except DATABASE_DOWN as error:
        await manager.shutdown()  # lets the lock go
        _runs_off(error)
        return False
    app.state.run_manager = manager
    app.state.run_engine_ready_at = datetime.now(UTC)
    log.info("run_engine_ready", extra={"recovered": recovered})
    watch_lock(app, manager)
    return True


def when_engine_is_lost(app: FastAPI, *, stop: EngineWork, restart: EngineWork) -> None:
    """What to stop when the lock is lost (the scheduler), and what to start again once it is
    taken back (the HubSpot copy and the scheduler). The lifespan says so before `startup`."""
    app.state.run_engine_stop_work = stop
    app.state.run_engine_restart_work = restart


def watch_lock(app: FastAPI, manager: RunManager, *, every: float = LOCK_CHECK_SECONDS) -> None:
    """Checks every `every` seconds that this backend still holds the lock (see the module
    text). Only for a manager that can say so (`lock_alive`)."""
    alive = manager.lock_alive
    if alive is None:
        return

    async def watch() -> None:
        while True:
            await asyncio.sleep(every)
            if await alive():
                continue
            log.error("run_engine_lost", extra={"reason": "the lock's connection didn't answer"})
            await _lose_engine(app, manager)
            return

    _stop_watch(app)
    app.state.run_engine_watch = asyncio.create_task(watch(), name="watch-run-engine-lock")


async def _lose_engine(app: FastAPI, manager: RunManager) -> None:
    """The lock is gone: no runs or schedules here until it is taken back."""
    if getattr(app.state, "run_manager", None) is manager:
        del app.state.run_manager  # new requests get a 503 from now on
    app.state.run_engine_waiting = True
    app.state.run_engine_waiting_since = datetime.now(UTC)
    stop: EngineWork | None = getattr(app.state, "run_engine_stop_work", None)
    if stop is not None:
        with contextlib.suppress(Exception):
            await stop(app)
    with contextlib.suppress(Exception):
        await manager.shutdown()  # runs end interrupted (resumable); the dead lock is let go
    restart: EngineWork | None = getattr(app.state, "run_engine_restart_work", None)
    take_over_later(app, then=restart or _nothing)


async def _nothing(app: FastAPI) -> None:
    return None


def _stop_watch(app: FastAPI) -> None:
    task: asyncio.Task[None] | None = getattr(app.state, "run_engine_watch", None)
    if task is not None and task is not asyncio.current_task():
        task.cancel()
    if task is not None:
        del app.state.run_engine_watch


def waiting(app: FastAPI) -> bool:
    """True when this backend started without the run engine because another one holds it."""
    return bool(getattr(app.state, "run_engine_waiting", False))


EngineMode = Literal["ready", "waiting", "off", "stopping"]


@dataclass(frozen=True)
class EngineState:
    """What the run engine is doing in this backend.

    - `ready`: runs can start. `since` is when it became ready; `took_over` is True when it waited
      for the backend before it first (a deploy on App Platform).
    - `waiting`: another backend holds it (during a deploy, the old one). `since` is when the wait
      began. Runs answer 503 until it takes over, by itself.
    - `off`: it didn't start (the database was out of reach). Only a restart brings it back.
    - `stopping`: this backend is shutting down.
    """

    mode: EngineMode
    since: datetime | None = None
    took_over: bool = False


def engine_state(app: FastAPI) -> EngineState:
    """Read from `app.state`, which `startup`, `take_over_later` and `shutdown` keep."""
    state = app.state
    if getattr(state, "run_manager", None) is not None:
        return EngineState(
            "ready",
            getattr(state, "run_engine_ready_at", None),
            bool(getattr(state, "run_engine_took_over", False)),
        )
    if getattr(state, "run_engine_stopping", False):
        return EngineState("stopping")
    if waiting(app):
        return EngineState("waiting", getattr(state, "run_engine_waiting_since", None))
    return EngineState("off")


def not_ready(app: FastAPI) -> Problem:
    """The 503 a run route answers without the run engine, saying why in plain words. The code
    stays `runs_not_ready` in every case, so the website can tell it apart."""
    mode = engine_state(app).mode
    if mode == "waiting":
        title, detail = (
            "Runs are restarting",
            "The backend was just restarted (a deploy) and takes over the runs from the one "
            "before it within a few minutes. Try again then. An open run page carries on by "
            "itself.",
        )
    elif mode == "stopping":
        title, detail = (
            "The backend is stopping",
            "It is restarting or being updated. Try again in a minute.",
        )
    else:
        title, detail = (
            "Runs aren't ready",
            "The run engine didn't start in this backend: the database was out of reach when it "
            "started. Restart the backend once the database answers.",
        )
    return Problem(503, title, detail, code="runs_not_ready")


def take_over_later(
    app: FastAPI,
    then: Callable[[FastAPI], Awaitable[None]],
    *,
    every: float = LOCK_RETRY_SECONDS,
) -> None:
    """Tries the lock again every `every` seconds in the background. When it is free, starts the
    run engine here, then calls `then` (the scheduler and the HubSpot copy). `stop_waiting` ends
    the wait when the app stops first."""

    async def wait() -> None:
        manager = build(app)
        try:
            while True:
                await asyncio.sleep(every)
                try:
                    if await manager.acquire_backend_lock():
                        break
                except DATABASE_DOWN:
                    continue  # the database may be back by the next try
        except asyncio.CancelledError:
            await manager.shutdown()
            raise
        app.state.run_engine_waiting = False
        if await _start_engine(app, manager):
            app.state.run_engine_took_over = True
            log.info("run_engine_taken_over")
            await then(app)

    app.state.run_engine_waiter = asyncio.create_task(wait(), name="take-over-run-engine")


async def stop_waiting(app: FastAPI) -> None:
    """Ends the wait for the lock, if there is one. Safe to call when there is none."""
    task: asyncio.Task[None] | None = getattr(app.state, "run_engine_waiter", None)
    if task is None:
        return
    del app.state.run_engine_waiter
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task


def _runs_off(error: BaseException) -> None:
    # Only the kind of error is logged: the text of a connection error can hold the host or user.
    log.error(
        "The database can't be reached, so runs are turned off. "
        "Start the database, then restart the backend.",
        extra={"reason": type(error).__name__},
    )


async def shutdown(app: FastAPI) -> None:
    """Called once when the app stops. Safe when `startup` failed part way."""
    _stop_watch(app)
    manager: RunManager | None = getattr(app.state, "run_manager", None)
    if manager is None:
        return
    app.state.run_engine_stopping = True
    with contextlib.suppress(AttributeError):
        del app.state.run_manager  # new requests get a 503 from now on
    await manager.shutdown()
