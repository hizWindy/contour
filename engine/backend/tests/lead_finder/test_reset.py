"""Reset, its Undo and Restore (PLAN-V34 T1-2): an old test run's companies can be researched again.

- The rule (fast): with the old leads reset, the replay check (PLAN-V27 choice 27) keeps at least
  as many new companies, and a rejected company stays out. The request takes 1 to 50 runs.
- The service (integration): only untouched leads (status new, not test leads) become test leads;
  watched, rejected and sent leads stay, and the preview's numbers are the Reset's. Undo puts every
  lead back. Restore brings back exactly the reset's leads, skips a company with a newer lead and
  says how many it skipped. An unknown run or one still going changes nothing.
- Fresh notes (integration, choice 2): research after a reset reads no old note, and the next run
  (with the fake Claude) researches the reset companies again and saves discovery's signals again.
- Over HTTP (integration): the four routes with sign-in off, the reset leads with "Show reset
  leads", a Viewer's 403, and the run saying who reset it.

Made-up names only: Northwind Advisory, Sample Logistics Pty Ltd, Jo Sample. No Claude (the fake),
and the memory model is `FakeEmbedder`.
"""

import uuid
from collections import Counter
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import replace
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import reset as resets
from apps.lead_finder.research import (
    ResearchRequest,
    known_note_urls,
    newest_reset,
    research_company,
)
from apps.lead_finder.rules import load_rules
from apps.lead_finder.schemas import ResetBack, ResetPreview, ResetUndo, RunPick
from apps.lead_finder.steps.choose import ExistingLead
from apps.lead_finder.steps.merge import Merged
from apps.lead_finder.tables import Lead, company_key
from core.api.app import create_app
from core.api.deps import settings_dependency
from core.api.errors import Problem
from core.auth import admin
from core.auth.features import ROLE_DEFAULT_FEATURES
from core.config import Settings
from core.db.engine import get_session
from core.memory.embedder import get_embedder
from core.memory.models import MemoryItem
from core.runs import reads
from core.runs.models import Run
from tests.core.auth_world import FAST, GOOD, World, build_world, make_platform_admin, sign_in
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, lf_settings
from tests.lead_finder.factories import FakeEmbedder, add_all, make_lead, make_run, vector
from tests.lead_finder.samples import FakeClaude, sample_scenario
from tests.lead_finder.test_quiet import TODAY as REPLAY_DAY
from tests.lead_finder.test_quiet import _not_in_hubspot, _replay_set, choose

db = pytest.mark.integration
LF = "/api/v1/lead-finder"
PREVIEW, RESET, UNDO, RESTORE = (
    f"{LF}/runs/reset/preview",
    f"{LF}/runs/reset",
    f"{LF}/runs/reset/undo",
    f"{LF}/runs/reset/restore",
)
NOW = datetime(2026, 12, 6, 9, 0, tzinfo=UTC)
TODAY = date(2026, 10, 26)
NORTHWIND = ResearchRequest(company="Northwind Advisory", city="Perth")
DISCOVERY = {  # the sample world's 5 companies, found in one sweep (as in test_runs.py)
    "cities": ["Melbourne", "Adelaide", "Perth"],
    "triggers": ["lease_ending", "merger_or_takeover", "fast_growth"],
    "since_days": 30,
    "target_companies": 5,
}
NOTHING_BACK = ResetBack(runs=0, restored=0, stayed_test=0)


# --- The rule (fast) ----------------------------------------------------------------------------


def old_lead(company: Merged, status: str = "new") -> ExistingLead:
    """A lead the last run saved two days before the replay's day."""
    made = datetime.combine(REPLAY_DAY - timedelta(days=2), time(9), tzinfo=UTC)
    return ExistingLead(company_key=company.key, status=status, created_at=made, updated_at=made)


def after_a_reset(leads: list[ExistingLead]) -> list[ExistingLead]:
    """What a Reset does to them: the untouched ones become test leads."""
    return [
        replace(lead, is_test=True) if lead.status == "new" and not lead.is_test else lead
        for lead in leads
    ]


def old_run() -> tuple[list[Merged], Any, Any, list[ExistingLead]]:
    """The replay set, where the last run found 9 of the new companies: 8 untouched, 1 rejected."""
    companies, matches, activity = _replay_set()
    new = [c for c in companies if matches[c.key].status in ("new", "possible_match")]
    leads = [old_lead(c) for c in new[:8]] + [old_lead(new[8], "rejected")]
    return companies, matches, activity, leads


@pytest.mark.parametrize("limit", [10, 20, 25, 50, 100])
def test_the_replay_check_keeps_at_least_as_many_new_companies_after_a_reset(limit: int) -> None:
    companies, matches, activity, leads = old_run()
    before = choose(companies, matches, activity, limit=limit, leads=leads)
    after = choose(companies, matches, activity, limit=limit, leads=after_a_reset(leads))
    assert _not_in_hubspot(after, matches) >= _not_in_hubspot(before, matches)
    # And as many as the replay check without old leads, but for the rejected one
    without = choose(companies, matches, activity, limit=limit)
    assert _not_in_hubspot(after, matches) >= min(_not_in_hubspot(without, matches), 22)


def test_a_reset_lets_the_untouched_companies_back_and_keeps_the_rejected_one_out() -> None:
    companies, matches, activity, leads = old_run()
    before = {c.key for c in choose(companies, matches, activity, limit=100, leads=leads).chosen}
    reset = after_a_reset(leads)
    after = {c.key for c in choose(companies, matches, activity, limit=100, leads=reset).chosen}
    untouched = {lead.company_key for lead in leads if lead.status == "new"}
    rejected = {lead.company_key for lead in leads if lead.status == "rejected"}
    assert untouched.isdisjoint(before) and untouched <= after
    assert rejected.isdisjoint(after)


def test_a_pick_takes_1_to_50_runs_and_an_id_given_twice_counts_once() -> None:
    one = uuid.uuid4()
    assert RunPick.model_validate({"run_ids": [str(one), str(one)]}).run_ids == [one]
    wrongs: list[dict[str, list[str]]] = [
        {"run_ids": []},
        {"run_ids": [str(uuid.uuid4()) for _ in range(51)]},
        {"run_ids": [str(one)], "lead_ids": [str(one)]},
    ]
    for wrong in wrongs:
        with pytest.raises(ValidationError):
            RunPick.model_validate(wrong)
    # An Undo names its Reset's moment, with the time zone the answer gave
    undo = {"run_ids": [str(one)], "reset_at": "2026-12-06T09:00:00.123456Z"}
    assert ResetUndo.model_validate(undo).reset_at == NOW.replace(microsecond=123456)
    with pytest.raises(ValidationError):
        ResetUndo.model_validate({**undo, "reset_at": "2026-12-06T09:00:00"})


# --- The service (integration) ------------------------------------------------------------------


async def lead_states(session: AsyncSession) -> dict[uuid.UUID, tuple[bool, datetime | None, str]]:
    """Each lead: (is_test, reset_at, status), read from the table."""
    rows = await session.execute(select(Lead.id, Lead.is_test, Lead.reset_at, Lead.status))
    return {lead_id: (is_test, at, status) for lead_id, is_test, at, status in rows.all()}


async def changed_at(session: AsyncSession) -> dict[uuid.UUID, datetime]:
    rows = await session.execute(select(Lead.id, Lead.updated_at))
    return {lead_id: at for lead_id, at in rows.all()}


async def run_marks(
    session: AsyncSession, run_id: uuid.UUID
) -> tuple[datetime | None, uuid.UUID | None]:
    row = (await session.execute(select(Run.reset_at, Run.reset_by).where(Run.id == run_id))).one()
    return row.reset_at, row.reset_by


@db
async def test_a_reset_changes_only_untouched_leads_and_the_preview_says_so(
    session: AsyncSession,
) -> None:
    run, other = make_run(), make_run()
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=run.id)
    sent = make_lead("Sample Freight", run_id=run.id, status="sent")
    rejected = make_lead("Sample Legal", run_id=run.id, status="rejected", reject_reason="other")
    watched = make_lead("Sample Health", run_id=run.id, status="watching")
    tested = make_lead("Sample Mining", run_id=run.id, is_test=True)
    elsewhere = make_lead("Northwind Advisory", run_id=other.id)  # another run's: untouched
    await add_all(session, run, other, northwind, logistics, sent, rejected, watched, tested)
    await add_all(session, elsewhere)
    before, changed = await lead_states(session), await changed_at(session)

    shown = await resets.preview(session, [run.id], Decimal("2.50"))
    assert shown == ResetPreview(
        runs=1,
        runs_already_reset=0,
        leads_reset=2,
        leads_kept=3,
        kept_in_hubspot=1,
        kept_rejected=1,
        kept_watched=1,
        already_test=1,
        research_cap_usd=Decimal("2.50"),
    )
    assert await lead_states(session) == before  # a preview changes nothing

    done = await resets.reset(session, [run.id], by=None, now=NOW)
    assert done.model_dump(exclude={"reset_at", "run_ids"}) == shown.model_dump(
        exclude={"research_cap_usd"}
    )
    assert (done.reset_at, done.run_ids) == (NOW, [run.id])
    after = await lead_states(session)
    assert after[northwind.id] == after[logistics.id] == (True, NOW, "new")
    for lead in (sent, rejected, watched, tested, elsewhere):
        assert after[lead.id] == before[lead.id], lead.company
    assert await changed_at(session) == changed  # the decision dates the rules read
    assert await run_marks(session, run.id) == (NOW, None)
    assert await run_marks(session, other.id) == (None, None)

    # A second Reset leaves the run alone: it says so, and nothing changes
    again = await resets.reset(session, [run.id], by=None, now=NOW + timedelta(hours=1))
    assert (again.runs, again.runs_already_reset, again.leads_reset, again.reset_at) == (
        0,
        1,
        0,
        None,
    )
    assert await lead_states(session) == after
    assert await run_marks(session, run.id) == (NOW, None)


@db
async def test_restore_brings_back_the_resets_leads_but_one_whose_company_has_a_newer_lead(
    session: AsyncSession,
) -> None:
    run = make_run()
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=run.id)
    health = make_lead("Sample Health", run_id=run.id)
    rejected = make_lead("Sample Legal", run_id=run.id, status="rejected")
    await add_all(session, run, northwind, logistics, health, rejected)
    assert (await resets.reset(session, [run.id], by=None, now=NOW)).leads_reset == 3
    # Since then a run researched Northwind again (a real lead), and a test set run researched
    # Sample Health (a test lead, which never counts).
    later, testset = make_run(), make_run(mode="testset")
    again = make_lead("Northwind Advisory", run_id=later.id)
    tested = make_lead("Sample Health", run_id=testset.id, is_test=True)
    await add_all(session, later, testset, again, tested)
    changed = await changed_at(session)

    assert await resets.restore(session, [run.id]) == ResetBack(runs=1, restored=2, stayed_test=1)
    states = await lead_states(session)
    assert states[logistics.id] == states[health.id] == (False, None, "new")
    assert states[northwind.id] == (True, NOW, "new")  # it stays a test lead, still marked
    assert states[rejected.id] == (False, None, "rejected")
    assert (states[again.id][0], states[tested.id][0]) == (False, True)
    assert await run_marks(session, run.id) == (None, None)
    assert await changed_at(session) == changed
    # It isn't reset now, so a second Restore leaves it alone
    assert await resets.restore(session, [run.id]) == NOTHING_BACK


@db
async def test_restoring_two_runs_that_found_one_company_brings_back_only_the_newer(
    session: AsyncSession,
) -> None:
    first, second = make_run(), make_run()
    older = make_lead("Northwind Advisory", run_id=first.id)
    newer = make_lead("Northwind Advisory", run_id=second.id)
    await add_all(session, first, second, older, newer)
    await resets.reset(session, [first.id, second.id], by=None, now=NOW)

    back = await resets.restore(session, [second.id, first.id])
    assert back == ResetBack(runs=2, restored=1, stayed_test=1)
    states = await lead_states(session)
    assert (states[newer.id][0], states[older.id][0]) == (False, True)


@db
async def test_undo_puts_back_every_lead_of_that_reset_and_only_of_that_reset(
    session: AsyncSession,
) -> None:
    first, second = make_run(), make_run()
    northwind = make_lead("Northwind Advisory", run_id=first.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=second.id)
    await add_all(session, first, second, northwind, logistics)
    earlier = NOW - timedelta(hours=1)
    await resets.reset(session, [second.id], by=None, now=earlier)
    done = await resets.reset(session, [first.id, second.id], by=None, now=NOW)
    assert (done.run_ids, done.runs_already_reset, done.leads_reset) == ([first.id], 1, 1)
    await add_all(session, make_lead("Northwind Advisory"))  # a newer research: Undo still undoes

    assert await resets.undo(session, [first.id, second.id], NOW, who=None, now=NOW) == ResetBack(
        runs=1, restored=1, stayed_test=0
    )
    states = await lead_states(session)
    assert states[northwind.id] == (False, None, "new")
    assert states[logistics.id] == (True, earlier, "new")  # the earlier reset stays
    assert await run_marks(session, first.id) == (None, None)
    assert await run_marks(session, second.id) == (earlier, None)
    assert (
        await resets.undo(session, [first.id], NOW, who=None, now=NOW) == NOTHING_BACK
    )  # a second click


@db
async def test_an_unknown_run_or_one_still_going_changes_nothing(session: AsyncSession) -> None:
    done, going, queued = make_run(), make_run(status="running"), make_run(status="queued")
    elsewhere = make_run(app="companies")  # another project's run
    northwind = make_lead("Northwind Advisory", run_id=done.id)
    done_id, lead_id = done.id, northwind.id  # a rollback below forgets the rows' values
    await add_all(session, done, going, queued, elsewhere, northwind)
    calls: list[Callable[[list[uuid.UUID]], Awaitable[object]]] = [
        lambda ids: resets.preview(session, ids, Decimal("2.50")),
        lambda ids: resets.reset(session, ids, by=None, now=NOW),
        lambda ids: resets.undo(session, ids, NOW, who=None, now=NOW),
        lambda ids: resets.restore(session, ids),
    ]
    cases = [
        ([done.id, uuid.uuid4()], 404, "run_not_found"),
        ([done.id, elsewhere.id], 404, "run_not_found"),
        ([done.id, going.id], 409, "run_going"),
        ([queued.id], 409, "run_going"),
    ]
    for ids, status, code in cases:
        for call in calls:
            with pytest.raises(Problem) as caught:
                await call(ids)
            await session.rollback()
            assert (caught.value.status, caught.value.code) == (status, code)
    assert (await lead_states(session))[lead_id] == (False, None, "new")
    assert await run_marks(session, done_id) == (None, None)


# --- Fresh notes (integration, choice 2) --------------------------------------------------------


async def research(session: AsyncSession, claude: FakeClaude, embedder: FakeEmbedder) -> Any:
    return await research_company(
        session, embedder, claude, load_rules(), lf_settings(), NORTHWIND, TODAY
    )


EVERY_ANGLE = [
    "extract",
    "extract:extras",
    "search:dampeners",
    "search:money",
    "search:people",
    "search:property",
]


@db
async def test_after_a_reset_the_research_reads_no_old_note(session: AsyncSession) -> None:
    embedder = FakeEmbedder()
    first = await research(session, FakeClaude(), embedder)
    await session.execute(
        update(Lead).where(Lead.id == first.id).values(is_test=True, reset_at=datetime.now(UTC))
    )
    await session.commit()

    claude = FakeClaude()
    second = await research(session, claude, embedder)
    assert sorted(claude.calls) == EVERY_ANGLE  # as a first research: memory covered nothing
    assert second.research.angles_from_memory == []
    # Its own notes count as before: the next research reuses them, with no search
    third = FakeClaude()
    await research(session, third, embedder)
    assert third.calls == ["extract", "extract:extras"]


@db
async def test_only_a_reset_newest_lead_starts_the_notes_afresh(session: AsyncSession) -> None:
    key = company_key("Northwind Advisory")

    def note(url: str, saved: datetime) -> MemoryItem:
        return MemoryItem(
            app="lead_finder",
            kind="source_note",
            subject="Northwind Advisory",
            content="Northwind Advisory signed a lease.",
            url=url,
            embedding=vector(1.0),
            created_at=saved,
        )

    old, new = "https://news.example.com/old", "https://news.example.com/new"
    reset = make_lead("Northwind Advisory", is_test=True, reset_at=NOW)
    testset = make_lead("Northwind Advisory", is_test=True)  # newer, but a test set's
    earlier, later = NOW - timedelta(days=1), NOW + timedelta(minutes=5)
    await add_all(session, note(old, earlier), note(new, later), reset, testset)
    assert await newest_reset(session, key) == NOW
    assert await known_note_urls(session, "northwind advisory", since=NOW) == {new}
    assert await known_note_urls(session, "Northwind Advisory") == {old, new}
    await add_all(session, make_lead("Northwind Advisory"))  # researched again since: real
    assert await newest_reset(session, key) is None


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


def searches(claude: FakeClaude) -> Counter[str]:
    return Counter(call for call in claude.calls if call.startswith("search:"))


@db
async def test_after_a_reset_the_next_run_researches_its_companies_again_afresh(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    first_claude = FakeClaude(scenario=sample_scenario())
    first = make_lf_manager(first_claude, embedder=FakeEmbedder())
    first_id = (await first.start(APP, "discovery", DISCOVERY)).id
    await wait_until_idle(first, timeout=60)
    assert (await run_row(session_factory, first_id)).counts["researched"] == 5
    async with session_factory() as session:
        done = await resets.reset(session, [first_id], by=None, now=datetime.now(UTC))
    assert done.leads_reset == 5

    claude = FakeClaude(scenario=sample_scenario())
    second = make_lf_manager(claude, embedder=FakeEmbedder())
    run_id = (await second.start(APP, "discovery", DISCOVERY)).id
    await wait_until_idle(second, timeout=60)
    row = await run_row(session_factory, run_id)
    assert (row.status, row.counts["chosen"], row.counts["researched"]) == ("done", 5, 5)
    skipped = of_type(await stored_json(session_factory, run_id), "company_skipped")
    assert not [event for event in skipped if "researched" in event["reason"]]
    # Every company was searched from every angle again: no old note covered one
    assert searches(first_claude)["search:property"] == 5
    assert searches(claude) == searches(first_claude)
    async with session_factory() as session:
        notes = (
            await session.scalars(select(MemoryItem).where(MemoryItem.kind == "source_note"))
        ).all()
        leads = (await session.execute(select(Lead.run_id, Lead.is_test, Lead.reset_at))).all()
    noted = {
        note.subject
        for note in notes
        if note.meta.get("origin") == "discovery" and note.meta.get("run_id") == str(run_id)
    }
    assert len(noted) == 5  # discovery's signals are notes again, this run's
    old = {(lead.is_test, lead.reset_at is not None) for lead in leads if lead.run_id == first_id}
    assert old == {(True, True)}
    assert {lead.is_test for lead in leads if lead.run_id == run_id} == {False}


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
async def test_the_routes_preview_reset_undo_and_restore_with_sign_in_off(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    run = make_run()
    northwind = make_lead("Northwind Advisory", run_id=run.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=run.id)
    sent = make_lead("Sample Freight", run_id=run.id, status="sent")
    await add_all(session, run, northwind, logistics, sent)
    picked = {"run_ids": [str(run.id)]}

    shown = await client.post(PREVIEW, json=picked)
    assert shown.status_code == 200, shown.text
    assert shown.json() == {
        "runs": 1,
        "runs_already_reset": 0,
        "leads_reset": 2,
        "leads_kept": 1,
        "kept_in_hubspot": 1,
        "kept_rejected": 0,
        "kept_watched": 0,
        "already_test": 0,
        "research_cap_usd": "2.50",  # the company cap in the settings
    }
    done = await client.post(RESET, json=picked)
    assert done.status_code == 200, done.text
    answer = done.json()
    assert (answer["leads_reset"], answer["run_ids"]) == (2, [str(run.id)])
    moment = answer["reset_at"]
    assert moment is not None

    # A run's page hides them, and "Show reset leads" (include_tests) shows them, marked
    shown_rows = await client.get(f"{LF}/leads", params={"run_id": str(run.id)})
    assert [row["company"] for row in shown_rows.json()["items"]] == ["Sample Freight"]
    every = await client.get(f"{LF}/leads", params={"run_id": str(run.id), "include_tests": True})
    marked = {row["company"]: row["reset_at"] for row in every.json()["items"]}
    assert set(marked) == {"Northwind Advisory", "Sample Logistics Pty Ltd", "Sample Freight"}
    assert marked["Sample Freight"] is None
    assert datetime.fromisoformat(marked["Northwind Advisory"]) == datetime.fromisoformat(moment)
    card = (await client.get(f"{LF}/leads/{northwind.id}")).json()
    assert card["is_test"] is True and datetime.fromisoformat(card["reset_at"]) == (
        datetime.fromisoformat(moment)
    )

    undone = await client.post(UNDO, json={**picked, "reset_at": moment})
    assert undone.status_code == 200, undone.text
    assert undone.json() == {"runs": 1, "restored": 2, "stayed_test": 0}
    assert (await client.post(UNDO, json={**picked, "reset_at": moment})).json()["runs"] == 0

    assert (await client.post(RESET, json=picked)).json()["leads_reset"] == 2
    restored = await client.post(RESTORE, json=picked)
    assert restored.status_code == 200, restored.text
    assert restored.json() == {"runs": 1, "restored": 2, "stayed_test": 0}

    missing = await client.post(RESET, json={"run_ids": [str(run.id), str(uuid.uuid4())]})
    assert missing.status_code == 404
    assert missing.headers["content-type"].startswith("application/problem+json")
    problem = missing.json()
    assert (problem["code"], problem["title"]) == ("run_not_found", "Run not found")
    assert problem["detail"] == (
        "One of these runs isn't there any more. Refresh the runs and try again."
    )
    too_many = await client.post(RESET, json={"run_ids": [str(uuid.uuid4()) for _ in range(51)]})
    assert too_many.status_code == 422


@db
async def test_the_runs_list_counts_reset_runs_and_lists_them_alone(
    app: FastAPI,
    client: httpx.AsyncClient,
    session: AsyncSession,
    make_lf_manager: MakeLeadFinderManager,
) -> None:
    """The Runs page's Reset tab: `reset_total` is its badge, and `reset_only` its list."""
    app.state.run_manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    kept, reset = make_run(), make_run()
    await add_all(session, kept, reset, make_lead("Northwind Advisory", run_id=reset.id))
    assert (await client.post(RESET, json={"run_ids": [str(reset.id)]})).status_code == 200

    every = (await client.get("/api/v1/runs", params={"app": APP})).json()
    assert (every["total"], every["reset_total"]) == (2, 1)
    alone = (await client.get("/api/v1/runs", params={"app": APP, "reset_only": True})).json()
    assert (alone["total"], alone["reset_total"]) == (1, 1)
    assert [item["id"] for item in alone["items"]] == [str(reset.id)]

    assert (await client.post(RESTORE, json={"run_ids": [str(reset.id)]})).status_code == 200
    after = (await client.get("/api/v1/runs", params={"app": APP, "reset_only": True})).json()
    assert (after["total"], after["reset_total"], after["items"]) == (0, 0, [])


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
async def test_a_viewer_cannot_reset_and_the_run_says_who_did(world: World) -> None:
    await make_platform_admin(
        world, email="jo.sample@example.test", username="josample", name="Jo Sample"
    )
    await make_person(world, "looker", "viewer", list(ROLE_DEFAULT_FEATURES["viewer"]))
    await make_person(world, "rep", "staff", ["lead_finder.results"])
    await make_person(world, "caller", "staff", ["companies.call_logs"])
    run = make_run()
    async with world.factory() as db_session:
        await add_all(db_session, run, make_lead("Northwind Advisory", run_id=run.id))
    picked = {"run_ids": [str(run.id)]}
    sent = [
        (PREVIEW, picked),
        (RESET, picked),
        (UNDO, {**picked, "reset_at": NOW.isoformat()}),
        (RESTORE, picked),
    ]

    async with world.browser() as viewer, world.browser() as rep, world.browser() as caller:
        for browser, login in ((viewer, "looker"), (rep, "rep"), (caller, "caller")):
            assert (await sign_in(browser, login=login)).status_code == 200
        for path, body in sent:
            blocked = await viewer.post(path, json=body)
            assert blocked.status_code == 403, (path, blocked.text)
            problem = blocked.json()
            assert (problem["code"], problem["title"]) == ("viewer_read_only", "View only")
            assert problem["detail"] == (
                "Viewers can look but not change things. Ask Jo Sample if you need more."
            )
            denied = await caller.post(path, json=body)
            assert denied.status_code == 403, (path, denied.text)
            assert denied.json()["code"] == "feature_not_allowed"
        assert (await reads.get_run(world.factory, run.id)).reset_at is None

        done = await rep.post(RESET, json=picked)
        assert done.status_code == 200, done.text

    shown = await reads.get_run(world.factory, run.id)
    assert (shown.reset_at, shown.reset_by_name) == (world.clock.now, "Rep")
    page = await reads.list_runs(world.factory, app=APP)
    assert [(item.id, item.reset_by_name) for item in page.items] == [(run.id, "Rep")]
