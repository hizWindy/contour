"""The research reports table (PLAN-V29 T3-1, migration 0033).

- migration 0033 adds `companies.research_reports` with its indexes, runs down, and the models
  match it;
- the checks: a finished report has its body, a failed one its words, a running one neither and
  no end time; the status and style lists; no empty key; no cost below zero;
- one report for each run;
- a report outlives its run and the person who started it.

The revision before 0033 is read from the chain, so the test holds when PLAN-V29's lanes join
(0033 then comes after 0032). Made-up names only (Northwind).
"""

import uuid
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from tests.conftest import alembic_config

pytestmark = pytest.mark.integration
RESEARCH = "0033_v29_research"
INDEXES = [
    "ix_research_reports_created_at",
    "ix_research_reports_domain",
    "ix_research_reports_hubspot",
    "ix_research_reports_made_by",
    "ix_research_reports_name",
    "pk_research_reports",
    "ux_research_reports_run",
]


def what_is_there(conninfo: str) -> tuple[object, list[str]]:
    """The table and its indexes."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        table = connection.execute("SELECT to_regclass('companies.research_reports')").fetchone()
        indexes = connection.execute(
            "SELECT indexname FROM pg_indexes "
            "WHERE schemaname = 'companies' AND tablename = 'research_reports' ORDER BY indexname"
        ).fetchall()
    return (table[0] if table else None), [name for (name,) in indexes]


def add_report(connection: psycopg.Connection[Any], **values: object) -> uuid.UUID:
    report_id = uuid.uuid4()
    row: dict[str, object] = {
        "id": report_id,
        "company_key": "name:northwind|melbourne",
        "company_name": "Northwind",
        "city": "Melbourne",
        "name_key": "northwind",
        "city_key": "melbourne",
        "style": "standard",
        **values,
    }
    connection.execute(
        sql.SQL("INSERT INTO companies.research_reports ({}) VALUES ({})").format(
            sql.SQL(", ").join(map(sql.Identifier, row)),
            sql.SQL(", ").join(sql.Placeholder() * len(row)),
        ),
        list(row.values()),
    )
    return report_id


def test_0033_adds_the_research_reports_and_runs_down(scratch_url: tuple[str, str]) -> None:
    url, conninfo = scratch_url
    config = alembic_config(url)
    before = ScriptDirectory.from_config(config).get_revision(RESEARCH).down_revision
    assert isinstance(before, str)
    command.upgrade(config, before)
    assert what_is_there(conninfo) == (None, [])

    command.upgrade(config, RESEARCH)
    assert what_is_there(conninfo) == ("companies.research_reports", INDEXES)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        person = uuid.uuid4()
        connection.execute(
            "INSERT INTO core.users (id, email, name, password_hash) "
            "VALUES (%s, 'jo@example.test', 'Jo Sample', 'x')",
            (person,),
        )
        run = uuid.uuid4()
        connection.execute(
            "INSERT INTO core.runs (id, app, mode) VALUES (%s, 'lead_finder', 'company')", (run,)
        )
        first = add_report(connection, run_id=run, made_by=person)
        started = connection.execute(
            "SELECT status, cost_usd, city_key, created_at IS NOT NULL, finished_at "
            "FROM companies.research_reports WHERE id = %s",
            (first,),
        ).fetchone()
        assert started is not None
        assert (started[0], str(started[1]), started[2], started[3], started[4]) == (
            "running",
            "0.000000",
            "melbourne",
            True,
            None,
        )
        with pytest.raises(psycopg.errors.UniqueViolation):
            add_report(connection, run_id=run)  # one report for each run
        refused: list[dict[str, object]] = [
            {"status": "done", "finished_at": "2026-11-20T01:00:00Z"},  # no body
            {"status": "failed", "finished_at": "2026-11-20T01:00:00Z"},  # no words
            {"status": "running", "finished_at": "2026-11-20T01:00:00Z"},  # running has no end
            {"status": "sort of"},
            {"style": "fast"},
            {"company_key": "  "},
            {"cost_usd": -1},
        ]
        for bad in refused:
            with pytest.raises(psycopg.errors.CheckViolation):
                add_report(connection, **bad)
        add_report(
            connection,
            status="done",
            report='{"score": 70}',
            finished_at="2026-11-20T01:00:00Z",
        )
        add_report(
            connection,
            status="failed",
            error="The research ended without a report. Try again in a few minutes.",
            finished_at="2026-11-20T01:00:00Z",
        )

        # The report stays when its run, or the person who started it, goes.
        connection.execute("DELETE FROM core.runs WHERE id = %s", (run,))
        connection.execute("DELETE FROM core.users WHERE id = %s", (person,))
        kept = connection.execute(
            "SELECT run_id, made_by FROM companies.research_reports WHERE id = %s", (first,)
        ).fetchone()
        assert kept == (None, None)

    command.upgrade(config, "head")
    command.check(config)  # the models declare the same table, checks and indexes

    command.downgrade(config, before)
    assert what_is_there(conninfo) == (None, [])
    command.upgrade(config, "head")
    assert what_is_there(conninfo)[0] == "companies.research_reports"
