"""Migrations 0036 and 0038 (PLAN-V30 T1-2, T2-3, T2-5): Core Signal's call log, growth snapshots
and changes (alerts and the tracking's big moves), on a throwaway database that goes up and down.
Integration."""

from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

pytestmark = pytest.mark.integration

MIGRATION = "0036_v30_growth"
BEFORE = "0035_v29_deals"
TRACKING = "0038_v30_tracking"  # after lane B's 0037_v30_dashboards since the lanes joined
TABLES = ("coresignal_calls", "company_growth", "coresignal_changes")


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_mig36"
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


def columns(conninfo: str) -> dict[str, list[str]]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema "
            "= 'core' AND table_name = ANY(%s) ORDER BY table_name, ordinal_position",
            (list(TABLES),),
        ).fetchall()
    out: dict[str, list[str]] = {}
    for table, column in found:
        out.setdefault(table, []).append(column)
    return out


def test_0036_adds_the_three_tables_after_0035_and_runs_down(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE
    assert len(script.get_heads()) == 1  # one chain: 0037 and 0038 came after it at the join

    command.upgrade(config, BEFORE)
    assert columns(conninfo) == {}
    command.upgrade(config, MIGRATION)
    assert columns(conninfo) == {
        "company_growth": [
            "domain",
            "month",
            "coresignal_id",
            "hubspot_company_id",
            "name",
            "headcount",
            "headcount_12m_ago",
            "headcount_au",
            "open_jobs",
            "record",
            "purpose",
            "read_at",
        ],
        "coresignal_calls": [
            "id",
            "at",
            "purpose",
            "kind",
            "status",
            "credits",
            "credits_left",
            "error",
            "run_id",
            "ms",
        ],
        "coresignal_changes": [
            "id",
            "received_at",
            "coresignal_id",
            "domain",
            "changed",
            "numbers",
            "handled_at",
            "note",
        ],
    }

    with psycopg.connect(conninfo, autocommit=True) as connection:
        snapshot = (
            "INSERT INTO core.company_growth (domain, month, purpose, read_at) "
            "VALUES ('northwind.com.au', %s, 'research', now())"
        )
        connection.execute(snapshot, ("2026-12-01",))
        with pytest.raises(psycopg.errors.UniqueViolation):
            connection.execute(snapshot, ("2026-12-01",))  # one snapshot a company a month
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(snapshot, ("2026-11-15",))  # a month is its first day
        call = "INSERT INTO core.coresignal_calls (purpose, kind, credits) VALUES (%s, %s, %s)"
        connection.execute(call, ("check", "search", 0))
        for bad in (("lunch", "search", 0), ("check", "scrape", 0), ("check", "search", -1)):
            with pytest.raises(psycopg.errors.CheckViolation):
                connection.execute(call, bad)
        connection.execute("INSERT INTO core.coresignal_changes (coresignal_id) VALUES (5001234)")
        stored = connection.execute(
            "SELECT changed, numbers, handled_at FROM core.coresignal_changes"
        ).fetchone()
        assert stored == ([], {}, None)

    command.downgrade(config, BEFORE)
    assert columns(conninfo) == {}
    command.upgrade(config, "head")
    assert set(columns(conninfo)) == set(TABLES)
    command.check(config)  # the models declare the same tables, at the newest migration


def test_0038_adds_the_company_and_its_moves_to_the_changes(scratch: tuple[str, str]) -> None:
    """T2-3 and T2-5: where a change came from, the company it is (its HubSpot id, or the project
    whose tick opens it, with its name and page) and its big moves. A row saved before keeps its
    values, and reads as an alert with no move."""
    url, conninfo = scratch
    config = alembic_config(url)
    # After 0037_v30_dashboards since the lanes joined (2 Dec 2026), so the chain is one line
    assert (
        ScriptDirectory.from_config(config).get_revision(TRACKING).down_revision
        == "0037_v30_dashboards"
    )
    command.upgrade(config, MIGRATION)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute("INSERT INTO core.coresignal_changes (coresignal_id) VALUES (5001234)")
    command.upgrade(config, TRACKING)
    assert columns(conninfo)["coresignal_changes"][-6:] == [
        "source",
        "hubspot_company_id",
        "app",
        "name",
        "link",
        "moves",
    ]
    with psycopg.connect(conninfo, autocommit=True) as connection:
        stored = connection.execute(
            "SELECT coresignal_id, source, moves FROM core.coresignal_changes"
        ).fetchone()
        assert stored == (5001234, "alerts", [])
        change = "INSERT INTO core.coresignal_changes (source, moves) VALUES (%s, %s::jsonb)"
        connection.execute(change, ("tracking", '[{"kind": "new_leader"}]'))
        for bad in (("lunch", "[]"), ("tracking", "{}")):  # a known source; moves are a list
            with pytest.raises(psycopg.errors.CheckViolation):
                connection.execute(change, bad)

    command.upgrade(config, "head")  # 0039_v31_ai_tasks came after it
    command.check(config)  # at the newest, the models declare the same tables

    command.downgrade(config, MIGRATION)
    assert "moves" not in columns(conninfo)["coresignal_changes"]
    command.upgrade(config, TRACKING)
    assert columns(conninfo)["coresignal_changes"][-1] == "moves"
