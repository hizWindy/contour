"""Would call and Wouldn't call (PLAN-V29 T1-4): the mark, its reason and the counts.

- The patch rules (fast): Wouldn't call takes one reason of the list, or none; a reason beside any
  other mark is refused, and so is a word that isn't in the list; Would call or no mark clears the
  reason; the memory line says the card's words.
- The counts (fast): every reason, most used first, and the parts add up.
- Over HTTP (integration): a mark with each reason, set the way the card and a Results row set it,
  and seen on the row; the refusals change nothing; clearing a mark clears its reason; the counts
  on Results with its filters, and on one run.
- Who may: a Viewer reads the counts but can't mark (403 `viewer_read_only`); Staff with the
  results tick can mark; without the tick, neither.
- Migration 0031 runs up and down, and the table itself refuses a reason that doesn't belong.

Made-up names only: Northwind and the Sample companies. No Claude: the memory model is
`FakeEmbedder`.
"""

import importlib
import uuid
from collections.abc import AsyncIterator, Iterator
from typing import Any, get_args

import httpx
import psycopg
import pytest
from alembic import command
from fastapi import FastAPI
from psycopg import sql
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.lead_store import LeadState, apply_patch, count_marks, outcome_text
from apps.lead_finder.rules import PAST_STAGE_ID, load_rules
from apps.lead_finder.schemas import (
    REJECT_REASON_LABELS,
    USEFUL_REASON_LABELS,
    LeadPatch,
    UsefulReason,
)
from apps.lead_finder.tables import REJECT_REASONS, USEFUL_REASONS, Lead
from core.api.app import create_app
from core.api.errors import Problem
from core.auth import admin
from core.auth.features import ROLE_DEFAULT_FEATURES
from core.config import get_settings
from core.db.engine import get_session
from core.memory.embedder import get_embedder
from core.memory.models import MemoryItem
from tests.conftest import alembic_config, server_conninfo
from tests.core.auth_world import FAST, GOOD, World, build_world, make_platform_admin, sign_in
from tests.lead_finder.factories import FakeEmbedder, add_all, make_lead, make_run

db = pytest.mark.integration
BASE = "/api/v1/lead-finder/leads"
MARKS = f"{BASE}/marks"
EVERY_TIER = ["A", "B", "C", "discard", "none"]  # what the run page lists (PLAN-V20 S4)
MIGRATION = "0031_v29_lead_marks"
BEFORE = "0030_v28_live_voice"
NOT_HERE = "A reason goes with Wouldn't call only. Mark the lead Wouldn't call to give one."

NEW = LeadState(status="new", reject_reason=None, note=None, useful=None)
WOULD = LeadState(status="new", reject_reason=None, note=None, useful=True)
WOULD_NOT = LeadState(
    status="watching", reject_reason=None, note="kept", useful=False, useful_reason="competitor"
)


def patch(**given: Any) -> LeadPatch:
    return LeadPatch.model_validate(given)


def refused(current: LeadState, body: LeadPatch) -> Problem:
    with pytest.raises(Problem) as caught:
        apply_patch(current, body)
    return caught.value


# --- The reasons (fast) -------------------------------------------------------------------------


def test_the_reasons_are_the_reject_reasons_plus_two_with_other_last() -> None:
    before_other = tuple(reason for reason in REJECT_REASONS if reason != "other")
    assert (*before_other, "past_stage", "competitor", "other") == USEFUL_REASONS
    assert get_args(UsefulReason) == USEFUL_REASONS  # the API's list is the table's
    assert tuple(USEFUL_REASON_LABELS) == USEFUL_REASONS
    assert USEFUL_REASON_LABELS["past_stage"] == "Past the lead stage"
    assert USEFUL_REASON_LABELS["competitor"] == "A competitor"
    for reason in REJECT_REASONS:  # the shared reasons say the same words as Reject
        assert USEFUL_REASON_LABELS[reason] == REJECT_REASON_LABELS[reason]
    # The two new ones are the ids of PLAN-V29 T1-1's and T1-2's exclusions, so a mark can be read
    # beside the rule that should have caught the lead.
    assert PAST_STAGE_ID == "past_stage"
    assert "competitor" in {rule.id for rule in load_rules().criteria.exclusions}
    frozen = importlib.import_module(f"core.db.migrations.versions.{MIGRATION}")
    assert frozen.REASONS == USEFUL_REASONS  # the table's check holds the same list


# --- The patch rules (fast) ---------------------------------------------------------------------


@pytest.mark.parametrize("reason", USEFUL_REASONS)
def test_wouldnt_call_takes_each_reason(reason: str) -> None:
    done = apply_patch(NEW, patch(useful=False, useful_reason=reason))
    assert (done.useful, done.useful_reason) == (False, reason)
    # A reason alone changes the reason of a lead already marked Wouldn't call.
    changed = apply_patch(WOULD_NOT, patch(useful_reason=reason))
    assert (changed.useful, changed.useful_reason, changed.status) == (False, reason, "watching")


def test_wouldnt_call_may_come_without_a_reason() -> None:
    """The older Not useful marks have none, and the Undo button must put them back as they were."""
    assert apply_patch(NEW, patch(useful=False)).useful_reason is None
    undone = apply_patch(WOULD, patch(useful=False, useful_reason=None))
    assert (undone.useful, undone.useful_reason) == (False, None)


@pytest.mark.parametrize(
    ("current", "body"),
    [
        (NEW, {"useful_reason": "competitor"}),  # no mark
        (NEW, {"useful": None, "useful_reason": "competitor"}),
        (NEW, {"useful": True, "useful_reason": "too_small"}),  # beside Would call
        (WOULD, {"useful_reason": "past_stage"}),
        (WOULD_NOT, {"useful": True, "useful_reason": "competitor"}),
        (WOULD_NOT, {"useful": None, "useful_reason": "competitor"}),
    ],
)
def test_a_reason_beside_any_other_mark_is_refused(
    current: LeadState, body: dict[str, Any]
) -> None:
    problem = refused(current, patch(**body))
    assert (problem.status, problem.title) == (422, "Some fields need a fix")
    assert problem.extra["errors"] == [{"field": "body.useful_reason", "message": NOT_HERE}]


@pytest.mark.parametrize("word", ["Too small", "A competitor", "maybe", "", "past stage"])
def test_a_word_that_is_not_in_the_list_is_refused(word: str) -> None:
    with pytest.raises(ValidationError) as caught:
        patch(useful=False, useful_reason=word)
    assert caught.value.errors()[0]["loc"] == ("useful_reason",)  # the API says body.useful_reason


def test_clearing_or_changing_the_mark_clears_its_reason() -> None:
    assert apply_patch(WOULD_NOT, patch(useful=None)).useful_reason is None
    would = apply_patch(WOULD_NOT, patch(useful=True))
    assert (would.useful, would.useful_reason) == (True, None)
    no_reason = apply_patch(WOULD_NOT, patch(useful_reason=None))
    assert (no_reason.useful, no_reason.useful_reason) == (False, None)
    # Left out while the lead stays Wouldn't call, the saved reason stays.
    for body in ({}, {"useful": False}, {"note": "Call in March"}, {"status": "new"}):
        assert apply_patch(WOULD_NOT, patch(**body)).useful_reason == "competitor", body
    # Rejecting leaves the mark and its reason alone: they are two different things.
    rejected = apply_patch(WOULD_NOT, patch(status="rejected", reject_reason="too_small"))
    assert (rejected.status, rejected.useful, rejected.useful_reason) == (
        "rejected",
        False,
        "competitor",
    )


def test_the_memory_line_says_the_marks_words_and_its_reason() -> None:
    lead = make_lead("Northwind", city="Perth", industry="Software")
    assert outcome_text(lead, WOULD, "useful") == "Would call: Northwind (Perth, Software)."
    assert outcome_text(lead, WOULD_NOT, "not_useful") == (
        "Wouldn't call: Northwind (Perth, Software). Why not: A competitor."
    )
    no_reason = LeadState("new", None, None, False)
    assert outcome_text(lead, no_reason, "not_useful") == (
        "Wouldn't call: Northwind (Perth, Software)."
    )
    rejected = LeadState("rejected", "bad_timing", "my note", False, useful_reason="past_stage")
    assert outcome_text(lead, rejected, "rejected") == (
        "Rejected lead: Northwind (Perth, Software). Reason: Bad timing. "
        "Marked Wouldn't call: Past the lead stage."
    )
    kept = LeadState("rejected", "bad_timing", None, True)
    assert outcome_text(lead, kept, "rejected").endswith("Marked Would call.")


# --- The counts (fast) --------------------------------------------------------------------------


def test_the_counts_list_every_reason_most_used_first_and_add_up() -> None:
    counts = count_marks(
        [
            (True, None, 12),
            (False, "competitor", 2),
            (False, "past_stage", 1),
            (False, "too_small", 1),
            (False, None, 1),  # an older Not useful mark
            (None, None, 13),
        ]
    )
    assert (counts.total, counts.would_call, counts.would_not_call, counts.not_marked) == (
        30,
        12,
        5,
        13,
    )
    assert counts.no_reason == 1
    assert [(item.reason, item.count) for item in counts.reasons] == [
        ("competitor", 2),
        ("too_small", 1),  # a tie keeps the list's order
        ("past_stage", 1),
        ("wrong_industry", 0),
        ("already_talking", 0),
        ("bad_timing", 0),
        ("not_a_real_sign", 0),
        ("other", 0),
    ]
    assert counts.reasons[0].label == "A competitor"
    assert sum(item.count for item in counts.reasons) + counts.no_reason == counts.would_not_call


def test_no_leads_count_zero_with_every_reason_listed() -> None:
    counts = count_marks([])
    assert (counts.total, counts.would_call, counts.would_not_call, counts.not_marked) == (0,) * 4
    assert [item.reason for item in counts.reasons] == list(USEFUL_REASONS)
    assert counts.no_reason == 0


def test_the_contract_lists_the_reason_and_the_counts() -> None:
    schemas = create_app().openapi()["components"]["schemas"]
    patch_reason = schemas["LeadPatch"]["properties"]["useful_reason"]
    assert next(part for part in patch_reason["anyOf"] if "enum" in part)["enum"] == list(
        USEFUL_REASONS
    )
    assert "useful_reason" not in schemas["LeadPatch"].get("required", [])
    # An answer always has it, but the website's older test cards may leave it out.
    for name in ("LeadRow", "LeadDetail"):
        assert "useful_reason" in schemas[name]["properties"], name
        assert "useful_reason" not in schemas[name]["required"], name
    counts = schemas["LeadMarkCounts"]
    assert (
        set(counts["required"])
        == set(counts["properties"])
        == {
            "total",
            "would_call",
            "would_not_call",
            "not_marked",
            "reasons",
            "no_reason",
        }
    )


# --- Over HTTP (integration) --------------------------------------------------------------------


@pytest.fixture
def fake_embedder() -> FakeEmbedder:
    return FakeEmbedder()


@pytest.fixture
def app(session: AsyncSession, fake_embedder: FakeEmbedder) -> FastAPI:
    application = create_app()

    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session

    application.dependency_overrides[get_session] = test_session
    application.dependency_overrides[get_embedder] = lambda: fake_embedder
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as test_client:
        yield test_client


async def outcomes(session: AsyncSession) -> list[MemoryItem]:
    found = await session.scalars(select(MemoryItem).where(MemoryItem.kind == "lead_outcome"))
    return list(found)


async def row_of(client: httpx.AsyncClient, lead: Lead) -> dict[str, Any]:
    """The lead's row on Results."""
    page = (await client.get(BASE, params={"q": lead.company})).json()
    [row] = [item for item in page["items"] if item["id"] == str(lead.id)]
    return dict(row)


@db
async def test_a_mark_with_each_reason_shows_on_the_card_and_on_the_results_row(
    client: httpx.AsyncClient, session: AsyncSession, fake_embedder: FakeEmbedder
) -> None:
    leads = {reason: make_lead(f"Sample {number}") for number, reason in enumerate(USEFUL_REASONS)}
    await add_all(session, *leads.values())
    for reason, lead in leads.items():
        marked = await client.patch(
            f"{BASE}/{lead.id}", json={"useful": False, "useful_reason": reason}
        )
        assert marked.status_code == 200, (reason, marked.text)
        assert (marked.json()["useful"], marked.json()["useful_reason"]) == (False, reason)
        card = (await client.get(f"{BASE}/{lead.id}")).json()
        assert (card["useful"], card["useful_reason"]) == (False, reason)
        row = await row_of(client, lead)
        assert (row["useful"], row["useful_reason"]) == (False, reason)
    saved = await session.scalars(select(Lead.useful_reason).order_by(Lead.company))
    assert sorted(value or "" for value in saved) == sorted(USEFUL_REASONS)
    # One memory line for each lead, with the reason in words.
    assert len(await outcomes(session)) == len(USEFUL_REASONS)
    assert "Wouldn't call: Sample 6 (Melbourne). Why not: A competitor." in fake_embedder.texts


@db
async def test_would_call_from_a_row_has_no_reason(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    lead = make_lead("Northwind")
    await add_all(session, lead)
    marked = await client.patch(f"{BASE}/{lead.id}", json={"useful": True})
    assert (marked.json()["useful"], marked.json()["useful_reason"]) == (True, None)
    row = await row_of(client, lead)
    assert (row["useful"], row["useful_reason"]) == (True, None)
    [item] = await outcomes(session)
    assert (item.content, item.meta["outcome"]) == ("Would call: Northwind (Melbourne).", "useful")


@db
@pytest.mark.parametrize(
    "body",
    [
        {"useful_reason": "competitor"},  # no Wouldn't call
        {"useful": True, "useful_reason": "competitor"},
        {"useful": None, "useful_reason": "past_stage"},
        {"useful": False, "useful_reason": "Too small"},  # not in the list
        {"useful": False, "useful_reason": "sold already"},
    ],
)
async def test_a_refused_mark_names_the_reason_and_changes_nothing(
    client: httpx.AsyncClient, session: AsyncSession, body: dict[str, Any]
) -> None:
    lead = make_lead("Northwind", useful=True)
    await add_all(session, lead)
    before = (await client.get(f"{BASE}/{lead.id}")).json()
    response = await client.patch(f"{BASE}/{lead.id}", json=body)
    assert response.status_code == 422
    assert response.headers["content-type"].startswith("application/problem+json")
    problem = response.json()
    assert problem["title"] == "Some fields need a fix"
    assert [error["field"] for error in problem["errors"]] == ["body.useful_reason"]
    assert (await client.get(f"{BASE}/{lead.id}")).json() == before
    assert await outcomes(session) == []


@db
async def test_clearing_a_mark_clears_its_reason(
    client: httpx.AsyncClient, session: AsyncSession, fake_embedder: FakeEmbedder
) -> None:
    lead = make_lead("Northwind", city="Perth")
    await add_all(session, lead)
    url = f"{BASE}/{lead.id}"
    await client.patch(url, json={"useful": False, "useful_reason": "past_stage"})
    # A new reason alone replaces the memory line, so it never keeps an old reason.
    changed = await client.patch(url, json={"useful_reason": "competitor"})
    assert (changed.json()["useful"], changed.json()["useful_reason"]) == (False, "competitor")
    [item] = await outcomes(session)
    assert item.content == "Wouldn't call: Northwind (Perth). Why not: A competitor."
    note = await client.patch(url, json={"note": "Builds office fitouts"})
    assert note.json()["useful_reason"] == "competitor"  # a note leaves the mark alone

    would = await client.patch(url, json={"useful": True})
    assert (would.json()["useful"], would.json()["useful_reason"]) == (True, None)
    await client.patch(url, json={"useful": False, "useful_reason": "other"})
    cleared = await client.patch(url, json={"useful": None})
    assert (cleared.json()["useful"], cleared.json()["useful_reason"]) == (None, None)
    assert await outcomes(session) == []  # no mark, no status: nothing to remember
    stored = await session.scalar(
        select(Lead).where(Lead.id == lead.id).execution_options(populate_existing=True)
    )
    assert stored is not None
    assert (stored.useful, stored.useful_reason, stored.note) == (
        None,
        None,
        "Builds office fitouts",
    )
    assert "Would call: Northwind (Perth)." in fake_embedder.texts


async def a_marked_world(session: AsyncSession) -> dict[str, Any]:
    """Two runs. The newer one has six leads: Would call, three Wouldn't call (a competitor, past
    the lead stage, no reason), one not marked, and a Discard marked Too small. The older run
    researched Northwind first, marked Bad timing. A test lead is marked Would call."""
    older, newer = make_run(), make_run()
    no = {"useful": False}
    leads = {
        "old_northwind": make_lead("Northwind", run_id=older.id, **no, useful_reason="bad_timing"),
        "northwind": make_lead("Northwind", run_id=newer.id, useful=True),
        "logistics": make_lead(
            "Sample Logistics", run_id=newer.id, city="Perth", **no, useful_reason="competitor"
        ),
        "freight": make_lead(
            "Sample Freight", run_id=newer.id, city="Perth", **no, useful_reason="past_stage"
        ),
        "foods": make_lead("Sample Foods", run_id=newer.id, **no),
        "health": make_lead("Sample Health", run_id=newer.id, city="Sydney"),
        "retail": make_lead(
            "Sample Retail",
            run_id=newer.id,
            tier="discard",
            result="drop",
            **no,
            useful_reason="too_small",
        ),
        "test": make_lead("Sample Test Co", is_test=True, useful=True),
    }
    await add_all(session, older, newer, *leads.values())
    return {"older": older, "newer": newer, **leads}


def reasons_given(body: dict[str, Any]) -> dict[str, int]:
    return {item["reason"]: item["count"] for item in body["reasons"] if item["count"]}


def summary(body: dict[str, Any]) -> tuple[int, ...]:
    """total, would_call, would_not_call, not_marked and no_reason."""
    keys = ("total", "would_call", "would_not_call", "not_marked", "no_reason")
    return tuple(int(body[key]) for key in keys)


@db
async def test_the_counts_on_results_follow_its_filters_and_match_its_list(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    await a_marked_world(session)
    # Results by default: each company's newest research, no test leads and no Discards.
    everything = (await client.get(MARKS)).json()
    assert summary(everything) == (5, 1, 3, 1, 1)
    assert reasons_given(everything) == {"competitor": 1, "past_stage": 1}
    # A tie keeps the list's order: past the lead stage comes before a competitor.
    assert [item["reason"] for item in everything["reasons"]][:2] == ["past_stage", "competitor"]
    assert {item["label"] for item in everything["reasons"]} == set(USEFUL_REASON_LABELS.values())
    for params in (
        {},
        {"city": "Perth"},
        {"city": ["Perth", "Sydney"]},
        {"include_tests": "true"},
        {"latest": "false"},
        {"tier": EVERY_TIER},
        {"q": "sample"},
    ):
        counts = (await client.get(MARKS, params=params)).json()
        listed = (await client.get(BASE, params=params)).json()
        assert counts["total"] == listed["total"], params  # the counts are the rows shown
    perth = (await client.get(MARKS, params={"city": "Perth"})).json()
    assert summary(perth) == (2, 0, 2, 0, 0)
    assert reasons_given(perth) == {"competitor": 1, "past_stage": 1}
    with_tests = (await client.get(MARKS, params={"include_tests": "true"})).json()
    assert summary(with_tests) == (6, 2, 3, 1, 1)
    every_row = (await client.get(MARKS, params={"latest": "false"})).json()
    assert reasons_given(every_row) == {"competitor": 1, "past_stage": 1, "bad_timing": 1}
    assert (await client.get(MARKS, params={"tier": "Z"})).status_code == 422


@db
async def test_the_counts_on_one_run_count_every_lead_of_that_run(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    world = await a_marked_world(session)
    newer = (await client.get(MARKS, params={"run_id": str(world["newer"].id)})).json()
    assert summary(newer) == (5, 1, 3, 1, 1)  # a Discard waits for its tier, as in the list
    run_page = {"run_id": str(world["newer"].id), "tier": EVERY_TIER}
    every_tier = (await client.get(MARKS, params=run_page)).json()
    assert summary(every_tier) == (6, 1, 4, 1, 1)
    assert reasons_given(every_tier) == {"competitor": 1, "past_stage": 1, "too_small": 1}
    assert every_tier["total"] == (await client.get(BASE, params=run_page)).json()["total"]
    # The older run keeps its own mark, though a newer research of Northwind hides it on Results.
    older = (await client.get(MARKS, params={"run_id": str(world["older"].id)})).json()
    assert summary(older) == (1, 0, 1, 0, 0)
    assert reasons_given(older) == {"bad_timing": 1}
    unknown = (await client.get(MARKS, params={"run_id": str(uuid.uuid4())})).json()
    assert summary(unknown) == (0, 0, 0, 0, 0)


# --- Who may mark (integration, sign-in on) ------------------------------------------------------


@pytest.fixture
def world(session_factory: async_sessionmaker[AsyncSession]) -> World:
    made = build_world(session_factory)  # sign-in on
    made.app.dependency_overrides[get_embedder] = lambda: FakeEmbedder()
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
async def test_a_viewer_reads_the_counts_but_cannot_mark(world: World) -> None:
    await make_platform_admin(
        world, email="sam.sample@example.test", username="samsample", name="Sam Sample"
    )
    await make_person(world, "looker", "viewer", list(ROLE_DEFAULT_FEATURES["viewer"]))
    await make_person(world, "rep", "staff", ["lead_finder.results"])
    await make_person(world, "caller", "staff", ["companies.call_logs"])
    lead = make_lead("Northwind")
    async with world.factory() as db_session:
        await add_all(db_session, lead)
    url = f"{BASE}/{lead.id}"
    mark: dict[str, Any] = {"useful": False, "useful_reason": "competitor"}

    async with world.browser() as viewer, world.browser() as rep, world.browser() as caller:
        assert (await viewer.get(MARKS)).status_code == 401  # no session yet
        assert (await sign_in(viewer, login="looker")).status_code == 200
        assert (await sign_in(rep, login="rep")).status_code == 200
        assert (await sign_in(caller, login="caller")).status_code == 200

        counts = await viewer.get(MARKS)
        assert counts.status_code == 200, counts.text
        assert summary(counts.json()) == (1, 0, 0, 1, 0)
        for body in (mark, {"useful": True}, {"useful": None}):
            blocked = await viewer.patch(url, json=body)
            assert blocked.status_code == 403, (body, blocked.text)
            problem = blocked.json()
            assert (problem["code"], problem["title"]) == ("viewer_read_only", "View only")
            assert problem["detail"] == (
                "Viewers can look but not change things. Ask Sam Sample if you need more."
            )

        # Without the results tick, a person neither reads the counts nor marks.
        for method, path, sent in (("GET", MARKS, None), ("PATCH", url, mark)):
            denied = await caller.request(method, path, json=sent)
            assert denied.status_code == 403, (method, denied.text)
            assert denied.json()["code"] == "feature_not_allowed"

        # Whoever marked before still can: Staff with the results tick.
        marked = await rep.patch(url, json=mark)
        assert marked.status_code == 200, marked.text
        assert (marked.json()["useful"], marked.json()["useful_reason"]) == (False, "competitor")
        after = (await viewer.get(MARKS)).json()
        assert summary(after) == (1, 0, 1, 0, 0)
        assert reasons_given(after) == {"competitor": 1}


# --- Migration 0031 (integration) ----------------------------------------------------------------


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_migm"
    server = server_conninfo(settings)
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server, autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        yield settings.database_url(name), server_conninfo(settings, name)
    finally:
        with psycopg.connect(server, autocommit=True) as connection:
            connection.execute(drop)


def add_old_lead(connection: psycopg.Connection[Any], useful: bool | None) -> uuid.UUID:
    lead_id = uuid.uuid4()
    connection.execute(
        "INSERT INTO lead_finder.leads (id, company, company_key, result, score, hubspot_status, "
        "card, cost_usd, web_searches, rules_version, prompt_version, useful) "
        "VALUES (%s, 'Northwind', 'northwind', 'pass', 70, 'new', '{}', 0.4, 6, 'r1', 'p1', %s)",
        (lead_id, useful),
    )
    return lead_id


def marks_columns(conninfo: str) -> tuple[list[str], list[str]]:
    """The reason column, and the checks on the leads table that name it."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        columns = connection.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = "
            "'lead_finder' AND table_name = 'leads' AND column_name = 'useful_reason'"
        ).fetchall()
        checks = connection.execute(
            "SELECT conname FROM pg_constraint WHERE conrelid = 'lead_finder.leads'::regclass "
            "AND contype = 'c' AND conname LIKE 'ck_leads_useful%' ORDER BY conname"
        ).fetchall()
    return [name for (name,) in columns], [name for (name,) in checks]


@db
def test_0031_adds_the_reason_with_its_checks_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    assert marks_columns(conninfo) == ([], [])
    with psycopg.connect(conninfo, autocommit=True) as connection:
        older = add_old_lead(connection, useful=False)  # an older Not useful mark

    command.upgrade(config, MIGRATION)
    assert marks_columns(conninfo) == (
        ["useful_reason"],
        ["ck_leads_useful_reason", "ck_leads_useful_reason_needs_no"],
    )
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute(
            "SELECT useful, useful_reason FROM lead_finder.leads WHERE id = %s", (older,)
        ).fetchone()
        assert kept == (False, None)  # the old mark stays, with no reason
        set_reason = "UPDATE lead_finder.leads SET useful = %s, useful_reason = %s WHERE id = %s"
        for reason in USEFUL_REASONS:
            connection.execute(set_reason, (False, reason, older))
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(set_reason, (False, "Too small", older))  # not in the list
        for useful in (True, None):  # a reason goes with Wouldn't call only
            with pytest.raises(psycopg.errors.CheckViolation):
                connection.execute(set_reason, (useful, "competitor", older))
        connection.execute(set_reason, (True, None, older))
        connection.execute(set_reason, (False, "competitor", older))

    command.upgrade(config, "head")
    command.check(config)  # the model declares the same column

    command.downgrade(config, BEFORE)
    assert marks_columns(conninfo) == ([], [])
    with psycopg.connect(conninfo, autocommit=True) as connection:
        mark = connection.execute(
            "SELECT useful FROM lead_finder.leads WHERE id = %s", (older,)
        ).fetchone()
        assert mark == (False,)  # going down keeps the mark, without its reason
    command.upgrade(config, "head")
    assert marks_columns(conninfo)[0] == ["useful_reason"]
