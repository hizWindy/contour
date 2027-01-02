"""What is running, for the top bar's "Running" sign (PLAN-V36 T5-1, choices 17 to 22):
`GET /api/v1/running`, each job's ticks (`JobSpec.ticks`) and the shared jobs' list
(`core/schedules/shared.py`). Made-up names only (Northwind, Jo Sample, Mia Sample, Lee Sample,
Vic Sample, Ada Sample).

Done when (T5-1):
- a Staff user without Deals never sees "Deals: morning reviews":
  `test_staff_see_only_the_shared_jobs_their_ticks_open`;
- an Admin sees every shared job but no one else's own work:
  `test_an_admin_sees_every_shared_job_with_a_tick_and_no_one_elses_work`;
- the Platform admin sees it all: `test_the_platform_admin_sees_it_all`;
- shared rows carry no person's name: `test_a_shared_row_says_its_title_start_and_page_only`;
- the contract and the website's types are made again (the route is in
  `tests/core/test_contract_routes.py`).

Also: every job's ticks as choice 18 lists them, a `running` hook on every job, Stop's rules
(never a Viewer), a job that ended in the last 10 minutes, and `GET /ai/work` still answering.
"""

import uuid
from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI

from apps.lead_finder.jobs import CITY_DAYS, city_words, discovery_running_many, run_page
from core.api.app import create_app
from core.auth import admin
from core.auth.features import APP_FEATURES, DASHBOARD_FEATURES
from core.auth.models import User
from core.runs.models import Run
from core.schedules import runtime, service
from core.schedules.core_jobs import CORE_JOBS
from core.schedules.jobs import JobContext, JobResult, JobSpec, at_work, running_while_at_work
from core.schedules.models import Schedule
from core.schedules.runner import Scheduler
from core.schedules.runtime import all_jobs
from core.schedules.shared import SCHEDULES_PAGE, EndWatch, link_of, may_see
from tests.core import test_v31_ai_work as v31
from tests.core.auth_world import FAST, GOOD, START, World, make_platform_admin, sign_in

RUNNING = "/api/v1/running"
LEAD_FINDER: set[str] = set(APP_FEATURES["lead_finder"])
COMPANIES: set[str] = {"companies.companies"}
CALL_LOGS: set[str] = {"companies.call_logs"}
REPORTING: set[str] = set(DASHBOARD_FEATURES)
STRATEGY_MEETING: set[str] = {"strategy_meeting.join", "strategy_meeting.run"}
CITY_JOBS = {f"Find new leads: {city_words(city)}" for city, _ in CITY_DAYS}

# Choice 18, job by job: who sees each one run. An empty set is the Platform admin only.
TICKS: dict[str, set[str]] = {
    "Copy HubSpot": COMPANIES,
    **dict.fromkeys(CITY_JOBS, LEAD_FINDER),
    "Find new leads": LEAD_FINDER,  # the old single schedule, kept for its history
    "Read Property Daily's daily email": LEAD_FINDER,
    "Read Property Daily's leases that end soon": LEAD_FINDER,
    "Read the newsletters": LEAD_FINDER,
    "Core Signal: the monthly tracking": COMPANIES | LEAD_FINDER,
    "Weekly report: fills itself in": CALL_LOGS,  # PLAN-V41 T3-6
    "Weekly report: Friday's draft": CALL_LOGS,
    "Weekly report: Monday's reminder": CALL_LOGS,
    "Weekly report: team summary": {"dashboards.bd"},  # PLAN-V41 T3-7
    "Weekly report: Monday's email": CALL_LOGS,
    "Call logs: calls not sent yet": CALL_LOGS,
    "First calls: who to call today": CALL_LOGS,
    "Call tips: what your best calls share": CALL_LOGS,  # PLAN-V41 T3-8
    "Plan my day: each person's tasks for the day": {  # PLAN-V41 T3-5: either one opens Tasks
        "companies.call_logs",
        "companies.meetings",
    },
    "What we promised: promises in your notes": {"companies.meetings"},  # PLAN-V41 T3-3
    "Your week: each person's client meetings, summed up": {"companies.meetings"},  # T2-6
    "Call prep: search ahead": {"companies.call_prep"},
    "Meetings: morning pre-reads": {"companies.meetings"},
    "Deals: morning reviews": {"companies.deals"},
    "My accounts: the monthly scan": {"companies.research"},
    "Ops: jobs from won deals": {"ops.jobs"},
    "What changed: the notes under each report": REPORTING,
    "Leads that worked: the month's count": REPORTING,
    "Strategy meeting: status update drafts": STRATEGY_MEETING,
    "Strategy meeting: keep Actions honest": STRATEGY_MEETING,
    "Strategy meeting: keep the list right": {"strategy_meeting.run"},  # PLAN-V38 T6-3
    "Strategy meeting: news and win plans": STRATEGY_MEETING,
    "Old sign-in records": set(),
}


def jobs_of(app: FastAPI) -> dict[str, JobSpec]:
    return {spec.title: spec for spec in all_jobs(app)}


# --- Each job's ticks, without a database -------------------------------------------------------


def test_every_job_has_the_ticks_choice_18_gives_it() -> None:
    jobs = jobs_of(create_app())

    assert len(jobs) == len(TICKS)  # a new job needs its ticks here, and in choice 18's list
    assert {title: set(spec.ticks) for title, spec in jobs.items()} == TICKS
    assert [title for title, spec in jobs.items() if not spec.ticks] == ["Old sign-in records"]


def test_every_job_says_whether_it_runs() -> None:
    """The two jobs without a hook got one (T5-1)."""
    assert [title for title, spec in jobs_of(create_app()).items() if spec.running is None] == []


async def test_a_job_that_works_inside_its_start_runs_while_a_start_is_under_way() -> None:
    app = FastAPI()
    context = JobContext(app, uuid.uuid4(), {}, START)
    running = running_while_at_work("ops.jobs_from_deals")

    assert await running(context) is False
    with at_work(app, "ops.jobs_from_deals"):
        assert await running(context) is True
        assert await running_while_at_work("core.sign_in_records")(context) is False
    assert await running(context) is False
    with pytest.raises(RuntimeError), at_work(app, "ops.jobs_from_deals"):
        raise RuntimeError("a start that fails still ends")
    assert await running(context) is False


# The ticks that open each page on the website (each module's `features`), for the check below.
OPENS: dict[str, set[str]] = {
    "/companies": COMPANIES,
    "/results": {"lead_finder.results"},
    "/runs": {"lead_finder.start_run", "lead_finder.results"},
    "/deals": {"companies.deals"},
    "/assistant": {"companies.call_logs", "companies.meetings"},
    "/assistant/meetings": {"companies.meetings"},
    "/assistant/tasks": {"companies.call_logs", "companies.meetings"},  # PLAN-V41 T3-5
    "/assistant/call-logs": CALL_LOGS,
    "/assistant/weekly-report": CALL_LOGS,
    "/calendar": {"calendar.book"},  # PLAN-V41 T2-6
    "/research": {"companies.research"},
    "/ops/jobs": {"ops.jobs"},
    "/reporting": REPORTING,
    "/reporting/bd": {"dashboards.bd"},
    "/strategy-meeting": STRATEGY_MEETING,  # Key projects
    "/strategy-meeting/updates": STRATEGY_MEETING,
    "/strategy-meeting/actions": STRATEGY_MEETING,
}


def test_every_page_a_job_offers_opens_for_its_ticks() -> None:
    """T5-3: each of a job's pages names only ticks that open it, so a row never leads to a page
    that turns the person away."""
    for spec in jobs_of(create_app()).values():
        for page in spec.pages:
            path = page.path(None) if callable(page.path) else page.path
            assert set(page.ticks) <= OPENS[path.split("?")[0]], spec.title


def test_each_row_links_to_the_first_page_the_persons_ticks_open() -> None:
    jobs = jobs_of(create_app())
    run_id = uuid.uuid4()

    def page(title: str, ticks: set[str], ref: str | None = None) -> str | None:
        return link_of(jobs[title], ref, lambda tick: tick in ticks, everything=False)

    # The Platform admin: each job's first page, or Admin, Schedules for one with none.
    pages = {
        title: link_of(spec, None, lambda _: False, everything=True) for title, spec in jobs.items()
    }
    assert pages["Copy HubSpot"] == "/companies"
    assert pages["Deals: morning reviews"] == "/deals"
    assert pages["My accounts: the monthly scan"] == "/research?view=accounts"
    assert pages["Ops: jobs from won deals"] == "/ops/jobs"
    assert pages["Weekly report: Friday's draft"] == "/assistant/weekly-report"
    assert pages["Old sign-in records"] == SCHEDULES_PAGE
    assert all(
        page is not None and page.startswith("/") and not page.startswith("//")
        for page in pages.values()
    )
    # Find new leads opens the run its last start made, else the Runs list, for someone who may
    # open Runs. Lead Finder's Rules alone open neither.
    sydney = "Find new leads: Sydney"
    assert page(sydney, {"lead_finder.results"}, str(run_id)) == f"/runs/{run_id}"
    assert page(sydney, {"lead_finder.start_run"}, "sync:12") == "/runs"
    assert page(sydney, {"lead_finder.rules"}, str(run_id)) is None
    assert run_page(None) == "/runs"
    # Core Signal: Companies, else Results for the Lead Finder only, else none.
    tracking = "Core Signal: the monthly tracking"
    assert page(tracking, {"companies.companies", "lead_finder.results"}) == "/companies"
    assert page(tracking, {"lead_finder.results"}) == "/results"
    assert page(tracking, {"lead_finder.rules"}) is None
    # Leads that worked: BD pipeline, else Reporting.
    worked = "Leads that worked: the month's count"
    assert page(worked, {"dashboards.bd"}) == "/reporting/bd"
    assert page(worked, {"dashboards.overview"}) == "/reporting"
    # The rest: their one page, or none.
    assert page("Read the newsletters", {"lead_finder.send_to_hubspot"}) is None
    assert page("Call prep: search ahead", {"companies.call_prep"}) is None
    assert page("First calls: who to call today", {"companies.meetings"}) == "/assistant"
    assert page("Old sign-in records", set(OPENS["/reporting"]) | COMPANIES) is None


def test_who_may_see_a_job() -> None:
    jobs = jobs_of(create_app())
    staff = {"companies.companies", "companies.call_logs", "lead_finder.results"}

    def sees(ticks: set[str], *, everything: bool = False) -> set[str]:
        return {
            title
            for title, spec in jobs.items()
            if may_see(spec, lambda tick: tick in ticks, everything=everything)
        }

    assert "Deals: morning reviews" not in sees(staff)
    assert "Deals: morning reviews" in sees(staff | {"companies.deals"})
    assert "Core Signal: the monthly tracking" in sees({"lead_finder.rules"})
    assert sees(set()) == set()
    assert sees(set(), everything=True) == set(jobs)


def test_an_end_is_noted_once_and_a_new_start_starts_again() -> None:
    watch, schedule = EndWatch(), uuid.uuid4()
    first, second = START, START + timedelta(hours=1)

    assert watch.ended_at(schedule, first, True, START) is None
    later = START + timedelta(minutes=3)
    assert watch.ended_at(schedule, first, False, later) == later
    assert watch.ended_at(schedule, first, False, later + timedelta(minutes=5)) == later
    # A new start: its end is its own.
    assert watch.ended_at(schedule, second, True, second) is None
    assert watch.ended_at(schedule, second, False, second + timedelta(minutes=1)) == (
        second + timedelta(minutes=1)
    )
    # Never seen running: its end isn't known here.
    assert watch.ended_at(uuid.uuid4(), first, False, later) is None


# --- The route -----------------------------------------------------------------------------------


EVERY_TICK = (
    "companies.companies",
    "companies.call_logs",
    "companies.meetings",
    "companies.call_prep",
    "lead_finder.results",
    "lead_finder.start_run",
)


async def a_person(
    world: World, login: str, role: str = "staff", ticks: Sequence[str] = EVERY_TICK
) -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=f"{login.title()} Sample",
            role=role,
            features=list(ticks),
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


async def running_for(world: World, login: str) -> dict[str, Any]:
    async with world.browser() as client:
        assert (await sign_in(client, login=login)).status_code == 200
        response = await client.get(RUNNING)
    assert response.status_code == 200, response.text
    found: dict[str, Any] = response.json()
    return found


def every_job_runs(world: World, monkeypatch: pytest.MonkeyPatch, *, only: str = "") -> None:
    """Each job says it runs, the core's and every project's: all of them, or the one titled
    `only`. Its `running` hook answers, never Find new leads' one read (`running_many`)."""

    async def yes(context: JobContext) -> bool:
        return True

    async def no(context: JobContext) -> bool:
        return False

    def runs(job: JobSpec) -> JobSpec:
        return replace(job, running=yes if not only or job.title == only else no, running_many=None)

    monkeypatch.setattr(runtime, "CORE_JOBS", tuple(runs(job) for job in CORE_JOBS))
    world.app.state.apps = [
        replace(spec, jobs=tuple(runs(job) for job in spec.jobs)) for spec in world.app.state.apps
    ]


async def schedules(world: World, started: datetime | None = None) -> None:
    """Each job's schedule, made as the scheduler makes them, last started at `started`."""
    async with world.factory() as db:
        await service.ensure_defaults(db, all_jobs(world.app), world.clock.now)
        if started is not None:
            for row in await service.all_schedules(db):
                row.last_run_at, row.last_status = started, "started"
        await db.commit()


def titles(answer: dict[str, Any]) -> set[str]:
    return {job["title"] for job in answer["shared"]}


def a_run(started_by: uuid.UUID | None, status: str = "running", **more: Any) -> Run:
    values: dict[str, Any] = {
        "app": "lead_finder",
        "mode": "discovery",
        "status": status,
        "params": {"cities": ["Perth"]},
        "started_by": started_by,
        "created_at": START - timedelta(minutes=2),
        "finished_at": None if status in ("queued", "running") else START - timedelta(minutes=1),
    }
    return Run(**{**values, **more})


async def add(world: World, *rows: object) -> None:
    async with world.factory() as db:
        db.add_all(rows)
        await db.commit()


@pytest.mark.integration
async def test_staff_see_only_the_shared_jobs_their_ticks_open(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    every_job_runs(world, monkeypatch)
    await schedules(world, started=START - timedelta(minutes=5))
    await a_person(world, "mia")  # Staff's usual ticks: no Deals, Research, Reporting or Ops

    answer = await running_for(world, "mia")

    seen = titles(answer)
    assert "Deals: morning reviews" not in seen
    assert {"My accounts: the monthly scan", "Ops: jobs from won deals"}.isdisjoint(seen)
    assert {"Old sign-in records", "What changed: the notes under each report"}.isdisjoint(seen)
    assert {
        "Copy HubSpot",
        "Find new leads: Sydney",
        "Read the newsletters",
        "Core Signal: the monthly tracking",
        "Weekly report: Friday's draft",
        "Call prep: search ahead",
        "Meetings: morning pre-reads",
    } <= seen
    assert answer["shared_running"] == len(seen)
    assert (answer["yours"], answer["running"]) == ([], 0)
    assert (answer["everyone"], answer["everyone_running"]) == (None, 0)

    # With the Deals tick, it shows.
    await a_person(world, "lee", ticks=[*EVERY_TICK, "companies.deals"])
    assert "Deals: morning reviews" in titles(await running_for(world, "lee"))


@pytest.mark.integration
async def test_an_admin_sees_every_shared_job_with_a_tick_and_no_one_elses_work(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    every_job_runs(world, monkeypatch)
    await schedules(world, started=START - timedelta(minutes=5))
    ada = await a_person(world, "ada", role="admin")
    mia = await a_person(world, "mia")
    await add(world, a_run(mia.id), a_run(ada.id))

    answer = await running_for(world, "ada")

    with_a_tick = {title for title, ticks in TICKS.items() if ticks}
    scheduled = {spec.title for spec in all_jobs(world.app) if spec.default is not None}
    assert titles(answer) == with_a_tick & scheduled  # never "Old sign-in records"
    assert [item["subject"] for item in answer["yours"]] == ["new leads in Perth"]
    assert answer["running"] == 1
    assert answer["everyone"] is None  # Mia's run is hers


@pytest.mark.integration
async def test_the_platform_admin_sees_it_all(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    every_job_runs(world, monkeypatch)
    await schedules(world, started=START - timedelta(minutes=5))
    jo = await make_platform_admin(
        world, username="josample", email="jo@example.test", name="Jo Sample"
    )
    mia = await a_person(world, "mia")
    lee = await a_person(world, "lee")
    mias, lees, jos = a_run(mia.id), a_run(lee.id, "done"), a_run(jo.id)
    scheduled_run = a_run(None)  # a schedule's run: the shared job, never someone's work
    await add(world, mias, lees, jos, scheduled_run)

    answer = await running_for(world, "josample")

    scheduled = {spec.title for spec in all_jobs(world.app) if spec.default is not None}
    assert titles(answer) == scheduled  # "Old sign-in records" too
    assert [item["id"] for item in answer["yours"]] == [str(jos.id)]
    everyone = {item["id"]: item for item in answer["everyone"]}
    assert set(everyone) == {str(mias.id), str(lees.id)}  # never Jo's own, never a schedule's
    assert everyone[str(mias.id)]["by"] == "Mia Sample"
    assert everyone[str(lees.id)]["status"] == "ready"
    assert answer["everyone_running"] == 1
    assert "can_stop" not in everyone[str(mias.id)]


@pytest.mark.integration
async def test_a_shared_row_says_its_title_start_and_page_only(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    every_job_runs(world, monkeypatch, only="Copy HubSpot")
    started = START - timedelta(minutes=30)
    await schedules(world, started=started)
    await make_platform_admin(world, username="josample", email="jo@example.test", name="Jo Sample")
    await a_person(world, "mia")

    answer = await running_for(world, "mia")

    (row,) = answer["shared"]
    assert row == {
        "job": "core.hubspot_sync",
        "title": "Copy HubSpot",
        "status": "running",
        "started_at": "2026-11-04T08:30:00Z",
        "by_hand": False,
        "link": "/companies",
    }
    names = ("Jo Sample", "Mia Sample", "Jo", "Mia")
    assert not any(name in str(value) for name in names for value in row.values())


@pytest.mark.integration
async def test_a_job_that_ended_shows_for_10_minutes(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    every_job_runs(world, monkeypatch, only="Copy HubSpot")
    await schedules(world, started=START - timedelta(minutes=40))
    await a_person(world, "mia")
    assert [job["status"] for job in (await running_for(world, "mia"))["shared"]] == ["running"]

    every_job_runs(world, monkeypatch, only="nothing runs now")
    world.clock.advance(minutes=2)
    first = await running_for(world, "mia")
    assert [(job["title"], job["status"]) for job in first["shared"]] == [("Copy HubSpot", "ended")]
    assert first["shared_running"] == 0
    world.clock.advance(minutes=10)  # 10 minutes after the end was seen: still listed
    assert len((await running_for(world, "mia"))["shared"]) == 1
    world.clock.advance(seconds=1)
    assert (await running_for(world, "mia"))["shared"] == []


@pytest.mark.integration
async def test_a_quick_job_that_started_lately_shows_as_ended(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A job seen by nobody while it ran, like Old sign-in records' few seconds."""
    every_job_runs(world, monkeypatch, only="nothing runs now")
    await schedules(world)
    async with world.factory() as db:
        for row in await service.all_schedules(db):
            if row.job == "core.hubspot_sync":
                row.last_run_at, row.last_status = START - timedelta(minutes=4), "started"
            elif row.job == "companies.search_ahead":
                row.last_run_at, row.last_status = START - timedelta(minutes=11), "started"
            elif row.job == "companies.meeting_forms":
                row.last_run_at, row.last_status = START - timedelta(minutes=1), "skipped"
        await db.commit()
    await a_person(world, "mia")

    answer = await running_for(world, "mia")

    assert [(job["title"], job["status"]) for job in answer["shared"]] == [
        ("Copy HubSpot", "ended")
    ]


@pytest.mark.integration
async def test_run_now_says_by_hand(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    every_job_runs(world, monkeypatch, only="Copy HubSpot")
    await schedules(world, started=START - timedelta(minutes=1))
    async with world.factory() as db:
        row = next(row for row in await service.all_schedules(db) if row.job == "core.hubspot_sync")

    class FakeScheduler:
        def started_by_hand(self, schedule_id: uuid.UUID, at: datetime | None) -> bool:
            return schedule_id == row.id and at == row.last_run_at

    world.app.state.scheduler = FakeScheduler()
    await a_person(world, "mia")

    shared = (await running_for(world, "mia"))["shared"]
    by_hand = {job["title"]: job["by_hand"] for job in shared}
    assert by_hand["Copy HubSpot"] is True
    assert by_hand["Call prep: search ahead"] is False  # started on time a minute ago, ended


@pytest.mark.integration
async def test_stop_shows_on_your_own_run_where_it_exists_never_for_a_viewer(
    world: World,
) -> None:
    mia = await a_person(world, "mia")
    vic = await a_person(world, "vic", role="viewer", ticks=["lead_finder.results"])
    ended = a_run(mia.id, "done")
    going = a_run(mia.id)
    await add(world, going, ended, a_run(vic.id))

    mine = {item["id"]: item["can_stop"] for item in (await running_for(world, "mia"))["yours"]}
    assert mine == {str(going.id): True, str(ended.id): False}
    (vics,) = (await running_for(world, "vic"))["yours"]
    assert vics["can_stop"] is False


@pytest.mark.integration
async def test_sign_in_off_shows_every_shared_job_and_no_one_elses_work(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    every_job_runs(world, monkeypatch)
    await schedules(world, started=START - timedelta(minutes=5))
    world.settings(auth_required=False)
    async with world.browser() as client:
        response = await client.get(RUNNING)

    assert response.status_code == 200, response.text
    answer = response.json()
    assert "Old sign-in records" in titles(answer)
    assert answer["everyone"] is None


@pytest.mark.integration
async def test_the_route_needs_sign_in_and_ai_work_still_answers(world: World) -> None:
    async with world.browser() as client:
        response = await client.get(RUNNING)
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")

    await a_person(world, "mia")
    async with world.browser() as client:
        assert (await sign_in(client, login="mia")).status_code == 200
        old = await client.get("/api/v1/ai/work")  # kept for one release (choice 22)
    assert old.status_code == 200
    assert old.json() == {"items": [], "running": 0}


@pytest.mark.integration
async def test_run_now_through_the_scheduler_says_by_hand_and_keeps_the_start_while_it_runs(
    world: World,
) -> None:
    """T5-3: "Run now" through the real `Scheduler.run_now` says "by hand". A "Run now" while the
    job still runs is skipped, and replaces the schedule's last start, so the row keeps the start
    that began the work, its "by hand" mark and its run, until it ends and after."""
    run_id = uuid.uuid4()
    going: list[bool] = []

    async def start(context: JobContext) -> JobResult:
        going.append(True)
        return JobResult(ref=str(run_id))

    async def running(context: JobContext) -> bool:
        return bool(going)

    sydney = "Find new leads: Sydney"

    def patched(job: JobSpec) -> JobSpec:
        if job.title != sydney:
            return job
        return replace(job, start=start, running=running, running_many=None)

    world.app.state.apps = [
        replace(spec, jobs=tuple(patched(job) for job in spec.jobs))
        for spec in world.app.state.apps
    ]
    await schedules(world)
    scheduler = Scheduler(
        app=world.app, sessions=world.factory, jobs=all_jobs(world.app), clock=world.clock
    )
    world.app.state.scheduler = scheduler
    async with world.factory() as db:
        row = next(row for row in await service.all_schedules(db) if row.name == sydney)
    await a_person(world, "mia")

    async def sydneys_row() -> dict[str, Any]:
        shared = (await running_for(world, "mia"))["shared"]
        return next(job for job in shared if job["title"] == sydney)

    assert (await scheduler.run_now(row.id)).status == "started"
    first = await sydneys_row()
    assert (first["status"], first["by_hand"], first["link"]) == (
        "running",
        True,
        f"/runs/{run_id}",
    )
    assert datetime.fromisoformat(first["started_at"]) == START

    world.clock.advance(minutes=3)
    assert (await scheduler.run_now(row.id)).status == "skipped"  # it still runs
    assert await sydneys_row() == first

    going.clear()
    world.clock.advance(minutes=1)
    ended = await sydneys_row()
    assert {**ended, "status": "running"} == first
    assert ended["status"] == "ended"


@pytest.mark.integration
async def test_find_new_leads_asks_every_city_in_one_read(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """T5-3: the Running list reads every city's live runs in one query of its own session, not
    one database session a city."""
    every_job_runs(world, monkeypatch, only="nothing")
    asked: list[uuid.UUID] = []

    async def one_at_a_time(context: JobContext) -> bool:
        asked.append(context.schedule_id)
        return False

    def in_one_read(job: JobSpec) -> JobSpec:
        if job.project != "lead_finder":
            return job
        return replace(job, running=one_at_a_time, running_many=discovery_running_many)

    world.app.state.apps = [
        replace(spec, jobs=tuple(in_one_read(job) for job in spec.jobs))
        for spec in world.app.state.apps
    ]
    await schedules(world)
    async with world.factory() as db:
        rows = {row.name: row for row in await service.all_schedules(db)}
    await add(
        world,
        a_run(None, schedule_id=rows["Find new leads: Sydney"].id),
        a_run(None, "done", schedule_id=rows["Find new leads: Perth"].id),
    )
    await a_person(world, "mia")

    answer = await running_for(world, "mia")

    assert [(job["title"], job["status"]) for job in answer["shared"]] == [
        ("Find new leads: Sydney", "running")
    ]
    assert asked == []  # never one city at a time


@pytest.mark.integration
async def test_a_row_links_only_to_a_page_the_persons_ticks_open(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """T5-3: a row whose pages the person's ticks don't open has no link."""
    every_job_runs(world, monkeypatch)
    await schedules(world, started=START - timedelta(minutes=5))
    await a_person(world, "val", ticks=["lead_finder.rules"])
    await a_person(world, "lia", ticks=["lead_finder.results"])
    await a_person(world, "ria", ticks=["dashboards.overview"])

    def links(answer: dict[str, Any]) -> dict[str, str | None]:
        return {job["title"]: job["link"] for job in answer["shared"]}

    rules_only = links(await running_for(world, "val"))
    assert rules_only["Core Signal: the monthly tracking"] is None
    assert rules_only["Find new leads: Sydney"] is None
    assert rules_only["Read the newsletters"] is None
    assert set(rules_only.values()) == {None}

    results = links(await running_for(world, "lia"))
    assert results["Core Signal: the monthly tracking"] == "/results"
    assert results["Find new leads: Sydney"] == "/runs"
    assert results["Read Property Daily's daily email"] == "/results"

    reporting = links(await running_for(world, "ria"))
    assert reporting["Leads that worked: the month's count"] == "/reporting"
    assert reporting["What changed: the notes under each report"] == "/reporting"


@pytest.mark.integration
async def test_a_schedule_with_no_job_any_more_is_left_out(world: World) -> None:
    await add(
        world,
        Schedule(
            project="core",
            job="core.gone",
            name="A job no longer here",
            every=1,
            unit="days",
            at_time=START.time(),
            last_run_at=START - timedelta(minutes=1),
            last_status="started",
        ),
    )
    await make_platform_admin(world, username="josample", email="jo@example.test", name="Jo Sample")
    assert (await running_for(world, "josample"))["shared"] == []


@pytest.mark.integration
async def test_everyones_work_holds_each_kind_with_who_started_it(world: World) -> None:
    """The Platform admin's "Everyone's work": every kind of everyone else's own work, read the
    way each person's own list reads it. Never a job's, never the admin's own."""
    jo = await make_platform_admin(
        world, username="josample", email="jo@example.test", name="Jo Sample"
    )
    mia = await a_person(world, "mia")
    await v31.northwind_deals(world)
    research_run = v31.a_research_run(mia.id, "running", 0)
    await add(world, research_run)
    mias: list[Any] = [
        v31.a_review(mia.id, "501", "reviewing", 0),
        v31.a_prep(mia.id, "searching", 0),
        v31.a_form(mia.id, "drafting", 0),
        v31.a_note(mia.id, "sorting", 1, 0),
        v31.a_report(mia.id, "running", 0, research_run),
        v31.a_review(mia.id, "502", "ready", 3),
    ]
    jos_own = v31.a_prep(jo.id, "searching", 0, company_key="102")  # under "Yours"
    not_listed = [
        v31.a_review(None, "503", "reviewing", 0),  # the morning reviews: a job's
        v31.a_prep(mia.id, "searching", 0, trigger="search_ahead", company_key="lead:1"),
        jos_own,
    ]
    await add(world, *mias, *not_listed)

    answer = await running_for(world, "josample")

    everyone = {item["id"]: item for item in answer["everyone"]}
    assert set(everyone) == {str(row.id) for row in mias}
    assert {item["by"] for item in everyone.values()} == {"Mia Sample"}
    assert answer["everyone_running"] == 5
    assert [item["id"] for item in answer["yours"]] == [str(jos_own.id)]
