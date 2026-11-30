"""More deal data from HubSpot (PLAN-V29 T5-1), on the fake HubSpot and the test database.

Done when (PLAN-V29 T5-1), with `FakeHubSpot`:
- the new fields are read and saved, and a field HubSpot lacks only warns;
- each stage's closed flag is saved;
- deal-to-contact links are saved when the scope allows, and skipped when it doesn't;
- a full sync still removes deleted deals;
- `scripts/deal_check.py` prints counts only, never a name.

And migration 0035 runs up and down. The revision before it is read from the chain, so the test
holds when this branch joins plan-v29 (0035 then follows 0034). Made-up names only (Northwind,
Sample Logistics Pty Ltd, Jo Sample).
"""

import asyncio
import os
import sys
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from psycopg.rows import dict_row
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import BACKEND_DIR, Settings, get_settings
from core.hubspot.client import (
    HubSpotMissingScope,
    HubSpotUnavailable,
    Owner,
    Pipeline,
    Stage,
)
from core.hubspot.deals import active_deals, deal_counts
from core.hubspot.models import HubSpotDeal, HubSpotDealContact, HubSpotDealStage
from core.hubspot.sync import (
    DEAL_CONTACTS_FAILED,
    DEAL_CONTACTS_WAITING,
    SyncOut,
    begin,
    run,
)
from tests.conftest import alembic_config, server_conninfo
from tests.core.hubspot_fake import WHALES, FakeHubSpot, deal_definitions
from tests.core.test_hubspot_sync import CountingEmbedder

pytestmark = pytest.mark.integration
SETTINGS = Settings()
DEALS_REVISION = "0035_v29_deals"
# Words of the made-up data: none may reach the deal check's answer.
NAMES = (
    "Northwind",
    "Sample Logistics",
    "Jo Sample",
    "Fitout",
    "Two floors",
    "Call Jo",
    "Qualified Deal",
    "Sales Pipeline",
    "northwind.example",
)


def northwind(fake: FakeHubSpot | None = None) -> FakeHubSpot:
    """Two companies and four deals: three in open stages (one in the Whales Pipeline) and one
    won, with Contour's own fields of each kind."""
    fake = fake or FakeHubSpot(page_size=2)  # small pages, so paging is used
    fake.owners_active = [Owner("11", "Jo Sample", False)]
    fake.deal_fields = deal_definitions()
    fake.add_company("101", name="Northwind", hubspot_owner_id="11")
    fake.add_company("102", name="Sample Logistics Pty Ltd")
    fake.add_deal(
        "501",
        "101",
        contacts=["201", "202"],
        dealname="Northwind - Fitout",
        dealstage="presentationscheduled",
        pipeline="default",
        hubspot_owner_id="11",
        amount="250000",
        closedate="2027-03-31",
        hs_next_step="Call Jo Sample about the second floor",
        hs_v2_date_entered_current_stage="2026-09-30T14:30:00Z",
        notes_last_updated="2026-11-20T01:00:00Z",
        notes_next_activity_date="2026-12-01T22:00:00Z",
        num_associated_contacts="2",
        have_you_tagged_the_decision_maker_="true",
        is_there_a_strong_incumbent_="no",
        deal_overview="Two floors. Ask Jo Sample (jo@northwind.example).",
    )
    fake.add_deal(
        "502", "102", dealname="Sample Logistics - Move", dealstage="34700939", pipeline="default"
    )
    fake.add_deal(
        "503",
        "102",
        contacts=["203"],
        dealname="Sample Logistics - Signed",
        dealstage="closedwon",
        pipeline="default",
        hubspot_owner_id="11",
    )
    fake.add_deal(
        "504", "101", dealname="Northwind - Whale", dealstage="132920979", pipeline="68405822"
    )
    return fake


async def sync(
    sessions: async_sessionmaker[AsyncSession], fake: FakeHubSpot, *, mode: str = "auto"
) -> SyncOut:
    plan = await begin(sessions, trigger="command", mode=mode, settings=SETTINGS)  # type: ignore[arg-type]
    return await run(plan, sessions=sessions, hubspot=fake, embedder=CountingEmbedder())  # type: ignore[arg-type]


def nothing_changed(fake: FakeHubSpot) -> None:
    """Every record last changed in HubSpot three days ago, so a changes sync skips them."""
    long_ago = datetime.now(UTC) - timedelta(days=3)
    for record in [*fake.companies.values(), *fake.deals.values()]:
        record.updated_at = long_ago


async def deal_links(session: AsyncSession) -> dict[str, list[str]]:
    rows = await session.execute(
        select(HubSpotDealContact.hubspot_deal_id, HubSpotDealContact.hubspot_contact_id).order_by(
            HubSpotDealContact.hubspot_deal_id, HubSpotDealContact.hubspot_contact_id
        )
    )
    found: dict[str, list[str]] = {}
    for deal_id, contact_id in rows:
        found.setdefault(deal_id, []).append(contact_id)
    return found


async def deal(session: AsyncSession, deal_id: str) -> HubSpotDeal:
    session.expire_all()
    row = await session.get(HubSpotDeal, deal_id)
    assert row is not None
    return row


# --- The new fields ----------------------------------------------------------------------------


async def test_a_sync_reads_and_saves_the_new_deal_fields(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = northwind()
    out = await sync(session_factory, fake)

    assert (out.status, out.mode, out.error) == ("done", "full", None)
    assert (out.deals_read, out.deals_saved) == (4, 4)
    assert not [line for line in out.warnings if "no deal field" in line]
    fitout = await deal(session, "501")
    assert (fitout.pipeline_id, fitout.stage_id, fitout.stage) == (
        "default",
        "presentationscheduled",
        "Qualified Deal",
    )
    assert fitout.stage_entered_at == datetime(2026, 9, 30, 14, 30, tzinfo=UTC)
    assert fitout.last_activity == datetime(2026, 11, 20, 1, 0, tzinfo=UTC)
    assert fitout.next_activity_at == datetime(2026, 12, 1, 22, 0, tzinfo=UTC)
    assert fitout.contacts_count == 2
    assert fitout.custom_fields == {
        "decision_maker_tagged": "Yes",
        "strong_incumbent": "No",
        "deal_overview": "Two floors. Ask Jo Sample ([email left out]).",
    }
    move = await deal(session, "502")
    assert (move.custom_fields, move.contacts_count, move.stage_entered_at) == ({}, None, None)

    # A changes sync reads them too (a search, not a list).
    nothing_changed(fake)
    fake.deals["502"].properties |= {
        "have_you_tagged_the_decision_maker_": "false",
        "num_associated_contacts": "1",
        "hs_v2_date_entered_current_stage": "2026-11-25T00:00:00Z",
        "last_connected_call": "2026-11-26T03:00:00Z",
    }
    fake.deals["502"].updated_at = datetime.now(UTC)
    fake.calls.clear()
    again = await sync(session_factory, fake)

    assert (again.status, again.mode, again.deals_read) == ("done", "changes", 1)
    assert "search_deals" in fake.calls and "list_deals" not in fake.calls
    move = await deal(session, "502")
    assert move.custom_fields == {
        "decision_maker_tagged": "No",
        "last_connected_call": "2026-11-26",
    }
    assert move.contacts_count == 1
    assert move.stage_entered_at == datetime(2026, 11, 25, tzinfo=UTC)
    assert (await deal(session, "501")).contacts_count == 2  # not read: kept as it was


async def test_a_field_hubspot_lacks_only_warns(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    lacking = ("hs_v2_date_entered_current_stage", "last_connected_call")
    fake = northwind()
    fake.deal_fields = deal_definitions(leave_out=lacking)
    for record in fake.deals.values():  # HubSpot has no such field, so no deal holds one
        for name in lacking:
            record.properties.pop(name, None)

    out = await sync(session_factory, fake)

    assert (out.status, out.error, out.deals_saved) == ("done", None, 4)
    (warning,) = [line for line in out.warnings if "no deal field" in line]
    assert all(name in warning for name in lacking)
    assert ".yaml" not in warning and "core/" not in warning  # no file name on screen
    fitout = await deal(session, "501")
    assert fitout.stage_entered_at is None
    assert fitout.custom_fields["decision_maker_tagged"] == "Yes"  # the rest was saved
    assert fitout.contacts_count == 2


# --- Each stage's closed flag ------------------------------------------------------------------


async def stages(session: AsyncSession) -> dict[tuple[str, str], tuple[str, bool, int]]:
    rows = await session.scalars(select(HubSpotDealStage))
    return {(s.pipeline_id, s.stage_id): (s.label, s.closed, s.display_order) for s in rows}


async def active_ids(session: AsyncSession) -> list[str]:
    session.expire_all()
    found = await session.scalars(active_deals().order_by(HubSpotDeal.hubspot_deal_id))
    return [row.hubspot_deal_id for row in found]


async def test_each_stages_closed_flag_is_saved_and_kept_up_to_date(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = northwind()
    await sync(session_factory, fake)

    assert await stages(session) == {
        ("default", "34700939"): ("Unqualified Information Deal", False, 0),
        ("default", "presentationscheduled"): ("Qualified Deal", False, 3),
        ("default", "closedwon"): ("Ordered - Contract Signed", True, 12),
        ("default", "closedlost"): ("Closed lost", True, 13),
        ("default", "contractsent"): ("Dissolved", True, 14),
        ("68405822", "132920979"): ("Unqualified Deal", False, 0),
    }
    assert await active_ids(session) == ["501", "502", "504"]  # 503 is won: closed

    # HubSpot closes a stage and drops two. The next sync follows, though no deal changed.
    fake.pipeline_list = [
        Pipeline(
            "default",
            "Sales Pipeline",
            (
                Stage("34700939", "Unqualified Information Deal", True, 0),
                Stage("presentationscheduled", "Qualified Deal", False, 3),
                Stage("closedwon", "Ordered - Contract Signed", True, 12),
            ),
        ),
        WHALES,
    ]
    nothing_changed(fake)
    out = await sync(session_factory, fake)

    assert (out.mode, out.deals_read) == ("changes", 0)
    session.expire_all()
    after = await stages(session)
    assert set(after) == {
        ("default", "34700939"),
        ("default", "presentationscheduled"),
        ("default", "closedwon"),
        ("68405822", "132920979"),
    }
    assert after[("default", "34700939")][1] is True
    assert await active_ids(session) == ["501", "504"]

    # No pipelines at all is more likely a fault than a HubSpot with none: the stages stay.
    fake.pipeline_list = []
    await sync(session_factory, fake)
    session.expire_all()
    assert await stages(session) == after


# --- The contacts on each deal -----------------------------------------------------------------


async def test_the_contacts_on_deals_are_saved_when_the_scope_allows(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = northwind()
    fake.grant_people()  # the key may read contacts
    out = await sync(session_factory, fake)

    assert "linked_deals_contacts" in fake.calls
    assert DEAL_CONTACTS_WAITING not in out.warnings
    assert await deal_links(session) == {"501": ["201", "202"], "503": ["203"]}

    # In HubSpot, 201 leaves the Northwind deal and 205 joins it. 503 doesn't change, so a
    # changes sync doesn't read it and keeps its contact.
    nothing_changed(fake)
    fake.deals["501"].contacts = ("202", "205")
    fake.deals["501"].updated_at = datetime.now(UTC)
    again = await sync(session_factory, fake)

    assert (again.mode, again.deals_read) == ("changes", 1)
    assert await deal_links(session) == {"501": ["202", "205"], "503": ["203"]}


async def test_the_contacts_on_deals_are_skipped_without_the_scope_and_kept_on_a_failure(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = northwind()
    # HubSpot's answer to a key without the contacts scope (expected, TBC).
    fake.fail["linked_deals_contacts"] = [HubSpotMissingScope(["crm.objects.contacts.read"])]
    out = await sync(session_factory, fake)

    assert (out.status, out.error, out.deals_saved) == ("done", None, 4)
    assert DEAL_CONTACTS_WAITING in out.warnings
    assert await deal_links(session) == {}
    assert (await deal(session, "501")).contacts_count == 2  # HubSpot's own count still comes

    # Once the scope is there, the next sync saves them.
    out = await sync(session_factory, fake, mode="full")
    assert DEAL_CONTACTS_WAITING not in out.warnings
    assert await deal_links(session) == {"501": ["201", "202"], "503": ["203"]}

    # A HubSpot failure there is one warning: the deals are saved, and the links stay.
    fake.fail["linked_deals_contacts"] = [HubSpotUnavailable("HubSpot is busy", "Try again.")]
    fake.deals["501"].contacts = ()
    fake.deals["501"].properties["dealname"] = "Northwind - Fitout, stage 2"
    out = await sync(session_factory, fake, mode="full")

    assert (out.status, out.error) == ("done", None)
    assert DEAL_CONTACTS_FAILED in out.warnings
    assert (await deal(session, "501")).name == "Northwind - Fitout, stage 2"
    assert await deal_links(session) == {"501": ["201", "202"], "503": ["203"]}


# --- A full sync still removes deleted deals ---------------------------------------------------


async def test_a_full_sync_still_removes_deleted_deals_and_their_contacts(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    fake = northwind()
    await sync(session_factory, fake)
    assert await deal_links(session) == {"501": ["201", "202"], "503": ["203"]}

    del fake.deals["501"]  # deleted in HubSpot
    out = await sync(session_factory, fake, mode="full")

    assert (out.status, out.mode, out.deals_removed) == ("done", "full", 1)
    session.expire_all()
    assert await session.get(HubSpotDeal, "501") is None
    assert await deal_links(session) == {"503": ["203"]}  # its contacts went with it
    assert (await deal(session, "504")).pipeline_id == "68405822"  # the others stay whole
    total = await session.scalar(select(func.count()).select_from(HubSpotDeal))
    assert total == 3


# --- The deal check ----------------------------------------------------------------------------


async def test_the_deal_check_counts_and_never_names_anyone(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await sync(session_factory, northwind())

    counts = await deal_counts(session)
    assert counts.model_dump() == {
        "deals": 4,
        "from_sync": 4,
        "stages": 6,
        "closed_stages": 3,
        "unknown_stage": 0,
        "active": 3,  # 501, 502 and 504; 503 is won
        "owner": 1,
        "amount": 1,
        "close_date": 1,
        "next_step": 1,
        "stage_entered": 1,
        "last_activity": 1,
        "next_activity": 1,
        "contacts_count": 1,
        "linked_contacts": 1,  # 503 has a contact too, but it is closed
        "custom": {
            "decision_maker_tagged": 1,
            "strong_incumbent": 1,
            "two_contacts_added": 0,
            "second_contact_talked_to": 0,
            "last_connected_call": 0,
            "deal_overview": 1,
            "risks_and_challenges": 0,
        },
    }

    # The script itself, as Al-khair runs it, on this test database (the environment names it).
    script = await asyncio.create_subprocess_exec(
        sys.executable,
        "scripts/deal_check.py",
        cwd=BACKEND_DIR,
        env=os.environ.copy(),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, err = await asyncio.wait_for(script.communicate(), timeout=120)
    printed, problems = out.decode(), err.decode()
    assert script.returncode == 0, problems
    assert "Deals in our copy: 4 (4 from the sync, 0 from an export)." in printed
    assert "Active deals (in a stage HubSpot doesn't mark closed): 3." in printed
    assert "decision_maker_tagged (Contour's own field)" in printed
    for words in NAMES:
        assert words not in printed and words not in problems, words


async def test_a_deal_whose_stage_our_copy_doesnt_know_isnt_active(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """An export row has no stage ids, so it isn't active until the sync reads it."""
    await sync(session_factory, northwind())
    session.add(HubSpotDeal(hubspot_deal_id="900", hubspot_company_id="101", name="Northwind"))
    await session.commit()

    counts = await deal_counts(session)
    assert (counts.deals, counts.from_sync, counts.unknown_stage, counts.active) == (5, 4, 1, 3)
    assert "900" not in await active_ids(session)


# --- Migration 0035 ----------------------------------------------------------------------------


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo)."""
    settings = get_settings()
    name = f"{settings.postgres_db}_migdeals"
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


NEW_COLUMNS = (
    "pipeline_id",
    "stage_entered_at",
    "last_activity",
    "next_activity_at",
    "contacts_count",
    "custom_fields",
)


def what_is_there(conninfo: str) -> dict[str, Any]:
    with psycopg.connect(conninfo, autocommit=True, row_factory=dict_row) as connection:
        tables = connection.execute(
            "SELECT to_regclass('core.hubspot_deal_stages') AS stages, "
            "to_regclass('core.hubspot_deal_contacts') AS contacts, "
            "to_regclass('companies.deal_reviews') AS reviews"
        ).fetchone()
        columns = connection.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'core' AND table_name = 'hubspot_deals'"
        ).fetchall()
        index = connection.execute(
            "SELECT to_regclass('core.ix_hubspot_deals_owner_id') AS owner_index"
        ).fetchone()
    assert tables is not None and index is not None
    return {
        "stages": tables["stages"] is not None,
        "contacts": tables["contacts"] is not None,
        "reviews": tables["reviews"] is not None,  # PLAN-V29 T5-3
        "owner_index": index["owner_index"] is not None,
        "new_columns": sorted({row["column_name"] for row in columns} & set(NEW_COLUMNS)),
    }


def test_0035_adds_the_deal_data_and_runs_down(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    before = ScriptDirectory.from_config(config).get_revision(DEALS_REVISION).down_revision
    assert isinstance(before, str)
    command.upgrade(config, before)
    nothing = {
        "stages": False,
        "contacts": False,
        "reviews": False,
        "owner_index": False,
        "new_columns": [],
    }
    assert what_is_there(conninfo) == nothing
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO core.hubspot_companies (hubspot_id, name, source) "
            "VALUES ('101', 'Northwind', 'api')"
        )
        connection.execute(
            "INSERT INTO core.hubspot_deals (hubspot_deal_id, hubspot_company_id, name, stage_id) "
            "VALUES ('501', '101', 'Northwind - Fitout', 'presentationscheduled')"
        )

    command.upgrade(config, DEALS_REVISION)
    assert what_is_there(conninfo) == {
        "stages": True,
        "contacts": True,
        "reviews": True,
        "owner_index": True,
        "new_columns": sorted(NEW_COLUMNS),
    }
    with psycopg.connect(conninfo, autocommit=True, row_factory=dict_row) as connection:
        row = connection.execute(
            f"SELECT {', '.join(NEW_COLUMNS)} FROM core.hubspot_deals"
        ).fetchone()
        assert row == dict.fromkeys(NEW_COLUMNS) | {"custom_fields": {}}  # the deal there is kept
        connection.execute(
            "INSERT INTO core.hubspot_deal_stages (pipeline_id, stage_id, pipeline, label, closed) "
            "VALUES ('default', 'presentationscheduled', 'Sales Pipeline', 'Qualified Deal', false)"
        )
        connection.execute(
            "INSERT INTO core.hubspot_deal_contacts (hubspot_deal_id, hubspot_contact_id) "
            "VALUES ('501', '201')"
        )
        with pytest.raises(psycopg.errors.ForeignKeyViolation):  # no deal 999
            connection.execute(
                "INSERT INTO core.hubspot_deal_contacts (hubspot_deal_id, hubspot_contact_id) "
                "VALUES ('999', '201')"
            )
        with pytest.raises(psycopg.errors.NotNullViolation):  # a stage needs HubSpot's flag
            connection.execute(
                "INSERT INTO core.hubspot_deal_stages (pipeline_id, stage_id, pipeline, label) "
                "VALUES ('default', 'closedwon', 'Sales Pipeline', 'Ordered - Contract Signed')"
            )
        # A review (T5-3): one running for a deal at a time, and a ready one has its body.
        connection.execute(
            "INSERT INTO companies.deal_reviews (id, hubspot_deal_id) VALUES (%s, '501')",
            (uuid.uuid4(),),
        )
        with pytest.raises(psycopg.errors.UniqueViolation):
            connection.execute(
                "INSERT INTO companies.deal_reviews (id, hubspot_deal_id) VALUES (%s, '501')",
                (uuid.uuid4(),),
            )
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(
                "INSERT INTO companies.deal_reviews (id, hubspot_deal_id, status, finished_at) "
                "VALUES (%s, '502', 'ready', now())",
                (uuid.uuid4(),),
            )
        connection.execute("DELETE FROM core.hubspot_deals")
        left = connection.execute("SELECT count(*) AS n FROM core.hubspot_deal_contacts").fetchone()
        assert left == {"n": 0}  # a link goes with its deal
        kept_review = connection.execute(
            "SELECT count(*) AS n FROM companies.deal_reviews"
        ).fetchone()
        assert kept_review == {"n": 1}  # a review is a soft link: the deal going leaves it
        connection.execute(
            "INSERT INTO core.hubspot_deals (hubspot_deal_id, hubspot_company_id, name) "
            "VALUES ('502', '101', 'Northwind - Move')"
        )
    command.upgrade(config, "head")
    command.check(config)  # the models declare the same tables, columns and index

    command.downgrade(config, before)
    assert what_is_there(conninfo) == nothing
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute("SELECT hubspot_deal_id FROM core.hubspot_deals").fetchall()
    assert kept == [("502",)]  # going down keeps the deals
    command.upgrade(config, "head")
    assert what_is_there(conninfo)["new_columns"] == sorted(NEW_COLUMNS)
