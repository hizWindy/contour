"""My AI work, for the top bar (PLAN-V31 T2-4, choices 19 and 20): `GET /api/v1/ai/work` and its
hook, `AppSpec.ai_work`. Made-up names only (Northwind, Sample Logistics Pty Ltd, Mia Sample, Lee
Sample, Jo Sample).

Done when (T2-4, the backend's part):
- a person sees only their own tasks: `test_a_person_sees_only_their_own_ai_work`;
- finished ones drop out after 10 minutes: `test_a_finished_task_drops_out_after_10_minutes`;
- the route has its access guard: `test_the_route_needs_sign_in`, with the route in
  `SHARED_SIGNED_IN_READS` (test_v19_access_passwords.py) and the contract's route list.

Also: each kind only with a tick that opens it, never a job's or a schedule's work, sign-in off,
a task a restart left running, and the order (running first, then the newest ended).
"""

import uuid
from collections.abc import Sequence
from datetime import datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi import APIRouter, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import review
from apps.companies.deals.models import DealReview
from apps.companies.notes import SORT_FAILED
from apps.companies.research.models import ResearchReport
from apps.companies.tables import CallNote, MeetingForm, Prep
from apps.lead_finder.ai_work import run_subject
from core import ai_work
from core.ai_work import FINISHED_MINUTES, MOST, AiWorkPart, WorkAsk, WorkItem
from core.apps import AppSpec
from core.auth import admin
from core.auth.models import User
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.runs.manager import STOPPED_BY_PERSON
from core.runs.models import Run
from core.schedules.models import Schedule
from tests.core.auth_world import FAST, GOOD, START, World, sign_in

WORK = "/api/v1/ai/work"
EVERY_TICK = (
    "companies.deals",
    "companies.call_prep",
    "companies.meetings",
    "companies.call_logs",
    "companies.research",
    "lead_finder.results",
    "lead_finder.start_run",
)


def ago(minutes: float) -> datetime:
    """A time before the app's clock, which starts at START."""
    return START - timedelta(minutes=minutes)


# --- The list, without a database --------------------------------------------------------------


def an_item(kind: Any, status: Any, minutes: float, **more: Any) -> WorkItem:
    """A task started `minutes + 1` ago that ended `minutes` ago (or still runs)."""
    return WorkItem(
        kind=kind,
        id=uuid.uuid4(),
        subject="Northwind",
        status=status,
        started_at=ago(minutes + 1),
        link="/somewhere",
        finished_at=None if status == "running" else ago(minutes),
        **more,
    )


def a_spec(name: str, *parts: AiWorkPart) -> AppSpec:
    return AppSpec(
        name=name,
        title=name,
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        ai_work=parts,
    )


def ask_with(ticks: Sequence[str]) -> WorkAsk:
    return WorkAsk(user_id=uuid.uuid4(), now=START, may=lambda tick: tick in ticks, app=FastAPI())


class Reader:
    """A part's read that hands back what it is given, and counts its reads."""

    def __init__(self, found: Sequence[WorkItem]) -> None:
        self.found = list(found)
        self.reads = 0

    async def __call__(self, session: AsyncSession, ask: WorkAsk) -> list[WorkItem]:
        self.reads += 1
        return self.found


async def test_running_work_comes_first_then_the_newest_ended() -> None:
    newer_running = an_item("deal_review", "running", 1)
    older_running = an_item("call_prep", "running", 8)
    ended_late = an_item("pre_read", "ready", 2)
    ended_early = an_item("call_notes", "failed", 6, error=SORT_FAILED)
    specs = [
        a_spec(
            "companies",
            AiWorkPart("call_prep", ("companies.call_prep",), Reader([older_running])),
            AiWorkPart("call_notes", ("companies.call_logs",), Reader([ended_early])),
            AiWorkPart("deal_review", ("companies.deals",), Reader([newer_running])),
            AiWorkPart("pre_read", ("companies.meetings",), Reader([ended_late])),
        )
    ]
    ticks = ["companies.deals", "companies.call_prep", "companies.call_logs", "companies.meetings"]

    mine = await ai_work.my_work(AsyncSession(), specs, ask_with(ticks))

    assert mine.items == [newer_running, older_running, ended_late, ended_early]
    assert mine.running == 2


async def test_a_kind_is_read_only_with_one_of_its_ticks() -> None:
    runs = Reader([an_item("lead_finder_run", "running", 0)])
    research = Reader([an_item("research", "running", 0)])
    research_ticks = ("companies.research", "lead_finder.results")
    specs = [
        a_spec("companies", AiWorkPart("research", research_ticks, research)),
        a_spec("lead_finder", AiWorkPart("lead_finder_run", ("lead_finder.start_run",), runs)),
    ]

    mine = await ai_work.my_work(AsyncSession(), specs, ask_with(["lead_finder.results"]))

    assert [item.kind for item in mine.items] == ["research"]
    assert (research.reads, runs.reads) == (1, 0)  # no tick: never read


async def test_the_list_holds_at_most_20_and_counts_every_running_one() -> None:
    many = [an_item("call_prep", "running", minutes) for minutes in range(MOST + 5)]
    ended = [an_item("deal_review", "ready", 1)]
    specs = [
        a_spec(
            "companies",
            AiWorkPart("call_prep", ("companies.call_prep",), Reader(many)),
            AiWorkPart("deal_review", ("companies.deals",), Reader(ended)),
        )
    ]

    mine = await ai_work.my_work(
        AsyncSession(), specs, ask_with(["companies.call_prep", "companies.deals"])
    )

    assert MOST == 20
    assert mine.items == many[:MOST]  # the newest running ones; the ended one waits its turn
    assert mine.running == MOST + 5


def test_a_finished_task_counts_for_10_minutes() -> None:
    assert FINISHED_MINUTES == 10
    assert ask_with([]).since == START - timedelta(minutes=10)


def test_a_runs_subject_reads_after_a_verb() -> None:
    assert run_subject("discovery", {"cities": ["Perth", "Melbourne"]}) == (
        "new leads in Perth and Melbourne"
    )
    assert run_subject("discovery", {"cities": ["Perth", "Adelaide", "Australia"]}) == (
        "new leads in Perth, Adelaide and the rest of Australia"
    )
    # Australia alone is the whole country, as the run's page says it.
    assert run_subject("discovery", {"cities": ["Australia"]}) == "new leads in all of Australia"
    assert run_subject("discovery", {}) == "new leads"
    assert run_subject("company", {"companies": [{"name": "Northwind"}]}) == "Northwind"
    two = {"companies": [{"name": "Northwind"}, {"name": "Sample Logistics Pty Ltd"}]}
    assert run_subject("company", two) == "Northwind and 1 more"
    assert run_subject("company", {"companies": [{"name": " "}]}) == "companies by name"
    assert run_subject("watchlist", {}) == "the HubSpot watchlist"
    assert run_subject("testset", {}) == "the test set"
    assert run_subject("something_new", {}) == "a Lead Finder run"


# --- The route ---------------------------------------------------------------------------------


async def a_person(world: World, login: str, ticks: Sequence[str] = EVERY_TICK) -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=f"{login.title()} Sample",
            role="staff",
            features=list(ticks),
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


async def add(world: World, *rows: object) -> None:
    async with world.factory() as db:
        db.add_all(rows)
        await db.commit()


async def work_of(world: World, login: str) -> dict[str, Any]:
    """The person's AI work, as their browser gets it."""
    async with world.browser() as client:
        assert (await sign_in(client, login=login)).status_code == 200
        response = await client.get(WORK)
    assert response.status_code == 200, response.text
    found: dict[str, Any] = response.json()
    return found


def by_id(work: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {entry["id"]: entry for entry in work["items"]}


def ids(*rows: Any) -> set[str]:
    return {str(row.id) for row in rows}


async def northwind_deals(world: World) -> None:
    await add(world, HubSpotCompany(hubspot_id="101", name="Northwind", source="api"))
    await add(
        world,
        *(
            HubSpotDeal(
                hubspot_deal_id=deal_id,
                hubspot_company_id="101",
                name=f"Northwind fit-out {deal_id}",
                stage="Qualified Deal",
                source="api",
            )
            for deal_id in ("501", "502", "503", "504")
        ),
    )


# Each row below started `minutes + 1` ago and ended `minutes` ago, or still runs.


def a_review(made_by: uuid.UUID | None, deal_id: str, status: str, minutes: float) -> DealReview:
    row = DealReview(
        hubspot_deal_id=deal_id,
        status=status,
        stage={"reviewing": 2, "ready": 3, "failed": 2}[status],
        error="Claude's answer came back incomplete. Try again." if status == "failed" else None,
        made_by=made_by,
        created_at=ago(minutes + 1),
        finished_at=None if status == "reviewing" else ago(minutes),
    )
    if status == "ready":  # left unset otherwise: a JSON null would count as a review
        row.review = {"this_week": "Call Jo Sample."}
    return row


def a_prep(made_by: uuid.UUID | None, status: str, minutes: float, **more: Any) -> Prep:
    values: dict[str, Any] = {
        "company_key": "101",
        "company_name": "Northwind",
        "status": status,
        "stage": {"searching": 1, "ready": 3, "failed": 1}[status],
        "error": "The script wasn't written. Try again." if status == "failed" else None,
        "made_by": made_by,
        "created_at": ago(minutes + 1),
        "finished_at": None if status == "searching" else ago(minutes),
    }
    return Prep(**{**values, **more})


def a_form(made_by: uuid.UUID | None, status: str, minutes: float, **more: Any) -> MeetingForm:
    values: dict[str, Any] = {
        "company_key": "201",
        "company_name": "Sample Logistics Pty Ltd",
        "title": "Fit-out walk-through",
        "starts_at": START + timedelta(days=1),
        "status": status,
        "facts": [{"label": "Owner", "value": "Mia Sample", "source": "HubSpot"}],
        "error": "The summaries weren't written. Try again." if status == "failed" else None,
        "made_by": made_by,
        "created_at": ago(minutes + 1),
        "updated_at": ago(minutes),
        "drafted_at": ago(minutes) if status in ("draft", "sent") else None,
    }
    return MeetingForm(**{**values, **more})


def a_note(made_by: uuid.UUID | None, status: str, stage: int | None, minutes: float) -> CallNote:
    """A call note. Ended with stage 2: Claude sorted it. Ended before: the sort failed, so it
    went to the rep's batch with the card's words."""
    ended = status != "sorting"
    return CallNote(
        made_by=made_by,
        company_key="201",
        company_name="Sample Logistics Pty Ltd",
        text="Spoke to Jo Sample about the Perth lease.",
        source="typed",
        called_at=ago(minutes + 2),
        status=status,
        sorted_by="ai" if stage == 2 else "person",
        stage=stage,
        card={"unsure": SORT_FAILED} if ended and stage != 2 else {},
        created_at=ago(minutes + 1),
        sorted_at=ago(minutes) if ended else None,
    )


def a_run(started_by: uuid.UUID | None, status: str, minutes: float, **more: Any) -> Run:
    values: dict[str, Any] = {
        "app": "lead_finder",
        "mode": "discovery",
        "status": status,
        "params": {"cities": ["Perth"]},
        "started_by": started_by,
        "created_at": ago(minutes + 1),
        "finished_at": None if status in ("queued", "running") else ago(minutes),
    }
    return Run(**{**values, **more})


def a_research_run(started_by: uuid.UUID | None, status: str, minutes: float) -> Run:
    """The run of one company's research: from the Research tab or the Assistant."""
    params = {"companies": [{"name": "Northwind"}], "from_assistant": True}
    return a_run(started_by, status, minutes, mode="company", params=params)


def a_report(made_by: uuid.UUID | None, status: str, minutes: float, run: Run) -> ResearchReport:
    return ResearchReport(
        company_key="name:northwind",
        company_name="Northwind",
        name_key="northwind",
        status=status,
        style="standard",
        run_id=run.id,
        report={"summary": "A made-up report."} if status == "done" else None,
        error="The research stopped. Try again." if status == "failed" else None,
        cost_usd=Decimal("0.40"),
        made_by=made_by,
        created_at=ago(minutes + 1),
        finished_at=None if status == "running" else ago(minutes),
    )


@pytest.mark.integration
async def test_a_person_sees_only_their_own_ai_work(world: World) -> None:
    mia = await a_person(world, "mia")
    lee = await a_person(world, "lee")
    await northwind_deals(world)
    research_run = a_research_run(mia.id, "running", 0)
    lees_research_run = a_research_run(lee.id, "running", 0)
    await add(world, research_run, lees_research_run)
    mine: dict[str, Any] = {
        "review": a_review(mia.id, "501", "reviewing", 0),
        "prep": a_prep(mia.id, "searching", 0),
        "form": a_form(mia.id, "drafting", 0),
        "note": a_note(mia.id, "sorting", 1, 0),
        "run": a_run(mia.id, "running", 0, params={"cities": ["Perth", "Melbourne"]}),
        "research": a_report(mia.id, "running", 0, research_run),
        "ready review": a_review(mia.id, "502", "ready", 3),
        "failed note": a_note(mia.id, "to_confirm", 1, 4),
        "stopped run": a_run(mia.id, "cancelled", 5, stop_reason=STOPPED_BY_PERSON),
    }
    lees = [
        a_review(lee.id, "503", "reviewing", 0),
        a_prep(lee.id, "searching", 0, company_key="102"),
        a_form(lee.id, "drafting", 0),
        a_note(lee.id, "sorting", 1, 0),
        a_run(lee.id, "running", 0),
        a_report(lee.id, "running", 0, lees_research_run),
    ]
    await add(world, *mine.values(), *lees)

    work = await work_of(world, "mia")

    found = by_id(work)
    # Never Lee's, and a research's run never twice: it is listed as the research.
    assert set(found) == ids(*mine.values())
    assert work["running"] == 6
    assert [entry["status"] for entry in work["items"]] == ["running"] * 6 + [
        "ready",  # ended 3 minutes ago
        "failed",  # 4 minutes ago
        "failed",  # 5 minutes ago
    ]
    assert found[str(mine["review"].id)] == {
        "kind": "deal_review",
        "id": str(mine["review"].id),
        "subject": "Northwind",
        "stage": 2,
        "steps": 3,
        "status": "running",
        "started_at": "2026-11-04T08:59:00Z",
        "finished_at": None,
        "error": None,
        "link": "/deals/501",
    }
    shown = {key: found[str(row.id)] for key, row in mine.items()}
    assert {key: entry["link"] for key, entry in shown.items()} == {
        "review": "/deals/501",
        "prep": "/companies/101",
        "form": f"/assistant/meetings/{mine['form'].id}",
        "note": "/assistant/call-logs",
        "run": f"/runs/{mine['run'].id}",
        "research": f"/research/{mine['research'].id}",
        "ready review": "/deals/502",
        "failed note": "/assistant/call-logs",
        "stopped run": f"/runs/{mine['stopped run'].id}",
    }
    steps = {key: (entry["kind"], entry["stage"], entry["steps"]) for key, entry in shown.items()}
    assert steps == {
        "review": ("deal_review", 2, 3),
        "prep": ("call_prep", 1, 3),
        "form": ("pre_read", 1, 3),
        "note": ("call_notes", 1, 2),
        "run": ("lead_finder_run", None, None),
        "research": ("research", None, None),
        "ready review": ("deal_review", 3, 3),
        "failed note": ("call_notes", 1, 2),
        "stopped run": ("lead_finder_run", None, None),
    }
    assert {key: entry["subject"] for key, entry in shown.items()} == {
        "review": "Northwind",
        "prep": "Northwind",
        "form": "Sample Logistics Pty Ltd",
        "note": "Sample Logistics Pty Ltd",
        "run": "new leads in Perth and Melbourne",
        "research": "Northwind",
        "ready review": "Northwind",
        "failed note": "Sample Logistics Pty Ltd",
        "stopped run": "new leads in Perth",
    }
    failed_note, stopped_run = shown["failed note"], shown["stopped run"]
    assert (failed_note["error"], failed_note["finished_at"]) == (
        SORT_FAILED,
        "2026-11-04T08:56:00Z",
    )
    assert (stopped_run["error"], stopped_run["finished_at"]) == (
        STOPPED_BY_PERSON,
        "2026-11-04T08:55:00Z",
    )
    assert shown["ready review"]["error"] is None

    assert set(by_id(await work_of(world, "lee"))) == ids(*lees)


@pytest.mark.integration
async def test_a_finished_task_drops_out_after_10_minutes(world: World) -> None:
    mia = await a_person(world, "mia")
    await northwind_deals(world)
    ended_9 = [
        a_review(mia.id, "501", "ready", 9),
        a_prep(mia.id, "failed", 9),
        a_form(mia.id, "draft", 9),
        a_note(mia.id, "to_confirm", 2, 9),
        a_run(mia.id, "done", 9),
    ]
    ended_11 = [
        a_review(mia.id, "502", "failed", 11),
        a_prep(mia.id, "ready", 11, company_key="102"),
        a_form(mia.id, "failed", 11),
        a_note(mia.id, "to_confirm", 1, 11),
        a_run(mia.id, "failed", 11, stop_reason="Stopped by an error"),
    ]
    await add(world, *ended_9, *ended_11)

    first = await work_of(world, "mia")
    assert set(by_id(first)) == ids(*ended_9)
    assert first["running"] == 0
    world.clock.advance(minutes=1)  # 10 minutes on: still listed
    assert set(by_id(await work_of(world, "mia"))) == ids(*ended_9)
    world.clock.advance(seconds=1)  # a second past 10 minutes: gone
    assert (await work_of(world, "mia")) == {"items": [], "running": 0}


@pytest.mark.integration
async def test_a_task_a_restart_left_running_shows_as_failed_and_drops_out(world: World) -> None:
    """No runner in this backend runs it: 5 minutes after it started it is stuck, and that is
    when it ended. 10 minutes later it drops out. Nothing in its table changes."""
    mia = await a_person(world, "mia")
    await northwind_deals(world)
    stuck = a_review(mia.id, "501", "reviewing", 6)  # started 7 minutes ago
    long_stuck = a_prep(mia.id, "searching", 20)

    await add(world, stuck, long_stuck)
    work = await work_of(world, "mia")

    (entry,) = work["items"]
    assert entry["id"] == str(stuck.id)
    assert (entry["status"], entry["stage"], entry["error"]) == ("failed", 2, review.STUCK)
    assert entry["finished_at"] == "2026-11-04T08:58:00Z"  # 5 minutes after it started
    assert work["running"] == 0
    async with world.factory() as db:
        kept = await db.get(DealReview, stuck.id)
    assert kept is not None and kept.status == "reviewing"  # its page fails it, not this list
    world.clock.advance(minutes=8)  # 10 minutes after it got stuck: still listed
    assert len((await work_of(world, "mia"))["items"]) == 1
    world.clock.advance(seconds=1)
    assert (await work_of(world, "mia"))["items"] == []


@pytest.mark.integration
async def test_each_kind_needs_a_tick_that_opens_it(world: World) -> None:
    cora = await a_person(world, "cora", ["companies.call_logs"])
    rita = await a_person(world, "rita", ["lead_finder.start_run"])
    vera = await a_person(world, "vera", ["dashboards.overview"])
    await northwind_deals(world)
    research_run = a_research_run(rita.id, "running", 0)
    await add(world, research_run)
    note = a_note(cora.id, "sorting", 0, 0)
    report = a_report(rita.id, "running", 0, research_run)
    await add(
        world,
        a_review(cora.id, "501", "reviewing", 0),
        a_prep(cora.id, "searching", 0),
        note,
        report,
        a_prep(rita.id, "searching", 0, company_key="102"),
        a_review(vera.id, "502", "reviewing", 0),
    )

    assert set(by_id(await work_of(world, "cora"))) == ids(note)
    ritas = by_id(await work_of(world, "rita"))
    assert set(ritas) == ids(report)
    # Without the Research tick, a research opens on its run's page.
    assert ritas[str(report.id)]["link"] == f"/runs/{research_run.id}"
    assert await work_of(world, "vera") == {"items": [], "running": 0}


@pytest.mark.integration
async def test_a_research_is_listed_while_its_run_goes_and_once_it_is_filled(
    world: World,
) -> None:
    mia = await a_person(world, "mia")
    going, over, filled_run = (
        a_research_run(mia.id, "running", 0),
        a_research_run(mia.id, "done", 1),
        a_research_run(mia.id, "done", 2),
    )
    await add(world, going, over, filled_run)
    running = a_report(mia.id, "running", 0, going)
    waiting = a_report(mia.id, "running", 0, over)  # its run is over: its page fills it
    filled = a_report(mia.id, "done", 2, filled_run)
    await add(world, running, waiting, filled)

    work = await work_of(world, "mia")

    assert [(entry["id"], entry["status"]) for entry in work["items"]] == [
        (str(running.id), "running"),
        (str(filled.id), "ready"),
    ]


@pytest.mark.integration
async def test_sign_in_off_lists_what_nobody_signed_in_started_never_a_job(world: World) -> None:
    mia = await a_person(world, "mia")
    await northwind_deals(world)
    schedule = Schedule(
        project="lead_finder",
        job="lead_finder.discovery",
        name="Morning leads",
        every=1,
        unit="days",
        at_time=time(7, 0),
    )
    await add(world, schedule)
    nobodys = [
        a_review(None, "501", "reviewing", 0),
        a_prep(None, "searching", 0),
        a_form(None, "drafting", 0),
        a_note(None, "sorting", 1, 0),
        a_run(None, "running", 0),
    ]
    jobs = [
        a_prep(None, "searching", 0, trigger="search_ahead", company_key="lead:1"),
        a_prep(mia.id, "ready", 1, trigger="search_ahead", company_key="lead:2"),
        a_form(None, "drafting", 0, trigger="job", company_key="202"),
        a_note(None, "to_confirm", None, 1),  # sorted by hand, with the AI off: not AI work
        a_run(None, "running", 0, schedule_id=schedule.id),
    ]
    await add(world, a_review(mia.id, "502", "reviewing", 0), *nobodys, *jobs)

    assert (await work_of(world, "mia"))["running"] == 1  # signed in: Mia's own only
    world.settings(auth_required=False)
    async with world.browser() as client:
        response = await client.get(WORK)

    assert response.status_code == 200, response.text
    assert set(by_id(response.json())) == ids(*nobodys)


@pytest.mark.integration
async def test_the_route_needs_sign_in(world: World) -> None:
    async with world.browser() as client:
        response = await client.get(WORK)
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
