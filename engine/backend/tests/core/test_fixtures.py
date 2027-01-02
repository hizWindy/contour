"""The shared fixtures in tests/conftest.py do what the other tests rely on."""

import hashlib
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import TYPE_CHECKING, Any, TypedDict

import httpx
import psycopg
import pytest
from fastapi import FastAPI
from langchain_core.runnables import RunnableConfig
from psycopg import sql
from psycopg.rows import dict_row
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sse_starlette.sse import AppStatus, EventSourceResponse

from apps.calendar.tables import Booking, Connection
from apps.companies.accounts.models import AccountNews, AccountPick, AccountScan
from apps.companies.deals.models import DealNotNow, DealReview
from apps.companies.helper_models import (
    CallPicks,
    CallRest,
    CallTips,
    DayPlan,
    Promise,
    PromiseRead,
    TeamSummary,
    ThankYou,
    WeeklyReport,
    WeekSummary,
)
from apps.companies.live_voice.models import VoiceSession
from apps.companies.research.models import ResearchReport
from apps.companies.tables import (
    CallNote,
    LearnedName,
    MeetingForm,
    Prep,
    ScriptEdit,
    ScriptPref,
    ScriptStyle,
)
from apps.dashboards.tables import DashboardNote
from apps.finance.tables import (
    CardAccount,
    CardColumnMap,
    CardExport,
    CardLine,
    CardReceipt,
    CardStatement,
    Category,
    Claim,
    Receipt,
)
from apps.lead_finder.tables import CoreSignalDetails, Lead, Rival, SignalHireDetails
from apps.ops.tables import CsvLayout, JobChange, Variation
from apps.ops.tables import Job as OpsJob
from apps.strategy_meeting import tables as sm
from core.abn.models import AbnAnswer
from core.auth.models import AuditEntry, User, UserSession
from core.config import get_settings
from core.contacts.models import ContactClick
from core.coresignal.models import CompanyGrowth, CoreSignalCall, CoreSignalChange
from core.data.models import AdminEdit
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotMeetingRead,
    HubSpotOffice,
    HubSpotOwner,
    HubSpotOwnerTeam,
    HubSpotSync,
    HubSpotWrite,
)
from core.memory.models import EMBEDDING_DIM, MemoryItem
from core.prefs.models import Setting, UserPref
from core.runs.models import Run, RunEvent
from core.schedules.models import Schedule
from core.searches.models import SearchLog
from core.sources.models import (
    NewsletterItem,
    PropertyLookup,
    PropertyRecordRow,
    SourceRead,
    SourceState,
)
from tests.conftest import CHECKPOINT_SETUP_LOCK, LANGGRAPH_SCHEMA, TEST_TABLES

if TYPE_CHECKING:
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from langgraph.graph.state import CompiledStateGraph


def test_tests_never_use_the_real_database() -> None:
    settings = get_settings()
    suffix = os.environ.get("LEADFINDER_TEST_DB_SUFFIX", "")
    assert settings.postgres_db == f"leadfinder_test{suffix}"
    assert os.environ["EMBEDDING_THREADS"]  # set before the settings were read


# --- Database ---------------------------------------------------------------------------------

CHECKPOINT_TABLES = ("checkpoints", "checkpoint_blobs", "checkpoint_writes")


async def fill_strategy_meeting(db_session: AsyncSession, person_id: uuid.UUID) -> None:
    """PLAN-V38 T1-2: one made-up row in each of the Strategy meeting's tables."""
    day = date(2026, 12, 15)  # a made-up Tuesday meeting
    project = sm.Project(
        hubspot_deal_id="9", deal_name="Northwind fit-out", group_key="bd", added_by=person_id
    )
    meeting = sm.Meeting(meeting_on=day, chair_id=person_id)
    db_session.add_all([project, meeting])
    await db_session.flush()
    update = sm.Update(
        project_id=project.id, meeting_on=day, owner_id=person_id, code_text="No change."
    )
    note = sm.Note(
        meeting_id=meeting.id,
        project_id=project.id,
        author_id=person_id,
        client_key="note-1",
        body="Jo sends the layout by Friday.",
    )
    db_session.add_all([update, note])
    await db_session.flush()
    action = sm.Action(
        meeting_id=meeting.id,
        project_id=project.id,
        note_id=note.id,
        hubspot_deal_id="9",
        what="Send the layout",
        owner_id=person_id,
        due_on=date(2026, 12, 19),
    )
    db_session.add(action)
    await db_session.flush()
    change = sm.AgreedChange(
        meeting_id=meeting.id,
        project_id=project.id,
        hubspot_deal_id="9",
        kind="deal",
        field="close_date",
        from_value="2027-03-31",
        to_value="2027-06-30",
    )
    db_session.add(change)
    await db_session.flush()
    db_session.add_all(
        [
            sm.ProjectChange(
                project_id=project.id, changed_by=person_id, field="added", via="hand"
            ),
            sm.UpdateField(
                update_id=update.id,
                field="close_date",
                source="ai",
                value_on=date(2027, 6, 30),
                why="from the 9 Dec meeting notes",
            ),
            sm.Reminder(person_id=person_id, sent_by=person_id, sent_on=day, meeting_on=day),
            sm.MeetingProject(
                meeting_id=meeting.id,
                project_id=project.id,
                hubspot_deal_id="9",
                deal_name="Northwind fit-out",
                section="bd_now",
                position=0,
            ),
            sm.Send(meeting_id=meeting.id, kind="deal_change", key="change-1", change_id=change.id),
            sm.Finding(
                meeting_id=meeting.id,
                project_id=project.id,
                source="transcript",
                kind="recommend",
                recommend_kind="talk_first",
                what="Put Northwind first next week.",
            ),
            sm.WrittenAhead(kind="question", subject=str(project.id), project_id=project.id),
        ]
    )


async def fill_rep_helpers(db_session: AsyncSession, person_id: uuid.UUID) -> None:
    """PLAN-V41 T1-5: one made-up row in each of the seven helpers' tables, and in Try again's."""
    monday = date(2027, 1, 4)
    read = PromiseRead(source="call", source_id="k1", company_key="1")
    db_session.add(read)
    await db_session.flush()
    db_session.add_all(
        [
            WeekSummary(user_id=person_id, week_start=monday),
            Promise(
                read_id=read.id,
                position=0,
                source="call",
                source_id="k1",
                company_key="1",
                company_name="Northwind",
                user_id=person_id,
                words="Send the floor plans",
                quote="I'll send the floor plans by Friday.",
                said_at=datetime(2027, 1, 4, 1, tzinfo=UTC),
            ),
            ThankYou(
                meeting_id="401",
                user_id=person_id,
                trigger="notes",
                company_key="1",
                company_name="Northwind",
                title="Fit-out walk-through",
                held_at=datetime(2027, 1, 4, 1, tzinfo=UTC),
            ),
            DayPlan(user_id=person_id, day=monday),
            TeamSummary(week_start=monday),
            CallTips(user_id=person_id),
            CallRest(user_id=person_id, contact_id="c1", person_name="Jo Sample"),
        ]
    )


async def fill_every_table(factory: async_sessionmaker[AsyncSession]) -> None:
    """One row in each of the tables in TEST_TABLES, committed."""
    run = Run(app="lead_finder", mode="company")
    person = User(email="al@example.test", name="Al", password_hash="$argon2id$not-a-real-hash")
    ops_job = OpsJob(id=uuid.uuid4(), client_name="Acme", source="hand")  # PLAN-V35 T4-1
    async with factory() as db_session:
        db_session.add_all(
            [
                run,
                person,
                Setting(key="run_cap_usd", value="20.00"),
                Schedule(
                    project="test",
                    job="test.job",
                    name="A job",
                    every=1,
                    unit="days",
                    at_time=time(6, 0),
                ),
                SignalHireDetails(
                    signalhire_id=7, slug="acme", details={}, fetched_at=datetime.now(UTC)
                ),
                CoreSignalDetails(  # PLAN-V29 T2-3
                    domain="northwind.example", details={}, fetched_at=datetime.now(UTC)
                ),
                CoreSignalCall(purpose="check", kind="search", status=200),  # PLAN-V30 T1-2
                CompanyGrowth(  # PLAN-V30 T2-3
                    domain="northwind.example",
                    month=date(2026, 12, 1),
                    purpose="research",
                    read_at=datetime.now(UTC),
                ),
                CoreSignalChange(coresignal_id=5001234),  # PLAN-V30 T2-5
                CoreSignalChange(  # PLAN-V30 T2-3: a big move the monthly tracking found
                    source="tracking",
                    domain="northwind.example",
                    hubspot_company_id="1",
                    name="Acme",
                    moves=[{"kind": "new_leader", "words": "Jump on this now: a new COO"}],
                ),
                HubSpotCompany(hubspot_id="1", name="Acme", source="export"),
                HubSpotOwner(owner_id="11", name="Pat Lee"),
                HubSpotOwnerTeam(owner_id="11", team_id="214430", team_name="Sample Sales"),
                HubSpotDealStage(
                    pipeline_id="default",
                    stage_id="presentationscheduled",
                    pipeline="Sales Pipeline",
                    label="Qualified Deal",
                    closed=False,
                ),
                HubSpotSync(mode="full", trigger="command", status="running"),
                HubSpotWrite(app="lead_finder", subject="lead:1", plan={}),
                HubSpotMeeting(hubspot_id="401", title="Fitout chat", starts_at=datetime.now(UTC)),
                HubSpotMeetingRead(
                    kind="full",
                    state="done",
                    started_at=datetime.now(UTC),
                    finished_at=datetime.now(UTC),
                ),
                SearchLog(
                    app="lead_finder",
                    step="extract",
                    model="m",
                    cost_usd=Decimal("0.1"),
                    answer_ok=True,
                ),
                MemoryItem(
                    app="lead_finder",
                    kind="note",
                    content="Acme is thinking about a move.",
                    embedding=[0.1] * EMBEDDING_DIM,
                ),
                PropertyRecordRow(
                    source="property_daily",
                    kind="lease",
                    via="lookup",
                    company="Acme",
                    company_key="acme",
                    summary="A lease of 1,200 m², ending in 2028.",
                    url="https://example.com/report/1",
                    record_key="0" * 64,
                    read_at=datetime.now(UTC),
                ),
                PropertyLookup(
                    source="property_daily",
                    company_key="acme",
                    company="Acme",
                    status="found",
                    records=1,
                    looked_up_at=datetime.now(UTC),
                ),
                SourceRead(source="property_daily", kind="report", ok=True, outcome="ok", ms=900),
                SourceState(source="property_daily"),
                NewsletterItem(  # PLAN-V34 T3-2
                    outlet="sample_news",
                    title="Northwind Advisory to double its Perth team",
                    link="https://news.example.test/northwind-advisory",
                ),
                AbnAnswer(  # PLAN-V34 T6-2: a name search with no sure match
                    kind="name",
                    asked="northwindadvisory|WA",
                    state="WA",
                    read_at=datetime.now(UTC),
                ),
            ]
        )
        await db_session.flush()
        db_session.add_all(
            [
                UserSession(
                    token_hash="0" * 64,
                    user_id=person.id,
                    expires_at=datetime.now(UTC),
                ),
                AuditEntry(event="sign_in", user_id=person.id),
                UserPref(user_id=person.id, key="dashboards.star", value="bd"),  # PLAN-V30
                ContactClick(  # PLAN-V34 T5-3: never the email or the phone
                    user_id=person.id,
                    app="lead_finder",
                    ref=str(uuid.uuid4()),
                    company="Northwind Advisory",
                    kind="email",
                    status="found",
                    credits=10,
                ),
                HubSpotOffice(hubspot_company_id="1", label="Melbourne"),
                HubSpotContact(hubspot_id="c1", hubspot_company_id="1", name="Pat Lee"),
                HubSpotCall(hubspot_id="k1", hubspot_company_id="1", note="A call."),
                Prep(company_key="1", company_name="Acme", made_by=person.id),
                ScriptEdit(user_id=person.id, company_key="1", slot="goal", text="A visit."),
                ScriptStyle(scope="mine", user_id=person.id, text="Short openers."),
                ScriptPref(scope="mine", user_id=person.id, tone="direct"),
                CallNote(
                    made_by=person.id,
                    company_key="1",
                    company_name="Acme",
                    text="Spoke to Pat. The lease ends next March.",
                    source="typed",
                    called_at=datetime.now(UTC),
                    status="to_confirm",
                ),
                MeetingForm(
                    made_by=person.id,
                    company_key="1",
                    company_name="Acme",
                    title="Fit-out walk-through",
                    starts_at=datetime.now(UTC),
                    status="draft",
                ),
                LearnedName(
                    heard="Ack Me",
                    heard_key="ack me",
                    company_key="1",
                    company_name="Acme",
                    made_by=person.id,
                ),
                VoiceSession(
                    user_id=person.id,
                    status="ready",
                    service="gemini_api",
                    model="gemini-3.8-live",
                    prompt_version="test",
                ),
                ResearchReport(
                    company_key="name:acme|",
                    company_name="Acme",
                    name_key="acme",
                    style="standard",
                    run_id=run.id,
                    made_by=person.id,
                ),
                AccountScan(month=date(2026, 11, 1), cap_usd=Decimal("40")),
                AccountNews(month=date(2026, 11, 1), hubspot_id="1"),
                AccountPick(
                    month=date(2026, 11, 1),
                    owner_id="o1",
                    hubspot_id="1",
                    company_name="Acme",
                    rank=1,
                    score=30,
                ),
                HubSpotDeal(hubspot_deal_id="9", hubspot_company_id="1", name="Acme fit-out"),
                ops_job,
                Variation(
                    job_id=ops_job.id,
                    description="More power points",
                    amount_cents=250_000,
                    sent_on=date(2026, 12, 1),
                ),
                JobChange(job_id=ops_job.id, field="created", to_value="design_approvals"),
                CsvLayout(header_hash="0" * 64, columns={"client": "Client"}),
                DealReview(hubspot_deal_id="9", made_by=person.id),
                Connection(user_id=person.id, status="connecting"),  # PLAN-V35 T6-1
                Booking(
                    user_id=person.id,
                    source="calendar",
                    send_key="made-up-key",
                    title="Acme and Contour",
                    starts_at=datetime(2026, 12, 8, 23, tzinfo=UTC),
                    ends_at=datetime(2026, 12, 9, 0, tzinfo=UTC),
                    time_zone="Australia/Melbourne",
                    place_kind="online",
                ),
                DealNotNow(
                    user_id=person.id,
                    hubspot_deal_id="9",
                    hidden_until=datetime(2026, 11, 11, tzinfo=UTC),
                ),
                # PLAN-V35 T5-1: the AI helpers' saved text
                WeeklyReport(user_id=person.id, week_start=date(2026, 11, 30), status="ready"),
                CallPicks(user_id=person.id, day=date(2026, 12, 7)),
                DashboardNote(module="bd", kind="what_changed", period_start=date(2026, 12, 7)),
                RunEvent(run_id=run.id, seq=1, type="run_started", data={}),
                AdminEdit(table_name="lead_finder.leads", row_id="1", action="change"),
                Lead(
                    run_id=run.id,
                    company="Acme",
                    company_key="acme",
                    result="pass",
                    score=1,
                    hubspot_status="new",
                    card={},
                    cost_usd=Decimal("0.1"),
                    web_searches=0,
                    rules_version="v1",
                    prompt_version="p",
                ),
            ]
        )
        await db_session.flush()
        lead_id = await db_session.scalar(select(Lead.id).where(Lead.company_key == "acme"))
        db_session.add_all(
            [
                Rival(
                    lead_id=lead_id,
                    lead_company="Acme",
                    name="Rival Co",
                    company_key="rival co",
                    city="Melbourne",
                    url="https://example.com",
                    why="It competes with Acme.",
                    found_at=datetime.now(UTC),
                ),
                HubSpotDealContact(hubspot_deal_id="9", hubspot_contact_id="c1"),
                Category(key="travel", name="Travel and parking"),  # PLAN-V35 T2-1
            ]
        )
        await db_session.flush()
        claim = Claim(
            person_id=person.id,
            spent_on=date(2026, 12, 1),
            what_for="Taxi to site",
            category="travel",
            amount_cents=2740,
            gst_cents=249,
            sent_at=datetime.now(UTC),
        )
        db_session.add(claim)
        await db_session.flush()
        receipt = b"\xff\xd8\xff" + b"0" * 9  # a made-up file: never a real receipt
        db_session.add(
            Receipt(
                claim_id=claim.id,
                content=receipt,
                content_type="image/jpeg",
                size_bytes=len(receipt),
                sha256=hashlib.sha256(receipt).hexdigest(),
            )
        )
        # PLAN-V35 T3-1: card coding. A made-up account, statement, export, line and receipt.
        statement = CardStatement(
            month=date(2026, 11, 1), label="November 2026", loaded_at=datetime.now(UTC)
        )
        export = CardExport(
            month=date(2026, 11, 1),
            format="xero",
            line_count=1,
            total_cents=2740,
            made_at=datetime.now(UTC),
        )
        db_session.add_all(
            [
                CardAccount(code="6-1200", name="Travel"),
                CardColumnMap(
                    header_hash="0" * 64,
                    columns={"date": "Date", "description": "Details", "amount": "Amount"},
                    spend_sign="positive",
                ),
                statement,
                export,
            ]
        )
        await db_session.flush()
        line = CardLine(
            statement_id=statement.id,
            row=2,
            spent_on=date(2026, 11, 3),
            description="SAMPLE TAXI",
            amount_cents=2740,
            merchant_key="sample taxi",
            line_key="1" * 64,
            account_code="6-1200",
            coded_at=datetime.now(UTC),
            status="exported",
            export_id=export.id,
        )
        db_session.add(line)
        await db_session.flush()
        db_session.add(
            CardReceipt(
                line_id=line.id,
                content=receipt,
                content_type="image/jpeg",
                size_bytes=len(receipt),
                sha256=hashlib.sha256(receipt).hexdigest(),
            )
        )
        await fill_strategy_meeting(db_session, person.id)
        await fill_rep_helpers(db_session, person.id)
        await db_session.commit()


async def row_counts(connection: AsyncConnection) -> dict[str, int]:
    return {
        table: int(await connection.scalar(text(f"SELECT count(*) FROM {table}")) or 0)
        for table in TEST_TABLES
    }


@pytest.fixture
async def leftover_rows(database_url: str) -> None:
    """Rows in every table, left behind as an earlier test would leave them.

    A test that asks for this BEFORE `engine` gets them put there first, so what it sees
    afterwards shows what the `engine` fixture did, whatever order the tests run in.
    """
    own = create_async_engine(database_url, connect_args={"connect_timeout": 5})
    try:
        await fill_every_table(async_sessionmaker(own, expire_on_commit=False))
        async with own.connect() as connection:
            counts = await row_counts(connection)
    finally:
        await own.dispose()
    assert all(count > 0 for count in counts.values()), counts  # the set-up itself worked


@pytest.mark.integration
async def test_every_test_table_is_listed_in_the_guard(engine: AsyncEngine) -> None:
    """A table nobody added to TEST_TABLES would keep its rows from one test to the next."""
    async with engine.connect() as connection:
        found = (
            await connection.execute(
                text(
                    "SELECT table_schema || '.' || table_name FROM information_schema.tables "
                    "WHERE table_schema IN ('core', 'lead_finder', 'companies', "
                    "'dashboards', 'finance', 'ops', 'calendar', 'strategy_meeting') "
                    "AND table_type = 'BASE TABLE'"
                )
            )
        ).scalars()
        assert set(found) == set(TEST_TABLES)


@pytest.mark.integration
async def test_the_engine_fixture_empties_every_table_first(
    leftover_rows: None, engine: AsyncEngine
) -> None:
    """The rows are there before the engine fixture starts. None are left after it."""
    async with engine.connect() as connection:
        assert await row_counts(connection) == dict.fromkeys(TEST_TABLES, 0)


@pytest.mark.integration
async def test_session_and_session_factory_share_the_engine(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    await session.execute(select(func.count()).select_from(Run))
    async with session_factory() as another:
        assert (await another.scalar(select(func.count()).select_from(Run))) == 0


# --- LangGraph --------------------------------------------------------------------------------


class Counter(TypedDict):
    n: int


def counter_graph(
    saver: "AsyncPostgresSaver",
) -> "CompiledStateGraph[Counter, Any, Counter, Counter]":
    """A graph of one step that adds 1, saving its state with `saver`."""
    from langgraph.graph import END, START, StateGraph

    def add_one(state: Counter) -> Counter:
        return {"n": state["n"] + 1}

    builder = StateGraph(Counter)
    builder.add_node("add_one", add_one)
    builder.add_edge(START, "add_one")
    builder.add_edge("add_one", END)
    return builder.compile(checkpointer=saver)


def new_thread() -> RunnableConfig:
    return {"configurable": {"thread_id": str(uuid.uuid4())}}


async def checkpoint_counts(connection: AsyncConnection) -> dict[str, int]:
    return {
        name: int(
            await connection.scalar(text(f"SELECT count(*) FROM {LANGGRAPH_SCHEMA}.{name}")) or 0
        )
        for name in CHECKPOINT_TABLES
    }


@pytest.fixture
async def leftover_checkpoint(database_url: str) -> None:
    """A saved graph state in the `langgraph` schema, left behind as an earlier test would.

    Like `leftover_rows`: a test that asks for this BEFORE `checkpointer` sees what that
    fixture did to it.
    """
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

    conninfo = get_settings().psycopg_conninfo(options=f"-c search_path={LANGGRAPH_SCHEMA}")
    async with await psycopg.AsyncConnection.connect(
        conninfo, autocommit=True, prepare_threshold=0, row_factory=dict_row
    ) as connection:
        await connection.execute(
            sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(sql.Identifier(LANGGRAPH_SCHEMA))
        )
        await connection.execute("SELECT pg_advisory_lock(%s)", (CHECKPOINT_SETUP_LOCK,))
        try:
            saver = AsyncPostgresSaver(connection)
            try:
                await saver.setup()
            except psycopg.errors.UniqueViolation:  # two setups raced. The second is safe.
                await saver.setup()
        finally:
            await connection.execute("SELECT pg_advisory_unlock(%s)", (CHECKPOINT_SETUP_LOCK,))
        assert (await counter_graph(saver).ainvoke({"n": 1}, new_thread()))["n"] == 2
        found = await connection.execute(
            f"SELECT count(*) AS n FROM {LANGGRAPH_SCHEMA}.checkpoints"
        )
        row = await found.fetchone()
    assert row is not None
    assert row["n"] > 0  # the set-up itself worked


@pytest.mark.integration
async def test_the_checkpointer_keeps_a_graph_state_in_its_own_schema(
    checkpointer: "AsyncPostgresSaver", engine: AsyncEngine
) -> None:
    graph = counter_graph(checkpointer)
    thread = new_thread()
    assert (await graph.ainvoke({"n": 1}, thread))["n"] == 2
    assert (await graph.aget_state(thread)).values == {"n": 2}

    async with engine.connect() as connection:
        schemas = (
            await connection.scalars(
                text("SELECT table_schema FROM information_schema.tables WHERE table_name = :t"),
                {"t": "checkpoints"},
            )
        ).all()
    assert schemas == [LANGGRAPH_SCHEMA]  # never in public, core or lead_finder


@pytest.mark.integration
async def test_each_checkpointer_starts_clean_and_can_run_again(
    leftover_checkpoint: None, checkpointer: "AsyncPostgresSaver", engine: AsyncEngine
) -> None:
    """A state was saved before the fixture started. None is left after it, and the saver
    works: its `setup()` ran a second time on tables that already existed."""
    async with engine.connect() as connection:
        assert await checkpoint_counts(connection) == dict.fromkeys(CHECKPOINT_TABLES, 0)
    assert (await counter_graph(checkpointer).ainvoke({"n": 5}, new_thread()))["n"] == 6


# --- The live server --------------------------------------------------------------------------


@pytest.fixture
def app() -> FastAPI:
    app = FastAPI()

    @app.get("/count")
    async def count(to: int) -> EventSourceResponse:
        async def events() -> AsyncIterator[dict[str, Any]]:
            for number in range(1, to + 1):
                yield {"id": str(number), "event": "tick", "data": f"n={number}"}

        return EventSourceResponse(events())

    @app.get("/forever")
    async def forever() -> EventSourceResponse:
        async def events() -> AsyncIterator[dict[str, Any]]:
            import asyncio

            while True:
                yield {"event": "tick", "data": "again"}
                await asyncio.sleep(0.05)

        return EventSourceResponse(events())

    @app.get("/plain")
    async def plain() -> dict[str, bool]:
        return {"ok": True}

    return app


async def read_events(client: httpx.AsyncClient, path: str, limit: int) -> list[str]:
    seen: list[str] = []
    async with client.stream("GET", path) as response:
        assert response.status_code == 200
        async for line in response.aiter_lines():
            if line.startswith("data:"):
                seen.append(line.removeprefix("data:").strip())
                if len(seen) == limit:
                    break
    return seen


async def test_live_server_streams_real_server_sent_events(live_server: httpx.AsyncClient) -> None:
    assert str(live_server.base_url).startswith("http://127.0.0.1:")
    assert (await live_server.get("/plain")).json() == {"ok": True}
    assert await read_events(live_server, "/count?to=3", 3) == ["n=1", "n=2", "n=3"]


async def test_live_server_works_again_in_the_next_test(live_server: httpx.AsyncClient) -> None:
    """A stream open when the test ends must not hang the teardown or poison the next test."""
    assert await read_events(live_server, "/forever", 2) == ["again", "again"]


async def test_live_server_leaves_no_shutdown_flag_behind(live_server: httpx.AsyncClient) -> None:
    assert AppStatus.should_exit is False
    assert await read_events(live_server, "/count?to=2", 2) == ["n=1", "n=2"]
