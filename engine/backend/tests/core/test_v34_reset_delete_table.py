"""Migration 0041 (PLAN-V34 T1-1): Reset and Delete's columns on the leads and the runs.

`lead_finder.leads` gets `reset_at`, `deleted_at` and `deleted_by`; `core.runs` gets `reset_at`,
`reset_by`, `deleted_at` and `deleted_by`. All empty by default, so old rows don't change. Made-up
names only (Northwind Advisory, Jo Sample).
"""

import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

MIGRATION = "0041_v34_reset_delete"
BEFORE = "0040_v31_stages"

NEW_COLUMNS = {
    ("lead_finder", "leads", "reset_at"): "timestamp with time zone",
    ("lead_finder", "leads", "deleted_at"): "timestamp with time zone",
    ("lead_finder", "leads", "deleted_by"): "uuid",
    ("core", "runs", "reset_at"): "timestamp with time zone",
    ("core", "runs", "reset_by"): "uuid",
    ("core", "runs", "deleted_at"): "timestamp with time zone",
    ("core", "runs", "deleted_by"): "uuid",
}
NEW_KEYS = {
    "fk_leads_deleted_by_users": "SET NULL",
    "fk_runs_reset_by_users": "SET NULL",
    "fk_runs_deleted_by_users": "SET NULL",
}
RULES = {"n": "SET NULL", "c": "CASCADE", "a": "NO ACTION", "r": "RESTRICT", "d": "SET DEFAULT"}


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_migr"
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


def new_columns(conninfo: str) -> dict[tuple[str, str, str], tuple[str, str, str | None]]:
    """The new columns that exist: (type, nullable, default)."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_schema, table_name, column_name, data_type, is_nullable, "
            "column_default FROM information_schema.columns WHERE (table_schema, table_name) IN "
            "(('lead_finder', 'leads'), ('core', 'runs')) AND column_name IN ('reset_at', "
            "'reset_by', 'deleted_at', 'deleted_by')"
        ).fetchall()
    return {(row[0], row[1], row[2]): (row[3], row[4], row[5]) for row in found}


def new_keys(conninfo: str) -> dict[str, str]:
    """The new foreign keys that exist, with what happens when the account goes."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT conname, confdeltype FROM pg_constraint WHERE contype = 'f' AND conname IN "
            "('fk_leads_deleted_by_users', 'fk_runs_reset_by_users', 'fk_runs_deleted_by_users')"
        ).fetchall()
    return {name: RULES[str(rule)] for name, rule in found}


@pytest.mark.integration
def test_0041_adds_the_reset_and_delete_columns_after_0040_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE
    assert len(script.get_heads()) == 1

    command.upgrade(config, BEFORE)
    assert new_columns(conninfo) == {} and new_keys(conninfo) == {}
    run_id, lead_id, person = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO core.users (id, email, name, password_hash) VALUES (%s, %s, %s, 'x')",
            (person, "jo@example.com", "Jo Sample"),
        )
        connection.execute(
            "INSERT INTO core.runs (id, app, mode, status, cost_usd) "
            "VALUES (%s, 'lead_finder', 'discovery', 'done', 4.5)",
            (run_id,),
        )
        connection.execute(
            "INSERT INTO lead_finder.leads (id, run_id, company, company_key, result, score, "
            "hubspot_status, card, cost_usd, web_searches, rules_version, prompt_version) VALUES "
            "(%s, %s, 'Northwind Advisory', 'northwind advisory', 'pass', 67, 'new', '{}', 0.9, "
            "6, 'r1', 'p1')",
            (lead_id, run_id),
        )

    command.upgrade(config, MIGRATION)
    assert new_columns(conninfo) == {key: (kind, "YES", None) for key, kind in NEW_COLUMNS.items()}
    assert new_keys(conninfo) == NEW_KEYS
    with psycopg.connect(conninfo, autocommit=True) as connection:
        old_lead = connection.execute(
            "SELECT is_test, status, reset_at, deleted_at, deleted_by FROM lead_finder.leads "
            "WHERE id = %s",
            (lead_id,),
        ).fetchone()
        old_run = connection.execute(
            "SELECT cost_usd, reset_at, reset_by, deleted_at, deleted_by FROM core.runs "
            "WHERE id = %s",
            (run_id,),
        ).fetchone()
        assert old_lead == (False, "new", None, None, None)  # an old lead doesn't change
        assert old_run is not None and old_run[1:] == (None, None, None, None)
        # Jo Sample resets the run and deletes the lead, then her account is removed: the moments
        # stay, and who did it empties itself.
        connection.execute(
            "UPDATE core.runs SET reset_at = now(), reset_by = %s, deleted_at = now(), "
            "deleted_by = %s WHERE id = %s",
            (person, person, run_id),
        )
        connection.execute(
            "UPDATE lead_finder.leads SET is_test = true, reset_at = now(), deleted_at = now(), "
            "deleted_by = %s WHERE id = %s",
            (person, lead_id),
        )
        connection.execute("DELETE FROM core.users WHERE id = %s", (person,))
        lead = connection.execute(
            "SELECT reset_at IS NOT NULL, deleted_at IS NOT NULL, deleted_by FROM "
            "lead_finder.leads WHERE id = %s",
            (lead_id,),
        ).fetchone()
        run = connection.execute(
            "SELECT reset_at IS NOT NULL, reset_by, deleted_at IS NOT NULL, deleted_by FROM "
            "core.runs WHERE id = %s",
            (run_id,),
        ).fetchone()
        assert lead == (True, True, None)
        assert run == (True, None, True, None)

    command.upgrade(config, "head")
    command.check(config)  # the models declare the same columns and keys

    command.downgrade(config, BEFORE)
    assert new_columns(conninfo) == {} and new_keys(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute(
            "SELECT is_test FROM lead_finder.leads WHERE id = %s", (lead_id,)
        ).fetchone()
        assert kept == (True,)  # a reset lead stays a test lead, hidden as before
    command.upgrade(config, "head")
    assert len(new_columns(conninfo)) == len(NEW_COLUMNS)
