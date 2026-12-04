"""PLAN-V31 T1-2: the request log keeps each request's time and effort, and reads back each step's
usual time and failures. Migration 0039 goes up and down on a throwaway database, so the shared
test database is never rolled back."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any, cast

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from pydantic import BaseModel
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.claude.client import Reply
from core.claude.pricing import Usage
from core.config import get_settings
from core.searches.models import SearchLog
from core.searches.service import StepTimes, log_reply, step_times
from tests.conftest import alembic_config, server_conninfo

MIGRATION = "0039_v31_ai_tasks"
BEFORE = "0038_v30_tracking"
NEW = ("duration_ms", "effort")


class Answer(BaseModel):
    summary: str


def reply(
    *, effort: str | None = "medium", duration_ms: int | None = 18_500, ok: bool = True
) -> Reply[Answer]:
    return Reply(
        model="claude-opus-5-5",
        stop_reason="end_turn" if ok else "max_tokens",
        parsed=Answer(summary="Northwind is moving its head office") if ok else None,
        text="",
        sources=(),
        queries=(),
        usage=Usage(input_tokens=1_000, output_tokens=200),
        cost_usd=Decimal("0.02"),
        request_id="req_northwind",
        effort=effort,
        max_tokens=32_000,
        duration_ms=duration_ms,
    )


class Collector:
    """Stands in for a session: it keeps what `log_reply` adds."""

    def __init__(self) -> None:
        self.rows: list[Any] = []

    def add(self, row: Any) -> None:
        self.rows.append(row)


def test_a_logged_request_keeps_its_time_and_its_effort() -> None:
    collector = Collector()
    log_reply(collector, reply(), app="companies", step="prep:script")  # type: ignore[arg-type]
    blank = reply(effort=None, duration_ms=None)  # a test's fake may leave them out
    log_reply(collector, blank, app="companies", step="prep:script")  # type: ignore[arg-type]
    first, second = collector.rows
    assert (first.duration_ms, first.effort) == (18_500, "medium")
    assert (second.duration_ms, second.effort) == (None, None)


@pytest.mark.integration
async def test_the_time_and_the_effort_are_saved_with_the_request(session: AsyncSession) -> None:
    log_reply(session, reply(effort="low", duration_ms=4_250), app="companies", step="deal:review")
    await session.commit()
    saved = (await session.scalars(select(SearchLog))).one()
    assert (saved.step, saved.duration_ms, saved.effort) == ("deal:review", 4_250, "low")


# --- The usual time and the failures ----------------------------------------------------------


def logged(step: str, ms: int | None, *, ok: bool = True, days_ago: float = 1) -> SearchLog:
    return SearchLog(
        app="companies",
        step=step,
        model="claude-sonnet-5-5",
        cost_usd=Decimal("0.02"),
        answer_ok=ok,
        stop_reason="end_turn" if ok else "max_tokens",
        duration_ms=ms,
        effort=None if ms is None else "medium",
        created_at=datetime.now(UTC) - timedelta(days=days_ago),
    )


@pytest.mark.integration
async def test_each_step_has_its_median_time_and_its_failures_in_one_query(
    engine: AsyncEngine, session: AsyncSession
) -> None:
    session.add_all(
        [
            *(logged("deal_review", ms) for ms in (12_000, 30_000, 18_000, 400_000)),
            logged("deal_review", 20_000, ok=False),  # a cut-off counts, its time too
            logged("deal_review", None),  # logged before migration 0039: no time
            logged("deal_review", 9_000, ok=False, days_ago=31),  # too old
            *(logged("prep:web", ms) for ms in (40_000, 50_000, 60_000, 70_000)),
            logged("prep:script", 5_000, days_ago=40),  # too old
            logged("notes:sort", 2_000),  # not asked for
        ]
    )
    await session.commit()
    statements: list[str] = []

    def count(*args: Any) -> None:
        statements.append(str(args[2]))

    event.listen(engine.sync_engine, "before_cursor_execute", count)
    try:
        times = await step_times(session, ["deal_review", "prep:web", "prep:script", "why"])
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", count)
    assert len(statements) == 1
    assert times == {
        "deal_review": StepTimes("deal_review", requests=6, timed=5, usual_ms=20_000, failures=1),
        "prep:web": StepTimes("prep:web", requests=4, timed=4, usual_ms=None, failures=0),
        "prep:script": StepTimes("prep:script", requests=0, timed=0, usual_ms=None, failures=0),
        "why": StepTimes("why", requests=0, timed=0, usual_ms=None, failures=0),
    }


@pytest.mark.integration
async def test_one_step_reads_the_same_and_an_even_count_takes_the_middle_two(
    session: AsyncSession,
) -> None:
    times = (10_000, 20_000, 30_000, 40_000, 50_000, 61_001)
    session.add_all(logged("meetings:form", ms, days_ago=2) for ms in times)
    await session.commit()
    [one] = (await step_times(session, ["meetings:form"])).values()
    assert (one.timed, one.usual_ms) == (6, 35_000)  # halfway between 30,000 and 40,000
    assert (await step_times(session, ["meetings:form"], days=1)) == {
        "meetings:form": StepTimes("meetings:form", 0, 0, None, 0)  # every row is 2 days old
    }
    assert await step_times(session, []) == {}


async def test_a_look_back_of_less_than_a_day_is_a_mistake() -> None:
    with pytest.raises(ValueError, match="days must be 1 or more"):
        await step_times(cast(AsyncSession, None), ["deal_review"], days=0)


# --- Migration 0039 ------------------------------------------------------------------------------


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo)."""
    settings = get_settings()
    name = f"{settings.postgres_db}_mig39"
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


def new_columns(conninfo: str) -> dict[str, tuple[str, str, str | None]]:
    """The two new columns of core.searches, by name: (type, nullable, default)."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT column_name, data_type, is_nullable, column_default "
            "FROM information_schema.columns WHERE table_schema = 'core' "
            "AND table_name = 'searches' AND column_name = ANY(%s)",
            (list(NEW),),
        ).fetchall()
    return {name: (kind, nullable, default) for name, kind, nullable, default in found}


@pytest.mark.integration
def test_0039_adds_the_time_and_the_effort_after_0038_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE
    assert len(script.get_heads()) == 1

    command.upgrade(config, BEFORE)
    assert new_columns(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO core.searches (id, app, step, model, queries, sources, web_searches, "
            "web_fetches, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, "
            "cost_usd, answer_ok) VALUES (gen_random_uuid(), 'companies', 'prep:script', "
            "'claude-opus-5-5', '[]', '[]', 0, 0, 1000, 200, 0, 0, 0.02, true)"
        )

    command.upgrade(config, MIGRATION)
    assert new_columns(conninfo) == {
        "duration_ms": ("integer", "YES", None),
        "effort": ("character varying", "YES", None),
    }
    with psycopg.connect(conninfo, autocommit=True) as connection:
        before = connection.execute("SELECT duration_ms, effort FROM core.searches").fetchall()
        assert before == [(None, None)]  # a request logged before keeps no time and no effort

    command.downgrade(config, BEFORE)
    assert new_columns(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute("SELECT count(*) FROM core.searches").fetchone()
        assert kept == (1,)  # going down drops the two columns, never the rows
    command.upgrade(config, "head")
    assert set(new_columns(conninfo)) == set(NEW)
    command.check(config)  # the model declares the same columns, at the newest migration
