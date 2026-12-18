"""The reset's rules, with no database (PLAN-V39 T2-3, choice 12): the demo's day and its
3:00 am, the gate that holds requests back, one reset at a time, the night's wait, and where
every table is placed. The reset itself, on a database, is in `test_reset.py`.
"""

import asyncio
import logging
import re
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from core.api.app import create_app
from core.config import Settings
from core.db.base import Base
from core.demo import DemoResetDone, reset_hook
from demo import guard, reset

RUN_STEPS = f"{reset.RUN_STEPS_SCHEMA}."


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


# --- The day and the hour ------------------------------------------------------------------------


def test_the_demos_day_is_melbournes() -> None:
    # Summer there is 11 hours ahead of UTC, and winter 10.
    assert reset.today_of(utc("2026-12-18T12:59")) == date(2026, 12, 18)
    assert reset.today_of(utc("2026-12-18T13:00")) == date(2026, 12, 19)
    assert reset.today_of(utc("2027-06-10T13:59")) == date(2027, 6, 10)
    assert reset.today_of(utc("2027-06-10T14:00")) == date(2027, 6, 11)


def test_the_latest_and_the_next_three_am() -> None:
    # 2:59 am on 19 Dec there: the latest reset hour was the 18th's.
    before = utc("2026-12-18T15:59")
    assert reset.latest_reset_time(before) == utc("2026-12-17T16:00")
    assert reset.next_reset_time(before) == utc("2026-12-18T16:00")
    # At 3:00 am exactly, that hour is the latest, and the next is tomorrow's.
    on_the_hour = utc("2026-12-18T16:00")
    assert reset.latest_reset_time(on_the_hour) == on_the_hour
    assert reset.next_reset_time(on_the_hour) == utc("2026-12-19T16:00")
    # Winter: 3:00 am is 17:00 UTC the day before.
    assert reset.latest_reset_time(utc("2027-06-10T17:30")) == utc("2027-06-10T17:00")
    # The nights the clocks change (4 Apr and 3 Oct 2027): 3:00 am happens once on each.
    assert reset.next_reset_time(utc("2027-04-03T15:30")) == utc("2027-04-03T17:00")
    assert reset.next_reset_time(utc("2027-10-02T15:00")) == utc("2027-10-02T16:00")


def test_every_moment_lies_between_two_three_ams_a_day_apart() -> None:
    moment = utc("2027-01-01T00:00")
    for _ in range(2000):  # a year and a half, in steps that land on every hour
        latest, coming = reset.latest_reset_time(moment), reset.next_reset_time(moment)
        assert latest <= moment < coming
        for hour in (latest, coming):
            assert hour.astimezone(reset.ZONE).time() == time(3, 0)
        assert coming - latest in (timedelta(hours=23), timedelta(hours=24), timedelta(hours=25))
        moment += timedelta(hours=6, minutes=37)


# --- Every table is placed -----------------------------------------------------------------------


def our_tables() -> set[str]:
    """Every table the backend's own models make, like `core.users`."""
    create_app()  # loads each project's tables
    return {
        name
        for name in Base.metadata.tables
        if not name.startswith(("test", RUN_STEPS)) and "." in name
    }


def test_every_table_is_either_wiped_or_kept() -> None:
    """A later plan's new table must be placed: in `WIPED` when a reset empties it (samples,
    and what people or runs make), or in `KEPT`, with why."""
    wiped, kept = set(reset.WIPED), set(reset.KEPT)
    assert len(reset.WIPED) == len(wiped)  # none twice
    assert wiped & kept == set()
    not_placed = our_tables() - wiped - kept
    assert not_placed == set(), f"place these in demo/reset.py, WIPED or KEPT: {not_placed}"
    # Nothing is listed that isn't a table. The version table is the migrations' own.
    assert (wiped | kept) - our_tables() == {"public.alembic_version"}
    assert all(why.strip() for why in reset.KEPT.values())


def test_people_sessions_and_settings_are_kept() -> None:
    assert {"core.users", "core.sessions", "core.settings", "core.user_prefs"} <= set(reset.KEPT)
    # Invites and passwords are columns of the people's own table.
    people = Base.metadata.tables["core.users"].columns
    assert {"password_hash", "invite_hash"} <= {column.name for column in people}


def test_no_kept_table_points_at_a_wiped_one() -> None:
    """So the wipe needs no CASCADE, which could empty a table nobody listed."""
    our_tables()
    for name in reset.KEPT:
        table = Base.metadata.tables.get(name)
        if table is None:
            continue  # the migrations' version table
        for key in table.foreign_keys:
            assert key.column.table.fullname in reset.KEPT, (name, key.column.table.fullname)


def test_a_table_name_is_quoted_whatever_it_holds() -> None:
    assert reset.quoted("core.users") == '"core"."users"'
    assert reset.quoted('langgraph.odd"name; DROP') == '"langgraph"."odd""name; DROP"'


def test_the_reset_is_one_of_the_things_the_demos_app_must_hold() -> None:
    assert "demo_reset" in guard.STAND_INS


# --- The gate ------------------------------------------------------------------------------------


def test_what_the_gate_never_holds_back() -> None:
    opened = reset.open_while_resetting
    assert opened("GET", "/api/v1/health") and opened("HEAD", "/api/v1/health")
    assert opened("POST", "/api/v1/demo/reset")  # a second reset waits inside, for the first
    assert opened("GET", "/") and opened("GET", "/assets/app.js")  # the website's own files
    assert not opened("GET", "/api/v1/health/details")
    assert not opened("POST", "/api/v1/health")
    assert not opened("GET", "/api/v1/demo/reset")
    assert not opened("GET", "/api/v1/companies")
    assert not opened("POST", "/api/v1/auth/login")


def gated() -> tuple[FastAPI, reset.Gate, asyncio.Event]:
    """A small app behind the gate, with one slow route that ends when the event is set."""
    app, gate, finish = FastAPI(), reset.Gate(), asyncio.Event()

    @app.get("/api/v1/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/v1/slow")
    async def slow() -> dict[str, str]:
        await finish.wait()
        return {"status": "done"}

    @app.get("/api/v1/quick")
    async def quick() -> dict[str, str]:
        return {"status": "quick"}

    app.add_middleware(reset.GateMiddleware, gate=gate)
    return app, gate, finish


def browser(app: FastAPI) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost")


async def test_while_a_reset_runs_a_request_is_told_to_wait_in_plain_words() -> None:
    app, gate, _ = gated()
    async with browser(app) as client:
        assert (await client.get("/api/v1/quick")).json() == {"status": "quick"}

        gate.closed = True
        held = await client.get("/api/v1/quick")
        assert held.status_code == 503
        assert held.headers["content-type"].startswith("application/problem+json")
        assert held.headers["retry-after"] == str(reset.RESETTING_RETRY_SECONDS)
        body = held.json()
        assert (body["code"], body["title"]) == ("demo_resetting", "The demo is resetting")
        assert body["detail"] == reset.RESETTING_DETAIL
        assert (await client.get("/api/v1/health")).status_code == 200  # the up check answers

        gate.closed = False
        assert (await client.get("/api/v1/quick")).status_code == 200


async def test_the_gate_counts_the_requests_inside_and_waits_for_them() -> None:
    app, gate, finish = gated()
    async with browser(app) as client:
        assert await gate.drained(0.01) is True  # nobody inside
        slow = asyncio.create_task(client.get("/api/v1/slow"))
        await asyncio.sleep(0.05)
        assert gate.inside == 1
        assert await gate.drained(0.05) is False  # the reset would go on, and say so
        waiting = asyncio.create_task(gate.drained(5))
        finish.set()
        assert (await slow).json() == {"status": "done"}
        assert await waiting is True
        assert gate.inside == 0


# --- One at a time -------------------------------------------------------------------------------


class Held:
    """Stands in for the reset's work: counts each one, and ends it when told to."""

    def __init__(self) -> None:
        self.ran = 0
        self.started = asyncio.Event()
        self.go = asyncio.Event()
        self.fail_next = False

    async def __call__(self) -> DemoResetDone:
        self.ran += 1
        self.started.set()
        await self.go.wait()
        if self.fail_next:
            self.fail_next = False
            raise RuntimeError("the fill stopped")
        return DemoResetDone(
            finished_at=utc("2026-12-18T16:00") + timedelta(seconds=self.ran), groups=14
        )


def a_resetter(monkeypatch: pytest.MonkeyPatch, **more: Any) -> tuple[reset.Resetter, Held]:
    resetter, work = reset.Resetter(app=FastAPI(), gate=reset.Gate(), **more), Held()
    monkeypatch.setattr(resetter, "_reset", work)
    return resetter, work


async def test_a_second_reset_waits_for_the_first_and_gets_its_result(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    resetter, work = a_resetter(monkeypatch)
    first = asyncio.create_task(resetter.reset())
    await work.started.wait()
    second = asyncio.create_task(resetter.reset())
    third = asyncio.create_task(resetter.reset())
    await asyncio.sleep(0.05)
    assert not second.done() and work.ran == 1  # waiting, not resetting

    work.go.set()
    one, two, three = await asyncio.gather(first, second, third)
    assert one is two is three  # the demo is fresh: nobody resets it again
    assert work.ran == 1

    # A reset asked for later, after that one finished, runs.
    later = await resetter.reset()
    assert work.ran == 2 and later is not one


async def test_a_reset_that_waited_for_one_that_failed_runs_its_own(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    resetter, work = a_resetter(monkeypatch)
    work.fail_next = True
    first = asyncio.create_task(resetter.reset())
    await work.started.wait()
    second = asyncio.create_task(resetter.reset())
    await asyncio.sleep(0.05)
    work.go.set()

    with pytest.raises(RuntimeError, match="the fill stopped"):
        await first
    assert (await second).groups == 14
    assert work.ran == 2


# --- The time limit ------------------------------------------------------------------------------

CLIENT = Path(__file__).resolve().parents[3] / "frontend" / "src" / "api" / "client.ts"


def test_a_reset_ends_before_the_website_stops_waiting_for_it() -> None:
    """PLAN-V39 T4-3. The website gives "Reset now" its long limit, then says nothing was lost.
    A reset that hangs is stopped before that, and so is the start after it, so the page gets
    the server's own answer (`demo_reset_failed`) while it still waits."""
    source = CLIENT.read_text(encoding="utf-8")
    long_limit = re.search(r"\blong:\s*([\d_]+)", source)
    assert long_limit is not None
    website_seconds = int(long_limit.group(1).replace("_", "")) / 1000
    assert re.search(r"\['POST', /\\/demo\\/reset\$/, TIME_LIMITS\.long\]", source)
    assert website_seconds == 120
    assert (reset.RESET_LIMIT_SECONDS, reset.RESTART_LIMIT_SECONDS) == (90.0, 20.0)
    assert website_seconds > reset.RESET_LIMIT_SECONDS + reset.RESTART_LIMIT_SECONDS
    assert reset.DRAIN_SECONDS < reset.RESET_LIMIT_SECONDS  # the wait for requests is inside it


# --- Each night ----------------------------------------------------------------------------------


class Night:
    """A clock that only moves when the night's task sleeps."""

    def __init__(self, start: datetime) -> None:
        self.now = start
        self.longest_sleep = 0.0

    def clock(self) -> datetime:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.longest_sleep = max(self.longest_sleep, seconds)
        self.now += timedelta(seconds=seconds)


async def test_the_nights_reset_runs_at_three_am_melbourne_time_each_night(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    night = Night(utc("2026-12-18T15:58:30"))  # 2:58:30 am there
    resetter = reset.Resetter(
        app=FastAPI(), gate=reset.Gate(), clock=night.clock, sleep=night.sleep
    )
    at: list[datetime] = []

    async def a_reset() -> DemoResetDone:
        at.append(night.now)
        if len(at) == 2:
            raise RuntimeError("the second night's reset failed")
        if len(at) == 4:
            raise asyncio.CancelledError  # the app stops
        return DemoResetDone(finished_at=night.now, groups=14)

    monkeypatch.setattr(resetter, "reset", a_reset)
    with caplog.at_level(logging.ERROR), pytest.raises(asyncio.CancelledError):
        await resetter.each_night()

    # Four nights, each on the hour. The night that failed didn't stop the ones after it.
    assert at == [utc(f"2026-12-{day}T16:00") for day in (18, 19, 20, 21)]
    assert [record.message for record in caplog.records] == ["demo_nightly_reset_failed"]
    assert night.longest_sleep <= reset.NIGHT_CHECK_SECONDS  # it looks at the clock each minute


async def test_the_nights_task_starts_and_stops_with_the_app() -> None:
    app = FastAPI()
    resetter = reset.install(app, clock=lambda: utc("2026-12-18T10:00"))

    def night_tasks() -> list[asyncio.Task[Any]]:
        return [task for task in asyncio.all_tasks() if task.get_name() == "demo-nightly-reset"]

    assert app.state.demo_reset == resetter.reset
    app.state.made_before_the_start = True
    async with app.router.lifespan_context(app):
        assert len(night_tasks()) == 1
        # What the app makes after its start is forgotten at a reset. What it was built with stays.
        app.state.made_while_running = True
        resetter._forget()
        assert not hasattr(app.state, "made_while_running")
        assert app.state.made_before_the_start is True
        assert app.state.demo_reset == resetter.reset
    await asyncio.sleep(0)
    assert night_tasks() == []


# --- What live's code asks -----------------------------------------------------------------------


def test_only_the_demo_site_has_a_reset_to_call() -> None:
    async def a_reset() -> DemoResetDone:
        return DemoResetDone(finished_at=utc("2026-12-18T16:00"), groups=14)

    wired, bare = FastAPI(), FastAPI()
    wired.state.demo_reset = a_reset
    live = Settings(_env_file=None, demo_mode=False)
    demo = Settings(_env_file=None, demo_mode=True, postgres_db=guard.DATABASE)

    assert reset_hook(wired, demo) is a_reset
    assert reset_hook(bare, demo) is None  # an app the demo's wiring didn't build
    assert reset_hook(wired, live) is None  # live never answers, whatever the app holds
    assert reset_hook(bare, live) is None
