"""The demo's reset (PLAN-V39 T2-3, choice 12): every sample goes back to how it started, with
today's dates. People, passwords, sessions and the Settings page's choices stay.

**When.** Each night at 3:00 am in Melbourne (`Resetter.nightly`), on "Reset now"
(`POST /api/v1/demo/reset`, which calls `app.state.demo_reset`), and at a start when the samples
are stale (`at_start`): filled before the latest 3:00 am, filled with no Platform admin where
one exists now, or left half filled.

**A reset of the running app** (`Resetter.reset`), in order:

1. One at a time. A second one asked for while the first runs waits, then gets the first's
   result: both asked for a fresh demo, and it is fresh.
2. The gate closes (`Gate`): every other API request answers 503 `demo_resetting` with
   `Retry-After`, so the website waits and asks again. The plain up check stays open.
3. What is running stops, as at a shut-down (`core.api.app.stop_work`): the runs, the
   scheduler, each project's background work. Then it waits a moment for the requests already
   inside to end, and forgets what the app made since it started.
4. `guard.require_mark`, then the wipe, in one session (`wipe`): every table in `WIPED`, and
   the run engine's saved steps. The tables in `KEPT` are not touched. (The mark is also
   checked before step 2, so a refusal stops nothing.)
5. The samples are filled again through the one shared fill, for Melbourne's today.
6. The app gets new stand-ins, made for the same day (`demo.app.wire`).
7. The row that says where the samples stand goes to "filled".
8. The work starts again (`core.api.app.start_work`) and the gate opens, also when a step
   above failed: the site stays up, and the next reset puts the samples right.

**A time limit** (PLAN-V39 T4-3). Steps 3 to 7 together get `RESET_LIMIT_SECONDS`, and step 8's
start gets `RESTART_LIMIT_SECONDS`. A reset that hangs (a fill that never ends, a lock another
process never lets go) is stopped there, the gate opens, and it fails like any other: the log
says `demo_reset_timed_out` with the step, the route answers 503 `demo_reset_failed`, and the row
still says "filling", so the next reset or start does it all again. The two limits together are
under the 120 seconds the website gives "Reset now", so the page gets the server's answer and
never gives up on a reset that is still going.

**The wipe-and-fill itself** takes a lock the database holds for one connection
(`one_at_a_time`), so a start and a running site can't both do it at once.

**Every table is placed.** `tests/demo/test_reset_rules.py` fails when a model's table is in
neither `WIPED` nor `KEPT`, and `test_reset.py` checks the database itself: a later plan's new
table goes in one of them.
"""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Final
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, async_sessionmaker
from starlette.types import ASGIApp, Receive, Scope, Send

from core.api.errors import problem
from core.config import get_settings
from core.demo import DemoNight, DemoResetDone
from demo import guard, samples

log = logging.getLogger(__name__)

ZONE: Final = ZoneInfo("Australia/Melbourne")
RESET_AT: Final = time(3, 0)  # each night, Melbourne time
RESET_LOCK: Final = 3_939_002  # one wipe-and-fill at a time, whichever process asks
LOCK_POLL_SECONDS: Final = 1.0
DRAIN_SECONDS: Final = 10.0  # how long a reset waits for the requests already inside
# The most a reset may take from the gate closing to the samples being in, and the most the
# start of the work after it may take. Past either, it is stopped and the gate opens. Together
# they are under the website's 120 seconds for "Reset now" (a test reads the website's number).
RESET_LIMIT_SECONDS: Final = 90.0
RESTART_LIMIT_SECONDS: Final = 20.0
NIGHT_CHECK_SECONDS: Final = 60.0  # the night's wait looks at the clock this often
API: Final = "/api/v1"

# What a reset never touches, and why.
KEPT: Final[dict[str, str]] = {
    "public.alembic_version": "the database's own version",
    "core.users": "people, with their passwords, roles, ticks and invites",
    "core.sessions": "who is signed in",
    "core.audit_log": "the sign-in record",
    "core.user_prefs": "each person's own choices",
    "core.settings": "the mark, the demo's switches and the Settings page's choices",
}
# Everything else: the samples, and what people and runs made from them. A reset empties each.
WIPED: Final[tuple[str, ...]] = (
    "calendar.bookings",
    "calendar.connections",
    "companies.account_news",
    "companies.account_picks",
    "companies.account_scans",
    "companies.call_notes",
    "companies.call_picks",
    "companies.call_rests",
    "companies.call_tips",
    "companies.day_plans",
    "companies.deal_not_now",
    "companies.deal_reviews",
    "companies.learned_names",
    "companies.meeting_forms",
    "companies.preps",
    "companies.promise_reads",
    "companies.promises",
    "companies.research_reports",
    "companies.script_edits",
    "companies.script_prefs",
    "companies.script_styles",
    "companies.thank_yous",
    "companies.voice_sessions",
    "companies.week_summaries",
    "companies.weekly_reports",
    "companies.weekly_summaries",
    "core.abn_lookups",
    "core.admin_edits",
    "core.company_growth",
    "core.contact_clicks",
    "core.coresignal_calls",
    "core.coresignal_changes",
    "core.hubspot_calls",
    "core.hubspot_companies",
    "core.hubspot_contacts",
    "core.hubspot_deal_contacts",
    "core.hubspot_deal_stages",
    "core.hubspot_deals",
    "core.hubspot_meeting_reads",
    "core.hubspot_meetings",
    "core.hubspot_offices",
    "core.hubspot_owner_teams",
    "core.hubspot_owners",
    "core.hubspot_syncs",
    "core.hubspot_writes",
    "core.memory",
    "core.newsletter_items",
    "core.property_lookups",
    "core.property_records",
    "core.run_events",
    "core.runs",
    "core.schedules",  # back to each job's own times: the scheduler makes them again
    "core.searches",
    "core.source_reads",
    "core.source_state",
    "dashboards.notes",
    "finance.accounts",
    "finance.card_exports",
    "finance.card_lines",
    "finance.card_receipts",
    "finance.categories",  # the claims' sample puts the first eight back
    "finance.claims",
    "finance.column_maps",
    "finance.receipts",
    "finance.statements",
    "lead_finder.coresignal_details",
    "lead_finder.leads",
    "lead_finder.rivals",
    "lead_finder.signalhire_details",
    "ops.csv_layouts",
    "ops.job_changes",
    "ops.jobs",
    "ops.variations",
    "strategy_meeting.actions",
    "strategy_meeting.agreed_changes",
    "strategy_meeting.findings",
    "strategy_meeting.meeting_projects",
    "strategy_meeting.meetings",
    "strategy_meeting.notes",
    "strategy_meeting.project_changes",
    "strategy_meeting.projects",
    "strategy_meeting.reminders",
    "strategy_meeting.sends",
    "strategy_meeting.update_fields",
    "strategy_meeting.updates",
    "strategy_meeting.written_ahead",
)
# The run engine's saved steps: tables its library makes when the app first starts, not the
# migration. A reset empties each one it finds, except the library's own list of its versions.
RUN_STEPS_SCHEMA: Final = "langgraph"
RUN_STEPS_KEPT: Final = "checkpoint_migrations"

STALE: Final = "The samples were filled before the last 3:00 am, Melbourne time: resetting them."
NO_ADMIN_THEN: Final = (
    "The samples were filled before there was a Platform admin: resetting them, so the admin "
    "gets their own."
)
HALF_FILLED: Final = "An earlier fill of the samples didn't finish: resetting them."
RESET_DONE: Final = "The samples are reset, with today's dates."
RESETTING_TITLE: Final = "The demo is resetting"
RESETTING_DETAIL: Final = (
    "Every sample is going back to how it started. This takes under a minute. Try again then."
)
RESETTING_RETRY_SECONDS: Final = 10

type Sessions = async_sessionmaker[AsyncSession]
type Clock = Callable[[], datetime]


def utc_now() -> datetime:
    return datetime.now(UTC)


# --- The day and the hour ------------------------------------------------------------------------


def today_of(now: datetime) -> date:
    """The demo's day: Melbourne's. The samples and the stand-ins count their dates from it, so
    a reset at 3:00 am there (the evening before, on the server's clock) gives the new day."""
    return now.astimezone(ZONE).date()


def _at(day: date) -> datetime:
    return datetime.combine(day, RESET_AT, tzinfo=ZONE)


def latest_reset_time(now: datetime) -> datetime:
    """The latest 3:00 am in Melbourne that isn't after `now`."""
    today = _at(today_of(now))
    return today if today <= now else _at(today_of(now) - timedelta(days=1))


def next_reset_time(now: datetime) -> datetime:
    """The next 3:00 am in Melbourne after `now`."""
    today = _at(today_of(now))
    return today if today > now else _at(today_of(now) + timedelta(days=1))


# --- One at a time, for the whole database -----------------------------------------------------


async def _try_lock(held: AsyncConnection) -> bool:
    return bool(await held.scalar(select(func.pg_try_advisory_lock(RESET_LOCK))))


@contextlib.asynccontextmanager
async def one_at_a_time(sessions: Sessions) -> AsyncIterator[None]:
    """Only one wipe-and-fill at a time on this database, whichever process asks. The database
    holds the lock for this one connection, and lets it go by itself if the process dies.
    Another caller waits here, asking again each second."""
    async with sessions() as holder:
        # No transaction stays open while the fill runs: each statement stands alone.
        held = await holder.connection(execution_options={"isolation_level": "AUTOCOMMIT"})
        # Asked again each second, not waited for in one statement: a statement that waits is
        # ended by the database's own limit on how long one may run.
        while not await _try_lock(held):  # noqa: ASYNC110  (the lock is the database's)
            await asyncio.sleep(LOCK_POLL_SECONDS)
        try:
            yield
        finally:
            try:
                await held.execute(select(func.pg_advisory_unlock(RESET_LOCK)))
            except Exception:
                await held.invalidate()  # a closed connection lets the lock go too
                raise


# --- The wipe and the fill -----------------------------------------------------------------------


async def run_step_tables(session: AsyncSession) -> list[str]:
    """The run engine's own tables that are there now, but the one that lists its versions."""
    found = await session.scalars(
        text(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema = :schema AND table_type = 'BASE TABLE' ORDER BY table_name"
        ),
        {"schema": RUN_STEPS_SCHEMA},
    )
    return [f"{RUN_STEPS_SCHEMA}.{name}" for name in found if name != RUN_STEPS_KEPT]


def quoted(name: str) -> str:
    """ "core.users" as the database reads a name, whatever characters it holds."""
    schema, table = (part.replace('"', '""') for part in name.split(".", 1))
    return f'"{schema}"."{table}"'


async def wipe(session: AsyncSession) -> int:
    """Empties every table in `WIPED`, and the run engine's saved steps, in this session's
    transaction. It checks the demo's mark first, in this same session, so it can only ever
    empty the demo's own database. The caller commits. Returns how many tables it emptied."""
    await guard.require_mark(session, get_settings())
    tables = [*WIPED, *await run_step_tables(session)]
    # The names are this module's own list, and the run engine's as the database gives them.
    # No CASCADE: a table nobody listed is never emptied, and the wipe fails instead.
    await session.execute(text(f"TRUNCATE {', '.join(map(quoted, tables))} RESTART IDENTITY"))
    return len(tables)


async def wipe_and_fill(sessions: Sessions, *, now: datetime) -> samples.Filled:
    """The wipe, then the fill for Melbourne's today. The caller holds `one_at_a_time`, and
    writes "filled" when all the rest is done (`samples.say_filled`). The wipe and the word
    "filling" are saved together, so if anything stops half way the row says "filling", and the
    next reset or start does it all again."""
    async with sessions() as db:
        await guard.require_mark(db, get_settings())  # before anything is deleted or written
        admin = await samples.demo_admin(db)
        # The Settings page's choices stay: once a fill has saved the samples' own settings,
        # this one saves none (PLAN-V39 T4-3).
        keep_settings = await samples.set_filling(db, now)
        await wipe(db)
        await db.commit()
    return await samples.add_all(
        sessions, today=today_of(now), now=now, admin=admin, keep_settings=keep_settings
    )


async def why_reset(session: AsyncSession, now: datetime) -> str | None:
    """At a start: why the samples that are in need a reset before the site serves, or None.
    Not asked on a database with no samples yet, which is filled for the first time."""
    stand = await samples.where_samples_stand(session)
    if stand.state == "filling":
        return HALF_FILLED
    if stand.filled_at is None or stand.filled_at < latest_reset_time(now):
        return STALE
    if not stand.admin and await samples.demo_admin(session) is not None:
        return NO_ADMIN_THEN
    return None


async def fill_or_reset(sessions: Sessions, *, now: datetime) -> list[str]:
    """A start's step for the samples, one line for each thing it did: the first fill on a
    database with none, a reset when `why_reset` gives a reason, and nothing otherwise."""
    async with one_at_a_time(sessions):
        async with sessions() as db:
            await guard.require_mark(db, get_settings())
            stand = await samples.where_samples_stand(db)
            why = None if stand.state == "none" else await why_reset(db, now)
        if stand.state == "none":
            return await samples.fill_once(sessions, today=today_of(now), now=now)
        if why is None:
            return [samples.ALREADY_IN]
        filled = await wipe_and_fill(sessions, now=now)
        await samples.say_filled(sessions, now, filled)
        return [why, *filled.lines, RESET_DONE]


def at_start(now: datetime) -> list[str]:
    """`fill_or_reset`, for the runner: on a loop of its own, before the app's loop starts, with
    the connection pool closed behind it."""
    from core.db.engine import get_engine, get_sessionmaker
    from core.runtime import loop_factory

    async def work() -> list[str]:
        try:
            return await fill_or_reset(get_sessionmaker(), now=now)
        finally:
            await get_engine().dispose()

    return asyncio.run(work(), loop_factory=loop_factory())


# --- The gate ------------------------------------------------------------------------------------


def open_while_resetting(method: str, path: str) -> bool:
    """What the gate never holds back: anything that isn't the API (the website's own files),
    the plain up check, and "Reset now" itself (a second one waits for the first inside the
    reset, not at the gate)."""
    if not path.startswith("/api/"):
        return True
    if path == f"{API}/health":
        return method in ("GET", "HEAD")
    return (method, path) == ("POST", f"{API}/demo/reset")


class Gate:
    """Keeps requests out while a reset runs, and counts the ones inside."""

    def __init__(self) -> None:
        self.closed = False
        self.inside = 0
        self._empty = asyncio.Event()
        self._empty.set()

    def enter(self) -> None:
        self.inside += 1
        self._empty.clear()

    def leave(self) -> None:
        self.inside -= 1
        if self.inside <= 0:
            self._empty.set()

    async def drained(self, seconds: float = DRAIN_SECONDS) -> bool:
        """Waits until no request is inside, for `seconds` at most. False when some still are:
        the reset goes on, and says so in the log."""
        try:
            async with asyncio.timeout(seconds):
                await self._empty.wait()
        except TimeoutError:
            return False
        return True


class GateMiddleware:
    """Plain ASGI, in front of the sign-in check and the routes (and behind the host check, the
    security headers and the request's id): while the gate is closed a request answers 503
    `demo_resetting`, and nothing of it reaches the database."""

    def __init__(self, app: ASGIApp, gate: Gate) -> None:
        self.app = app
        self.gate = gate

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or open_while_resetting(scope["method"], scope["path"]):
            await self.app(scope, receive, send)
            return
        if self.gate.closed:
            answer = problem(
                503,
                RESETTING_TITLE,
                RESETTING_DETAIL,
                code="demo_resetting",
                headers={"Retry-After": str(RESETTING_RETRY_SECONDS)},
            )
            await answer(scope, receive, send)
            return
        self.gate.enter()
        try:
            await self.app(scope, receive, send)
        finally:
            self.gate.leave()


# --- A reset of the running app ------------------------------------------------------------------


@dataclass
class Resetter:
    """The running app's reset: the route's hook, and the night's task."""

    app: Any
    gate: Gate
    clock: Clock = utc_now
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep

    def __post_init__(self) -> None:
        self._lock = asyncio.Lock()
        self._finished = 0  # how many resets have finished
        self._last: DemoResetDone | None = None
        self._built: frozenset[str] = frozenset()

    def remember(self) -> None:
        """Before the app starts: what it holds as built. A reset forgets the rest."""
        self._built = frozenset(self.app.state._state)

    def _forget(self) -> None:
        """Drops what the app made since it started (its run engine, its scheduler, each
        project's runners, what it had learned about HubSpot), so the start after the wipe
        makes them new. What the app was built with stays."""
        state: dict[str, Any] = self.app.state._state
        for name in [name for name in state if name not in self._built]:
            del state[name]

    async def reset(self) -> DemoResetDone:
        """Resets the running app (see the module text). One at a time: a call that waited for
        another's reset gets that reset's result."""
        seen = self._finished
        async with self._lock:
            if self._finished != seen and self._last is not None:
                return self._last
            done = await self._reset()
            self._last = done
            self._finished += 1
            return done

    async def _reset(self) -> DemoResetDone:
        from core.api.app import start_work, stop_work
        from core.db.engine import get_sessionmaker
        from core.hubspot import matching
        from core.searches import usual
        from demo import claude, hubspot
        from demo.app import wire

        began = self.clock()
        sessions = get_sessionmaker()
        async with sessions() as db:  # first of all: only ever the demo's own database
            await guard.require_mark(db, get_settings())
        log.info("demo_reset_started")
        self.gate.closed = True
        step = "stopping the work"
        limit = asyncio.timeout(RESET_LIMIT_SECONDS)
        try:
            async with limit:
                await stop_work(self.app)
                step = "waiting for the requests inside"
                if not await self.gate.drained():
                    log.warning("demo_reset_did_not_drain", extra={"inside": self.gate.inside})
                self._forget()
                step = "waiting for another reset's lock"
                async with one_at_a_time(sessions):
                    step = "the wipe and the fill"
                    filled = await wipe_and_fill(sessions, now=began)
                    matching.forget_loaded_copy()  # what this process had kept of the old rows
                    usual.forget()
                    wire(self.app, today_of(began))
                    step = "putting the new samples in the stand-in for HubSpot"
                    await hubspot.settle(self.app, began)
                    step = "drafting the sample pre-reads"
                    await claude.write_sample_pre_reads(self.app)
                    step = "writing that the samples are in"
                    await samples.say_filled(sessions, began, filled)  # last: all of it is new
        except TimeoutError:
            if limit.expired():  # this reset's own limit, not a time-out inside a step
                log.error(
                    "demo_reset_timed_out",
                    extra={"seconds": RESET_LIMIT_SECONDS, "step": step},
                )
            raise
        finally:
            try:
                await self._start_again(start_work)
            finally:
                self.gate.closed = False
        log.info("demo_reset_done", extra={"groups": filled.groups})
        return DemoResetDone(finished_at=self.clock(), groups=filled.groups)

    async def _start_again(self, start_work: Callable[[Any], Awaitable[None]]) -> None:
        """Step 8's start, with its own limit: a start that hangs must not keep the gate closed.
        Stopped there, the site is up with less of its work going, and the next reset stops and
        starts it all again (`stop_work` is safe after a start that ended part way)."""
        limit = asyncio.timeout(RESTART_LIMIT_SECONDS)
        try:
            async with limit:
                await start_work(self.app)
        except TimeoutError:
            if limit.expired():
                log.error("demo_restart_timed_out", extra={"seconds": RESTART_LIMIT_SECONDS})
            raise

    async def each_night(self) -> None:
        """Resets at each 3:00 am in Melbourne, for as long as the app runs. A night's reset
        that fails is logged, and the next night tries again."""
        while True:
            due = next_reset_time(self.clock())
            while (left := (due - self.clock()).total_seconds()) > 0:
                await self.sleep(min(left, NIGHT_CHECK_SECONDS))
            try:
                await self.reset()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("demo_nightly_reset_failed")

    @contextlib.asynccontextmanager
    async def nightly(self) -> AsyncIterator[None]:
        """Runs `each_night` in the background until the block ends."""
        task = asyncio.create_task(self.each_night(), name="demo-nightly-reset")
        try:
            yield
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task


def install(app: Any, *, clock: Clock = utc_now) -> Resetter:
    """The demo's own wiring for the reset, on an app that is built and not yet started:

    - the gate, in front of the sign-in check and the routes;
    - `app.state.demo_reset`, the function the core's route calls;
    - the night's task, started and stopped with the app, around the app's own start and stop.
    """
    gate = Gate()
    resetter = Resetter(app=app, gate=gate, clock=clock)
    app.add_middleware(GateMiddleware, gate=gate)
    app.state.demo_reset = resetter.reset
    app.state.demo_resetter = resetter
    # When the night's reset is, for Settings → Demo (`GET /demo`).
    app.state.demo_night = DemoNight(at=RESET_AT, zone=ZONE.key, next=next_reset_time)
    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(started: Any) -> AsyncIterator[Any]:
        resetter.remember()
        async with inner(started) as state, resetter.nightly():
            yield state

    app.router.lifespan_context = lifespan
    return resetter
