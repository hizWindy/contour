"""The demo stays quiet and whole (PLAN-V39 Part 2's three fixes):

- no HubSpot sync a person or a schedule can start changes the samples;
- a HubSpot export can't be loaded into it;
- every schedule's job runs without trying an outside service and without an error in the log.

Integration: the test database and the memory model.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select, text

from core.config import EDITABLE_KEYS, get_settings
from core.hubspot import connection
from core.memory.models import MemoryItem
from core.prefs.models import Setting
from core.schedules.models import Schedule
from core.schedules.runner import Fired, Scheduler
from core.schedules.runtime import all_jobs
from demo import block, jobs
from demo.hubspot import NOTHING_TO_COPY, QuietMeetings, QuietSyncs
from tests.core.runs_fakes import wait_until_idle
from tests.demo.conftest import Site
from tests.demo.network import Recorder

pytestmark = pytest.mark.integration

COPY_TABLES = (
    "hubspot_companies",
    "hubspot_offices",
    "hubspot_deals",
    "hubspot_deal_contacts",
    "hubspot_deal_stages",
    "hubspot_owners",
    "hubspot_owner_teams",
    "hubspot_contacts",
    "hubspot_calls",
    "hubspot_meetings",
)


async def copy_counts(site: Site) -> dict[str, int]:
    """How many rows each table of HubSpot's copy holds, and the profiles made from it."""
    found: dict[str, int] = {}
    async with site.sessions() as db:
        for table in COPY_TABLES:
            found[table] = int(await db.scalar(text(f"SELECT count(*) FROM core.{table}")) or 0)
        found["profiles"] = int(
            await db.scalar(
                select(func.count())
                .select_from(MemoryItem)
                .where(MemoryItem.kind == "company_profile")
            )
            or 0
        )
    return found


async def settle(site: Site, before: set[asyncio.Task[Any]], seconds: float = 120) -> None:
    """Waits for the runs and for every background task started since `before` to end. The
    database driver's own pool keeps a few tasks for as long as the app lives: not those."""
    manager = getattr(site.app.state, "run_manager", None)
    if manager is not None:
        await wait_until_idle(manager, timeout=seconds)
    async with asyncio.timeout(seconds):
        while True:
            left = [
                task
                for task in asyncio.all_tasks()
                if task not in before
                and not task.done()
                and task is not asyncio.current_task()
                and not task.get_name().startswith("pool-")
            ]
            if not left:
                return
            await asyncio.sleep(0.05)


# --- No sync changes the samples -----------------------------------------------------------------


async def test_no_hubspot_sync_changes_the_samples(demo_site: Site) -> None:
    """Every HubSpot sync a person or a schedule can start: Sync now (each kind), the daily sync
    job, opening Meetings and Home, Sync on Meetings, the sync at a start, and Rebuild profiles.
    The copy holds the same rows after as before."""
    app = demo_site.app
    assert type(app.state.hubspot_syncs) is QuietSyncs
    assert type(app.state.meetings_refresher) is QuietMeetings
    assert connection.sync_runner(app) is app.state.hubspot_syncs
    assert connection.meetings_refresher(app) is app.state.meetings_refresher
    await demo_site.ok("PATCH", "/settings", json={"values": {"meeting_forms_enabled": True}})
    before = await copy_counts(demo_site)
    assert min(before.values()) > 0, before
    tasks = set(asyncio.all_tasks())

    for mode in ("full", "changes", "auto"):
        sync = await demo_site.post(f"/hubspot/sync?mode={mode}")
        assert (sync["status"], sync["trigger"]) == ("done", "website")
        assert sync["warnings"] == [NOTHING_TO_COPY] and sync["finished_at"] is not None
        assert sync["companies_removed"] == sync["deals_removed"] == sync["companies_saved"] == 0
    async with demo_site.sessions() as db:
        daily = await db.scalar(select(Schedule.id).where(Schedule.job == "core.hubspot_sync"))
    ran = await demo_site.post(f"/schedules/{daily}/run")
    assert ran["status"] == "started" and ran["reason"] is None

    listed = await demo_site.get("/companies/meetings")
    assert listed["meetings_state"] == "ready" and listed["total"] > 0
    await demo_site.get("/companies/meetings/summary")
    assert connection.refresh_meetings_soon(app) is False  # no read starts
    pressed = await demo_site.post("/companies/meetings/sync")
    assert pressed["state"] == "fresh" and pressed["checked_at"] is not None
    await connection.start_up(app)  # what a start does
    rebuilt = await demo_site.post("/hubspot/profiles/rebuild")
    assert rebuilt["profiles_rebuilt"] == before["hubspot_companies"]  # one each, as before

    await settle(demo_site, tasks)
    assert await copy_counts(demo_site) == before
    syncs = await demo_site.get("/hubspot/syncs")
    assert [(sync["trigger"], sync["status"]) for sync in syncs] == [
        ("schedule", "done"),
        ("website", "done"),
        ("website", "done"),
        ("website", "done"),
        ("startup", "done"),  # the start's own row: the copy looks synced (PLAN-V39 T4-3)
    ]
    status = await demo_site.get("/hubspot/status")
    assert status["running_sync"] is None
    assert status["copy_counts"]["companies"] == before["hubspot_companies"]
    assert block.refusals() == []


# --- No export is loaded -------------------------------------------------------------------------


async def test_a_hubspot_export_cant_be_loaded_into_the_demo(demo_site: Site) -> None:
    before = await copy_counts(demo_site)
    sheet = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    answer = await demo_site.browser.post(
        "/api/v1/hubspot/import", files={"file": ("COMPANIES.xlsx", b"not a real export", sheet)}
    )

    assert answer.status_code == 409, answer.text
    assert answer.headers["content-type"].startswith("application/problem+json")
    problem = answer.json()
    assert (problem["code"], problem["title"]) == ("demo_no_import", "This is the demo site")
    assert problem["detail"] == (
        "It holds made-up companies only, so a HubSpot export can't be loaded here."
    )
    assert await copy_counts(demo_site) == before


# --- Every schedule's job is quiet ---------------------------------------------------------------


def a_working_day(name: str) -> datetime:
    """10:00 am in Melbourne on the next day of that name ("Mon"), as a UTC moment."""
    here = datetime.now(ZoneInfo("Australia/Melbourne")).replace(
        hour=10, minute=0, second=0, microsecond=0
    )
    for ahead in range(1, 8):
        day = here + timedelta(days=ahead)
        if day.strftime("%a") == name:
            return day.astimezone(UTC)
    raise ValueError(name)


async def switch_everything_on(site: Site) -> list[str]:
    """Saves "on" for every yes-or-no switch the Settings page holds, as an admin might."""
    names = [
        name
        for name in sorted(EDITABLE_KEYS)
        if isinstance(getattr(get_settings(), name, None), bool)
        and name.endswith(("_enabled", "_ok"))
    ]
    async with site.sessions() as db:
        for name in names:
            await db.merge(Setting(key=name, value=True))
        await db.commit()
    return names


async def test_every_schedule_job_runs_quietly(
    demo_site: Site, recorder: Recorder, caplog: pytest.LogCaptureFixture
) -> None:
    """Each schedule's job, started as "Run now" starts it: first as the demo begins, then with
    every switch on, on three working days (some jobs only have work on some days). Nothing is
    refused by the block, nothing leaves, and no error is logged."""
    app = demo_site.app
    assert app.state.job_hold is jobs.why_held
    specs = {spec.key for spec in all_jobs(app)}
    assert set(jobs.HELD) <= specs  # no held job that isn't one of the app's
    async with demo_site.sessions() as db:
        schedules = list(await db.scalars(select(Schedule).order_by(Schedule.job)))
    assert {schedule.job for schedule in schedules} <= specs and len(schedules) >= 28
    assert set(jobs.HELD) <= {schedule.job for schedule in schedules}  # each has a schedule
    caplog.set_level(logging.WARNING)

    async def run_all(day: str, *, skip: str = "") -> dict[str, Fired]:
        moment = a_working_day(day)
        scheduler = Scheduler(
            app=app, sessions=demo_site.sessions, jobs=all_jobs(app), clock=lambda: moment
        )
        fired: dict[str, Fired] = {}
        for schedule in schedules:
            if skip and schedule.job.startswith(skip):
                continue
            tasks = set(asyncio.all_tasks())
            fired[schedule.job] = await scheduler.run_now(schedule.id)
            await settle(demo_site, tasks)
        return fired

    first = await run_all("Wed")
    assert {job for job, result in first.items() if result.status == "failed"} == set()
    for job, reason in jobs.HELD.items():
        assert (first[job].status, first[job].reason) == ("skipped", reason)
    # The Lead Finder's runs, the daily sync and the others really start, on the stand-ins.
    started = {job for job, result in first.items() if result.status == "started"}
    assert {
        "core.hubspot_sync",
        "ops.jobs_from_deals",
        "lead_finder.discovery.melbourne",
    } <= started

    switched = await switch_everything_on(demo_site)
    assert {"prep_enabled", "meeting_forms_enabled", "ai_first_calls_enabled"} <= set(switched)
    for day in ("Mon", "Wed", "Fri"):
        again = await run_all(day, skip="lead_finder.")  # its runs ran above, switches or not
        assert {job for job, result in again.items() if result.status == "failed"} == set()

    errors = [
        (record.name, record.getMessage())
        for record in caplog.records
        if record.levelno >= logging.ERROR
    ]
    assert errors == []
    assert block.refusals() == []
    assert recorder.left == []
