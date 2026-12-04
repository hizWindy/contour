"""PLAN-V31 T1-2: the request log keeps each request's time and effort. Migration 0039 goes up and
down on a throwaway database, so the shared test database is never rolled back."""

from collections.abc import Iterator
from decimal import Decimal
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.claude.client import Reply
from core.claude.pricing import Usage
from core.config import get_settings
from core.searches.models import SearchLog
from core.searches.service import log_reply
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
