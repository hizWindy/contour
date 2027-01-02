"""The migration 0058_v41_calendar_assistant (PLAN-V41 T1-5), on a throwaway database: up, down and
up again with rows in it. Then the new tables' own rules, on the test database: one row where there
must be one, and no row that says two things at once. Made-up names only (Northwind, Jo Sample).
"""

import uuid
from datetime import UTC, date, datetime
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import CheckConstraint, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar.tables import Booking, Connection
from apps.companies.helper_models import (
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
from apps.companies.tables import MeetingForm
from core.auth.models import User
from core.db.base import Base
from tests.conftest import alembic_config

MIGRATION = "0058_v41_calendar_assistant"
BEFORE = "0057_user_department"
NEW_TABLES = {
    "week_summaries",
    "promise_reads",
    "promises",
    "thank_yous",
    "day_plans",
    "weekly_summaries",
    "call_tips",
    "call_rests",
}
NEW_COLUMNS = {
    ("calendar", "bookings"): {"about", "about_in_invite", "online_with", "join_url"},
    ("calendar", "connections"): {"teams_ok", "teams_checked_at"},
    ("companies", "meeting_forms"): {"about"},
    ("companies", "weekly_reports"): {"so_far", "filled_at"},
}
OWNER_INDEX = "ix_hubspot_calls_owner_called_at"
MONDAY, TUESDAY = date(2027, 1, 4), date(2027, 1, 5)
NOON = datetime(2027, 1, 5, 1, tzinfo=UTC)  # noon on Tuesday 5 Jan in Melbourne


# --- The migration -------------------------------------------------------------------------------


def names(conninfo: str, query: str, *values: Any) -> set[str]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        return {row[0] for row in connection.execute(query, values).fetchall()}


def new_tables(conninfo: str) -> set[str]:
    query = "SELECT table_name FROM information_schema.tables WHERE table_schema = 'companies'"
    return names(conninfo, query) & NEW_TABLES


def new_columns(conninfo: str) -> dict[tuple[str, str], set[str]]:
    query = (
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = %s AND table_name = %s"
    )
    return {
        table: names(conninfo, query, *table) & columns for table, columns in NEW_COLUMNS.items()
    }


def has_the_index(conninfo: str) -> bool:
    return bool(
        names(conninfo, "SELECT indexname FROM pg_indexes WHERE indexname = %s", OWNER_INDEX)
    )


OLD_ROWS = """
INSERT INTO core.users (id, email, name, password_hash)
VALUES ('00000000-0000-0000-0000-000000000001', 'jo@example.test', 'Jo Sample', 'not-a-hash');
INSERT INTO core.hubspot_calls (hubspot_id, owner_id, called_at) VALUES ('k1', '11', now());
INSERT INTO calendar.connections (user_id, status)
VALUES ('00000000-0000-0000-0000-000000000001', 'connecting');
INSERT INTO calendar.bookings
    (id, user_id, source, send_key, title, starts_at, ends_at, time_zone, place_kind)
VALUES ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001',
    'calendar', 'key-1', 'Northwind and Contour', now(), now() + interval '1 hour',
    'Australia/Melbourne', 'online');
INSERT INTO companies.meeting_forms (id, company_key, company_name, title, starts_at, status)
VALUES ('00000000-0000-0000-0000-000000000003', '101', 'Northwind', 'A walk-through', now(),
    'draft');
INSERT INTO companies.weekly_reports (id, user_id, week_start, status, answers)
VALUES ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001',
    '2026-12-28', 'ready', '["Northwind said yes."]');
"""
NEW_ROWS = """
INSERT INTO companies.day_plans (id, user_id, day)
VALUES ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001',
    '2027-01-05');
INSERT INTO companies.promise_reads (id, source, source_id, company_key)
VALUES ('00000000-0000-0000-0000-000000000006', 'call', 'k1', '101');
INSERT INTO companies.promises
    (id, read_id, position, source, source_id, company_key, company_name, words, quote, said_at)
VALUES ('00000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000006', 0, 'call',
    'k1', '101', 'Northwind', 'Send the floor plans', 'I''ll send the floor plans.', now());
UPDATE calendar.bookings SET about = 'The two test fits', online_with = 'teams';
"""
# What the rows from before look like once the migration has run.
AS_THEY_WERE = """
SELECT
    (SELECT about IS NULL AND NOT about_in_invite AND online_with IS NULL AND join_url IS NULL
     FROM calendar.bookings),
    (SELECT teams_ok IS NULL AND teams_checked_at IS NULL FROM calendar.connections),
    (SELECT about IS NULL FROM companies.meeting_forms),
    (SELECT so_far = '{}'::jsonb AND filled_at IS NULL AND answers = '["Northwind said yes."]'
     FROM companies.weekly_reports)
"""
COUNTS = """
SELECT (SELECT count(*) FROM core.users), (SELECT count(*) FROM core.hubspot_calls),
    (SELECT count(*) FROM calendar.connections), (SELECT count(*) FROM calendar.bookings),
    (SELECT count(*) FROM companies.meeting_forms), (SELECT count(*) FROM companies.weekly_reports)
"""


@pytest.mark.integration
def test_0058_runs_up_down_and_up_again_and_keeps_every_row(scratch_url: tuple[str, str]) -> None:
    url, conninfo = scratch_url
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE
    assert len(script.get_heads()) == 1

    nothing = {table: set[str]() for table in NEW_COLUMNS}
    command.upgrade(config, BEFORE)
    assert (new_tables(conninfo), new_columns(conninfo)) == (set(), nothing)
    assert not has_the_index(conninfo)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(OLD_ROWS)

    command.upgrade(config, MIGRATION)
    assert (new_tables(conninfo), new_columns(conninfo)) == (NEW_TABLES, NEW_COLUMNS)
    assert has_the_index(conninfo)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute(AS_THEY_WERE).fetchone() == (True, True, True, True)
        connection.execute(NEW_ROWS)

    command.downgrade(config, BEFORE)  # down with rows in it
    assert (new_tables(conninfo), new_columns(conninfo)) == (set(), nothing)
    assert not has_the_index(conninfo)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute(COUNTS).fetchone() == (1, 1, 1, 1, 1, 1)

    command.upgrade(config, "head")
    assert (new_tables(conninfo), new_columns(conninfo)) == (NEW_TABLES, NEW_COLUMNS)
    command.check(config)  # the models declare the same tables, columns and indexes
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute(COUNTS).fetchone() == (1, 1, 1, 1, 1, 1)


@pytest.mark.integration
async def test_the_database_has_every_check_the_models_name(session: AsyncSession) -> None:
    """Alembic's own check doesn't look at these rules, so a rule added to a model alone would
    never reach the database."""
    found = await session.execute(
        text("SELECT conrelid::regclass::text, conname FROM pg_constraint WHERE contype = 'c'")
    )
    in_database: dict[str, set[str]] = {}
    for table, name in found:
        in_database.setdefault(table, set()).add(name)
    for full in (
        *(f"companies.{table}" for table in NEW_TABLES),
        *(f"{schema}.{table}" for schema, table in NEW_COLUMNS),
    ):
        declared = {
            str(rule.name)
            for rule in Base.metadata.tables[full].constraints
            if isinstance(rule, CheckConstraint)
        }
        assert in_database.get(full, set()) == declared, full


@pytest.mark.integration
async def test_a_persons_newest_calls_come_from_the_index(session: AsyncSession) -> None:
    """Try again's read (T3-1): by owner, the newest first, with nothing left to sort."""
    await session.execute(text("SET LOCAL enable_seqscan = off"))
    plan = await session.scalars(
        text(
            "EXPLAIN SELECT hubspot_id FROM core.hubspot_calls WHERE owner_id = '11' "
            "AND called_at >= '2026-12-22' ORDER BY called_at DESC"
        )
    )
    lines = "\n".join(plan)
    assert OWNER_INDEX in lines
    assert "Sort" not in lines


# --- The tables' own rules -----------------------------------------------------------------------


@pytest.fixture
async def jo(session: AsyncSession) -> User:
    person = User(email="jo@example.test", name="Jo Sample", password_hash="not-a-hash")
    session.add(person)
    await session.flush()
    return person


@pytest.fixture
async def read(session: AsyncSession) -> PromiseRead:
    row = PromiseRead(source="call", source_id="k1", company_key="101")
    session.add(row)
    await session.flush()
    return row


def good(model: type[Any], jo: User, read: PromiseRead) -> dict[str, Any]:
    """A row that is fine as it is, for each table."""
    company = {"company_key": "101", "company_name": "Northwind"}
    rows: dict[type[Any], dict[str, Any]] = {
        WeekSummary: {"user_id": jo.id, "week_start": MONDAY},
        PromiseRead: {"source": "meeting", "source_id": "m1", "company_key": "101"},
        Promise: {
            **company,
            "read_id": read.id,
            "position": 0,
            "source": "call",
            "source_id": "k1",
            "words": "Send the floor plans",
            "quote": "I'll send the floor plans by Friday.",
            "said_at": NOON,
        },
        ThankYou: {
            **company,
            "meeting_id": "m1",
            "trigger": "notes",
            "title": "A walk-through",
            "held_at": NOON,
        },
        DayPlan: {"user_id": jo.id, "day": TUESDAY},
        TeamSummary: {"week_start": MONDAY},
        CallTips: {"user_id": jo.id},
        CallRest: {"user_id": jo.id, "contact_id": "c1", "company_key": "101"},
        WeeklyReport: {"user_id": jo.id, "week_start": MONDAY, "status": "ready"},
        Connection: {"user_id": jo.id, "status": "connected"},
        Booking: {
            "user_id": jo.id,
            "source": "calendar",
            "send_key": "key-1",
            "title": "Northwind and Contour",
            "starts_at": NOON,
            "ends_at": datetime(2027, 1, 5, 2, tzinfo=UTC),
            "time_zone": "Australia/Melbourne",
            "place_kind": "online",
        },
        MeetingForm: {**company, "title": "A walk-through", "starts_at": NOON, "status": "draft"},
    }
    return rows[model]


async def refused_by(session: AsyncSession, row: Any) -> str:
    """The rule that refuses this row."""
    with pytest.raises(IntegrityError) as refused:
        async with session.begin_nested():
            session.add(row)
    return str(refused.value.orig.diag.constraint_name)  # type: ignore[union-attr]


@pytest.mark.integration
@pytest.mark.parametrize(
    ("model", "changes", "rule"),
    [
        # A week starts on a Monday.
        (WeekSummary, {"week_start": TUESDAY}, "ck_week_summaries_week_start"),
        (TeamSummary, {"week_start": TUESDAY}, "ck_weekly_summaries_week_start"),
        # Written, or on its way: never both.
        (WeekSummary, {"status": "ready"}, "ck_week_summaries_finished_at"),
        (ThankYou, {"status": "ready"}, "ck_thank_yous_finished_at"),
        (DayPlan, {"finished_at": NOON}, "ck_day_plans_finished_at"),
        (PromiseRead, {"status": "read"}, "ck_promise_reads_finished_at"),
        # A failure says why.
        (WeekSummary, {"status": "failed", "finished_at": NOON}, "ck_week_summaries_error"),
        (PromiseRead, {"status": "failed", "finished_at": NOON}, "ck_promise_reads_error"),
        (ThankYou, {"status": "failed", "finished_at": NOON}, "ck_thank_yous_error"),
        (DayPlan, {"status": "failed", "finished_at": NOON}, "ck_day_plans_error"),
        (TeamSummary, {"status": "failed", "finished_at": NOON}, "ck_weekly_summaries_error"),
        (CallTips, {"status": "failed", "finished_at": NOON}, "ck_call_tips_error"),
        # Only the lists' own words.
        (WeekSummary, {"trigger": "cron"}, "ck_week_summaries_trigger"),
        (WeekSummary, {"status": "sent", "finished_at": NOON}, "ck_week_summaries_status"),
        (DayPlan, {"trigger": "change"}, "ck_day_plans_trigger"),
        (ThankYou, {"trigger": "job"}, "ck_thank_yous_trigger"),
        (PromiseRead, {"source": "email"}, "ck_promise_reads_source"),
        (Promise, {"state": "late", "decided_at": NOON}, "ck_promises_state"),
        # A count of today's rewrites says which day it is for.
        (WeekSummary, {"change_rewrites": 1}, "ck_week_summaries_rewrites_on"),
        (DayPlan, {"remakes": -1}, "ck_day_plans_remakes"),
        # A note goes under an id.
        (PromiseRead, {"source_id": " "}, "ck_promise_reads_source_id"),
        # A promise: 160 letters, with the words that show it.
        (Promise, {"words": "a" * 161}, "ck_promises_words"),
        (Promise, {"quote": " "}, "ck_promises_quote"),
        # Who decided, and when, go with the decision.
        (Promise, {"state": "done"}, "ck_promises_decided_at"),
        (Promise, {"decided_at": NOON}, "ck_promises_decided_at"),
        # A task's facts need the task.
        (Promise, {"task_state": "done"}, "ck_promises_task"),
        (Promise, {"hubspot_task_id": "t1"}, "ck_promises_task"),
        (Promise, {"hubspot_task_id": "t1", "task_link": "guessed"}, "ck_promises_task_link"),
        # A thank-you email is for a meeting, and someone you stopped ringing is someone.
        (ThankYou, {"meeting_id": None}, "ck_thank_yous_meeting"),
        (CallRest, {"contact_id": None, "company_key": None}, "ck_call_rests_who"),
        # Calendar: three platforms, a safe link, and a box of 1,000 letters.
        (Booking, {"online_with": "skype"}, "ck_bookings_online_with"),
        (Booking, {"join_url": "http://example.test/j/1"}, "ck_bookings_join_url"),
        (Booking, {"about": "a" * 1001}, "ck_bookings_about"),
        (MeetingForm, {"about": "a" * 1001}, "ck_meeting_forms_about"),
        # "It can make Teams meetings" says when Outlook was asked.
        (Connection, {"teams_ok": True}, "ck_connections_teams_ok"),
    ],
)
async def test_a_row_that_says_two_things_at_once_is_refused(
    session: AsyncSession,
    jo: User,
    read: PromiseRead,
    model: type[Any],
    changes: dict[str, Any],
    rule: str,
) -> None:
    assert await refused_by(session, model(**{**good(model, jo, read), **changes})) == rule
    async with session.begin_nested():  # the same row without the change is fine
        session.add(model(**good(model, jo, read)))


@pytest.mark.integration
@pytest.mark.parametrize(
    ("model", "changes", "rule"),
    [
        (WeekSummary, {}, "ux_week_summaries_person_week"),
        (PromiseRead, {}, "ux_promise_reads_source"),
        (Promise, {"words": "Ring back"}, "ux_promises_read_position"),
        (ThankYou, {}, "ux_thank_yous_meeting"),
        (DayPlan, {}, "ux_day_plans_person_day"),
        (TeamSummary, {}, "ux_weekly_summaries_week"),
        (CallTips, {}, "ux_call_tips_person"),
        (CallRest, {"company_key": "102"}, "ux_call_rests_contact"),
    ],
)
async def test_a_second_one_is_refused_so_nothing_is_paid_for_twice(
    session: AsyncSession,
    jo: User,
    read: PromiseRead,
    model: type[Any],
    changes: dict[str, Any],
    rule: str,
) -> None:
    session.add(model(**good(model, jo, read)))
    await session.flush()
    assert await refused_by(session, model(**{**good(model, jo, read), **changes})) == rule


@pytest.mark.integration
async def test_one_thank_you_for_a_booking_hubspot_never_got(
    session: AsyncSession, jo: User, read: PromiseRead
) -> None:
    """A booking with HubSpot's half off has no meeting id. Two such meetings each get a draft, and
    the same one gets one."""
    mine = {**good(ThankYou, jo, read), "meeting_id": None}
    first, second = uuid.uuid4(), uuid.uuid4()
    session.add_all([ThankYou(**mine, booking_id=first), ThankYou(**mine, booking_id=second)])
    await session.flush()
    assert await refused_by(session, ThankYou(**mine, booking_id=first)) == "ux_thank_yous_booking"


@pytest.mark.integration
async def test_you_can_stop_ringing_a_company_and_still_someone_there(
    session: AsyncSession, jo: User, read: PromiseRead
) -> None:
    """A call with no contact is the company's own row, once. A person there has their own."""
    company = {"user_id": jo.id, "company_key": "101", "company_name": "Northwind"}
    session.add_all([CallRest(**company), CallRest(**company, contact_id="c1")])
    await session.flush()
    assert await refused_by(session, CallRest(**company)) == "ux_call_rests_company"
