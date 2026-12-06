"""Delete, its Undo and Restore (PLAN-V34 T1-3): a recycle bin for leads and runs.

- The requests (fast): 1 to 100 leads, or 1 to 50 runs, and an Undo names its Delete's moment
  with the time zone. Only an admin may ask for deleted items.
- The service (integration): a deleted lead is gone from Results (its list, facets, map, export
  and marks), and the list is what it would be without it; Show deleted adds it back, marked, and
  its card still opens. Undo brings back exactly that Delete's leads, and Restore any. A run's
  Delete hides the run and its leads but the sent ones, keeps every cost total, and its Undo or
  Restore brings back exactly what it moved. An unknown lead or run, or a run still going,
  changes nothing.
- Every other list (integration): Companies, Look-alikes, Reporting, Core Signal's tracking, AI
  work and the test set's runs leave deleted items out.
- The rules (integration): the next run (with the fake Claude) still skips a deleted lead's
  company: a fresh one for 30 days, and a rejected one.
- Over HTTP (integration): the seven routes with sign-in off; with sign-in on, a Viewer's 403, a
  Staff user's 403 on Restore and on `include_deleted`, and an admin's Show deleted.

Made-up names only: Northwind Advisory, Sample Logistics Pty Ltd, Jo Sample. No Claude (the fake),
and the memory model is `FakeEmbedder`.
"""

import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, cast

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import lead_store, recycle
from apps.lead_finder.ai_work import my_runs
from apps.lead_finder.company_leads import by_hubspot, detail, lead_only
from apps.lead_finder.coresignal_tracked import tracked_leads
from apps.lead_finder.dashboard_facts import sent_leads
from apps.lead_finder.lead_store import LeadFilters
from apps.lead_finder.schemas import (
    LeadDeleteUndo,
    LeadPick,
    LeadsDeleted,
    LeadsRestored,
    RunDeletePreview,
    RunDeleteUndo,
    RunsDeleted,
    RunsRestored,
)
from apps.lead_finder.similar import similar_for
from apps.lead_finder.tables import Lead
from apps.lead_finder.testing import list_testset_runs
from core.ai_work import WorkAsk
from core.api.access import check_include_deleted
from core.api.app import create_app
from core.api.deps import settings_dependency
from core.api.errors import Problem
from core.auth import admin
from core.auth.features import ROLE_DEFAULT_FEATURES
from core.auth.sessions import AuthContext
from core.config import Settings
from core.db.engine import get_session
from core.hubspot.models import HubSpotWrite
from core.memory.embedder import get_embedder
from core.runs import reads
from core.runs.models import Run
from tests.core.auth_world import FAST, GOOD, World, build_world, make_platform_admin, sign_in
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, RUN_DAY, MakeLeadFinderManager
from tests.lead_finder.factories import (
    FakeEmbedder,
    add_all,
    lead_profile,
    make_lead,
    make_run,
)
from tests.lead_finder.samples import FakeClaude, sample_scenario

db = pytest.mark.integration
API = "/api/v1"
LF = f"{API}/lead-finder"
DELETE, UNDO, RESTORE = (
    f"{LF}/leads/delete",
    f"{LF}/leads/delete/undo",
    f"{LF}/leads/delete/restore",
)
RUN_PREVIEW, RUN_DELETE, RUN_UNDO, RUN_RESTORE = (
    f"{LF}/runs/delete/preview",
    f"{LF}/runs/delete",
    f"{LF}/runs/delete/undo",
    f"{LF}/runs/delete/restore",
)
NOW = datetime(2026, 12, 6, 9, 0, tzinfo=UTC)
EARLIER = NOW - timedelta(days=1)
LONG_AGO = date(2026, 1, 1)  # a summary from here holds every test run
DISCOVERY = {  # the sample world's 5 companies, found in one sweep (as in test_reset.py)
    "cities": ["Melbourne", "Adelaide", "Perth"],
    "triggers": ["lease_ending", "merger_or_takeover", "fast_growth"],
    "since_days": 30,
    "target_companies": 5,
}


# --- The requests (fast) ------------------------------------------------------------------------


def test_a_pick_takes_1_to_100_leads_and_an_undo_names_its_moment() -> None:
    one = uuid.uuid4()
    assert LeadPick.model_validate({"lead_ids": [str(one), str(one)]}).lead_ids == [one]
    hundred = [str(uuid.uuid4()) for _ in range(100)]
    assert len(LeadPick.model_validate({"lead_ids": hundred}).lead_ids) == 100
    wrongs: list[dict[str, list[str]]] = [
        {"lead_ids": []},
        {"lead_ids": [*hundred, str(uuid.uuid4())]},
        {"lead_ids": [str(one)], "run_ids": [str(one)]},
    ]
    for wrong in wrongs:
        with pytest.raises(ValidationError):
            LeadPick.model_validate(wrong)
    undo = {"lead_ids": [str(one)], "deleted_at": "2026-12-06T09:00:00.123456Z"}
    assert LeadDeleteUndo.model_validate(undo).deleted_at == NOW.replace(microsecond=123456)
    with pytest.raises(ValidationError):
        LeadDeleteUndo.model_validate({**undo, "deleted_at": "2026-12-06T09:00:00"})
    # A run's Undo: the same moment, in Melbourne's summer time
    runs = {"run_ids": [str(one)], "deleted_at": "2026-12-06T20:00:00+11:00"}
    assert RunDeleteUndo.model_validate(runs).deleted_at == NOW
    with pytest.raises(ValidationError):
        RunDeleteUndo.model_validate({"run_ids": [], "deleted_at": NOW.isoformat()})


def test_only_an_admin_may_ask_for_deleted_items() -> None:
    def signed_in(role: str) -> AuthContext:
        return cast(AuthContext, SimpleNamespace(user=SimpleNamespace(role=role)))

    check_include_deleted(None, True)  # sign-in off: open, as every list is
    for role in ("platform_admin", "admin"):
        check_include_deleted(signed_in(role), True)
    for role in ("staff", "viewer"):
        check_include_deleted(signed_in(role), False)
        with pytest.raises(Problem) as caught:
            check_include_deleted(signed_in(role), True)
        problem = caught.value
        assert (problem.status, problem.code, problem.title) == (403, "admin_only", "Admins only")
        assert problem.detail == "Only an Admin can see deleted items."


# --- The service (integration) ------------------------------------------------------------------


async def shown(session: AsyncSession, **filters: Any) -> list[tuple[str, uuid.UUID]]:
    """Results' rows, by company: (company, lead id)."""
    page = await lead_store.list_leads(session, LeadFilters(**filters), "company", "asc")
    return [(row.company, row.id) for row in page.items]


async def deleted_at(session: AsyncSession) -> dict[uuid.UUID, datetime | None]:
    rows = await session.execute(select(Lead.id, Lead.deleted_at))
    return {lead_id: at for lead_id, at in rows.all()}


async def changed_at(session: AsyncSession) -> dict[uuid.UUID, datetime]:
    rows = await session.execute(select(Lead.id, Lead.updated_at))
    return {lead_id: at for lead_id, at in rows.all()}


@db
async def test_a_deleted_lead_is_gone_from_results_and_undo_brings_it_back(
    session: AsyncSession,
) -> None:
    first, second = make_run(), make_run()
    older = make_lead("Northwind Advisory", run_id=first.id)
    northwind = make_lead("Northwind Advisory", run_id=second.id)  # the newest research
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=second.id)
    freight = make_lead("Sample Freight", run_id=second.id, status="sent")
    await add_all(session, first, second, older, northwind, logistics, freight)
    assert await shown(session) == [
        ("Northwind Advisory", northwind.id),
        ("Sample Freight", freight.id),
        ("Sample Logistics Pty Ltd", logistics.id),
    ]
    changed = await changed_at(session)

    done = await recycle.delete_leads(session, [freight.id, northwind.id], by=None, now=NOW)
    assert done.model_dump(exclude={"lead_ids"}) == {
        "deleted": 2,
        "in_hubspot": 1,  # it stays in HubSpot, and the words say so
        "already_deleted": 0,
        "deleted_at": NOW,
    }
    assert set(done.lead_ids) == {freight.id, northwind.id}

    # Results is what it would be without them: Northwind's older research shows again
    assert await shown(session) == [
        ("Northwind Advisory", older.id),
        ("Sample Logistics Pty Ltd", logistics.id),
    ]
    assert await shown(session, run_id=second.id) == [("Sample Logistics Pty Ltd", logistics.id)]
    facets = await lead_store.lead_facets(session, LeadFilters())
    assert {(item.value, item.count) for item in facets.status} == {("new", 2)}
    assert {(run.id, run.count) for run in facets.runs} == {(first.id, 1), (second.id, 1)}
    pins = await lead_store.map_points(session, LeadFilters())
    assert (pins.total, {pin.id for pin in pins.items}) == (2, {older.id, logistics.id})
    rows = await lead_store.export_rows(session, LeadFilters(), "company", "asc")
    assert [row.company for row in rows] == ["Northwind Advisory", "Sample Logistics Pty Ltd"]
    assert (await lead_store.mark_counts(session, LeadFilters())).total == 2

    # An admin's Show deleted adds the deleted rows, marked, and hides none
    every = await lead_store.list_leads(session, LeadFilters(include_deleted=True), "company")
    marked = {row.id: row.deleted_at for row in every.items}
    assert marked == {older.id: None, northwind.id: NOW, freight.id: NOW, logistics.id: None}
    # The card still opens by its id, marked, and lists the older research
    card = await lead_store.get_detail(session, northwind.id)
    assert card is not None and card.deleted_at == NOW
    assert [item.id for item in card.previous] == [older.id]
    assert await changed_at(session) == changed  # the decision dates the rules read

    # A second Delete leaves them alone, and says so
    again = await recycle.delete_leads(session, [northwind.id], by=None, now=NOW)
    assert again == LeadsDeleted(
        deleted=0, in_hubspot=0, already_deleted=1, deleted_at=None, lead_ids=[]
    )

    # Undo brings back exactly that Delete's leads; a second click changes nothing
    picked = [northwind.id, freight.id, logistics.id]
    later = NOW + timedelta(hours=1)
    await recycle.delete_leads(session, [logistics.id], by=None, now=later)
    assert await recycle.undo_leads(session, picked, NOW, who=None, now=NOW) == LeadsRestored(
        restored=2
    )
    assert await recycle.undo_leads(session, picked, NOW, who=None, now=NOW) == LeadsRestored(
        restored=0
    )
    states = await deleted_at(session)
    assert (states[northwind.id], states[freight.id], states[logistics.id]) == (None, None, later)
    # An admin's Restore brings back any deleted lead, whenever it went
    assert await recycle.restore_leads(session, picked) == LeadsRestored(restored=1)
    assert await shown(session) == [
        ("Northwind Advisory", northwind.id),
        ("Sample Freight", freight.id),
        ("Sample Logistics Pty Ltd", logistics.id),
    ]
    assert await changed_at(session) == changed


@db
async def test_deleting_a_run_hides_it_and_its_leads_but_the_sent_ones_and_keeps_the_cost(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    run = make_run(cost_usd=Decimal("4.50"))
    other = make_run(cost_usd=Decimal("1.25"))
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    rejected = make_lead(
        "Sample Legal", run_id=run.id, status="rejected", reject_reason="too_small"
    )
    sent = make_lead("Sample Freight", run_id=run.id, status="sent")
    tested = make_lead("Sample Mining", run_id=run.id, is_test=True, reset_at=EARLIER)
    alone = make_lead("Sample Health", run_id=run.id, deleted_at=EARLIER)  # deleted on its own
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=other.id)
    run_id, other_id = run.id, other.id
    await add_all(session, run, other, northwind, rejected, sent, tested, alone, logistics)
    totals = await reads.summary(session_factory, LONG_AGO)
    changed = await changed_at(session)

    preview = await recycle.preview_runs(session, [run_id])
    assert preview == RunDeletePreview(
        runs=1, runs_already_deleted=0, leads=3, leads_test=1, leads_in_hubspot=1
    )
    done = await recycle.delete_runs(session, [run_id], by=None, now=NOW)
    assert done == RunsDeleted(**preview.model_dump(), deleted_at=NOW, run_ids=[run_id])
    states = await deleted_at(session)
    assert {states[lead.id] for lead in (northwind, rejected, tested)} == {NOW}
    assert (states[sent.id], states[alone.id], states[logistics.id]) == (None, EARLIER, None)

    # Runs leaves it out, but for an admin's Show deleted; every total stays the same
    page = await reads.list_runs(session_factory, app=APP)
    assert [item.id for item in page.items] == [other_id]
    every = await reads.list_runs(session_factory, app=APP, include_deleted=True)
    assert {item.id: item.deleted_at for item in every.items} == {run_id: NOW, other_id: None}
    assert await reads.summary(session_factory, LONG_AGO) == totals
    assert totals.total_cost_usd == Decimal("5.75")
    # Its sent lead stays in Results, but the run isn't offered as a filter
    assert await shown(session) == [
        ("Sample Freight", sent.id),
        ("Sample Logistics Pty Ltd", logistics.id),
    ]
    assert await shown(session, run_id=run_id) == [("Sample Freight", sent.id)]
    facets = await lead_store.lead_facets(session, LeadFilters())
    assert [item.id for item in facets.runs] == [other_id]
    with_deleted = await lead_store.lead_facets(session, LeadFilters(include_deleted=True))
    assert {item.id for item in with_deleted.runs} == {run_id, other_id}

    # A second Delete leaves the run alone
    again = await recycle.delete_runs(session, [run_id], by=None, now=NOW + timedelta(hours=1))
    assert (again.runs, again.runs_already_deleted, again.leads, again.deleted_at) == (
        0,
        1,
        0,
        None,
    )
    # Undo brings back the run and the leads it moved; the lead deleted on its own stays
    assert await recycle.undo_runs(
        session, [run_id, other_id], NOW, who=None, now=NOW
    ) == RunsRestored(runs=1, leads=3)
    assert await recycle.undo_runs(session, [run_id], NOW, who=None, now=NOW) == RunsRestored(
        runs=0, leads=0
    )
    states = await deleted_at(session)
    assert {states[lead.id] for lead in (northwind, rejected, tested, sent)} == {None}
    assert states[alone.id] == EARLIER
    # An admin's Restore does the same, later
    await recycle.delete_runs(session, [run_id], by=None, now=NOW + timedelta(days=2))
    assert await recycle.restore_runs(session, [run_id, other_id]) == RunsRestored(runs=1, leads=3)
    page = await reads.list_runs(session_factory, app=APP)
    assert {item.id for item in page.items} == {run_id, other_id}
    assert await changed_at(session) == changed
    assert await reads.summary(session_factory, LONG_AGO) == totals


@db
async def test_an_unknown_lead_or_run_or_a_run_still_going_changes_nothing(
    session: AsyncSession,
) -> None:
    done, going, queued = make_run(), make_run(status="running"), make_run(status="queued")
    elsewhere = make_run(app="companies")  # another project's run
    northwind = make_lead("Northwind Advisory", run_id=done.id)
    # A rollback below forgets the rows' values: their ids are kept first
    done_id, going_id, queued_id, elsewhere_id = done.id, going.id, queued.id, elsewhere.id
    lead_id = northwind.id
    await add_all(session, done, going, queued, elsewhere, northwind)
    lead_calls: list[Callable[[list[uuid.UUID]], Awaitable[object]]] = [
        lambda ids: recycle.delete_leads(session, ids, by=None, now=NOW),
        lambda ids: recycle.undo_leads(session, ids, NOW, who=None, now=NOW),
        lambda ids: recycle.restore_leads(session, ids),
    ]
    for call in lead_calls:
        with pytest.raises(Problem) as caught:
            await call([lead_id, uuid.uuid4()])
        await session.rollback()
        problem = caught.value
        assert (problem.status, problem.code, problem.title) == (
            404,
            "lead_not_found",
            "Lead not found",
        )
        assert problem.detail == (
            "One of these leads isn't there any more. Refresh the list and try again."
        )
    run_calls: list[Callable[[list[uuid.UUID]], Awaitable[object]]] = [
        lambda ids: recycle.preview_runs(session, ids),
        lambda ids: recycle.delete_runs(session, ids, by=None, now=NOW),
        lambda ids: recycle.undo_runs(session, ids, NOW, who=None, now=NOW),
        lambda ids: recycle.restore_runs(session, ids),
    ]
    cases = [
        ([done_id, uuid.uuid4()], 404, "run_not_found"),
        ([done_id, elsewhere_id], 404, "run_not_found"),
        ([done_id, going_id], 409, "run_going"),
        ([queued_id], 409, "run_going"),
    ]
    for ids, status, code in cases:
        for call in run_calls:
            with pytest.raises(Problem) as caught:
                await call(ids)
            await session.rollback()
            assert (caught.value.status, caught.value.code) == (status, code)
            if code == "run_going":
                assert caught.value.detail == (
                    "A run can be deleted or restored once it ends. Wait for it to end, or stop "
                    "it first."
                )
    assert (await deleted_at(session))[lead_id] is None
    found = await session.scalar(select(Run.deleted_at).where(Run.id == done_id))
    assert found is None


# --- Every other list (integration) -------------------------------------------------------------


@db
async def test_companies_and_look_alikes_leave_deleted_leads_out(session: AsyncSession) -> None:
    older = make_lead("Northwind Advisory")
    newer = make_lead("Northwind Advisory", deleted_at=NOW)  # its newest, deleted
    logistics = make_lead("Sample Logistics Pty Ltd", deleted_at=NOW)
    freight = make_lead("Sample Freight", hubspot_id="301", status="sent", deleted_at=NOW)
    health = make_lead("Sample Health", hubspot_id="302")
    await add_all(session, older, newer, logistics, freight, health)

    # Not in HubSpot yet: Northwind's newest research that isn't deleted, and no Sample Logistics
    rows = (await session.execute(lead_only())).all()
    assert [row.lead_id for row in rows] == [older.id]
    # The Lead Finder column of HubSpot companies, and the panel's section
    rows = (await session.execute(by_hubspot())).all()
    assert [(row.hubspot_id, row.lead_id) for row in rows] == [("302", health.id)]
    assert await detail(session, "301", None) is None
    assert await detail(session, None, logistics.id) is None
    found = await detail(session, None, older.id)
    assert found is not None and found.lead_id == older.id

    # Look-alikes: a company whose lead is deleted is left out
    acme = make_lead("Sample Software Pty Ltd")
    twin = make_lead("Sample Twin Pty Ltd", deleted_at=NOW)
    kept = make_lead("Sample Cousin Pty Ltd")
    await add_all(
        session, acme, twin, kept, lead_profile(acme), lead_profile(twin), lead_profile(kept, 0.9)
    )
    alike = await similar_for(session, acme.id)
    assert [item.name for item in alike.leads] == ["Sample Cousin Pty Ltd"]
    # A deleted lead's own look-alikes still open from its card
    assert (await similar_for(session, twin.id)).basis == "profile"


@db
async def test_reporting_and_core_signal_leave_deleted_leads_out(session: AsyncSession) -> None:
    freight = make_lead(
        "Sample Freight", status="sent", hubspot_id="301", hubspot_status="in_hubspot"
    )
    gone = make_lead("Sample Health", status="sent", hubspot_id="302", hubspot_status="in_hubspot")
    gone.deleted_at = NOW
    alpha = make_lead("Sample Alpha Pty Ltd", domain="samplealpha.com.au", tier="A")
    beta_old = make_lead("Sample Beta Pty Ltd", domain="samplebeta.com.au", tier="B")
    beta_new = make_lead("Sample Beta Pty Ltd", domain="samplebeta.com.au", tier="A")
    beta_new.deleted_at = NOW
    deleted = make_lead("Sample Gamma Pty Ltd", domain="samplegamma.com.au", tier="A")
    deleted.deleted_at = NOW
    await add_all(session, freight, gone, alpha, beta_old, beta_new, deleted)
    session.add_all(
        [
            HubSpotWrite(
                app="lead_finder",
                subject=f"lead:{lead.id}",
                status="done",
                plan={},
                result={},
                finished_at=NOW - timedelta(days=2),
            )
            for lead in (freight, gone)
        ]
    )
    await session.commit()

    sent = await sent_leads(session, NOW - timedelta(days=31), NOW)
    assert [lead.hubspot_company_id for lead in sent] == ["301"]
    tracked = await tracked_leads(session)
    assert sorted((item.name, item.kind) for item in tracked) == [
        ("Sample Alpha Pty Ltd", "lead_a"),
        ("Sample Beta Pty Ltd", "lead_b"),  # its newest that isn't deleted
    ]


@db
async def test_ai_work_and_the_test_set_leave_deleted_runs_out(session: AsyncSession) -> None:
    finished = NOW - timedelta(minutes=5)
    kept = make_run(finished_at=finished)
    gone = make_run(finished_at=finished, deleted_at=NOW)
    tested = make_run(mode="testset")
    tested_gone = make_run(mode="testset", deleted_at=NOW)
    await add_all(session, kept, gone, tested, tested_gone)

    ask = WorkAsk(user_id=None, now=NOW, may=lambda _: True, app=FastAPI())
    assert [item.id for item in await my_runs(session, ask)] == [kept.id]
    page = await list_testset_runs(session)
    assert (page.total, [item.run_id for item in page.items]) == (1, [tested.id])


# --- The rules (integration) --------------------------------------------------------------------


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


@db
async def test_the_next_run_still_skips_a_deleted_leads_company(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    first = make_lf_manager(FakeClaude(scenario=sample_scenario()), embedder=FakeEmbedder())
    first_id = (await first.start(APP, "discovery", DISCOVERY)).id
    await wait_until_idle(first, timeout=60)
    async with session_factory() as session:
        leads = (await session.scalars(select(Lead).where(Lead.run_id == first_id))).all()
        assert len(leads) == 5
        # One was researched 40 days before the runs' day, and rejected on it: only the rejection
        # keeps it out. (The tests' runs start on RUN_DAY, so the sample news stays recent.)
        rejected = min(leads, key=lambda lead: lead.company_key)
        name = rejected.company
        day = datetime.combine(date.fromisoformat(RUN_DAY), datetime.min.time(), tzinfo=UTC)
        await session.execute(
            update(Lead)
            .where(Lead.id == rejected.id)
            .values(
                status="rejected",
                reject_reason="too_small",
                created_at=day - timedelta(days=40),
                updated_at=day + timedelta(hours=1),
            )
        )
        await session.commit()
        done = await recycle.delete_runs(session, [first_id], by=None, now=datetime.now(UTC))
    assert (done.runs, done.leads) == (1, 5)

    claude = FakeClaude(scenario=sample_scenario())
    second = make_lf_manager(claude, embedder=FakeEmbedder())
    run_id = (await second.start(APP, "discovery", DISCOVERY)).id
    await wait_until_idle(second, timeout=60)
    row = await run_row(session_factory, run_id)
    assert (row.status, row.counts["researched"]) == ("done", 0)
    skipped = {
        event["name"]: event["reason"]
        for event in of_type(await stored_json(session_factory, run_id), "company_skipped")
    }
    assert skipped[name] == f"already rejected on {RUN_DAY}, and nothing newer was found"
    fresh = [reason for company, reason in skipped.items() if company != name]
    assert len(fresh) == 4
    assert all(reason.startswith("researched 0 days ago") for reason in fresh)


# --- Over HTTP (integration) --------------------------------------------------------------------


@pytest.fixture
def app(session: AsyncSession) -> FastAPI:
    application = create_app()

    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session

    application.dependency_overrides[get_session] = test_session
    application.dependency_overrides[get_embedder] = FakeEmbedder
    application.dependency_overrides[settings_dependency] = lambda: Settings(_env_file=None)
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as test_client:
        yield test_client


@db
async def test_the_routes_delete_undo_and_restore_with_sign_in_off(
    app: FastAPI,
    client: httpx.AsyncClient,
    session: AsyncSession,
    make_lf_manager: MakeLeadFinderManager,
) -> None:
    app.state.run_manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())  # for Runs
    run = make_run()
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=run.id)
    sent = make_lead("Sample Freight", run_id=run.id, status="sent")
    await add_all(session, run, northwind, logistics, sent)
    leads = {"lead_ids": [str(northwind.id)]}

    done = await client.post(DELETE, json=leads)
    assert done.status_code == 200, done.text
    answer = done.json()
    assert (answer["deleted"], answer["in_hubspot"], answer["lead_ids"]) == (
        1,
        0,
        [str(northwind.id)],
    )
    moment = answer["deleted_at"]
    listed = (await client.get(f"{LF}/leads")).json()
    assert {row["company"] for row in listed["items"]} == {
        "Sample Logistics Pty Ltd",
        "Sample Freight",
    }
    every = await client.get(f"{LF}/leads", params={"include_deleted": True})
    marked = {row["company"]: row["deleted_at"] for row in every.json()["items"]}
    assert datetime.fromisoformat(marked["Northwind Advisory"]) == datetime.fromisoformat(moment)
    card = (await client.get(f"{LF}/leads/{northwind.id}")).json()
    assert datetime.fromisoformat(card["deleted_at"]) == datetime.fromisoformat(moment)

    undone = await client.post(UNDO, json={**leads, "deleted_at": moment})
    assert (undone.status_code, undone.json()) == (200, {"restored": 1})
    assert (await client.post(UNDO, json={**leads, "deleted_at": moment})).json() == {"restored": 0}
    assert (await client.post(DELETE, json=leads)).json()["deleted"] == 1
    restored = await client.post(RESTORE, json=leads)
    assert (restored.status_code, restored.json()) == (200, {"restored": 1})

    missing = await client.post(DELETE, json={"lead_ids": [str(uuid.uuid4())]})
    assert missing.status_code == 404
    assert missing.headers["content-type"].startswith("application/problem+json")
    assert (missing.json()["code"], missing.json()["detail"]) == (
        "lead_not_found",
        "One of these leads isn't there any more. Refresh the list and try again.",
    )
    too_many = await client.post(DELETE, json={"lead_ids": [str(uuid.uuid4()) for _ in range(101)]})
    assert too_many.status_code == 422

    runs = {"run_ids": [str(run.id)]}
    preview = await client.post(RUN_PREVIEW, json=runs)
    assert (preview.status_code, preview.json()) == (
        200,
        {
            "runs": 1,
            "runs_already_deleted": 0,
            "leads": 2,
            "leads_test": 0,
            "leads_in_hubspot": 1,
        },
    )
    deleted = await client.post(RUN_DELETE, json=runs)
    assert deleted.status_code == 200, deleted.text
    gone = deleted.json()
    assert (gone["runs"], gone["leads"], gone["run_ids"]) == (1, 2, [str(run.id)])
    listed_runs = await client.get(f"{API}/runs", params={"app": APP})
    assert listed_runs.json()["items"] == []
    shown_runs = await client.get(f"{API}/runs", params={"app": APP, "include_deleted": True})
    item = shown_runs.json()["items"][0]
    assert datetime.fromisoformat(item["deleted_at"]) == datetime.fromisoformat(gone["deleted_at"])
    assert item["deleted_by_name"] is None  # nobody was signed in
    back = await client.post(RUN_UNDO, json={**runs, "deleted_at": gone["deleted_at"]})
    assert (back.status_code, back.json()) == (200, {"runs": 1, "leads": 2})
    assert (await client.post(RUN_DELETE, json=runs)).json()["runs"] == 1
    again = await client.post(RUN_RESTORE, json=runs)
    assert (again.status_code, again.json()) == (200, {"runs": 1, "leads": 2})


@pytest.fixture
def world(session_factory: async_sessionmaker[AsyncSession]) -> World:
    made = build_world(session_factory)  # sign-in on
    made.app.dependency_overrides[get_embedder] = FakeEmbedder
    return made


async def make_person(world: World, login: str, role: str, features: list[str]) -> None:
    async with world.factory() as db_session:
        await admin.create_person(
            db_session,
            email=f"{login}@example.test",
            username=login,
            name=login.title(),
            role=role,
            features=features,
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


@db
async def test_who_may_delete_restore_and_see_deleted_items(
    world: World, make_lf_manager: MakeLeadFinderManager
) -> None:
    world.app.state.run_manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    await make_platform_admin(
        world, email="jo.sample@example.test", username="josample", name="Jo Sample"
    )
    await make_person(world, "looker", "viewer", list(ROLE_DEFAULT_FEATURES["viewer"]))
    await make_person(world, "rep", "staff", ["lead_finder.results"])
    await make_person(world, "caller", "staff", ["companies.call_logs"])
    await make_person(world, "lead", "admin", ["lead_finder.results"])
    run = make_run()
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    async with world.factory() as db_session:
        await add_all(db_session, run, northwind)
    leads = {"lead_ids": [str(northwind.id)]}
    runs = {"run_ids": [str(run.id)]}
    changes = [
        (DELETE, leads),
        (UNDO, {**leads, "deleted_at": NOW.isoformat()}),
        (RESTORE, leads),
        (RUN_PREVIEW, runs),
        (RUN_DELETE, runs),
        (RUN_UNDO, {**runs, "deleted_at": NOW.isoformat()}),
        (RUN_RESTORE, runs),
    ]
    shows = [
        f"{LF}/leads",
        f"{LF}/leads/facets",
        f"{LF}/leads/map",
        f"{LF}/leads/export",
        f"{LF}/leads/marks",
        f"{API}/runs",
    ]

    async with (
        world.browser() as viewer,
        world.browser() as rep,
        world.browser() as caller,
        world.browser() as boss,
    ):
        for browser, login in ((viewer, "looker"), (rep, "rep"), (caller, "caller")):
            assert (await sign_in(browser, login=login)).status_code == 200
        assert (await sign_in(boss, login="lead")).status_code == 200
        for path, body in changes:
            blocked = await viewer.post(path, json=body)
            assert blocked.status_code == 403, (path, blocked.text)
            assert blocked.json()["code"] == "viewer_read_only"
            denied = await caller.post(path, json=body)
            assert denied.status_code == 403, (path, denied.text)
            assert denied.json()["code"] == "feature_not_allowed"

        # A Staff user deletes and undoes, but neither restores nor sees the recycle bin
        done = await rep.post(RUN_DELETE, json=runs)
        assert done.status_code == 200, done.text
        for path, body in ((RESTORE, leads), (RUN_RESTORE, runs)):
            refused = await rep.post(path, json=body)
            assert refused.status_code == 403, (path, refused.text)
            problem = refused.json()
            assert (problem["code"], problem["title"], problem["detail"]) == (
                "admin_only",
                "Admins only",
                "Only an Admin can do this.",
            )
        for path in shows:
            refused = await rep.get(path, params={"include_deleted": True})
            assert refused.status_code == 403, (path, refused.text)
            problem = refused.json()
            assert (problem["code"], problem["detail"]) == (
                "admin_only",
                "Only an Admin can see deleted items.",
            )
            assert (await rep.get(path)).status_code == 200, path

        # An admin sees them, with who deleted the run, and restores them
        for path in shows:
            assert (await boss.get(path, params={"include_deleted": True})).status_code == 200
        listed = await boss.get(f"{API}/runs", params={"app": APP, "include_deleted": True})
        assert [(item["id"], item["deleted_by_name"]) for item in listed.json()["items"]] == [
            (str(run.id), "Rep")
        ]
        leads_shown = await boss.get(f"{LF}/leads", params={"include_deleted": True})
        assert [row["id"] for row in leads_shown.json()["items"]] == [str(northwind.id)]
        back = await boss.post(RUN_RESTORE, json=runs)
        assert (back.status_code, back.json()) == (200, {"runs": 1, "leads": 1})

    shown_run = await reads.get_run(world.factory, run.id)
    assert (shown_run.deleted_at, shown_run.deleted_by_name) == (None, None)
